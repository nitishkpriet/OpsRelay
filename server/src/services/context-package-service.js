const editableFields = new Set([
  "evidenceReferences",
  "investigationNotes",
  "completedTasks",
  "pendingTasks",
  "ready"
]);

const requiredFields = [
  ["source.bugId", (context) => Boolean(context.source?.bugId?.trim())],
  ["source.title", (context) => Boolean(context.source?.title?.trim())],
  ["source.description", (context) => Boolean(context.source?.description?.trim())],
  ["source.reproductionSteps", (context) =>
    Array.isArray(context.source?.reproductionSteps) &&
    context.source.reproductionSteps.some((step) => typeof step === "string" && step.trim())],
  ["source.expectedResult", (context) => Boolean(context.source?.expectedResult?.trim())],
  ["source.actualResult", (context) => Boolean(context.source?.actualResult?.trim())],
  ["source.reporter", (context) => Boolean(context.source?.reporter)],
  ["source.assignee", (context) => Boolean(context.source?.assignee)],
  ["evidenceReferences", (context) =>
    Array.isArray(context.evidenceReferences) && context.evidenceReferences.length > 0],
  ["investigationNotes", (context) =>
    Array.isArray(context.investigationNotes) &&
    context.investigationNotes.some((note) => Boolean(note.body?.trim()))],
  ["completedTasks", (context) =>
    Array.isArray(context.completedTasks) &&
    context.completedTasks.some((task) => typeof task === "string" && task.trim())],
  ["pendingTasks", (context) =>
    Array.isArray(context.pendingTasks) &&
    context.pendingTasks.some((task) => typeof task === "string" && task.trim())]
];

function httpError(status, message, details) {
  const error = Object.assign(new Error(message), { status });
  if (details) error.missingFields = details.missingFields;
  return error;
}

function cleanString(value, field, maxLength, { allowEmpty = false } = {}) {
  if (typeof value !== "string") {
    throw httpError(400, `${field} must be a string`);
  }
  const cleaned = value.trim();
  if ((!allowEmpty && !cleaned) || cleaned.length > maxLength) {
    throw httpError(400, `${field} must ${allowEmpty ? "be at most" : "contain 1 to"} ${maxLength} characters`);
  }
  return cleaned;
}

function cleanStringArray(value, field, { maxItems, maxLength }) {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw httpError(400, `${field} must be an array with no more than ${maxItems} items`);
  }
  return value.map((item, index) => cleanString(item, `${field}[${index}]`, maxLength));
}

function sameUserId(value, userId) {
  return String(value?._id ?? value) === userId;
}

function canReadSourceBug(user, bug) {
  if (user.role === "admin" || user.role === "tester") return true;
  return user.role === "developer" &&
    (sameUserId(bug.assignee, user.id) || sameUserId(bug.reporter, user.id));
}

function canEditContext(user, bug) {
  if (user.role === "admin" || user.role === "tester") return true;
  return user.role === "developer" && sameUserId(bug.assignee, user.id);
}

function assertCanAccess(user, bug) {
  if (!canReadSourceBug(user, bug)) {
    throw httpError(404, "Source bug not found");
  }
}

function assertCanEditContext(user, bug) {
  if (!canEditContext(user, bug)) {
    throw httpError(404, "Source bug not found");
  }
}

function sourceSnapshot(bug) {
  return {
    bugId: bug.bugId,
    title: bug.title,
    description: bug.description,
    reproductionSteps: [...bug.reproductionSteps],
    expectedResult: bug.expectedResult,
    actualResult: bug.actualResult,
    reporter: bug.reporter,
    reporterName: bug.reporterName,
    assignee: bug.assignee ?? null,
    assigneeName: bug.assigneeName ?? null,
    bugCreatedAt: bug.createdAt,
    bugUpdatedAt: bug.updatedAt
  };
}

export function getContextCompleteness(context) {
  const missingFields = requiredFields
    .filter(([, isPresent]) => !isPresent(context))
    .map(([field]) => field);
  return { complete: missingFields.length === 0, missingFields };
}

