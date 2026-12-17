import "dotenv/config";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { after, test } from "node:test";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { assertTransactionCapableTopology } from "../src/config/database.js";
import { createApp } from "../src/app.js";
import { Bug as MongooseBug } from "../src/models/bug.js";
import { ContextPackage as MongooseContextPackage } from "../src/models/context-package.js";
import { User as MongooseUser } from "../src/models/user.js";

const mongoUri = process.env.MONGODB_URI;
const jwtSecret = randomBytes(32).toString("base64url");
const skipReason = mongoUri ? false : "MONGODB_URI is not configured";

test("live MongoDB replica-set BugTrail assignment synchronization", { skip: skipReason }, async (t) => {
  const parsedUri = new URL(mongoUri);
  assert.ok(
    ["localhost", "127.0.0.1", "::1"].includes(parsedUri.hostname),
    "Integration tests may only connect to a local MongoDB instance"
  );

  const databaseName = `opsrelay_bug_it_${Date.now()}_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
  const connection = await mongoose.createConnection(mongoUri, {
    dbName: databaseName,
    serverSelectionTimeoutMS: 8000
  }).asPromise();
  let server;

  try {
    await assertTransactionCapableTopology(connection);
    t.diagnostic("Connected to a local transaction-capable MongoDB topology using an isolated test database.");

    const Bug = connection.model("Bug", MongooseBug.schema);
    const ContextPackage = connection.model("ContextPackage", MongooseContextPackage.schema);
    const User = connection.model("User", MongooseUser.schema);
    await Promise.all([Bug.init(), ContextPackage.init(), User.init()]);

    const app = createApp({
      bugModel: Bug,
      contextPackageModel: ContextPackage,
      userModel: User,
      jwtSecret
    });
    server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const passwordHash = await bcrypt.hash(randomUUID(), 4);
    const users = {};
    for (const role of ["admin", "tester", "developer"]) {
      users[role] = await User.create({
        name: `Integration ${role}`,
        email: `${role}-${randomUUID()}@example.test`,
        password: passwordHash,
        role
      });
    }

    async function request(role, path, { method = "GET", body } = {}) {
      const user = users[role];
      const token = jwt.sign(
        { sub: user.id, role: user.role, ver: user.tokenVersion ?? 0 },
        jwtSecret,
        { expiresIn: "5m" }
      );
      return fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          cookie: `opsrelay_token=${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
    }

    async function createBug(reporterRole = "developer") {
      const response = await request(reporterRole, "/api/bugs", {
        method: "POST",
        body: {
          title: "MongoDB assignment integration test",
          description: "Test-only bug in the isolated integration database.",
          reproductionSteps: ["Run the integration test"],
          expectedResult: "Assignment is persisted atomically.",
          actualResult: "Assignment is initially empty.",
          severity: "Low",
          priority: "P4"
        }
      });
      assert.equal(response.status, 201);
      return (await response.json()).bug;
    }

    async function createContextPackage(bugId) {
      const response = await request("developer", `/api/context-packages/bugs/${encodeURIComponent(bugId)}`, {
        method: "POST"
      });
      assert.equal(response.status, 201);
      return (await response.json()).contextPackage;
    }

    await t.test("admin assignment commits bug activity and Context Package assignee together", async () => {
      const bug = await createBug();
      const context = await createContextPackage(bug.bugId);
      assert.equal(context.source.assignee, null);
      assert.equal(context.source.assigneeName, null);

      const response = await request("admin", `/api/bugs/${encodeURIComponent(bug.bugId)}/assignee`, {
        method: "POST",
        body: { assigneeId: users.developer.id }
      });
      assert.equal(response.status, 200);

      const [savedBug, savedContext] = await Promise.all([
        Bug.findById(bug._id).lean(),
        ContextPackage.findById(context._id).lean()
      ]);
      assert.equal(savedBug.assignee.toString(), users.developer.id);
      assert.equal(savedBug.assigneeName, users.developer.name);
      assert.equal(savedBug.status, "Assigned");
      assert.ok(savedBug.activity.some((entry) =>
        entry.type === "assigned" && entry.actor.toString() === users.admin.id
      ));
      assert.ok(savedBug.activity.some((entry) =>
        entry.type === "status_changed" && entry.actor.toString() === users.admin.id
      ));
      assert.equal(savedContext.source.assignee.toString(), users.developer.id);
      assert.equal(savedContext.source.assigneeName, users.developer.name);
      assert.equal(savedContext.source.title, bug.title);
      assert.equal(savedContext.source.reporter.toString(), bug.reporter);
    });

    await t.test("tester assignment still commits successfully", async () => {
      const bug = await createBug();
      const response = await request("tester", `/api/bugs/${encodeURIComponent(bug.bugId)}/assignee`, {
        method: "POST",
        body: { assigneeId: users.developer.id }
      });
      assert.equal(response.status, 200);

      const savedBug = await Bug.findById(bug._id).lean();
      assert.equal(savedBug.assignee.toString(), users.developer.id);
      assert.equal(savedBug.status, "Assigned");
      assert.ok(savedBug.activity.some((entry) =>
        entry.type === "assigned" && entry.actor.toString() === users.tester.id
      ));
    });

    await t.test("developer self-assignment remains forbidden", async () => {
      const bug = await createBug();
      const response = await request("developer", `/api/bugs/${encodeURIComponent(bug.bugId)}/assignee`, {
        method: "POST",
        body: { assigneeId: users.developer.id }
      });
      assert.equal(response.status, 403);

      const savedBug = await Bug.findById(bug._id).lean();
      assert.equal(savedBug.assignee, null);
      assert.equal(savedBug.status, "Open");
      assert.equal(savedBug.activity.length, 1);
    });

    await t.test("Context Package synchronization failure rolls back every assignment write", async () => {
      const bug = await createBug();
      const context = await createContextPackage(bug.bugId);
      const originalSave = ContextPackage.prototype.save;
      ContextPackage.prototype.save = function (...args) {
        if (this.isModified("source.assignee") || this.isModified("source.assigneeName")) {
          throw new Error("Injected MongoDB Context Package synchronization failure");
        }
        return originalSave.apply(this, args);
      };

      let response;
      try {
        response = await request("admin", `/api/bugs/${encodeURIComponent(bug.bugId)}/assignee`, {
          method: "POST",
          body: { assigneeId: users.developer.id }
        });
      } finally {
        ContextPackage.prototype.save = originalSave;
      }

      assert.equal(response.status, 500);
      const [savedBug, savedContext] = await Promise.all([
        Bug.findById(bug._id).lean(),
        ContextPackage.findById(context._id).lean()
      ]);
      assert.equal(savedBug.assignee, null);
      assert.equal(savedBug.assigneeName, null);
      assert.equal(savedBug.status, "Open");
      assert.equal(savedBug.activity.length, 1);
      assert.equal(savedContext.source.assignee, null);
      assert.equal(savedContext.source.assigneeName, null);
    });
  } finally {
    if (server?.listening) {
      server.close();
      await once(server, "close");
    }
    if (connection.readyState === 1) {
      try {
        await connection.dropDatabase();
      } finally {
        await connection.close();
      }
    } else {
      await connection.close();
    }
  }
});
