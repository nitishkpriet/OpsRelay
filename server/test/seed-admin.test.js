import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import {
  ensureAdminAccount,
  ensureResponderAccount,
  readSeedCredentials,
  runSeedAdmin,
  runSeedResponder,
  validateSeedTarget
} from "../scripts/seed-admin.js";

const localMongoUri = "mongodb://127.0.0.1:27017/opsrelay?replicaSet=rs0";
const testPassword = `StrongAdmin1!${randomBytes(16).toString("hex")}`;
const responderTestPassword = `StrongResponder1!${randomBytes(16).toString("hex")}`;
const validEnv = {
  NODE_ENV: "development",
  MONGODB_URI: localMongoUri,
  OPSRELAY_ADMIN_EMAIL: "Admin@opsrelay.test",
  OPSRELAY_ADMIN_PASSWORD: testPassword
};
const validResponderEnv = {
  ...validEnv,
  OPSRELAY_RESPONDER_EMAIL: "Responder@opsrelay.test",
  OPSRELAY_RESPONDER_PASSWORD: responderTestPassword
};

function createMemoryUserModel(initialUsers = []) {
  const users = new Map(initialUsers.map((user) => [user.email, { ...user }]));
  return {
    users,
    async findOne({ email }) {
      return users.get(email) ?? null;
    },
    async create(user) {
      if (users.has(user.email)) {
        const error = new Error("Duplicate email");
        error.code = 11000;
        throw error;
      }
      users.set(user.email, { ...user });
    }
  };
}

test("seeding requires development mode and the exact local OpsRelay database URI", async () => {
  assert.throws(
    () => validateSeedTarget({ ...validEnv, NODE_ENV: "production" }),
    /NODE_ENV=development/
  );
  assert.throws(
    () => validateSeedTarget({ ...validEnv, NODE_ENV: "test" }),
    /NODE_ENV=development/
  );

  for (const MONGODB_URI of [
    "mongodb://db.example.com:27017/opsrelay?replicaSet=rs0",
    "mongodb://127.0.0.1:27017/other?replicaSet=rs0",
    "mongodb://127.0.0.1:27018/opsrelay?replicaSet=rs0",
    "mongodb://127.0.0.1:27017/opsrelay"
  ]) {
    assert.throws(
      () => validateSeedTarget({ ...validEnv, MONGODB_URI }),
      /restricted to the configured local OpsRelay database/
    );
  }
  assert.doesNotThrow(() => validateSeedTarget(validEnv));

  let connectCalled = false;
  await assert.rejects(
    runSeedAdmin({
      env: { ...validEnv, NODE_ENV: "production" },
      connect: async () => { connectCalled = true; }
    }),
    /NODE_ENV=development/
  );
  assert.equal(connectCalled, false);
});

test("Responder seeding applies the same development and exact-database guards", async () => {
  assert.doesNotThrow(() => validateSeedTarget(validResponderEnv, "responder"));
  let connectCalled = false;

  await assert.rejects(
    runSeedResponder({
      env: { ...validResponderEnv, NODE_ENV: "production" },
      connect: async () => { connectCalled = true; }
    }),
    /NODE_ENV=development/
  );
  await assert.rejects(
    runSeedResponder({
      env: {
        ...validResponderEnv,
        MONGODB_URI: "mongodb://remote.example.test:27017/opsrelay?replicaSet=rs0"
      },
      connect: async () => { connectCalled = true; }
    }),
    /restricted to the configured local OpsRelay database/
  );
  assert.equal(connectCalled, false);
});

test("seed credentials follow the existing registration validation policy", () => {
  const credentials = readSeedCredentials(validEnv);
  assert.equal(credentials.email, "admin@opsrelay.test");
  assert.equal(credentials.name, "Local Admin");
  assert.equal(credentials.password, validEnv.OPSRELAY_ADMIN_PASSWORD);

  assert.throws(
    () => readSeedCredentials({ ...validEnv, OPSRELAY_ADMIN_PASSWORD: "weak" }),
    /OPSRELAY_ADMIN_PASSWORD/
  );
});

test("Responder credentials use the existing password validation policy", () => {
  const credentials = readSeedCredentials(validResponderEnv, "responder");
  assert.equal(credentials.email, "responder@opsrelay.test");
  assert.equal(credentials.name, "Local Responder");
  assert.equal(credentials.password, responderTestPassword);

  assert.throws(
    () => readSeedCredentials({
      ...validResponderEnv,
      OPSRELAY_RESPONDER_PASSWORD: "weak"
    }, "responder"),
    /OPSRELAY_RESPONDER_PASSWORD/
  );
});

