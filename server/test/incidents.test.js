import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createApp } from "../src/app.js";
import { Incident as MongooseIncident } from "../src/models/incident.js";
import { IncidentActivity as MongooseIncidentActivity } from "../src/models/incident-activity.js";
import { IncidentResolution as MongooseIncidentResolution } from "../src/models/incident-resolution.js";
import { IncidentVerification as MongooseIncidentVerification } from "../src/models/incident-verification.js";

const jwtSecret = "incident-test-secret-with-more-than-thirty-two-characters";
const people = new Map();
const bugs = new Map();
const contexts = new Map();
const incidents = [];
const activities = [];
const tasks = [];
const handovers = [];
const resolutions = [];
const verifications = [];
let failNextActivityWrite = false;
let failNextIncidentSave = false;
let failNextResolutionWrite = false;
let failNextVerificationWrite = false;
let transactionQueue = Promise.resolve();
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
let resolutionNumber = 1;
let verificationNumber = 1;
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
    this.activeResolution ??= null;
    this.activeVerification ??= null;
    this.investigationUpdateRequired ??= false;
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
    if (failNextIncidentSave) {
      failNextIncidentSave = false;
      throw new Error("Injected incident persistence failure");
    }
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
    const records = Array.isArray(values) ? values : [values];
    if (failNextActivityWrite) {
      failNextActivityWrite = false;
      throw new Error("Injected activity persistence failure");
    }
    const created = records.map((record) => {
      if (activities.some((activity) => activity.eventId === record.eventId)) {
        const error = new Error("duplicate key for eventId_1");
        error.code = 11000;
        error.keyPattern = { eventId: 1 };
        throw error;
      }
      return {
        ...record,
        _id: `activity-${activityNumber++}`,
        createdAt: new Date()
      };
    });
    activities.push(...created);
    return Array.isArray(values) ? created : created[0];
  }

  static async findOne(filter) {
    return activities.find((activity) => matches(activity, filter)) ?? null;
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
    const records = Array.isArray(values) ? values : [values];
    const created = [];
    for (const record of records) {
      const task = new FakeTask(record);
      await task.save();
      created.push(task);
    }
    return Array.isArray(values) ? created : created[0];
  }

  static find(filter) {
    return new FakeQuery(tasks.filter((task) => matches(task, filter)));
  }

  static async findOne(filter) {
    return tasks.find((task) => matches(task, filter)) ?? null;
  }

  static async findById(id) {
    return tasks.find((task) => String(task._id) === String(id)) ?? null;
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
    const records = Array.isArray(values) ? values : [values];
    const created = records.map((record) => ({
      ...record,
      _id: `handover-${handoverNumber++}`,
      createdAt: new Date()
    }));
    handovers.push(...created);
    return Array.isArray(values) ? created : created[0];
  }

  static async findById(id) {
    return handovers.find((handover) => String(handover._id) === String(id)) ?? null;
  }

  static find(filter) {
    return new FakeQuery(handovers.filter((handover) => matches(handover, filter)));
  }
}

class FakeResolution {
  static async create(values) {
    const records = Array.isArray(values) ? values : [values];
    if (failNextResolutionWrite) {
      failNextResolutionWrite = false;
      throw new Error("Injected resolution persistence failure");
    }
    const created = records.map((record) => ({
      ...record,
      _id: String(resolutionNumber++).padStart(24, "0"),
      createdAt: new Date()
    }));
    resolutions.push(...created);
    return Array.isArray(values) ? created : created[0];
  }

  static async findById(id) {
    return resolutions.find((resolution) => String(resolution._id) === String(id)) ?? null;
  }

  static async findOne(filter) {
    return resolutions.find((resolution) => matches(resolution, filter)) ?? null;
  }

  static find(filter) {
    return new FakeQuery(resolutions.filter((resolution) => matches(resolution, filter)));
  }
}

class FakeVerification {
  static async create(values) {
    const records = Array.isArray(values) ? values : [values];
    if (failNextVerificationWrite) {
      failNextVerificationWrite = false;
      throw new Error("Injected verification persistence failure");
    }
    if (records.some((record) =>
      verifications.some((verification) => sameValue(verification.resolution, record.resolution))
    )) {
      const error = new Error("duplicate key for resolution_1");
      error.code = 11000;
      error.keyPattern = { resolution: 1 };
      throw error;
    }
    const created = records.map((record) => ({
      ...record,
      _id: String(verificationNumber++).padStart(24, "0"),
      createdAt: new Date()
    }));
    verifications.push(...created);
    return Array.isArray(values) ? created : created[0];
  }

