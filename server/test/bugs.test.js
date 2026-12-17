import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { Bug as MongooseBug } from "../src/models/bug.js";

const jwtSecret = "bugtrail-test-secret-with-more-than-thirty-two-characters";
const people = new Map();
const bugs = [];
const contextPackages = new Map();
let nextBugNumber = 1;
let failNextContextPackageSave = false;

const roles = ["admin", "tester", "developer", "other-developer", "responder"];
const ids = {
  admin: "100000000000000000000001",
  tester: "200000000000000000000002",
  developer: "300000000000000000000003",
  "other-developer": "400000000000000000000004",
  responder: "500000000000000000000005"
};

function matches(document, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === "$or") {
      return value.some((condition) => {
        const [field, expression] = Object.entries(condition)[0];
        if (field === "$or") return matches(document, condition);
        return expression instanceof RegExp
          ? expression.test(String(document[field] ?? ""))
          : String(document[field]) === String(expression);
      });
    }
    if (key === "$and") return value.every((condition) => matches(document, condition));
    return String(document[key]) === String(value);
  });
}

class FakeQuery {
  constructor(items) {
    this.items = items;
  }

  sort(order) {
    const [field, direction] = Object.entries(order)[0];
    this.items.sort((left, right) =>
      direction * (new Date(left[field]).valueOf() - new Date(right[field]).valueOf())
    );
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

  select() {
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
  constructor(values) {
    Object.assign(this, values);
    this._id = `bug-doc-${nextBugNumber++}`;
    this.createdAt = new Date();
    this.updatedAt = this.createdAt;
  }

  static async findOne({ bugId }) {
    return bugs.find((bug) => bug.bugId === bugId) ?? null;
  }

  static find(filter) {
    return new FakeQuery(bugs.filter((bug) => matches(bug, filter)));
  }

  static async countDocuments(filter) {
    return bugs.filter((bug) => matches(bug, filter)).length;
  }

  async save() {
    this.updatedAt = new Date();
    if (!bugs.includes(this)) bugs.push(this);
    return this;
  }
}

class FakeContextPackage {
  constructor(values) {
    Object.assign(this, values);
  }

  static async findOne({ bug }) {
    return contextPackages.get(String(bug)) ?? null;
  }

  async save() {
    if (failNextContextPackageSave) {
      failNextContextPackageSave = false;
      throw new Error("Context Package synchronization failed");
    }
    contextPackages.set(String(this.bug), this);
    return this;
  }
}

function restoreDocument(target, snapshot) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, snapshot);
}

async function fakeTransactionRunner(operation) {
  const bugSnapshots = bugs.map((bug) => [bug, structuredClone(bug)]);
  const contextSnapshots = [...contextPackages.entries()].map(([key, context]) => [
    key,
    context,
    structuredClone(context)
  ]);
  try {
    return await operation(null);
  } catch (error) {
    for (const [bug, snapshot] of bugSnapshots) restoreDocument(bug, snapshot);
    contextPackages.clear();
    for (const [key, context, snapshot] of contextSnapshots) {
      restoreDocument(context, snapshot);
      contextPackages.set(key, context);
    }
    throw error;
  }
}

let server;
let baseUrl;

