import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { Incident as MongooseIncident } from "../src/models/incident.js";

const jwtSecret = "incident-test-secret-with-more-than-thirty-two-characters";
const people = new Map();
const bugs = new Map();
const contexts = new Map();
const incidents = [];
const activities = [];
const tasks = [];
const handovers = [];
const userIds = {
  admin: "100000000000000000000001",
  tester: "200000000000000000000002",
  developer: "300000000000000000000003",
  otherDeveloper: "400000000000000000000004",
  responder: "500000000000000000000005",
  otherResponder: "600000000000000000000006"
};
let incidentNumber = 1;
let activityNumber = 1;
let taskNumber = 1;
let handoverNumber = 1;
let counterSequence = 0;
let server;
let baseUrl;

function valueAt(document, path) {
  return path.split(".").reduce((values, part) =>
    values.flatMap((value) =>
      Array.isArray(value)
        ? value.map((entry) => entry?.[part])
        : [value?.[part]]
    ),
  [document]);
}

function sameValue(left, right) {
  if (left && typeof left === "object" && "_id" in left) left = left._id;
  if (right && typeof right === "object" && "_id" in right) right = right._id;
  return String(left) === String(right);
}

function matches(document, filter) {
  return Object.entries(filter).every(([key, expected]) => {
    if (key === "$or") return expected.some((clause) => matches(document, clause));
    if (key === "$and") return expected.every((clause) => matches(document, clause));
    const actualValues = valueAt(document, key).flat(Infinity);
    if (expected instanceof RegExp) {
      return actualValues.some((actual) => expected.test(String(actual ?? "")));
    }
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("$in" in expected) {
        return actualValues.some((actual) =>
          expected.$in.some((candidate) => sameValue(actual, candidate))
        );
      }
      return actualValues.some((actual) => matches(actual ?? {}, expected));
    }
    return actualValues.some((actual) => sameValue(actual, expected));
  });
}

class FakeQuery {
  constructor(items) {
    this.items = items;
  }

  select() {
    return this;
  }

  sort(order) {
    const [field, direction] = Object.entries(order)[0];
    this.items.sort((left, right) => {
      const a = valueAt(left, field)[0];
      const b = valueAt(right, field)[0];
      if (a === b) return 0;
      return direction * (a < b ? -1 : 1);
    });
    return this;
  }

  skip(count) {
    this.items = this.items.slice(count);
    return this;
  }

  limit(count) {
    this.items = this.items.slice(0, count);
    return this;
  }

  then(resolve, reject) {
    return Promise.resolve(this.items).then(resolve, reject);
  }
}

class FakeUser {
  static async findById(id) {
    return [...people.values()].find((person) => person.id === String(id)) ?? null;
  }

  static find(filter) {
    return new FakeQuery([...people.values()].filter((person) => matches(person, filter)));
  }
}

class FakeBug {
  static async findOne({ bugId }) {
    return bugs.get(bugId) ?? null;
  }

  static async findById(id) {
    return [...bugs.values()].find((bug) => String(bug._id) === String(id)) ?? null;
  }

  static find(filter) {
    return new FakeQuery([...bugs.values()].filter((bug) => matches(bug, filter)));
  }
}

class FakeContextPackage {
  static async findOne({ bug }) {
    return contexts.get(String(bug)) ?? null;
  }
}

class FakeIncident {
  constructor(values) {
    Object.assign(this, values);
    this._id = `incident-doc-${incidentNumber++}`;
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  static async findOne(filter) {
    return incidents.find((incident) => matches(incident, filter)) ?? null;
  }

  static async findById(id) {
    return incidents.find((incident) => String(incident._id) === String(id)) ?? null;
  }

  static find(filter) {
    return new FakeQuery(incidents.filter((incident) => matches(incident, filter)));
  }

  static async countDocuments(filter) {
    return incidents.filter((incident) => matches(incident, filter)).length;
  }

  async save() {
    if (this.sourceBug && incidents.some((incident) =>
      incident !== this && sameValue(incident.sourceBug, this.sourceBug)
    )) {
      const error = new Error("duplicate key for unique_incident_source_bug");
      error.code = 11000;
      error.keyPattern = { sourceBug: 1 };
      throw error;
    }
    this.updatedAt = new Date();
    if (!incidents.includes(this)) incidents.push(this);
    return this;
  }
}

class FakeCounter {
  static async findOneAndUpdate() {
    counterSequence += 1;
    return { sequence: counterSequence };
  }
}

class FakeActivity {
  static async create(values) {
    const activity = {
      ...values,
      _id: `activity-${activityNumber++}`,
      createdAt: new Date()
    };
    activities.push(activity);
    return activity;
  }

