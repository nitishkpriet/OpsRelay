import { getContextCompleteness } from "./context-package-service.js";
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES
} from "../models/incident.js";
import { INVESTIGATION_TASK_STATUSES } from "../models/incident-task.js";

const normalTransitions = {
  Open: ["Investigating"],
  Investigating: ["Mitigated"],
  Mitigated: ["Resolved"],
  Resolved: ["Closed"],
  Closed: []
};
const reopenableStatuses = new Set(["Mitigated", "Resolved", "Closed"]);
const objectIdPattern = /^[\da-f]{24}$/i;
const defaultPageSize = 20;
const maxPageSize = 100;
const maxPageNumber = 1000;

function httpError(status, message, details) {
  const error = Object.assign(new Error(message), { status });
  if (details) error.missingFields = details.missingFields;
  return error;
}

function stringField(value, label, { min = 1, max }) {
  if (typeof value !== "string") {
    throw httpError(400, `${label} must be a string`);
  }
  const cleaned = value.trim();
  if (cleaned.length < min || cleaned.length > max) {
    throw httpError(400, `${label} must be between ${min} and ${max} characters`);
  }
  return cleaned;
}

function stringArray(value, label, { min = 0, maxItems, maxLength }) {
  if (!Array.isArray(value) || value.length < min || value.length > maxItems) {
    throw httpError(400, `${label} must contain between ${min} and ${maxItems} items`);
  }
  return value.map((item, index) =>
    stringField(item, `${label}[${index}]`, { max: maxLength })
  );
}

function enumField(value, label, values) {
  if (!values.includes(value)) {
    throw httpError(400, `${label} must be one of: ${values.join(", ")}`);
  }
  return value;
}

