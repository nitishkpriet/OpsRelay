import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { ContextPackage as MongooseContextPackage } from "../src/models/context-package.js";

const jwtSecret = "context-test-secret-with-more-than-thirty-two-characters";
const people = new Map();
const bugs = new Map();
const contexts = new Map();
const ids = {
  admin: "100000000000000000000001",
  tester: "200000000000000000000002",
  developer: "300000000000000000000003",
  otherDeveloper: "400000000000000000000004",
  responder: "500000000000000000000005"
};
let nextContextId = 1;
let nextBugMongoId = 9;

class FakeContextPackage {
  constructor(values) {
    Object.assign(this, values);
    this._id = `context-${nextContextId++}`;
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  static async findOne({ bug }) {
    return contexts.get(String(bug)) ?? null;
  }

  async save() {
    if (contexts.has(String(this.bug)) && contexts.get(String(this.bug)) !== this) {
      const error = new Error("duplicate context package");
      error.code = 11000;
      throw error;
    }
    this.updatedAt = new Date();
    contexts.set(String(this.bug), this);
    return this;
  }
}

class FakeBug {
  constructor(values) {
    Object.assign(this, values);
    this._id = String(nextBugMongoId++).padStart(24, "0");
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  static async findOne({ bugId }) {
    return bugs.get(bugId) ?? null;
  }

  async save() {
    bugs.set(this.bugId, this);
    return this;
  }
}

class FakeUser {
  static async findById(id) {
    return [...people.values()].find((person) => person.id === String(id)) ?? null;
  }
}

let server;
let baseUrl;
let bugBaseUrl;

before(async () => {
  for (const [key, role] of Object.entries({
    admin: "admin",
    tester: "tester",
    developer: "developer",
    otherDeveloper: "developer",
    responder: "responder"
  })) {
    people.set(key, {
      id: ids[key],
      _id: ids[key],
      name: key,
      email: `${key}@example.test`,
      role,
      tokenVersion: 0
    });
  }
  server = createApp({
    bugModel: FakeBug,
    contextPackageModel: FakeContextPackage,
    userModel: FakeUser,
    jwtSecret
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/context-packages/bugs`;
  bugBaseUrl = `http://127.0.0.1:${server.address().port}/api/bugs`;
});

beforeEach(() => {
  contexts.clear();
  bugs.clear();
  nextContextId = 1;
  nextBugMongoId = 9;
  bugs.set("BUG-CCE-1", {
    _id: "600000000000000000000006",
    bugId: "BUG-CCE-1",
    title: "Export fails",
    description: "CSV exports fail for large reports.",
    reproductionSteps: ["Open a large report", "Select Export"],
    expectedResult: "A CSV file is downloaded.",
    actualResult: "The export fails with a timeout.",
    evidenceReferences: ["https://example.test/timeout.log"],
    reporter: ids.tester,
    reporterName: "tester",
    assignee: ids.developer,
    assigneeName: "developer",
    investigationNotes: [{
      body: "Failure begins after 60 seconds.",
      author: ids.developer,
      authorName: "developer",
      createdAt: new Date("2026-12-01T10:00:00Z")
    }],
    activity: [{
      type: "assigned",
      message: "Assigned to developer",
      actor: ids.tester,
      actorName: "tester",
      createdAt: new Date("2026-12-01T09:00:00Z")
    }],
    createdAt: new Date("2026-12-01T08:00:00Z"),
    updatedAt: new Date("2026-12-02T08:00:00Z")
  });
  bugs.set("BUG-CCE-2", {
    ...bugs.get("BUG-CCE-1"),
    _id: "700000000000000000000007",
    bugId: "BUG-CCE-2",
    assignee: ids.otherDeveloper,
    assigneeName: "otherDeveloper"
  });
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function authHeaders(person) {
  const token = jwt.sign(
    { sub: person.id, role: person.role, ver: 0 },
    jwtSecret,
    { expiresIn: "1h" }
  );
  return { cookie: `opsrelay_token=${token}` };
}

async function request(path, { user = "tester", method = "GET", body } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(user ? authHeaders(people.get(user)) : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

async function requestBug(path, { user = "developer", method = "GET", body } = {}) {
  return fetch(`${bugBaseUrl}${path}`, {
    method,
    headers: {
      ...(user ? authHeaders(people.get(user)) : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

async function createContext() {
  const response = await request("/BUG-CCE-1", { method: "POST" });
  assert.equal(response.status, 201);
  return (await response.json()).contextPackage;
}

test("Context Package schema validates source provenance and timestamps", async () => {
  const context = new MongooseContextPackage({
    bug: "600000000000000000000006",
    source: {
      bugId: "BUG-CCE-1",
      title: "Export fails",
      description: "CSV exports fail.",
      reproductionSteps: ["Open report"],
      expectedResult: "Export completes",
      actualResult: "Export times out",
      reporter: ids.tester,
      reporterName: "tester",
      bugCreatedAt: new Date("2026-12-01T08:00:00Z"),
      bugUpdatedAt: new Date("2026-12-02T08:00:00Z")
    }
  });
  await context.validate();
  assert.equal(context.ready, false);
  assert.equal(context.schema.options.timestamps, true);
});

test("creation snapshots BugTrail source fields, evidence, investigation notes and activity", async () => {
  const context = await createContext();
  assert.equal(context.bug, "600000000000000000000006");
  assert.equal(context.source.bugId, "BUG-CCE-1");
  assert.equal(context.source.title, "Export fails");
  assert.equal(context.source.reporter, ids.tester);
  assert.equal(context.source.assignee, ids.developer);
  assert.equal(context.source.bugUpdatedAt, bugs.get("BUG-CCE-1").updatedAt.toISOString());
  assert.deepEqual(context.evidenceReferences, ["https://example.test/timeout.log"]);
  assert.equal(context.investigationNotes[0].body, "Failure begins after 60 seconds.");
  assert.equal(context.relevantActivity[0].type, "assigned");
  assert.equal(context.ready, false);
});

test("a bug reporter can create and read context by its generated BUG ID without gaining edit access", async () => {
  const bugResponse = await requestBug("", {
    user: "developer",
    method: "POST",
    body: {
      title: "Generated identifier context test",
      description: "A report created by its developer reporter.",
      reproductionSteps: ["Open the report"],
      expectedResult: "The report loads.",
      actualResult: "The report loads.",
      severity: "Medium",
      priority: "P2"
    }
  });
  assert.equal(bugResponse.status, 201);
  const { bug } = await bugResponse.json();
  assert.match(
    bug.bugId,
    /^BUG-[A-F0-9]{8}(?:-[A-F0-9]{4}){3}-[A-F0-9]{12}$/
  );
  assert.equal(bug.assignee, null);

  const detail = await requestBug(`/${encodeURIComponent(bug.bugId)}`, {
    user: "developer"
  });
  assert.equal(detail.status, 200);

  const created = await request(`/${encodeURIComponent(bug.bugId)}`, {
    user: "developer",
    method: "POST"
  });
  assert.equal(created.status, 201);
  const { contextPackage } = await created.json();
  assert.equal(contextPackage.bug, bug._id);
  assert.equal(contextPackage.source.bugId, bug.bugId);

  const retrieved = await request(`/${encodeURIComponent(bug.bugId)}`, {
    user: "developer"
  });
  assert.equal(retrieved.status, 200);

  const update = await request(`/${encodeURIComponent(bug.bugId)}`, {
    user: "developer",
    method: "PATCH",
    body: { pendingTasks: ["Attempt unauthorized context edit"] }
  });
  assert.equal(update.status, 404);
});

test("Context Packages require authentication and enforce bug ownership", async () => {
  const anonymous = await request("/BUG-CCE-1", { user: null, method: "POST" });
  assert.equal(anonymous.status, 401);

  const responder = await request("/BUG-CCE-1", { user: "responder", method: "POST" });
  assert.equal(responder.status, 404);

  const unrelatedDeveloper = await request("/BUG-CCE-1", {
    user: "otherDeveloper",
    method: "POST"
  });
  assert.equal(unrelatedDeveloper.status, 404);

  const assignedDeveloper = await request("/BUG-CCE-1", {
    user: "developer",
    method: "POST"
  });
  assert.equal(assignedDeveloper.status, 201);
});

test("missing source bugs return 404 and package creation is unique per bug", async () => {
  const missing = await request("/BUG-UNKNOWN", { method: "POST" });
  assert.equal(missing.status, 404);

  await createContext();
  const duplicate = await request("/BUG-CCE-1", { method: "POST" });
  assert.equal(duplicate.status, 409);
});

test("completeness endpoint lists missing fields and rejects premature readiness", async () => {
  await createContext();
  const incomplete = await request("/BUG-CCE-1/validate");
  const validation = await incomplete.json();
  assert.equal(incomplete.status, 200);
  assert.equal(validation.complete, false);
  assert.deepEqual(validation.missingFields, [
    "completedTasks",
    "pendingTasks"
  ]);

  const cannotReady = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { ready: true }
  });
  const error = await cannotReady.json();
  assert.equal(cannotReady.status, 400);
  assert.deepEqual(error.error.missingFields, ["completedTasks", "pendingTasks"]);
});

test("users can complete package context, mark ready, and later unset readiness", async () => {
  await createContext();
  const response = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: {
      evidenceReferences: ["https://example.test/trace.txt"],
      investigationNotes: [
        { body: "Timeout is caused by an unindexed query." }
      ],
      completedTasks: ["Reproduced timeout", "Identified slow query"],
      pendingTasks: ["Add index", "Verify export duration"]
    }
  });
  assert.equal(response.status, 200);
  const updated = (await response.json()).contextPackage;
  assert.equal(updated.investigationNotes.length, 2);
  assert.equal(updated.investigationNotes[0].author, ids.developer);
  assert.equal(updated.investigationNotes[1].author, ids.tester);

  const validation = await request("/BUG-CCE-1/validate");
  assert.equal((await validation.json()).complete, true);

  const ready = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { ready: true }
  });
  const readyPackage = (await ready.json()).contextPackage;
  assert.equal(ready.status, 200);
  assert.equal(readyPackage.ready, true);
  assert.equal(readyPackage.readyBy, ids.tester);
  assert.ok(readyPackage.readyAt);

  const unset = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { ready: false }
  });
  assert.equal((await unset.json()).contextPackage.ready, false);

  const readyAgain = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { ready: true }
  });
  assert.equal((await readyAgain.json()).contextPackage.ready, true);

  const incomplete = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { pendingTasks: [] }
  });
  const incompletePackage = (await incomplete.json()).contextPackage;
  assert.equal(incomplete.status, 200);
  assert.equal(incompletePackage.ready, false);
  assert.equal(incompletePackage.readyAt, null);
  assert.equal(incompletePackage.readyBy, null);

  const validationAfterEdit = await request("/BUG-CCE-1/validate");
  assert.deepEqual((await validationAfterEdit.json()).missingFields, ["pendingTasks"]);

  const cannotReReady = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { ready: true }
  });
  assert.equal(cannotReReady.status, 400);
});