  static async findById(id) {
    return verifications.find((verification) => String(verification._id) === String(id)) ?? null;
  }

  static async findOne(filter) {
    return verifications.find((verification) => matches(verification, filter)) ?? null;
  }

  static find(filter) {
    return new FakeQuery(verifications.filter((verification) => matches(verification, filter)));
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

function resolutionInput(overrides = {}) {
  return {
    summary: "The payment callback worker recovered.",
    rootCause: "A stale connection pool exhausted callback workers.",
    correctiveActions: ["Rotated the pool and added saturation alerts."],
    evidenceReferences: ["https://example.test/verification.log"],
    ...overrides
  };
}

function verificationInput(overrides = {}) {
  return {
    result: "Pass",
    comments: "Checkout and callback flows pass the regression checks.",
    evidenceReferences: ["https://example.test/qa-run"],
    ...overrides
  };
}

async function advanceToMitigated(incidentId, role = "responder") {
  for (const status of ["Investigating", "Mitigated"]) {
    const response = await request(`/${incidentId}/status`, {
      role,
      method: "PATCH",
      body: { status }
    });
    assert.equal(response.status, 200);
  }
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
  query = "",
  idempotencyKey
} = {}) {
  return fetch(`${baseUrl}${path}${query}`, {
    method,
    headers: {
      ...(role ? authHeaders(role) : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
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

function snapshotDocuments(documents) {
  return documents.map((document) => ({
    document,
    values: structuredClone(document)
  }));
}

function restoreDocuments(target, snapshot) {
  for (const { document, values } of snapshot) {
    for (const key of Object.keys(document)) delete document[key];
    Object.assign(document, values);
  }
  target.splice(0, target.length, ...snapshot.map(({ document }) => document));
}

async function fakeTransactionRunner(operation) {
  let release;
  const previous = transactionQueue;
  transactionQueue = new Promise((resolve) => {
    release = resolve;
  });
  await previous;

  const snapshot = {
    incidents: snapshotDocuments(incidents),
    activities: snapshotDocuments(activities),
    tasks: snapshotDocuments(tasks),
    handovers: snapshotDocuments(handovers),
    resolutions: snapshotDocuments(resolutions),
    verifications: snapshotDocuments(verifications),
    counterSequence,
    incidentNumber,
    activityNumber,
    taskNumber,
    handoverNumber,
    resolutionNumber,
    verificationNumber
  };
  try {
    return await operation(null);
  } catch (error) {
    restoreDocuments(incidents, snapshot.incidents);
    restoreDocuments(activities, snapshot.activities);
    restoreDocuments(tasks, snapshot.tasks);
    restoreDocuments(handovers, snapshot.handovers);
    restoreDocuments(resolutions, snapshot.resolutions);
    restoreDocuments(verifications, snapshot.verifications);
    counterSequence = snapshot.counterSequence;
    incidentNumber = snapshot.incidentNumber;
    activityNumber = snapshot.activityNumber;
    taskNumber = snapshot.taskNumber;
    handoverNumber = snapshot.handoverNumber;
    resolutionNumber = snapshot.resolutionNumber;
    verificationNumber = snapshot.verificationNumber;
    throw error;
  } finally {
    release();
  }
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
    incidentResolutionModel: FakeResolution,
    incidentVerificationModel: FakeVerification,
    userModel: FakeUser,
    transactionRunner: fakeTransactionRunner,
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
  resolutions.length = 0;
  verifications.length = 0;
  incidentNumber = 1;
  activityNumber = 1;
  taskNumber = 1;
  handoverNumber = 1;
  resolutionNumber = 1;
  verificationNumber = 1;
  counterSequence = 0;
  failNextActivityWrite = false;
  failNextIncidentSave = false;
  failNextResolutionWrite = false;
  failNextVerificationWrite = false;
  transactionQueue = Promise.resolve();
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
  assert.ok(MongooseIncidentActivity.schema.indexes().some(([keys, options]) =>
    keys.eventId === 1 && options.unique && options.sparse
  ));
  assert.ok(MongooseIncidentVerification.schema.indexes().some(([keys, options]) =>
    keys.resolution === 1 && options.unique
  ));

  const incident = new MongooseIncident({
    ...incidentInput(),
    incidentId: "INC-0001",
    reporter: userIds.tester,
    reporterName: "tester"
  });
  await incident.validate();
  assert.equal(incident.status, "Open");
  assert.equal(incident.activeResolution, null);
  assert.equal(incident.activeVerification, null);

  const resolution = new MongooseIncidentResolution({
    incident: userIds.admin,
    resolver: userIds.responder,
    resolverName: "responder",
    ...resolutionInput()
  });
  await resolution.validate();
  assert.equal(MongooseIncidentResolution.schema.path("summary").options.immutable, true);

  const verification = new MongooseIncidentVerification({
    incident: userIds.admin,
    resolution: userIds.developer,
    verifier: userIds.tester,
    verifierName: "tester",
    ...verificationInput()
  });
  await verification.validate();
  assert.equal(MongooseIncidentVerification.schema.path("result").options.immutable, true);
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

test("idempotency keys replay the original incident without duplicating timeline events", async () => {
  const options = {
    role: "responder",
    method: "POST",
    body: incidentInput(),
    idempotencyKey: "incident-create-retry-1"
  };
  const first = await request("", options);
  const firstIncident = (await first.json()).incident;
  const replay = await request("", options);
  const replayIncident = (await replay.json()).incident;

  assert.equal(first.status, 201);
  assert.equal(replay.status, 201);
  assert.equal(replayIncident.incidentId, firstIncident.incidentId);
  assert.equal(incidents.length, 1);
  assert.equal(activities.length, 1);

  const reusedKey = await request("", {
    ...options,
    body: incidentInput({ title: "Different incident" })
  });
  assert.equal(reusedKey.status, 409);
  assert.equal(incidents.length, 1);
  assert.equal(activities.length, 1);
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

test("status transitions require resolution and QA before closure; reopening clears active references", async () => {
  const incident = await createIncident();
  const skip = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Resolved" }
  });
  assert.equal(skip.status, 400);
  assert.match((await skip.json()).error.message, /Cannot transition incident/);

  await advanceToMitigated(incident.incidentId);
  const genericResolution = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Resolved" }
  });
  assert.equal(genericResolution.status, 400);

  const resolutionResponse = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  assert.equal(resolutionResponse.status, 201);
  const resolution = (await resolutionResponse.json()).resolution;
  assert.equal(incidents[0].status, "Resolved");

  const prematureClose = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(prematureClose.status, 400);

  const verification = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(verification.status, 201);

  const closed = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(closed.status, 200);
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
  assert.equal(incidents[0].activeResolution, null);
  assert.equal(incidents[0].activeVerification, null);
  assert.equal(resolutions.length, 1);
  assert.equal(verifications.length, 1);
  assert.equal(activities.at(-1).type, "reopened");
  assert.equal(activities.at(-1).details.from, "Closed");
  const lifecycleTimeline = await request(`/${incident.incidentId}/timeline`, { role: "responder" });
  const lifecycleTypes = (await lifecycleTimeline.json()).items.map((entry) => entry.type);
  assert.ok(lifecycleTypes.includes("resolution_submitted"));
  assert.ok(lifecycleTypes.includes("verification_passed"));
  assert.ok(lifecycleTypes.includes("reopened"));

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

test("assigned developers may escalate when the bug assignee is a Mongoose ObjectId", async () => {
  const bug = addSourceBug();
  bug.assignee = new mongoose.Types.ObjectId(userIds.developer);

  const response = await request(`/from-bug/${bug.bugId}`, {
    role: "developer",
    method: "POST",
    body: incidentInput()
  });

  assert.equal(response.status, 201);
  const { incident } = await response.json();
  assert.equal(incident.sourceBugId, bug.bugId);
  assert.equal(incidents.length, 1);
});

test("assigned developers can read incidents with ObjectId references; unrelated developers cannot", async () => {
  const bug = addSourceBug({
    assignee: new mongoose.Types.ObjectId(userIds.developer)
  });
  const escalation = await request(`/from-bug/${bug.bugId}`, {
    role: "developer",
    method: "POST",
    body: incidentInput()
  });
  assert.equal(escalation.status, 201);
  const { incident } = await escalation.json();

  incidents[0].reporter = new mongoose.Types.ObjectId(userIds.developer);
  incidents[0].sourceBug = new mongoose.Types.ObjectId(bug._id);

  const assignedDeveloper = await request(`/${incident.incidentId}`, {
    role: "developer"
  });
  assert.equal(assignedDeveloper.status, 200);
  assert.equal((await assignedDeveloper.json()).incident.incidentId, incident.incidentId);

  const unrelatedDeveloper = await request(`/${incident.incidentId}`, {
    role: "otherDeveloper"
  });
  assert.equal(unrelatedDeveloper.status, 404);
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

test("resolution submissions require a mitigated incident and are preserved in history", async () => {
  const incident = await createIncident();
  const unauthenticated = await request(`/${incident.incidentId}/resolutions`, {
    role: null,
    method: "POST",
    body: resolutionInput()
  });
  assert.equal(unauthenticated.status, 401);

  const genericMitigation = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Mitigated" }
  });
  assert.equal(genericMitigation.status, 400);
  const genericClose = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(genericClose.status, 400);

  const early = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  assert.equal(early.status, 400);

  await advanceToMitigated(incident.incidentId);
  const unauthorized = await request(`/${incident.incidentId}/resolutions`, {
    role: "tester",
    method: "POST",
    body: resolutionInput()
  });
  assert.equal(unauthorized.status, 403);

  const unsupportedField = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ resolver: userIds.admin })
  });
  assert.equal(unsupportedField.status, 400);
  const missingAction = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ correctiveActions: [] })
  });
  assert.equal(missingAction.status, 400);

