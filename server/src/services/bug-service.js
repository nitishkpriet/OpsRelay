import { randomUUID } from "node:crypto";
import {
  BUG_PRIORITIES,
  BUG_SEVERITIES,
  BUG_STATUSES
} from "../models/bug.js";

const editableFields = new Set([
  "title",
  "description",
  "reproductionSteps",
  "expectedResult",
  "actualResult",
  "severity",
  "priority",
  "evidenceReferences"
]);

const transitions = {
  Open: ["Assigned"],
  Assigned: ["In Progress", "Reopened"],
  "In Progress": ["Fixed", "Reopened"],
  Fixed: ["Ready for QA", "Reopened"],
  "Ready for QA": ["Closed", "Reopened"],
  Closed: ["Reopened"],
  Reopened: ["Assigned", "In Progress"]
};

const defaultPageSize = 20;
const maxPageSize = 100;
const maxPageNumber = 1000;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function stringField(value, label, { min = 1, max }) {
  if (typeof value !== "string") {
    throw httpError(400, `${label} must be a string`);
  }
  const clean = value.trim();
  if (clean.length < min || clean.length > max) {
    throw httpError(400, `${label} must be between ${min} and ${max} characters`);
  }
  return clean;
}

function stringArray(value, label, { min, maxItems, maxLength }) {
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

function actorId(user) {
  return user.id;
}

function addActivity(bug, actor, type, message) {
  bug.activity.push({
    type,
    message,
    actor: actorId(actor),
    actorName: actor.name,
    createdAt: new Date()
  });
}

function canRead(user, bug) {
  return user.role === "admin" ||
    user.role === "tester" ||
    (user.role === "developer" &&
      (String(bug.assignee) === user.id || String(bug.reporter) === user.id));
}

function assertReadable(user, bug) {
  if (!canRead(user, bug)) throw httpError(403, "You do not have access to this bug");
}

function assertRole(user, roles) {
  if (!roles.includes(user.role)) throw httpError(403, "Insufficient permissions");
}

function withSession(query, session) {
  return session && typeof query?.session === "function"
    ? query.session(session)
    : query;
}

async function executeMongoTransaction(Bug, operation) {
  const session = await Bug.db.startSession();
  let result;
  try {
    await session.withTransaction(
      async () => {
        result = await operation(session);
      },
      {
        readConcern: { level: "snapshot" },
        writeConcern: { w: "majority" },
        readPreference: "primary"
      }
    );
    return result;
  } finally {
    await session.endSession();
  }
}

function normalizeReport(input, { create }) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw httpError(400, "A JSON object is required");
  }
  const unknownFields = Object.keys(input).filter((key) => !editableFields.has(key));
  if (unknownFields.length) {
    throw httpError(400, `Unsupported field: ${unknownFields[0]}`);
  }

  const result = {};
  if ("title" in input) result.title = stringField(input.title, "title", { max: 200 });
  if ("description" in input) result.description = stringField(input.description, "description", { max: 10000 });
  if ("reproductionSteps" in input) {
    result.reproductionSteps = stringArray(input.reproductionSteps, "reproductionSteps", {
      min: 1,
      maxItems: 50,
      maxLength: 2000
    });
  }
  if ("expectedResult" in input) result.expectedResult = stringField(input.expectedResult, "expectedResult", { max: 5000 });
  if ("actualResult" in input) result.actualResult = stringField(input.actualResult, "actualResult", { max: 5000 });
  if ("severity" in input) result.severity = enumField(input.severity, "severity", BUG_SEVERITIES);
  if ("priority" in input) result.priority = enumField(input.priority, "priority", BUG_PRIORITIES);
  if ("evidenceReferences" in input) {
    result.evidenceReferences = stringArray(input.evidenceReferences, "evidenceReferences", {
      min: 0,
      maxItems: 20,
      maxLength: 2048
    });
  }

  if (create) {
    for (const field of ["title", "description", "reproductionSteps", "expectedResult", "actualResult", "severity", "priority"]) {
      if (!(field in result)) throw httpError(400, `${field} is required`);
    }
    if (!("evidenceReferences" in result)) result.evidenceReferences = [];
  } else if (Object.keys(result).length === 0) {
    throw httpError(400, "At least one supported report field is required");
  }

  return result;
}

function normalizeFilter(value, label, options) {
  if (value === undefined || value === "") return undefined;
  const values = Array.isArray(value) ? value : [value];
  if (values.length > 1) throw httpError(400, `${label} may only be specified once`);
  return enumField(values[0], label, options);
}