test("new Admin password is stored as a bcryptjs hash using 12 rounds", async () => {
  const UserModel = createMemoryUserModel();
  const result = await ensureAdminAccount({
    UserModel,
    ...readSeedCredentials(validEnv)
  });
  const admin = UserModel.users.get("admin@opsrelay.test");

  assert.deepEqual(result, { created: true });
  assert.equal(admin.role, "admin");
  assert.match(admin.password, /^\$2[aby]\$12\$/);
  assert.notEqual(admin.password, validEnv.OPSRELAY_ADMIN_PASSWORD);
  assert.equal(await bcrypt.compare(validEnv.OPSRELAY_ADMIN_PASSWORD, admin.password), true);
});

test("an existing Admin is left unchanged on repeated seeding", async () => {
  const existing = {
    name: "Original Admin",
    email: "admin@opsrelay.test",
    password: "existing-password-hash",
    role: "admin"
  };
  const UserModel = createMemoryUserModel([existing]);
  const result = await ensureAdminAccount({
    UserModel,
    name: "Replacement Name",
    email: existing.email,
    password: `${testPassword}Changed2@`
  });

  assert.deepEqual(result, { created: false });
  assert.deepEqual(UserModel.users.get(existing.email), existing);
});

test("new Responder password is stored as a bcryptjs hash using 12 rounds", async () => {
  const UserModel = createMemoryUserModel();
  let connectedUri;
  let disconnected = false;

  const result = await runSeedResponder({
    env: validResponderEnv,
    UserModel,
    connect: async (uri) => { connectedUri = uri; },
    disconnect: async () => { disconnected = true; }
  });
  const responder = UserModel.users.get("responder@opsrelay.test");

  assert.deepEqual(result, { created: true });
  assert.equal(responder.role, "responder");
  assert.match(responder.password, /^\$2[aby]\$12\$/);
  assert.notEqual(responder.password, responderTestPassword);
  assert.equal(await bcrypt.compare(responderTestPassword, responder.password), true);
  assert.equal(connectedUri, localMongoUri);
  assert.equal(disconnected, true);
});

test("an existing Responder is left unchanged on repeated seeding", async () => {
  const existing = {
    name: "Original Responder",
    email: "responder@opsrelay.test",
    password: "existing-password-hash",
    role: "responder"
  };
  const UserModel = createMemoryUserModel([existing]);
  const result = await ensureResponderAccount({
    UserModel,
    name: "Replacement Name",
    email: existing.email,
    password: `${responderTestPassword}Changed2@`
  });

  assert.deepEqual(result, { created: false });
  assert.deepEqual(UserModel.users.get(existing.email), existing);
});

test("Responder seeding refuses every existing role collision without modifying the account", async () => {
  for (const role of ["admin", "developer", "tester"]) {
    const existing = {
      name: `Existing ${role}`,
      email: `responder-${role}@opsrelay.test`,
      password: "existing-password-hash",
      role
    };
    const UserModel = createMemoryUserModel([existing]);

    await assert.rejects(
      ensureResponderAccount({
        UserModel,
        name: "Local Responder",
        email: existing.email,
        password: responderTestPassword
      }),
      /different role; refusing to change it/
    );
    assert.deepEqual(UserModel.users.get(existing.email), existing);
  }
});

test("duplicate-key races are accepted only when the winning account is an Admin", async () => {
  const admin = {
    name: "Concurrent Admin",
    email: "admin@opsrelay.test",
    password: "existing-hash",
    role: "admin"
  };
  let lookupCount = 0;
  const UserModel = {
    async findOne() {
      lookupCount += 1;
      return lookupCount === 1 ? null : admin;
    },
    async create() {
      const error = new Error("Duplicate email");
      error.code = 11000;
      throw error;
    }
  };

  const result = await ensureAdminAccount({
    UserModel,
    ...readSeedCredentials(validEnv)
  });
  assert.deepEqual(result, { created: false });
});

test("an existing non-Admin account is never promoted or modified", async () => {
  const existing = {
    name: "Existing Developer",
    email: "admin@opsrelay.test",
    password: "existing-password-hash",
    role: "developer"
  };
  const UserModel = createMemoryUserModel([existing]);

  await assert.rejects(
    ensureAdminAccount({
      UserModel,
      name: "Local Admin",
      email: existing.email,
      password: validEnv.OPSRELAY_ADMIN_PASSWORD
    }),
    /refusing to promote/
  );
  assert.deepEqual(UserModel.users.get(existing.email), existing);
});