  const submitted = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  assert.equal(submitted.status, 201);
  const { resolution } = await submitted.json();
  assert.equal(resolution.resolver, userIds.responder);
  assert.equal(resolution.summary, resolutionInput().summary);
  assert.equal(incidents[0].status, "Resolved");
  assert.equal(incidents[0].activeResolution, resolution._id);
  assert.equal(activities.at(-1).type, "resolution_submitted");
  const genericSkip = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Investigating" }
  });
  assert.equal(genericSkip.status, 400);

  const secondResolution = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ summary: "A second attempt" })
  });
  assert.equal(secondResolution.status, 400);
  const history = await request(`/${incident.incidentId}/resolutions`, { role: "tester" });
  assert.equal(history.status, 200);
  const historyBody = await history.json();
  assert.equal(historyBody.resolutions.length, 1);
  assert.equal(historyBody.verifications.length, 0);
});

test("verification is limited to testers and admins and never permits self-verification", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const submitted = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  const { resolution } = await submitted.json();

  const invalidResult = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput({ result: "PASS" })
    }
  );
  assert.equal(invalidResult.status, 400);
  const missingComments = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput({ comments: " " })
    }
  );
  assert.equal(missingComments.status, 400);

  const assignedOtherResponder = await request(`/${incident.incidentId}/responders`, {
    role: "admin",
    method: "POST",
    body: { responderId: userIds.otherResponder }
  });
  assert.equal(assignedOtherResponder.status, 200);
  const assignedResponderVerification = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "otherResponder",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(assignedResponderVerification.status, 403);

  const responderVerification = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "responder",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(responderVerification.status, 403);

  const passed = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(passed.status, 201);
  assert.equal((await passed.json()).verification.verifier, userIds.tester);

  const adminIncident = await createIncident("admin");
  await advanceToMitigated(adminIncident.incidentId, "admin");
  const adminResolutionResponse = await request(`/${adminIncident.incidentId}/resolutions`, {
    role: "admin",
    method: "POST",
    body: resolutionInput()
  });
  const { resolution: adminResolution } = await adminResolutionResponse.json();
  const adminSelfVerification = await request(
    `/${adminIncident.incidentId}/resolutions/${adminResolution._id}/verifications`,
    {
      role: "admin",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(adminSelfVerification.status, 403);

  const independentAdminVerification = await request(
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`,
    {
      role: "admin",
      method: "POST",
      body: verificationInput({ result: "Fail", comments: "Admin cannot duplicate this verification." })
    }
  );
  assert.equal(independentAdminVerification.status, 409);
});

test("failed QA requires a new investigation and mitigation before another resolution", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const firstResolutionResponse = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  const { resolution: firstResolution } = await firstResolutionResponse.json();

  const failed = await request(
    `/${incident.incidentId}/resolutions/${firstResolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput({ result: "Fail", comments: "The callback still times out under load." }),
      idempotencyKey: "phase6-fail-verification"
    }
  );
  assert.equal(failed.status, 201);
  const failedVerification = (await failed.json()).verification;
  const failureActivityCount = activities.length;
  const failureReplay = await request(
    `/${incident.incidentId}/resolutions/${firstResolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput({ result: "Fail", comments: "The callback still times out under load." }),
      idempotencyKey: "phase6-fail-verification"
    }
  );
  assert.equal(failureReplay.status, 201);
  assert.equal((await failureReplay.json()).verification._id, failedVerification._id);
  assert.equal(activities.length, failureActivityCount);
  assert.equal(verifications.length, 1);
  assert.equal(incidents[0].status, "Investigating");
  assert.equal(incidents[0].activeResolution, null);
  assert.equal(incidents[0].activeVerification, null);
  assert.equal(activities.at(-1).type, "verification_failed");
  assert.equal(activities.at(-1).details.from, "Resolved");
  assert.equal(activities.at(-1).details.to, "Investigating");
  const failureTimeline = await request(`/${incident.incidentId}/timeline`, { role: "tester" });
  assert.ok((await failureTimeline.json()).items.some((entry) =>
    entry.type === "verification_failed"
  ));

  const prematureResolution = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ summary: "Retry without investigating" })
  });
  assert.equal(prematureResolution.status, 400);
  const bypassMitigation = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Resolved" }
  });
  assert.equal(bypassMitigation.status, 400);

  failNextActivityWrite = true;
  const failedInvestigationUpdate = await request(`/${incident.incidentId}/updates`, {
    role: "responder",
    method: "POST",
    body: { body: "Reproduced the timeout after the first mitigation." }
  });
  assert.equal(failedInvestigationUpdate.status, 500);
  assert.equal(incidents[0].investigationUpdateRequired, true);
  assert.equal(activities.filter((entry) => entry.type === "investigation_updated").length, 0);

  const investigationUpdate = await request(`/${incident.incidentId}/updates`, {
    role: "responder",
    method: "POST",
    body: { body: "Reproduced the timeout after the first mitigation." }
  });
  assert.equal(investigationUpdate.status, 201);
  assert.equal(incidents[0].investigationUpdateRequired, false);

  const prematureAfterUpdate = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ summary: "Retry before remitigating" })
  });
  assert.equal(prematureAfterUpdate.status, 400);

  const mitigation = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Mitigated" }
  });
  assert.equal(mitigation.status, 200);
  const secondResolutionResponse = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ summary: "Corrected the callback worker pool." })
  });
  assert.equal(secondResolutionResponse.status, 201);
  const { resolution: secondResolution } = await secondResolutionResponse.json();
  assert.notEqual(secondResolution._id, firstResolution._id);

  const secondPass = await request(
    `/${incident.incidentId}/resolutions/${secondResolution._id}/verifications`,
    {
      role: "tester",
      method: "POST",
      body: verificationInput()
    }
  );
  assert.equal(secondPass.status, 201);
  const history = await request(`/${incident.incidentId}/resolutions`, { role: "tester" });
  const historyBody = await history.json();
  assert.equal(historyBody.resolutions.length, 2);
  assert.equal(historyBody.verifications.length, 2);
  assert.deepEqual(
    historyBody.verifications.map((entry) => entry.result).sort(),
    ["Fail", "Pass"]
  );
});

test("reopening preserves history and requires a fresh resolution and verification to close", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const firstResolutionResponse = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  const { resolution: firstResolution } = await firstResolutionResponse.json();
  await request(
    `/${incident.incidentId}/resolutions/${firstResolution._id}/verifications`,
    { role: "tester", method: "POST", body: verificationInput() }
  );
  await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });

  const activeResolutionId = incidents[0].activeResolution;
  const activeVerificationId = incidents[0].activeVerification;
  failNextActivityWrite = true;
  const failedReopen = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "A related customer report shows a regression." },
    idempotencyKey: "phase6-reopen-failure"
  });
  assert.equal(failedReopen.status, 500);
  assert.equal(incidents[0].status, "Closed");
  assert.equal(incidents[0].activeResolution, activeResolutionId);
  assert.equal(incidents[0].activeVerification, activeVerificationId);
  assert.equal(resolutions.length, 1);
  assert.equal(verifications.length, 1);

  const reopened = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "A related customer report shows a regression." },
    idempotencyKey: "phase6-reopen"
  });
  assert.equal(reopened.status, 200);
  const reopenActivityCount = activities.length;
  const reopenReplay = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "A related customer report shows a regression." },
    idempotencyKey: "phase6-reopen"
  });
  assert.equal(reopenReplay.status, 200);
  assert.equal(activities.length, reopenActivityCount);
  assert.equal(incidents[0].activeResolution, null);
  assert.equal(incidents[0].activeVerification, null);
  assert.equal(resolutions.length, 1);
  assert.equal(verifications.length, 1);

  const staleClose = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(staleClose.status, 400);
  const remitigated = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Mitigated" }
  });
  assert.equal(remitigated.status, 200);
  const secondResolutionResponse = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput({ summary: "Fresh resolution after reopening." })
  });
  const { resolution: secondResolution } = await secondResolutionResponse.json();
  const secondPass = await request(
    `/${incident.incidentId}/resolutions/${secondResolution._id}/verifications`,
    { role: "admin", method: "POST", body: verificationInput() }
  );
  assert.equal(secondPass.status, 201);
  const closed = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(closed.status, 200);
  assert.equal(resolutions.length, 2);
  assert.equal(verifications.length, 2);
  assert.ok(activities.some((activity) => activity.type === "reopened"));
});

test("reopening from Mitigated or Resolved clears active references without deleting records", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const reopenedMitigated = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "Investigation uncovered another contributing factor." }
  });
  assert.equal(reopenedMitigated.status, 200);
  assert.equal(incidents[0].status, "Investigating");
  assert.equal(incidents[0].activeResolution, null);
  assert.equal(incidents[0].activeVerification, null);

  const remitigated = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Mitigated" }
  });
  assert.equal(remitigated.status, 200);
  const submitted = await request(`/${incident.incidentId}/resolutions`, {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  });
  const { resolution } = await submitted.json();
  const reopenedResolved = await request(`/${incident.incidentId}/reopen`, {
    role: "responder",
    method: "POST",
    body: { reason: "A new issue was found during final review." }
  });
  assert.equal(reopenedResolved.status, 200);
  assert.equal(incidents[0].status, "Investigating");
  assert.equal(incidents[0].activeResolution, null);
  assert.equal(incidents[0].activeVerification, null);
  assert.equal(resolutions.length, 1);
  assert.equal(resolutions[0]._id, resolution._id);
  assert.equal(verifications.length, 0);
  assert.equal(activities.filter((activity) => activity.type === "reopened").length, 2);
});

test("resolution and verification idempotency replays records and rejects conflicting payloads", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const resolutionOptions = {
    role: "responder",
    method: "POST",
    body: resolutionInput(),
    idempotencyKey: "phase6-resolution-1"
  };
  const [firstResolutionResponse, replayResolutionResponse] = await Promise.all([
    request(`/${incident.incidentId}/resolutions`, resolutionOptions),
    request(`/${incident.incidentId}/resolutions`, resolutionOptions)
  ]);
  const { resolution: firstResolution } = await firstResolutionResponse.json();
  assert.equal(replayResolutionResponse.status, 201);
  assert.equal((await replayResolutionResponse.json()).resolution._id, firstResolution._id);
  assert.equal(resolutions.length, 1);

  const conflictingResolution = await request(`/${incident.incidentId}/resolutions`, {
    ...resolutionOptions,
    body: resolutionInput({ summary: "Different payload." })
  });
  assert.equal(conflictingResolution.status, 409);
  assert.equal(resolutions.length, 1);

  const verificationPath =
    `/${incident.incidentId}/resolutions/${firstResolution._id}/verifications`;
  const verificationOptions = {
    role: "tester",
    method: "POST",
    body: verificationInput(),
    idempotencyKey: "phase6-verification-1"
  };
  const [firstVerificationResponse, replayVerificationResponse] = await Promise.all([
    request(verificationPath, verificationOptions),
    request(verificationPath, verificationOptions)
  ]);
  const { verification: firstVerification } = await firstVerificationResponse.json();
  assert.equal(replayVerificationResponse.status, 201);
  assert.equal((await replayVerificationResponse.json()).verification._id, firstVerification._id);
  assert.equal(verifications.length, 1);
  const conflictingVerification = await request(verificationPath, {
    ...verificationOptions,
    body: verificationInput({ result: "Fail" })
  });
  assert.equal(conflictingVerification.status, 409);
  assert.equal(verifications.length, 1);
});

test("resolution and verification transactions roll back records, incident state and activity on failures", async () => {
  const incident = await createIncident();
  await advanceToMitigated(incident.incidentId);
  const resolutionPath = `/${incident.incidentId}/resolutions`;
  const resolutionOptions = {
    role: "responder",
    method: "POST",
    body: resolutionInput()
  };

  failNextResolutionWrite = true;
  const failedResolutionWrite = await request(resolutionPath, resolutionOptions);
  assert.equal(failedResolutionWrite.status, 500);
  assert.equal(incidents[0].status, "Mitigated");
  assert.equal(resolutions.length, 0);

  failNextIncidentSave = true;
  const failedResolutionIncidentSave = await request(resolutionPath, resolutionOptions);
  assert.equal(failedResolutionIncidentSave.status, 500);
  assert.equal(incidents[0].status, "Mitigated");
  assert.equal(resolutions.length, 0);

  failNextActivityWrite = true;
  const failedResolutionActivity = await request(resolutionPath, resolutionOptions);
  assert.equal(failedResolutionActivity.status, 500);
  assert.equal(incidents[0].status, "Mitigated");
  assert.equal(resolutions.length, 0);

  const resolutionResponse = await request(resolutionPath, resolutionOptions);
  const { resolution } = await resolutionResponse.json();
  assert.equal(resolutionResponse.status, 201);
  const verificationPath =
    `/${incident.incidentId}/resolutions/${resolution._id}/verifications`;
  const verificationOptions = {
    role: "tester",
    method: "POST",
    body: verificationInput({ result: "Fail", comments: "A rollback is required." })
  };

  failNextVerificationWrite = true;
  const failedVerificationWrite = await request(verificationPath, verificationOptions);
  assert.equal(failedVerificationWrite.status, 500);
  assert.equal(incidents[0].status, "Resolved");
  assert.equal(verifications.length, 0);

  failNextIncidentSave = true;
  const failedVerificationIncidentSave = await request(verificationPath, verificationOptions);
  assert.equal(failedVerificationIncidentSave.status, 500);
  assert.equal(incidents[0].status, "Resolved");
  assert.equal(verifications.length, 0);

  failNextActivityWrite = true;
  const failedVerificationActivity = await request(verificationPath, verificationOptions);
  assert.equal(failedVerificationActivity.status, 500);
  assert.equal(incidents[0].status, "Resolved");
  assert.equal(incidents[0].activeResolution, resolution._id);
  assert.equal(verifications.length, 0);
  assert.equal(activities.at(-1).type, "resolution_submitted");

  failNextActivityWrite = true;
  const failedPassActivity = await request(verificationPath, {
    ...verificationOptions,
    body: verificationInput()
  });
  assert.equal(failedPassActivity.status, 500);
  assert.equal(incidents[0].status, "Resolved");
  assert.equal(incidents[0].activeResolution, resolution._id);
  assert.equal(incidents[0].activeVerification, null);
  assert.equal(verifications.length, 0);
});

test("activity failures roll back incident creation, escalation and status changes", async () => {
  const createOptions = {
    role: "responder",
    method: "POST",
    body: incidentInput(),
    idempotencyKey: "failed-incident-create"
  };
  failNextActivityWrite = true;
  const failedCreate = await request("", createOptions);
  assert.equal(failedCreate.status, 500);
  assert.equal(incidents.length, 0);
  assert.equal(activities.length, 0);
  assert.equal(counterSequence, 0);

  const createdResponse = await request("", createOptions);
  const incident = (await createdResponse.json()).incident;
  assert.equal(createdResponse.status, 201);
  assert.equal(activities.length, 1);

  const createdReplay = await request("", createOptions);
  assert.equal(createdReplay.status, 201);
  assert.equal((await createdReplay.json()).incident.incidentId, incident.incidentId);
  assert.equal(activities.length, 1);

  failNextActivityWrite = true;
  const failedStatus = await request(`/${incident.incidentId}/status`, {
    role: "responder",
    method: "PATCH",
    body: { status: "Investigating" },
    idempotencyKey: "failed-status-change"
  });
  assert.equal(failedStatus.status, 500);
  assert.equal(incidents[0].status, "Open");
  assert.equal(activities.length, 1);

  const statusOptions = {
    role: "responder",
    method: "PATCH",
    body: { status: "Investigating" },
    idempotencyKey: "failed-status-change"
  };
  const changedStatus = await request(`/${incident.incidentId}/status`, statusOptions);
  assert.equal(changedStatus.status, 200);
  assert.equal(incidents[0].status, "Investigating");
  assert.equal(activities.length, 2);

  await request(`/${incident.incidentId}/status`, statusOptions);
  assert.equal(activities.length, 2);

  const bug = addSourceBug();
  failNextActivityWrite = true;
  const escalationOptions = {
    role: "tester",
    method: "POST",
    body: incidentInput(),
    idempotencyKey: "failed-escalation"
  };
  const failedEscalation = await request(`/from-bug/${bug.bugId}`, escalationOptions);
  assert.equal(failedEscalation.status, 500);
  assert.equal(incidents.length, 1);
  assert.equal(activities.length, 2);

  const escalation = await request(`/from-bug/${bug.bugId}`, escalationOptions);
  assert.equal(escalation.status, 201);
  assert.equal(incidents.length, 2);
  assert.equal(activities.length, 3);
  await request(`/from-bug/${bug.bugId}`, escalationOptions);
  assert.equal(incidents.length, 2);
  assert.equal(activities.length, 3);
});

test("activity failures roll back responder, task, owner and handover changes", async () => {
  const incident = await createIncident();
  const responderOptions = {
    role: "admin",
    method: "POST",
    body: { responderId: userIds.otherResponder },
    idempotencyKey: "failed-responder-assignment"
  };
  failNextActivityWrite = true;
  const failedAssignment = await request(`/${incident.incidentId}/responders`, responderOptions);
  assert.equal(failedAssignment.status, 500);
  assert.equal(incidents[0].responders.length, 1);
  assert.equal(activities.length, 1);

  const assignment = await request(`/${incident.incidentId}/responders`, responderOptions);
  assert.equal(assignment.status, 200);
  assert.equal(incidents[0].responders.length, 2);
  assert.equal(activities.length, 2);

  failNextActivityWrite = true;
  const ownerOptions = {
    role: "admin",
    method: "PATCH",
    body: { responderId: userIds.otherResponder },
    idempotencyKey: "failed-owner-change"
  };
  const failedOwnerChange = await request(`/${incident.incidentId}/owner`, ownerOptions);
  assert.equal(failedOwnerChange.status, 500);
  assert.equal(incidents[0].owner, userIds.responder);
  assert.equal(activities.length, 2);

  const ownerChange = await request(`/${incident.incidentId}/owner`, ownerOptions);
  assert.equal(ownerChange.status, 200);
  assert.equal(incidents[0].owner, userIds.otherResponder);
  assert.equal(activities.length, 3);

  const taskOptions = {
    role: "responder",
    method: "POST",
    body: { title: "Check callback worker" },
    idempotencyKey: "failed-task-create"
  };
  failNextActivityWrite = true;
  const failedTask = await request(`/${incident.incidentId}/tasks`, taskOptions);
  assert.equal(failedTask.status, 500);
  assert.equal(tasks.length, 0);
  assert.equal(activities.length, 3);

  const taskResponse = await request(`/${incident.incidentId}/tasks`, taskOptions);
  assert.equal(taskResponse.status, 201);
  const task = (await taskResponse.json()).task;
  assert.equal(tasks.length, 1);
  assert.equal(activities.length, 4);
  const taskReplay = await request(`/${incident.incidentId}/tasks`, taskOptions);
  assert.equal((await taskReplay.json()).task._id, task._id);
  assert.equal(tasks.length, 1);
  assert.equal(activities.length, 4);

  const taskUpdateOptions = {
    role: "responder",
    method: "PATCH",
    body: { status: "completed" },
    idempotencyKey: "failed-task-update"
  };
  failNextActivityWrite = true;
  const failedTaskUpdate = await request(
    `/${incident.incidentId}/tasks/${task._id}`,
    taskUpdateOptions
  );
  assert.equal(failedTaskUpdate.status, 500);
  assert.equal(tasks[0].status, "pending");
  assert.equal(activities.length, 4);

  const taskUpdate = await request(
    `/${incident.incidentId}/tasks/${task._id}`,
    taskUpdateOptions
  );
  assert.equal(taskUpdate.status, 200);
  assert.equal(tasks[0].status, "completed");
  assert.equal(activities.length, 5);
  await request(`/${incident.incidentId}/tasks/${task._id}`, taskUpdateOptions);
  assert.equal(activities.length, 5);

  const handoverOptions = {
    role: "admin",
    method: "POST",
    body: {
      outgoingResponderId: userIds.otherResponder,
      incomingResponderId: userIds.responder,
      summary: "Returning ownership to the responder.",
      currentState: "The callback worker is under review."
    },
    idempotencyKey: "failed-handover"
  };
  failNextActivityWrite = true;
  const failedHandover = await request(`/${incident.incidentId}/handovers`, handoverOptions);
  assert.equal(failedHandover.status, 500);
  assert.equal(handovers.length, 0);
  assert.equal(incidents[0].owner, userIds.otherResponder);
  assert.equal(activities.length, 5);

  const handoverResponse = await request(`/${incident.incidentId}/handovers`, handoverOptions);
  assert.equal(handoverResponse.status, 201);
  assert.equal(handovers.length, 1);
  assert.equal(incidents[0].owner, userIds.responder);
  assert.equal(activities.length, 6);
  await request(`/${incident.incidentId}/handovers`, handoverOptions);
  assert.equal(handovers.length, 1);
  assert.equal(activities.length, 6);
});