export function createBugService({
  Bug,
  ContextPackage,
  User,
  transactionRunner = (operation) => executeMongoTransaction(Bug, operation),
  idFactory = randomUUID
}) {
  return {
    async create(input, user) {
      assertRole(user, ["admin", "tester", "developer"]);
      const report = normalizeReport(input, { create: true });
      const bug = new Bug({
        ...report,
        bugId: `BUG-${idFactory().toUpperCase()}`,
        status: "Open",
        reporter: actorId(user),
        reporterName: user.name,
        assignee: null,
        assigneeName: null,
        investigationNotes: [],
        activity: []
      });
      addActivity(bug, user, "created", "Bug report created");
      await bug.save();
      return bug;
    },

    async list(query, user) {
      assertRole(user, ["admin", "tester", "developer"]);
      const page = queryInteger(query.page, "page", 1, maxPageNumber);
      const limit = queryInteger(query.limit, "limit", defaultPageSize, maxPageSize);
      const filter = {};
      const disjunctions = [];

      const status = normalizeFilter(query.status, "status", BUG_STATUSES);
      const severity = normalizeFilter(query.severity, "severity", BUG_SEVERITIES);
      const priority = normalizeFilter(query.priority, "priority", BUG_PRIORITIES);
      if (status) filter.status = status;
      if (severity) filter.severity = severity;
      if (priority) filter.priority = priority;

      if (query.assigneeId !== undefined) {
        if (typeof query.assigneeId !== "string" || query.assigneeId.length > 100) {
          throw httpError(400, "assigneeId is invalid");
        }
        filter.assignee = query.assigneeId;
      }
      if (user.role === "developer") {
        disjunctions.push({
          $or: [{ assignee: user.id }, { reporter: user.id }]
        });
      }

      if (query.q !== undefined) {
        if (typeof query.q !== "string" || query.q.length > 100) {
          throw httpError(400, "q must be at most 100 characters");
        }
        const search = query.q.trim();
        if (search) {
          const expression = new RegExp(escapeRegex(search), "i");
          disjunctions.push({ $or: [
            { bugId: expression },
            { title: expression },
            { description: expression }
          ] });
        }
      }
      if (disjunctions.length === 1) {
        Object.assign(filter, disjunctions[0]);
      } else if (disjunctions.length > 1) {
        filter.$and = disjunctions;
      }

      const [items, total] = await Promise.all([
        Bug.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit),
        Bug.countDocuments(filter)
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

    async get(bugId, user) {
      assertRole(user, ["admin", "tester", "developer"]);
      const bug = await Bug.findOne({ bugId });
      if (!bug) throw httpError(404, "Bug not found");
      assertReadable(user, bug);
      return bug;
    },

    async update(bugId, input, user) {
      assertRole(user, ["admin", "tester"]);
      const bug = await this.get(bugId, user);
      const report = normalizeReport(input, { create: false });
      Object.assign(bug, report);
      addActivity(bug, user, "updated", "Bug report details updated");
      await bug.save();
      return bug;
    },

    async assign(bugId, assigneeId, user) {
      assertRole(user, ["admin", "tester"]);
      if (typeof assigneeId !== "string" || !assigneeId.trim() || assigneeId.length > 100) {
        throw httpError(400, "assigneeId is required");
      }
      if (!/^[\da-f]{24}$/i.test(assigneeId.trim())) {
        throw httpError(400, "assigneeId must be a valid user ID");
      }
      const assignee = await User.findById(assigneeId);
      if (!assignee || assignee.role !== "developer") {
        throw httpError(400, "Assignee must be an existing developer");
      }
      return transactionRunner(async (session) => {
        const bug = await withSession(Bug.findOne({ bugId }), session);
        if (!bug) throw httpError(404, "Bug not found");
        assertReadable(user, bug);

        const previousStatus = bug.status;
        bug.assignee = assignee.id ?? assignee._id;
        bug.assigneeName = assignee.name;
        addActivity(bug, user, "assigned", `Assigned to ${assignee.name}`);
        if (bug.status === "Open" || bug.status === "Reopened") {
          bug.status = "Assigned";
          addActivity(bug, user, "status_changed", `Status changed from ${previousStatus} to Assigned`);
        }
        await bug.save({ session });

        const contextPackage = await withSession(
          ContextPackage.findOne({ bug: bug._id }),
          session
        );
        if (contextPackage) {
          contextPackage.source.assignee = assignee.id ?? assignee._id;
          contextPackage.source.assigneeName = assignee.name;
          await contextPackage.save({ session });
        }
        return bug;
      });
    },

    async changeStatus(bugId, status, user) {
      enumField(status, "status", BUG_STATUSES);
      const bug = await this.get(bugId, user);
      if (user.role === "tester") {
        if (!["Closed", "Reopened"].includes(status)) {
          throw httpError(403, "Testers may only close or reopen bugs");
        }
      } else if (user.role === "developer") {
        if (String(bug.assignee) !== user.id) {
          throw httpError(403, "Developers may update status only on bugs assigned to them");
        }
        if (!["In Progress", "Fixed", "Ready for QA", "Reopened"].includes(status)) {
          throw httpError(403, "Developers may not perform QA close or assignment transitions");
        }
      } else if (user.role !== "admin") {
        throw httpError(403, "Insufficient permissions");
      }

      if (!transitions[bug.status]?.includes(status)) {
        throw httpError(400, `Cannot transition a bug from ${bug.status} to ${status}`);
      }
      if (status === "Assigned") {
        const assignee = bug.assignee ? await User.findById(bug.assignee) : null;
        if (!assignee || assignee.role !== "developer") {
          throw httpError(400, "A valid developer assignee is required before moving a bug to Assigned");
        }
      }
      const previousStatus = bug.status;
      bug.status = status;
      addActivity(bug, user, "status_changed", `Status changed from ${previousStatus} to ${status}`);
      await bug.save();
      return bug;
    },

    async addNote(bugId, body, user) {
      assertRole(user, ["admin", "tester", "developer"]);
      const noteBody = stringField(body, "note", { max: 5000 });
      const bug = await this.get(bugId, user);
      if (user.role === "developer" && String(bug.assignee) !== user.id) {
        throw httpError(403, "Developers may add notes only to bugs assigned to them");
      }
      bug.investigationNotes.push({
        body: noteBody,
        author: actorId(user),
        authorName: user.name,
        createdAt: new Date()
      });
      addActivity(bug, user, "note_added", "Investigation note added");
      await bug.save();
      return bug;
    },

    async listDevelopers(user) {
      assertRole(user, ["admin", "tester"]);
      return User.find({ role: "developer" }).select("name email role").sort({ name: 1 });
    }
  };
}