before(async () => {
  for (const role of roles) {
    const personRole = role === "other-developer" ? "developer" : role;
    people.set(role, {
      id: ids[role],
      _id: ids[role],
      name: role,
      email: `${role}@example.test`,
      role: personRole,
      tokenVersion: 0
    });
  }
  server = createApp({
    bugModel: FakeBug,
    contextPackageModel: FakeContextPackage,
    userModel: FakeUser,
    transactionRunner: fakeTransactionRunner,
    jwtSecret
  }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api/bugs`;
});

beforeEach(() => {
  bugs.length = 0;
  contextPackages.clear();
  nextBugNumber = 1;
  failNextContextPackageSave = false;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function authHeaders(role, extra = {}) {
  const person = people.get(role);
  const token = jwt.sign(
    { sub: person.id, role: person.role, ver: 0 },
    jwtSecret,
    { expiresIn: "1h" }
  );
  return { cookie: `opsrelay_token=${token}`, ...extra };
}

async function request(path, { role = "tester", method = "GET", body, query = "" } = {}) {
  return fetch(`${baseUrl}${path}${query}`, {
    method,
    headers: {
      ...(role ? authHeaders(role) : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

function report(overrides = {}) {
  return {
    title: "Settings page freezes",
    description: "The settings page stops responding after save.",
    reproductionSteps: ["Open settings", "Change a preference", "Select Save"],
    expectedResult: "The preference is saved and the page remains responsive.",
    actualResult: "The page freezes after saving.",
    severity: "High",
    priority: "P2",
    evidenceReferences: ["https://example.test/evidence/trace-1"],
    ...overrides
  };
}

async function createBug(overrides = {}, role = "tester") {
  const response = await request("", { role, method: "POST", body: report(overrides) });
  assert.equal(response.status, 201);
  return (await response.json()).bug;
}

test("Mongoose Bug schema generates IDs and validates report, note and activity fields", async () => {
  const bug = new MongooseBug({
    ...report(),
    reporter: ids.tester,
    reporterName: "tester"
  });
  bug.investigationNotes.push({
    body: "Initial investigation note",
    author: ids.tester,
    authorName: "tester"
  });
  bug.activity.push({
    type: "created",
    message: "Bug report created",
    actor: ids.tester,
    actorName: "tester"
  });

  await bug.validate();
  assert.match(bug.bugId, /^BUG-[0-9A-F-]{36}$/);
  assert.equal(bug.status, "Open");
  assert.ok(bug.investigationNotes[0]._id);
  assert.ok(bug.activity[0]._id);
});

test("BugTrail requires authentication and denies responders", async () => {
  const anonymous = await request("", { role: null });
  assert.equal(anonymous.status, 401);

  const responderList = await request("", { role: "responder" });
  assert.equal(responderList.status, 403);
  const responderCreate = await request("", {
    role: "responder",
    method: "POST",
    body: report()
  });
  assert.equal(responderCreate.status, 403);
});

test("creation validates reports, generates a unique BUG ID and records reporter activity", async () => {
  const response = await request("", { method: "POST", body: report() });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.match(body.bug.bugId, /^BUG-[0-9A-F-]{36}$/);
  assert.equal(body.bug.status, "Open");
  assert.equal(body.bug.reporter, ids.tester);
  assert.equal(body.bug.reporterName, "tester");
  assert.equal(body.bug.activity.length, 1);
  assert.equal(body.bug.activity[0].type, "created");
  assert.deepEqual(body.bug.evidenceReferences, ["https://example.test/evidence/trace-1"]);

  const missingTitle = await request("", { method: "POST", body: report({ title: " " }) });
  assert.equal(missingTitle.status, 400);
  const invalidEnum = await request("", { method: "POST", body: report({ severity: "Emergency" }) });
  assert.equal(invalidEnum.status, 400);
  const callerSuppliedReporter = await request("", {
    method: "POST",
    body: report({ reporter: ids.admin })
  });
  assert.equal(callerSuppliedReporter.status, 400);
  const malformedSteps = await request("", {
    method: "POST",
    body: report({ reproductionSteps: [""] })
  });
  assert.equal(malformedSteps.status, 400);
});

test("create, list, search, filters and pagination return matching reports", async () => {
  const first = await createBug();
  await createBug({
    title: "Login button alignment",
    description: "The login button is displayed too low.",
    severity: "Low",
    priority: "P4"
  });
  const response = await request("", {
    query: "?q=settings&status=Open&severity=High&page=1&limit=1"
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].bugId, first.bugId);
  assert.deepEqual(body.pagination, { page: 1, limit: 1, total: 1, pages: 1 });

  const invalidPage = await request("", { query: "?page=0" });
  assert.equal(invalidPage.status, 400);
  const invalidFilter = await request("", { query: "?status=Unknown" });
  assert.equal(invalidFilter.status, 400);
  const excessivePage = await request("", { query: "?page=1001" });
  assert.equal(excessivePage.status, 400);
});

test("developer listing is limited to testers and admins", async () => {
  const allowed = await request("/developers");
  assert.equal(allowed.status, 200);
  const { developers } = await allowed.json();
  assert.equal(developers.length, 2);
  assert.ok(developers.every((developer) => developer.role === "developer"));

  const forbidden = await request("/developers", { role: "developer" });
  assert.equal(forbidden.status, 403);
});

test("detail reads are scoped to assigned developers and missing IDs return 404", async () => {
  const bug = await createBug();
  const testerRead = await request(`/${bug.bugId}`);
  assert.equal(testerRead.status, 200);

  const unassignedDeveloperRead = await request(`/${bug.bugId}`, { role: "developer" });
  assert.equal(unassignedDeveloperRead.status, 403);
  const missing = await request("/BUG-DOES-NOT-EXIST");
  assert.equal(missing.status, 404);
});

test("testers can update report details and updates append activity", async () => {
  const bug = await createBug();
  const response = await request(`/${bug.bugId}`, {
    method: "PATCH",
    body: { title: "Settings freezes after saving", severity: "Critical" }
  });
  const updated = (await response.json()).bug;

  assert.equal(response.status, 200);
  assert.equal(updated.title, "Settings freezes after saving");
  assert.equal(updated.severity, "Critical");
  assert.equal(updated.activity.at(-1).type, "updated");

  const protectedFields = await request(`/${bug.bugId}`, {
    method: "PATCH",
    body: { status: "Closed" }
  });
  assert.equal(protectedFields.status, 400);
  const developerEdit = await request(`/${bug.bugId}`, {
    role: "developer",
    method: "PATCH",
    body: { title: "Unauthorized report edit" }
  });
  assert.equal(developerEdit.status, 403);
});

test("testers can assign only developers and assignment advances Open to Assigned", async () => {
  const bug = await createBug();
  const assigned = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });
  const body = (await assigned.json()).bug;

  assert.equal(assigned.status, 200);
  assert.equal(body.assignee, ids.developer);
  assert.equal(body.assigneeName, "developer");
  assert.equal(body.status, "Assigned");
  assert.ok(body.activity.some((entry) => entry.type === "assigned"));
  assert.ok(body.activity.some((entry) => entry.message.includes("Assigned")));

  const invalidAssignee = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.tester }
  });
  assert.equal(invalidAssignee.status, 400);
  const malformedAssignee = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: "not-an-object-id" }
  });
  assert.equal(malformedAssignee.status, 400);
  const developerAssign = await request(`/${bug.bugId}/assignee`, {
    role: "developer",
    method: "POST",
    body: { assigneeId: ids["other-developer"] }
  });
  assert.equal(developerAssign.status, 403);
});

test("admins can assign bugs to developers", async () => {
  const bug = await createBug();
  const assigned = await request(`/${bug.bugId}/assignee`, {
    role: "admin",
    method: "POST",
    body: { assigneeId: ids.developer }
  });
  const body = (await assigned.json()).bug;

  assert.equal(assigned.status, 200);
  assert.equal(body.assignee, ids.developer);
  assert.equal(body.assigneeName, "developer");
  assert.equal(body.status, "Assigned");
});

test("developers cannot assign bugs to themselves", async () => {
  const bug = await createBug({}, "developer");
  const denied = await request(`/${bug.bugId}/assignee`, {
    role: "developer",
    method: "POST",
    body: { assigneeId: ids.developer }
  });

  assert.equal(denied.status, 403);
  assert.equal(bugs[0].assignee, null);
});

test("generic status transition to Assigned requires an existing developer assignee", async () => {
  const bug = await createBug();
  const unassignedTransition = await request(`/${bug.bugId}/status`, {
    role: "admin",
    method: "POST",
    body: { status: "Assigned" }
  });
  assert.equal(unassignedTransition.status, 400);
  assert.equal(bugs[0].status, "Open");

  bugs[0].assignee = ids.tester;
  const invalidAssigneeTransition = await request(`/${bug.bugId}/status`, {
    role: "admin",
    method: "POST",
    body: { status: "Assigned" }
  });
  assert.equal(invalidAssigneeTransition.status, 400);
  assert.equal(bugs[0].status, "Open");

  bugs[0].assignee = ids.developer;
  const validAssigneeTransition = await request(`/${bug.bugId}/status`, {
    role: "admin",
    method: "POST",
    body: { status: "Assigned" }
  });
  assert.equal(validAssigneeTransition.status, 200);
  assert.equal((await validAssigneeTransition.json()).bug.status, "Assigned");
});

test("assignment synchronizes only assignee fields on an existing Context Package", async () => {
  const bug = await createBug();
  const contextPackage = new FakeContextPackage({
    bug: bug._id,
    source: {
      bugId: bug.bugId,
      title: bug.title,
      description: bug.description,
      reporter: bug.reporter,
      reporterName: bug.reporterName,
      assignee: null,
      assigneeName: null
    }
  });
  await contextPackage.save();

  const assigned = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });

  assert.equal(assigned.status, 200);
  assert.equal(contextPackage.source.assignee, ids.developer);
  assert.equal(contextPackage.source.assigneeName, "developer");
  assert.equal(contextPackage.source.bugId, bug.bugId);
  assert.equal(contextPackage.source.title, bug.title);
  assert.equal(contextPackage.source.description, bug.description);
  assert.equal(contextPackage.source.reporter, bug.reporter);
  assert.equal(contextPackage.source.reporterName, bug.reporterName);
});

test("assignment rolls back when Context Package synchronization fails", async () => {
  const bug = await createBug();
  const contextPackage = new FakeContextPackage({
    bug: bug._id,
    source: { assignee: null, assigneeName: null }
  });
  await contextPackage.save();
  failNextContextPackageSave = true;

  const failed = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });

  assert.equal(failed.status, 500);
  assert.equal(bugs[0].assignee, null);
  assert.equal(bugs[0].assigneeName, null);
  assert.equal(bugs[0].status, "Open");
  assert.equal(bugs[0].activity.length, 1);
  assert.equal(contextPackage.source.assignee, null);
  assert.equal(contextPackage.source.assigneeName, null);
});

test("assigned developers and testers follow the permitted status workflow", async () => {
  const bug = await createBug();
  const assignment = await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });
  assert.equal(assignment.status, 200);

  for (const status of ["In Progress", "Fixed", "Ready for QA"]) {
    const response = await request(`/${bug.bugId}/status`, {
      role: "developer",
      method: "POST",
      body: { status }
    });
    assert.equal(response.status, 200, `expected developer transition to ${status}`);
  }

  const closed = await request(`/${bug.bugId}/status`, {
    method: "POST",
    body: { status: "Closed" }
  });
  assert.equal(closed.status, 200);
  const reopened = await request(`/${bug.bugId}/status`, {
    method: "POST",
    body: { status: "Reopened" }
  });
  assert.equal(reopened.status, 200);

  const invalidTransition = await request(`/${bug.bugId}/status`, {
    method: "POST",
    body: { status: "Closed" }
  });
  assert.equal(invalidTransition.status, 400);
  const testerCannotStartWork = await request(`/${bug.bugId}/status`, {
    method: "POST",
    body: { status: "In Progress" }
  });
  assert.equal(testerCannotStartWork.status, 403);
  const otherDeveloper = await request(`/${bug.bugId}/status`, {
    role: "other-developer",
    method: "POST",
    body: { status: "Assigned" }
  });
  assert.equal(otherDeveloper.status, 403);

  const detail = await request(`/${bug.bugId}`);
  const finalBug = (await detail.json()).bug;
  assert.equal(finalBug.status, "Reopened");
  assert.ok(finalBug.activity.filter((entry) => entry.type === "status_changed").length >= 5);
});

test("investigation notes are validated, attributed and append activity", async () => {
  const bug = await createBug();
  const denied = await request(`/${bug.bugId}/notes`, {
    role: "developer",
    method: "POST",
    body: { body: "I do not own this bug." }
  });
  assert.equal(denied.status, 403);

  await request(`/${bug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });
  const response = await request(`/${bug.bugId}/notes`, {
    role: "developer",
    method: "POST",
    body: { body: "The freeze is caused by the save handler." }
  });
  const updated = (await response.json()).bug;
  assert.equal(response.status, 201);
  assert.equal(updated.investigationNotes.length, 1);
  assert.equal(updated.investigationNotes[0].author, ids.developer);
  assert.equal(updated.activity.at(-1).type, "note_added");

  const invalidNote = await request(`/${bug.bugId}/notes`, {
    method: "POST",
    body: { body: "  " }
  });
  assert.equal(invalidNote.status, 400);
});

test("developer lists include authored or assigned bugs but exclude unrelated bugs", async () => {
  const assignedBug = await createBug();
  const reporterCreated = await request("", {
    role: "developer",
    method: "POST",
    body: report({ title: "Developer's own report" })
  });
  assert.equal(reporterCreated.status, 201);
  const ownBug = (await reporterCreated.json()).bug;
  const unrelatedBug = await createBug({ title: "Another report" });
  await request(`/${assignedBug.bugId}/assignee`, {
    method: "POST",
    body: { assigneeId: ids.developer }
  });

  const response = await request("", { role: "developer" });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(
    new Set(body.items.map((item) => item.bugId)),
    new Set([assignedBug.bugId, ownBug.bugId])
  );

  const otherAssignee = await request("", {
    role: "developer",
    query: `?assigneeId=${ids["other-developer"]}`
  });
  assert.equal((await otherAssignee.json()).items.length, 0);
  const ownDetail = await request(`/${ownBug.bugId}`, { role: "developer" });
  assert.equal(ownDetail.status, 200);
  const hidden = await request(`/${unrelatedBug.bugId}`, { role: "developer" });
  assert.equal(hidden.status, 403);
});