test("context edits reject unsupported fields and invalid arrays", async () => {
  await createContext();
  const callerSource = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { source: { title: "Forged source" } }
  });
  assert.equal(callerSource.status, 400);

  const forgedAssignee = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { source: { assignee: ids.admin, assigneeName: "admin" } }
  });
  assert.equal(forgedAssignee.status, 400);

  const blankEvidence = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { evidenceReferences: ["  "] }
  });
  assert.equal(blankEvidence.status, 400);

  const forgedNoteAuthor = await request("/BUG-CCE-1", {
    method: "PATCH",
    body: { investigationNotes: [{ body: "forged", author: ids.admin }] }
  });
  assert.equal(forgedNoteAuthor.status, 400);
});

test("Context Package source fields remain immutable except for assignment metadata", () => {
  for (const field of [
    "bugId",
    "title",
    "description",
    "reproductionSteps",
    "expectedResult",
    "actualResult",
    "reporter",
    "reporterName",
    "bugCreatedAt",
    "bugUpdatedAt"
  ]) {
    assert.equal(
      MongooseContextPackage.schema.path(`source.${field}`).options.immutable,
      true,
      `${field} must remain immutable`
    );
  }
  assert.notEqual(
    MongooseContextPackage.schema.path("source.assignee").options.immutable,
    true
  );
  assert.notEqual(
    MongooseContextPackage.schema.path("source.assigneeName").options.immutable,
    true
  );
});

test("context retrieval requires an existing package and enforces source-bug access", async () => {
  const absent = await request("/BUG-CCE-1");
  assert.equal(absent.status, 404);
  await createContext();
  const forbidden = await request("/BUG-CCE-1", { user: "otherDeveloper" });
  assert.equal(forbidden.status, 404);
  const retrieved = await request("/BUG-CCE-1", { user: "developer" });
  assert.equal(retrieved.status, 200);
});