export function createContextPackageService({ ContextPackage, Bug }) {
  async function getSourceBug(bugId, user) {
    const bug = await Bug.findOne({ bugId });
    if (!bug) throw httpError(404, "Source bug not found");
    assertCanAccess(user, bug);
    return bug;
  }

  async function getByBug(bugId, user) {
    const bug = await getSourceBug(bugId, user);
    const context = await ContextPackage.findOne({ bug: bug._id });
    if (!context) throw httpError(404, "Context package not found");
    return context;
  }

  return {
    async create(bugId, user) {
      const bug = await getSourceBug(bugId, user);
      const context = new ContextPackage({
        bug: bug._id,
        source: sourceSnapshot(bug),
        evidenceReferences: [...(bug.evidenceReferences ?? [])],
        investigationNotes: (bug.investigationNotes ?? []).map((note) => ({
          body: note.body,
          author: note.author,
          authorName: note.authorName,
          createdAt: note.createdAt
        })),
        relevantActivity: (bug.activity ?? []).map((activity) => ({
          type: activity.type,
          message: activity.message,
          actor: activity.actor,
          actorName: activity.actorName,
          createdAt: activity.createdAt
        })),
        ready: false
      });
      try {
        await context.save();
      } catch (error) {
        if (error?.code === 11000) {
          throw httpError(409, "A context package already exists for this bug");
        }
        throw error;
      }
      return context;
    },

    async get(bugId, user) {
      return getByBug(bugId, user);
    },

    async update(bugId, input, user) {
      if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw httpError(400, "A JSON object is required");
      }
      const unknownFields = Object.keys(input).filter((field) => !editableFields.has(field));
      if (unknownFields.length) throw httpError(400, `Unsupported field: ${unknownFields[0]}`);
      if (!Object.keys(input).length) throw httpError(400, "At least one context field is required");
      if ("ready" in input && typeof input.ready !== "boolean") {
        throw httpError(400, "ready must be a boolean");
      }

      const bug = await getSourceBug(bugId, user);
      assertCanEditContext(user, bug);
      const context = await ContextPackage.findOne({ bug: bug._id });
      if (!context) throw httpError(404, "Context package not found");

      if ("evidenceReferences" in input) {
        context.evidenceReferences = cleanStringArray(input.evidenceReferences, "evidenceReferences", {
          maxItems: 20,
          maxLength: 2048
        });
      }
      if ("investigationNotes" in input) {
        if (!Array.isArray(input.investigationNotes) || input.investigationNotes.length > 100) {
          throw httpError(400, "investigationNotes must contain no more than 100 notes");
        }
        const newNotes = input.investigationNotes.map((note, index) => {
          if (!note || typeof note !== "object" || Array.isArray(note) ||
              Object.keys(note).some((key) => key !== "body")) {
            throw httpError(400, `investigationNotes[${index}] may contain only body`);
          }
          return {
            body: cleanString(note.body, `investigationNotes[${index}].body`, 5000),
            author: user.id,
            authorName: user.name,
            createdAt: new Date()
          };
        });
        context.investigationNotes.push(...newNotes);
      }
      if ("completedTasks" in input) {
        context.completedTasks = cleanStringArray(input.completedTasks, "completedTasks", {
          maxItems: 50,
          maxLength: 500
        });
      }
      if ("pendingTasks" in input) {
        context.pendingTasks = cleanStringArray(input.pendingTasks, "pendingTasks", {
          maxItems: 50,
          maxLength: 500
        });
      }

      const completeness = getContextCompleteness(context);
      if ("ready" in input && input.ready) {
        if (!completeness.complete) {
          throw httpError(400, "Context package is incomplete", completeness);
        }
        context.ready = true;
        context.readyAt = new Date();
        context.readyBy = user.id;
      } else if ("ready" in input || (context.ready && !completeness.complete)) {
        context.ready = false;
        context.readyAt = null;
        context.readyBy = null;
      }

      await context.save();
      return context;
    },

    async validate(bugId, user) {
      const context = await getByBug(bugId, user);
      return { contextPackageId: context._id, ...getContextCompleteness(context) };
    }
  };
}