function queryInteger(value, label, fallback, max) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(String(value))) {
    throw httpError(400, `${label} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    throw httpError(400, `${label} must be between 1 and ${max}`);
  }
  return parsed;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function idOf(value) {
  return value?.id ?? value?._id?.toString() ?? value?.toString();
}

function isIncidentResponder(incident, userId) {
  return (incident.responders ?? []).some((responder) =>
    idOf(responder.user) === userId
  );
}

function canOperateIncident(incident, user) {
  return user.role === "admin" ||
    (user.role === "responder" && isIncidentResponder(incident, user.id));
}

function canManageResponders(incident, user) {
  return user.role === "admin" ||
    (user.role === "responder" &&
      idOf(incident.owner) === user.id &&
      isIncidentResponder(incident, user.id));
}

function normalizeIncident(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw httpError(400, "A JSON object is required");
  }
  const allowedFields = new Set([
    "title",
    "description",
    "severity",
    "impact",
    "affectedServices"
  ]);
  const unsupportedField = Object.keys(input).find((key) => !allowedFields.has(key));
  if (unsupportedField) throw httpError(400, `Unsupported field: ${unsupportedField}`);

  for (const field of allowedFields) {
    if (!(field in input)) throw httpError(400, `${field} is required`);
  }

  return {
    title: stringField(input.title, "title", { max: 200 }),
    description: stringField(input.description, "description", { max: 10000 }),
    severity: enumField(input.severity, "severity", INCIDENT_SEVERITIES),
    impact: stringField(input.impact, "impact", { max: 5000 }),
    affectedServices: stringArray(input.affectedServices, "affectedServices", {
      min: 1,
      maxItems: 30,
      maxLength: 200
    })
  };
}

function normalizeId(value, label) {
  if (typeof value !== "string" || !objectIdPattern.test(value)) {
    throw httpError(400, `${label} must be a valid user ID`);
  }
  return value;
}

function normalizeStringList(value, label) {
  return value === undefined
    ? []
    : stringArray(value, label, { maxItems: 50, maxLength: 1000 });
}

function contextSnapshotFrom(bug, context) {
  const source = context.source;
  return {
    capturedAt: new Date(),
    readyAt: context.readyAt ?? null,
    source: {
      bugId: source.bugId,
      title: source.title,
      description: source.description,
      reproductionSteps: [...source.reproductionSteps],
      expectedResult: source.expectedResult,
      actualResult: source.actualResult,
      severity: bug.severity,
      priority: bug.priority,
      status: bug.status,
      reporter: source.reporter,
      reporterName: source.reporterName,
      assignee: source.assignee ?? null,
      assigneeName: source.assigneeName ?? null,
      bugCreatedAt: source.bugCreatedAt,
      bugUpdatedAt: source.bugUpdatedAt
    },
    evidenceReferences: [...(context.evidenceReferences ?? [])],
    investigationNotes: (context.investigationNotes ?? []).map((note) => ({
      body: note.body,
      author: note.author,
      authorName: note.authorName,
      createdAt: note.createdAt
    })),
    completedTasks: [...(context.completedTasks ?? [])],
    pendingTasks: [...(context.pendingTasks ?? [])],
    relevantActivity: (context.relevantActivity ?? []).map((activity) => ({
      type: activity.type,
      message: activity.message,
      actor: activity.actor,
      actorName: activity.actorName,
      createdAt: activity.createdAt
    }))
  };
}

function isSourceBugDuplicate(error) {
  if (error?.code !== 11000) return false;
  return Boolean(
    error.keyPattern?.sourceBug ||
    error.keyValue?.sourceBug ||
    error.message?.includes("unique_incident_source_bug")
  );
}

export function createIncidentService({
  Incident,
  IncidentCounter,
  IncidentActivity,
  IncidentTask,
  IncidentHandover,
  Bug,
  ContextPackage,
  User,
  idFactory
}) {
  async function nextIncidentId() {
    const filter = { _id: "incident" };
    const update = { $inc: { sequence: 1 } };
    let counter;
    try {
      counter = await IncidentCounter.findOneAndUpdate(filter, update, {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      counter = await IncidentCounter.findOneAndUpdate(filter, update, { new: true });
    }
    if (!counter || !Number.isSafeInteger(counter.sequence) || counter.sequence < 1) {
      throw new Error("Unable to allocate an incident ID");
    }
    return `INC-${String(counter.sequence).padStart(4, "0")}`;
  }

  async function recordActivity(incident, user, type, message, details = {}) {
    return IncidentActivity.create({
      incident: incident._id,
      type,
      message,
      actor: user.id,
      actorName: user.name,
      details
    });
  }

  async function getIncidentDocument(incidentId) {
    if (typeof incidentId !== "string" || incidentId.length > 32) {
      throw httpError(400, "incidentId is invalid");
    }
    const incident = await Incident.findOne({ incidentId });
    if (!incident) throw httpError(404, "Incident not found");
    return incident;
  }

  async function canReadIncident(incident, user) {
    if (user.role === "admin" || user.role === "tester") return true;
    if (incident.reporter && idOf(incident.reporter) === user.id) return true;
    if (incident.owner && idOf(incident.owner) === user.id) return true;
    if (isIncidentResponder(incident, user.id)) return true;
    if (user.role === "developer" && incident.sourceBug) {
      const sourceBug = await Bug.findById(incident.sourceBug);
      return Boolean(sourceBug && idOf(sourceBug.assignee) === user.id);
    }
    return false;
  }

  async function getReadableIncident(incidentId, user) {
    const incident = await getIncidentDocument(incidentId);
    if (!(await canReadIncident(incident, user))) {
      throw httpError(404, "Incident not found");
    }
    return incident;
  }

  async function requireReadableIncident(incident, user) {
    if (!(await canReadIncident(incident, user))) {
      throw httpError(404, "Incident not found");
    }
  }

  async function requireEligibleResponder(userId) {
    const responder = await User.findById(userId);
    if (!responder || responder.role !== "responder") {
      throw httpError(400, "Responder must be an existing user with the responder role");
    }
    return responder;
  }

  async function requireAssignedResponder(incident, userId) {
    const responder = (incident.responders ?? []).find((entry) =>
      idOf(entry.user) === userId
    );
    if (!responder) throw httpError(400, "User must be assigned to this incident");
    return responder;
  }

  async function incidentListFilter(user) {
    if (user.role === "admin" || user.role === "tester") return {};
    if (user.role === "responder") {
      return {
        $or: [
          { reporter: user.id },
          { owner: user.id },
          { "responders.user": user.id }
        ]
      };
    }

    const assignedBugs = await Bug.find({ assignee: user.id }).select("_id");
    const clauses = [{ reporter: user.id }];
    if (assignedBugs.length) {
      clauses.push({ sourceBug: { $in: assignedBugs.map((bug) => bug._id) } });
    }
    return { $or: clauses };
  }

  async function requireIncidentOperator(incident, user) {
    await requireReadableIncident(incident, user);
    if (!canOperateIncident(incident, user)) {
      throw httpError(403, "Only admins and assigned responders may update this incident");
    }
  }

  async function requireResponderManager(incident, user) {
    await requireReadableIncident(incident, user);
    if (!canManageResponders(incident, user)) {
      throw httpError(403, "Only admins and the assigned incident owner may manage responders");
    }
  }

  async function assertCanEscalate(bug, user) {
    if (user.role === "admin" || user.role === "tester") return;
    if (user.role === "developer" && idOf(bug.assignee) === user.id) return;
    throw httpError(404, "Source bug not found");
  }

  return {
    async create(input, user) {
      const fields = normalizeIncident(input);
      const incidentId = idFactory
        ? `INC-${String(idFactory()).padStart(4, "0")}`
        : await nextIncidentId();
      const incident = new Incident({
        ...fields,
        incidentId,
        status: "Open",
        reporter: user.id,
        reporterName: user.name,
        responders: [],
        owner: null,
        ownerName: null
      });
      if (user.role === "responder") {
        incident.responders.push({
          user: user.id,
          name: user.name,
          assignedBy: user.id,
          assignedByName: user.name,
          assignedAt: new Date()
        });
        incident.owner = user.id;
        incident.ownerName = user.name;
      }
      await incident.save();
      await recordActivity(incident, user, "created", "Incident created");
      return incident;
    },

    async escalate(bugId, input, user) {
      if (typeof bugId !== "string" || bugId.length > 100) {
        throw httpError(400, "bugId is invalid");
      }
      const fields = normalizeIncident(input);
      const bug = await Bug.findOne({ bugId });
      if (!bug) throw httpError(404, "Source bug not found");
      await assertCanEscalate(bug, user);

      const context = await ContextPackage.findOne({ bug: bug._id });
      if (!context) throw httpError(404, "Context package not found");
      const completeness = getContextCompleteness(context);
      if (!completeness.complete) {
        throw httpError(400, "Context package is incomplete", completeness);
      }
      if (!context.ready) {
        throw httpError(400, "Context package must be marked ready before escalation");
      }

      const incident = new Incident({
        ...fields,
        incidentId: await nextIncidentId(),
        status: "Open",
        reporter: user.id,
        reporterName: user.name,
        responders: [],
        owner: null,
        ownerName: null,
        sourceBug: bug._id,
        sourceBugId: bug.bugId,
        contextPackage: context._id,
        contextSnapshot: contextSnapshotFrom(bug, context)
      });
      try {
        await incident.save();
      } catch (error) {
        if (isSourceBugDuplicate(error)) {
          throw httpError(409, "This bug has already been escalated to an incident");
        }
        throw error;
      }
      await recordActivity(
        incident,
        user,
        "escalated",
        `Escalated from ${bug.bugId}`,
        { sourceBugId: bug.bugId, contextPackageId: idOf(context) }
      );
      return incident;
    },

    async getBySourceBug(bugId, user) {
      if (typeof bugId !== "string" || bugId.length > 100) {
        throw httpError(400, "bugId is invalid");
      }
      const bug = await Bug.findOne({ bugId });
      if (!bug) throw httpError(404, "Source bug not found");
      await assertCanEscalate(bug, user);
      const incident = await Incident.findOne({ sourceBug: bug._id });
      if (!incident || !(await canReadIncident(incident, user))) {
        throw httpError(404, "Incident not found");
      }
      return incident;
    },

    async list(query, user) {
      const page = queryInteger(query.page, "page", 1, maxPageNumber);
      const limit = queryInteger(query.limit, "limit", defaultPageSize, maxPageSize);
      const filter = await incidentListFilter(user);
      const conditions = [];
      if (filter.$or) conditions.push({ $or: filter.$or });

      if (query.status !== undefined && query.status !== "") {
        const values = Array.isArray(query.status) ? query.status : [query.status];
        if (values.length !== 1) throw httpError(400, "status may only be specified once");
        conditions.push({ status: enumField(values[0], "status", INCIDENT_STATUSES) });
      }
      if (query.severity !== undefined && query.severity !== "") {
        const values = Array.isArray(query.severity) ? query.severity : [query.severity];
        if (values.length !== 1) throw httpError(400, "severity may only be specified once");
        conditions.push({ severity: enumField(values[0], "severity", INCIDENT_SEVERITIES) });
      }
      if (query.q !== undefined) {
        if (typeof query.q !== "string" || query.q.length > 100) {
          throw httpError(400, "q must be at most 100 characters");
        }
        const search = query.q.trim();
        if (search) {
          const expression = new RegExp(escapeRegex(search), "i");
          conditions.push({
            $or: [
              { incidentId: expression },
              { title: expression },
              { description: expression },
              { sourceBugId: expression }
            ]
          });
        }
      }
      if (conditions.length === 1) Object.assign(filter, conditions[0]);
      else if (conditions.length > 1) filter.$and = conditions;

      const [items, total] = await Promise.all([
        Incident.find(filter)
          .sort({ updatedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        Incident.countDocuments(filter)
      ]);
      return {
        items,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit)
        }
      };
    },

    async get(incidentId, user) {
      return getReadableIncident(incidentId, user);
    },

    async changeStatus(incidentId, status, user) {
      enumField(status, "status", INCIDENT_STATUSES);
      const incident = await getIncidentDocument(incidentId);
      await requireIncidentOperator(incident, user);
      const previousStatus = incident.status;
      if (!normalTransitions[previousStatus]?.includes(status)) {
        throw httpError(400, `Cannot transition incident from ${previousStatus} to ${status}`);
      }
      incident.status = status;
      await incident.save();
      await recordActivity(incident, user, "status_changed", `Status changed from ${previousStatus} to ${status}`, {
        from: previousStatus,
        to: status
      });
      return incident;
    },

    async reopen(incidentId, reason, user) {
      const cleanReason = stringField(reason, "reason", { max: 2000 });
      const incident = await getIncidentDocument(incidentId);
      await requireReadableIncident(incident, user);
      if (user.role !== "admin" && idOf(incident.owner) !== user.id) {
        throw httpError(403, "Only an admin or the incident owner may reopen this incident");
      }
      const previousStatus = incident.status;
      if (!reopenableStatuses.has(previousStatus)) {
        throw httpError(400, `Cannot reopen an incident from ${previousStatus}`);
      }
      incident.status = "Investigating";
      await incident.save();
      await recordActivity(
        incident,
        user,
        "reopened",
        `Incident reopened from ${previousStatus}: ${cleanReason}`,
        { from: previousStatus, to: "Investigating", reason: cleanReason }
      );
      return incident;
    },

    async addInvestigationUpdate(incidentId, body, user) {
      const update = stringField(body, "update", { max: 5000 });
      const incident = await getIncidentDocument(incidentId);
      await requireIncidentOperator(incident, user);
      await recordActivity(
        incident,
        user,
        "investigation_updated",
        update,
        { body: update }
      );
      return incident;
    },

    async listEligibleResponders(incidentId, user) {
      const incident = await getIncidentDocument(incidentId);
      await requireResponderManager(incident, user);
      return User.find({ role: "responder" }).select("name email role").sort({ name: 1 });
    },

    async addResponder(incidentId, responderId, user) {
      const cleanId = normalizeId(responderId, "responderId");
      const incident = await getIncidentDocument(incidentId);
      await requireResponderManager(incident, user);
      if (isIncidentResponder(incident, cleanId)) {
        throw httpError(409, "Responder is already assigned to this incident");
      }
      const responder = await requireEligibleResponder(cleanId);
      incident.responders.push({
        user: cleanId,
        name: responder.name,
        assignedBy: user.id,
        assignedByName: user.name,
        assignedAt: new Date()
      });
      await incident.save();
      await recordActivity(incident, user, "responder_assigned", `Assigned responder ${responder.name}`, {
        responderId: cleanId,
        responderName: responder.name
      });
      return incident;
    },

    async removeResponder(incidentId, responderId, user) {
      const cleanId = normalizeId(responderId, "responderId");
      const incident = await getIncidentDocument(incidentId);
      await requireResponderManager(incident, user);
      if (!isIncidentResponder(incident, cleanId)) {
        throw httpError(404, "Responder is not assigned to this incident");
      }
      if (idOf(incident.owner) === cleanId) {
        throw httpError(409, "Transfer incident ownership before removing its owner");
      }
      const responder = incident.responders.find((entry) => idOf(entry.user) === cleanId);
      incident.responders = incident.responders.filter((entry) => idOf(entry.user) !== cleanId);
      await incident.save();
      await recordActivity(incident, user, "responder_removed", `Removed responder ${responder.name}`, {
        responderId: cleanId,
        responderName: responder.name
      });
      return incident;
    },

    async changeOwner(incidentId, responderId, user) {
      const incident = await getIncidentDocument(incidentId);
      await requireResponderManager(incident, user);
      if (responderId === null && user.role === "admin") {
        const previousOwner = incident.ownerName;
        incident.owner = null;
        incident.ownerName = null;
        await incident.save();
        await recordActivity(incident, user, "owner_changed", "Incident owner cleared", {
          from: previousOwner,
          to: null
        });
        return incident;
      }
      const cleanId = normalizeId(responderId, "responderId");
      const responder = await requireAssignedResponder(incident, cleanId);
      const previousOwner = incident.ownerName ?? null;
      incident.owner = cleanId;
      incident.ownerName = responder.name;
      await incident.save();
      await recordActivity(incident, user, "owner_changed", `Incident owner changed to ${responder.name}`, {
        from: previousOwner,
        to: responder.name
      });
      return incident;
    },

    async listTasks(incidentId, user) {
      const incident = await getReadableIncident(incidentId, user);
      return IncidentTask.find({ incident: incident._id }).sort({ createdAt: -1 });
    },

    async createTask(incidentId, input, user) {
      const incident = await getIncidentDocument(incidentId);
      await requireIncidentOperator(incident, user);
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw httpError(400, "A JSON object is required");
      }
      const allowedFields = new Set(["title", "description", "assigneeId"]);
      const unsupportedField = Object.keys(input).find((key) => !allowedFields.has(key));
      if (unsupportedField) throw httpError(400, `Unsupported field: ${unsupportedField}`);
      if (!("title" in input)) throw httpError(400, "title is required");
      const title = stringField(input.title, "title", { max: 200 });
      const description = input.description === undefined
        ? ""
        : stringField(input.description, "description", { min: 0, max: 5000 });
      let assignee = null;
      if (input.assigneeId !== undefined && input.assigneeId !== null && input.assigneeId !== "") {
        const assigneeId = normalizeId(input.assigneeId, "assigneeId");
        await requireAssignedResponder(incident, assigneeId);
        assignee = await requireEligibleResponder(assigneeId);
      }
      const task = await IncidentTask.create({
        incident: incident._id,
        title,
        description,
        status: "pending",
        assignee: assignee ? idOf(assignee) : null,
        assigneeName: assignee?.name ?? null,
        assignedAt: assignee ? new Date() : null,
        createdBy: user.id,
        createdByName: user.name,
        completedAt: null
      });
      await recordActivity(incident, user, "task_created", `Investigation task created: ${title}`, {
        taskId: idOf(task),
        title
      });
      return task;
    },

    async updateTask(incidentId, taskId, input, user) {
      const incident = await getIncidentDocument(incidentId);
      await requireIncidentOperator(incident, user);
      if (typeof taskId !== "string" || !objectIdPattern.test(taskId)) {
        throw httpError(400, "taskId must be a valid ID");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw httpError(400, "A JSON object is required");
      }
      const allowedFields = new Set(["title", "description", "status", "assigneeId"]);
      const unsupportedField = Object.keys(input).find((key) => !allowedFields.has(key));
      if (unsupportedField) throw httpError(400, `Unsupported field: ${unsupportedField}`);
      if (!Object.keys(input).length) throw httpError(400, "At least one task field is required");
      const task = await IncidentTask.findOne({ _id: taskId, incident: incident._id });
      if (!task) throw httpError(404, "Investigation task not found");

      if ("title" in input) task.title = stringField(input.title, "title", { max: 200 });
      if ("description" in input) {
        task.description = stringField(input.description, "description", { min: 0, max: 5000 });
      }
      if ("status" in input) {
        task.status = enumField(input.status, "status", INVESTIGATION_TASK_STATUSES);
        task.completedAt = task.status === "completed" ? new Date() : null;
      }
      if ("assigneeId" in input) {
        if (input.assigneeId === null || input.assigneeId === "") {
          task.assignee = null;
          task.assigneeName = null;
          task.assignedAt = null;
        } else {
          const assigneeId = normalizeId(input.assigneeId, "assigneeId");
          await requireAssignedResponder(incident, assigneeId);
          const assignee = await requireEligibleResponder(assigneeId);
          task.assignee = assigneeId;
          task.assigneeName = assignee.name;
          task.assignedAt = new Date();
        }
      }
      await task.save();
      await recordActivity(incident, user, "task_updated", `Investigation task updated: ${task.title}`, {
        taskId: idOf(task),
        title: task.title,
        status: task.status,
        assigneeName: task.assigneeName
      });
      return task;
    },

    async timeline(incidentId, query, user) {
      const incident = await getReadableIncident(incidentId, user);
      const page = queryInteger(query.page, "page", 1, maxPageNumber);
      const limit = queryInteger(query.limit, "limit", defaultPageSize, maxPageSize);
      const filter = { incident: incident._id };
      const [items, total] = await Promise.all([
        IncidentActivity.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit),
        IncidentActivity.countDocuments(filter)
      ]);
      return {
        items,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) }
      };
    },

    async handovers(incidentId, user) {
      const incident = await getReadableIncident(incidentId, user);
      return IncidentHandover.find({ incident: incident._id }).sort({ createdAt: -1 });
    },

    async createHandover(incidentId, input, user) {
      const incident = await getIncidentDocument(incidentId);
      await requireReadableIncident(incident, user);
      if (user.role !== "admin" && idOf(incident.owner) !== user.id) {
        throw httpError(403, "Only an admin or the incident owner may create a handover");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw httpError(400, "A JSON object is required");
      }
      const allowedFields = new Set([
        "outgoingResponderId",
        "incomingResponderId",
        "summary",
        "currentState",
        "risks",
        "nextSteps"
      ]);
      const unsupportedField = Object.keys(input).find((key) => !allowedFields.has(key));
      if (unsupportedField) throw httpError(400, `Unsupported field: ${unsupportedField}`);
      const outgoingId = user.role === "admin"
        ? normalizeId(input.outgoingResponderId, "outgoingResponderId")
        : user.id;
      const incomingId = normalizeId(input.incomingResponderId, "incomingResponderId");
      if (outgoingId === incomingId) {
        throw httpError(400, "Outgoing and incoming responders must be different users");
      }
      const outgoing = await requireAssignedResponder(incident, outgoingId);
      const incoming = await requireAssignedResponder(incident, incomingId);
      const handover = await IncidentHandover.create({
        incident: incident._id,
        outgoingResponder: outgoingId,
        outgoingResponderName: outgoing.name,
        incomingResponder: incomingId,
        incomingResponderName: incoming.name,
        summary: stringField(input.summary, "summary", { max: 5000 }),
        currentState: stringField(input.currentState, "currentState", { max: 5000 }),
        risks: normalizeStringList(input.risks, "risks"),
        nextSteps: normalizeStringList(input.nextSteps, "nextSteps"),
        createdBy: user.id,
        createdByName: user.name
      });
      const previousOwner = incident.ownerName ?? null;
      incident.owner = incomingId;
      incident.ownerName = incoming.name;
      await incident.save();
      await recordActivity(
        incident,
        user,
        "handover",
        `Handover from ${outgoing.name} to ${incoming.name}`,
        {
          handoverId: idOf(handover),
          outgoingResponderId: outgoingId,
          incomingResponderId: incomingId,
          previousOwner,
          nextSteps: handover.nextSteps
        }
      );
      return handover;
    }
  };
}