  static find(filter) {
    return new FakeQuery(activities.filter((activity) => matches(activity, filter)));
  }

  static async countDocuments(filter) {
    return activities.filter((activity) => matches(activity, filter)).length;
  }
}

class FakeTask {
  static async create(values) {
    const task = new FakeTask(values);
    await task.save();
    return task;
  }

  static find(filter) {
    return new FakeQuery(tasks.filter((task) => matches(task, filter)));
  }

  static async findOne(filter) {
    return tasks.find((task) => matches(task, filter)) ?? null;
  }

  constructor(values) {
    Object.assign(this, values);
    this._id = String(taskNumber++).padStart(24, "0");
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  async save() {
    this.updatedAt = new Date();
    if (!tasks.includes(this)) tasks.push(this);
    return this;
  }
}

class FakeHandover {
  static async create(values) {
    const handover = {
      ...values,
      _id: `handover-${handoverNumber++}`,
      createdAt: new Date()
    };
    handovers.push(handover);
    return handover;
  }

  static find(filter) {
    return new FakeQuery(handovers.filter((handover) => matches(handover, filter)));
  }
}

function incidentInput(overrides = {}) {
  return {
    title: "Checkout API unavailable",
    description: "Production checkout requests are failing.",
    severity: "SEV-2",
    impact: "Customers cannot complete purchases.",
    affectedServices: ["checkout-api", "payments"],
    ...overrides
  };
}

function addPeople() {
  for (const [key, id] of Object.entries(userIds)) {
    const role = key === "otherDeveloper"
      ? "developer"
      : key === "otherResponder"
        ? "responder"
        : key;
    people.set(key, {
      id,
      _id: id,
      name: key,
      email: `${key}@example.test`,
      role,
      tokenVersion: 0
    });
  }
}

function addSourceBug({ bugId = "BUG-ESC-1", assignee = userIds.developer } = {}) {
  const bug = {
    _id: "700000000000000000000007",
    bugId,
    title: "Payment callback times out",
    description: "Payment callbacks stop responding.",
    reproductionSteps: ["Submit a checkout", "Wait for callback"],
    expectedResult: "Payment completes.",
    actualResult: "The callback times out.",
    severity: "Critical",
    priority: "P1",
    status: "In Progress",
    reporter: userIds.tester,
    reporterName: "tester",
    assignee,
    assigneeName: "developer",
    createdAt: new Date("2026-12-01T08:00:00Z"),
    updatedAt: new Date("2026-12-02T08:00:00Z")
  };
  bugs.set(bugId, bug);
  contexts.set(String(bug._id), {
    _id: "800000000000000000000008",
    bug: bug._id,
    ready: true,
    readyAt: new Date("2026-12-02T09:00:00Z"),
    source: {
      bugId,
      title: bug.title,
      description: bug.description,
      reproductionSteps: bug.reproductionSteps,
      expectedResult: bug.expectedResult,
      actualResult: bug.actualResult,
      reporter: bug.reporter,
      reporterName: bug.reporterName,
      assignee: bug.assignee,
      assigneeName: bug.assigneeName,
      bugCreatedAt: bug.createdAt,
      bugUpdatedAt: bug.updatedAt
    },
    evidenceReferences: ["https://example.test/payment.log"],
    investigationNotes: [{
      body: "Timeout begins after callback dispatch.",
      author: userIds.developer,
      authorName: "developer",
      createdAt: new Date("2026-12-02T09:30:00Z")
    }],
    completedTasks: ["Reproduced callback timeout"],
    pendingTasks: ["Inspect callback worker"],
    relevantActivity: [{
      type: "assigned",
      message: "Assigned to developer",
      actor: userIds.tester,
      actorName: "tester",
      createdAt: new Date("2026-12-01T09:00:00Z")
    }]
  });
  return bug;
}

function authHeaders(role) {
  const person = people.get(role);
  const token = jwt.sign(
    { sub: person.id, role: person.role, ver: 0 },
    jwtSecret,
    { expiresIn: "1h" }
  );
  return { cookie: `opsrelay_token=${token}` };
}

async function request(path, {
  role = "tester",
  method = "GET",
  body,
  query = ""
} = {}) {
  return fetch(`${baseUrl}${path}${query}`, {
    method,
    headers: {
      ...(role ? authHeaders(role) : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

async function createIncident(role = "responder", overrides = {}) {
  const response = await request("", {
    role,
    method: "POST",
    body: incidentInput(overrides)
  });
  assert.equal(response.status, 201);
  return (await response.json()).incident;
}

before(async () => {
  addPeople();
  server = createApp({
    bugModel: FakeBug,
    contextPackageModel: FakeContextPackage,
    incidentModel: FakeIncident,
    incidentCounterModel: FakeCounter,
    incidentActivityModel: FakeActivity,
    incidentTaskModel: FakeTask,
    incidentHandoverModel: FakeHandover,
    userModel: FakeUser,
    jwtSecret
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/incidents`;
});

beforeEach(() => {
  bugs.clear();
  contexts.clear();
  incidents.length = 0;
  activities.length = 0;
  tasks.length = 0;
  handovers.length = 0;
  incidentNumber = 1;
  activityNumber = 1;
  taskNumber = 1;
  handoverNumber = 1;
  counterSequence = 0;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("Incident schema declares unique IDs and a unique sparse source Bug index", async () => {
  const indexes = MongooseIncident.schema.indexes();
  assert.ok(indexes.some(([keys, options]) =>
    keys.incidentId === 1 && options.unique
  ));
  assert.ok(indexes.some(([keys, options]) =>
    keys.sourceBug === 1 && options.unique && options.sparse
  ));

  const incident = new MongooseIncident({
    ...incidentInput(),
    incidentId: "INC-0001",
    reporter: userIds.tester,
    reporterName: "tester"
  });
  await incident.validate();
  assert.equal(incident.status, "Open");
});

test("incident creation validates fields and allocates sequential INC IDs", async () => {
  const first = await createIncident();
  const second = await createIncident();
  assert.equal(first.incidentId, "INC-0001");
  assert.equal(second.incidentId, "INC-0002");
  assert.equal(first.reporter, userIds.responder);
  assert.equal(first.owner, userIds.responder);
  assert.equal(first.responders[0].user, userIds.responder);
  assert.equal(first.status, "Open");

  const invalidSeverity = await request("", {
    method: "POST",
    body: incidentInput({ severity: "Critical" })
  });
  assert.equal(invalidSeverity.status, 400);
  const missingService = await request("", {
    method: "POST",
    body: incidentInput({ affectedServices: [] })
  });
  assert.equal(missingService.status, 400);
  const forgedReporter = await request("", {
    method: "POST",
    body: incidentInput({ reporter: userIds.admin })
  });
  assert.equal(forgedReporter.status, 400);
});

test("concurrent direct incident creation receives unique sequential IDs", async () => {
  const responses = await Promise.all(Array.from({ length: 10 }, () =>
    request("", { role: "responder", method: "POST", body: incidentInput() })
  ));
  assert.ok(responses.every((response) => response.status === 201));
  const ids = await Promise.all(responses.map(async (response) =>
    (await response.json()).incident.incidentId
  ));
  assert.equal(new Set(ids).size, 10);
  assert.deepEqual(
    [...ids].sort(),
    Array.from({ length: 10 }, (_, index) => `INC-${String(index + 1).padStart(4, "0")}`)
  );
});

test("incident reads and list results follow role and relationship visibility", async () => {
  const visibleToDeveloperBug = addSourceBug();
  const incident = await createIncident("tester");
  incidents[0].sourceBug = visibleToDeveloperBug._id;
  incidents[0].sourceBugId = visibleToDeveloperBug.bugId;

  const testerRead = await request(`/${incident.incidentId}`, { role: "tester" });
  assert.equal(testerRead.status, 200);
  const assignedDeveloperRead = await request(`/${incident.incidentId}`, { role: "developer" });
  assert.equal(assignedDeveloperRead.status, 200);
  const unrelatedDeveloperRead = await request(`/${incident.incidentId}`, { role: "otherDeveloper" });
  assert.equal(unrelatedDeveloperRead.status, 404);
  const unrelatedResponderRead = await request(`/${incident.incidentId}`, { role: "otherResponder" });
  assert.equal(unrelatedResponderRead.status, 404);

  const responderList = await request("", { role: "otherResponder" });
  assert.equal((await responderList.json()).pagination.total, 0);
  const testerList = await request("", { role: "tester" });
  assert.equal((await testerList.json()).pagination.total, 1);
});

test("status transitions reject skips and reopening requires an owner and reason", async () => {
  const incident = await createIncident();
  const skip = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Resolved" }
  });
  assert.equal(skip.status, 400);
  assert.match((await skip.json()).error.message, /Cannot transition incident/);

  for (const status of ["Investigating", "Mitigated", "Resolved", "Closed"]) {
    const response = await request(`/${incident.incidentId}/status`, {
      role: "responder",
      method: "PATCH",
      body: { status }
    });
    assert.equal(response.status, 200);
  }
  const missingReason = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: " " }
  });
  assert.equal(missingReason.status, 400);
  const reopened = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "The customer error rate increased again." }
  });
  assert.equal(reopened.status, 200);
  assert.equal((await reopened.json()).incident.status, "Investigating");
  assert.equal(activities.at(-1).type, "reopened");
  assert.equal(activities.at(-1).details.from, "Closed");

  const unauthorizedReopen = await request(`/${incident.incidentId}/reopen`, {
    role: "otherResponder",
    method: "POST",
    body: { reason: "Unauthorized attempt." }
  });
  assert.equal(unauthorizedReopen.status, 404);
});

test("escalation requires a complete ready Context Package and preserves its snapshot", async () => {
  const bug = addSourceBug();
  const context = contexts.get(String(bug._id));
  context.ready = false;
  const notReady = await request(`/from-bug/${bug.bugId}`, {
    role: "tester",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(notReady.status, 400);
  assert.match((await notReady.json()).error.message, /marked ready/);
  assert.equal(incidents.length, 0);

  context.ready = true;
  context.pendingTasks = [];
  const incomplete = await request(`/from-bug/${bug.bugId}`, {
    role: "tester",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(incomplete.status, 400);
  assert.deepEqual((await incomplete.json()).error.missingFields, ["pendingTasks"]);
  assert.equal(incidents.length, 0);

  context.pendingTasks = ["Inspect callback worker"];
  const response = await request(`/from-bug/${bug.bugId}`, {
    role: "tester",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(response.status, 201);
  const { incident } = await response.json();
  assert.equal(incident.sourceBugId, bug.bugId);
  assert.equal(incident.sourceBug, bug._id);
  assert.equal(incident.contextPackage, context._id);
  assert.deepEqual(incident.contextSnapshot.evidenceReferences, context.evidenceReferences);
  assert.equal(incident.contextSnapshot.investigationNotes[0].body, context.investigationNotes[0].body);
  assert.equal(incident.contextSnapshot.source.severity, bug.severity);
  assert.equal(activities[0].type, "escalated");

  const linkedLookup = await request(`/from-bug/${bug.bugId}`, { role: "tester" });
  assert.equal(linkedLookup.status, 200);
  assert.equal((await linkedLookup.json()).incident.incidentId, incident.incidentId);
  const assignedDeveloperLookup = await request(`/from-bug/${bug.bugId}`, { role: "developer" });
  assert.equal(assignedDeveloperLookup.status, 200);
  const unrelatedDeveloperLookup = await request(`/from-bug/${bug.bugId}`, { role: "otherDeveloper" });
  assert.equal(unrelatedDeveloperLookup.status, 404);

  bug.title = "Later edit to the source Bug";
  context.evidenceReferences.push("https://example.test/later.log");
  assert.equal(incident.contextSnapshot.source.title, "Payment callback times out");
  assert.deepEqual(incident.contextSnapshot.evidenceReferences, ["https://example.test/payment.log"]);
});

test("concurrent escalation requests create exactly one incident and return 409 conflicts", async () => {
  const bug = addSourceBug();
  const requests = Array.from({ length: 8 }, () =>
    request(`/from-bug/${bug.bugId}`, {
      role: "tester",
      method: "POST",
      body: incidentInput()
    })
  );
  const responses = await Promise.all(requests);
  assert.equal(responses.filter((response) => response.status === 201).length, 1);
  assert.equal(responses.filter((response) => response.status === 409).length, 7);
  assert.equal(incidents.length, 1);
  assert.equal(activities.filter((activity) => activity.type === "escalated").length, 1);
});

test("only eligible source-bug users may escalate", async () => {
  const bug = addSourceBug();
  const unassignedDeveloper = await request(`/from-bug/${bug.bugId}`, {
    role: "otherDeveloper",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(unassignedDeveloper.status, 404);
  const responder = await request(`/from-bug/${bug.bugId}`, {
    role: "responder",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(responder.status, 404);
  assert.equal(incidents.length, 0);
});

test("investigation updates require an assigned responder and appear in the timeline", async () => {
  const incident = await createIncident();
  const denied = await request(`/${incident.incidentId}/updates`, {
    role: "tester",
    method: "POST",
    body: { body: "Tester cannot modify the response." }
  });
  assert.equal(denied.status, 403);

  const response = await request(`/${incident.incidentId}/updates`, {
    role: "responder",
    method: "POST",
    body: { body: "The rollback has reduced the checkout error rate." }
  });
  assert.equal(response.status, 201);
  const timeline = await request(`/${incident.incidentId}/timeline`, { role: "responder" });
  assert.ok((await timeline.json()).items.some((entry) =>
    entry.type === "investigation_updated" &&
    entry.message.includes("rollback")
  ));
});

test("responders can manage assigned tasks and handovers while preserving history", async () => {
  const incident = await createIncident();
  const assigned = await request(`/${incident.incidentId}/responders`, {
    role: "admin",
    method: "POST",
    body: { responderId: userIds.otherResponder }
  });
  assert.equal(assigned.status, 200);

  const taskResponse = await request(`/${incident.incidentId}/tasks`, {
    role: "responder",
    method: "POST",
    body: {
      title: "Inspect payment worker",
      description: "Review worker logs.",
      assigneeId: userIds.otherResponder
    }
  });
  assert.equal(taskResponse.status, 201);
  const task = (await taskResponse.json()).task;
  const completed = await request(`/${incident.incidentId}/tasks/${task._id}`, {
    role: "responder",
    method: "PATCH",
    body: { status: "completed" }
  });
  assert.equal(completed.status, 200);
  assert.ok((await completed.json()).task.completedAt);

  const handover = await request(`/${incident.incidentId}/handovers`, {
    role: "responder",
    method: "POST",
    body: {
      incomingResponderId: userIds.otherResponder,
      summary: "Passing primary ownership to the incoming responder.",
      currentState: "Mitigation is in progress.",
      risks: ["Payment retries may continue"],
      nextSteps: ["Monitor callback errors"]
    }
  });
  assert.equal(handover.status, 201);
  const handoverBody = (await handover.json()).handover;
  assert.equal(handoverBody.outgoingResponder, userIds.responder);
  assert.equal(handoverBody.incomingResponder, userIds.otherResponder);
  assert.equal(incidents[0].owner, userIds.otherResponder);
  assert.ok(activities.some((activity) => activity.type === "handover"));

  const timeline = await request(`/${incident.incidentId}/timeline`, { role: "otherResponder" });
  assert.equal(timeline.status, 200);
  assert.ok((await timeline.json()).items.some((entry) => entry.type === "task_updated"));
});

test("responder assignment and operation endpoints enforce role permissions", async () => {
  const incident = await createIncident();
  const deniedAssignment = await request(`/${incident.incidentId}/responders`, {
    role: "tester",
    method: "POST",
    body: { responderId: userIds.otherResponder }
  });
  assert.equal(deniedAssignment.status, 403);

  const invalidRole = await request(`/${incident.incidentId}/responders`, {
    role: "admin",
    method: "POST",
    body: { responderId: userIds.developer }
  });
  assert.equal(invalidRole.status, 400);

  const deniedTask = await request(`/${incident.incidentId}/tasks`, {
    role: "otherResponder",
    method: "POST",
    body: { title: "Unauthorized task" }
  });
  assert.equal(deniedTask.status, 404);
});
