import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app.js";
import { createAuthMiddleware } from "../src/middleware/auth.js";

const jwtSecret = "test-secret-with-more-than-thirty-two-characters";
const users = new Map();

function createUserModel() {
  return class MemoryUser {
    static findOne(query) {
      const user = users.get(query.email) ?? null;
      return {
        select: async () => user,
        then: (resolve, reject) => Promise.resolve(user).then(resolve, reject)
      };
    }

    static async create(input) {
      const user = {
        ...input,
        id: `user-${users.size + 1}`,
        _id: `user-${users.size + 1}`
      };
      if (users.has(input.email)) {
        const error = new Error("duplicate key");
        error.code = 11000;
        throw error;
      }
      users.set(user.email, user);
      return user;
    }

    static async findById(id) {
      return [...users.values()].find((user) => user.id === id) ?? null;
    }

    static async updateOne({ _id }, { $inc }) {
      const user = [...users.values()].find((candidate) => candidate.id === _id);
      if (user) user.tokenVersion = (user.tokenVersion ?? 0) + $inc.tokenVersion;
      return { matchedCount: user ? 1 : 0 };
    }
  };
}

let server;
let baseUrl;
let User;

before(async () => {
  users.clear();
  User = createUserModel();
  server = createApp({ userModel: User, jwtSecret }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function post(path, body) {
  return fetch(`${baseUrl}/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

function sessionCookie(response) {
  return response.headers.get("set-cookie")?.split(";")[0];
}

async function withNodeEnv(value, action) {
  const previous = process.env.NODE_ENV;
  if (value === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = value;
  }
  try {
    return await action();
  } finally {
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
}

test("registration hashes the password and never accepts a public role", async () => {
  const response = await withNodeEnv("production", () => post("register", {
      name: "  Alex Developer ",
      email: "ALEX@example.com",
      password: "StrongPass1!",
      role: "admin"
    }));
  const body = await response.json();
  const setCookie = response.headers.get("set-cookie");

  assert.equal(response.status, 201);
  assert.deepEqual(body.user, {
    id: "user-1",
    name: "Alex Developer",
    email: "alex@example.com",
    role: "developer"
  });
  assert.notEqual(users.get("alex@example.com").password, "StrongPass1!");
  assert.match(users.get("alex@example.com").password, /^\$2[aby]\$/);
  assert.match(sessionCookie(response), /^opsrelay_token=/);
  assert.match(setCookie, /;\s*Path=\/api(?:;|$)/i);
  assert.match(setCookie, /;\s*HttpOnly(?:;|$)/i);
  assert.match(setCookie, /;\s*Secure(?:;|$)/i);
  assert.match(setCookie, /;\s*SameSite=Strict(?:;|$)/i);
  assert.doesNotMatch(setCookie, /;\s*Domain=/i);
});

test("registration rejects weak passwords and duplicate email addresses", async () => {
  const weak = await post("register", {
    name: "Test User",
    email: "weak@example.com",
    password: "password"
  });
  assert.equal(weak.status, 400);

  const duplicate = await post("register", {
    name: "Another User",
    email: "alex@example.com",
    password: "StrongPass1!"
  });
  assert.equal(duplicate.status, 409);
});

test("login rejects invalid credentials and returns a cookie for valid credentials", async () => {
  const invalid = await post("login", {
    email: "alex@example.com",
    password: "WrongPass1!"
  });
  assert.equal(invalid.status, 401);

  const response = await post("login", {
    email: "ALEX@example.com",
    password: "StrongPass1!"
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.role, "developer");
  assert.match(sessionCookie(response), /^opsrelay_token=/);
});

test("session cookie Secure flag follows NODE_ENV without weakening the default", async () => {
  for (const [nodeEnv, expectSecure] of [
    ["development", false],
    ["production", true],
    [undefined, true]
  ]) {
    const response = await withNodeEnv(nodeEnv, () => post("login", {
      email: "alex@example.com",
      password: "StrongPass1!"
    }));
    const setCookie = response.headers.get("set-cookie");

    assert.equal(response.status, 200);
    assert.match(setCookie, /;\s*Path=\/api(?:;|$)/i);
    if (expectSecure) {
      assert.match(setCookie, /;\s*Secure(?:;|$)/i);
    } else {
      assert.doesNotMatch(setCookie, /;\s*Secure(?:;|$)/i);
    }
  }
});

test("current-user endpoint requires a valid session and returns the persisted role", async () => {
  const anonymous = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(anonymous.status, 401);

  const token = jwt.sign({ sub: "user-1", role: "admin", ver: 0 }, jwtSecret, { expiresIn: "1d" });
  const authenticated = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: `opsrelay_token=${token}` }
  });
  assert.equal(authenticated.status, 200);
  assert.equal((await authenticated.json()).user.role, "developer");

  const invalid = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { cookie: "opsrelay_token=not-a-jwt" }
  });
  assert.equal(invalid.status, 401);
});

test("logout clears the authentication cookie", async () => {
  const { cookie, response } = await withNodeEnv("production", async () => {
    const login = await post("login", {
      email: "alex@example.com",
      password: "StrongPass1!"
    });
    const cookie = sessionCookie(login);
    const response = await fetch(`${baseUrl}/api/auth/logout`, {
      method: "POST",
      headers: { cookie }
    });
    return { cookie, response };
  });
  const clearedCookie = response.headers.get("set-cookie");

  assert.equal(response.status, 200);
  assert.match(clearedCookie, /Expires=Thu, 01 Jan 1970/i);
  assert.doesNotMatch(clearedCookie, /Max-Age=86400/i);
  assert.match(clearedCookie, /;\s*Path=\/api(?:;|$)/i);
  assert.match(clearedCookie, /;\s*HttpOnly(?:;|$)/i);
  assert.match(clearedCookie, /;\s*Secure(?:;|$)/i);
  assert.match(clearedCookie, /;\s*SameSite=Strict(?:;|$)/i);
  assert.doesNotMatch(clearedCookie, /;\s*Domain=/i);

  const staleSession = await fetch(`${baseUrl}/api/auth/me`, { headers: { cookie } });
  assert.equal(staleSession.status, 401);
});

test("role middleware supports all roles and denies authenticated users without the required role", async () => {
  const app = express();
  app.use(cookieParser());
  const { authenticate, authorize } = createAuthMiddleware({ User, jwtSecret });
  const roles = ["admin", "developer", "tester", "responder"];
  for (const role of roles) {
    app.get(`/${role}`, authenticate, authorize(role), (_request, response) => {
      response.sendStatus(204);
    });
  }
  app.use((error, _request, response, _next) => {
    response.status(error.status ?? 500).json({ error: error.message });
  });
  const roleServer = app.listen(0);
  await new Promise((resolve) => roleServer.once("listening", resolve));

  try {
    const origin = `http://127.0.0.1:${roleServer.address().port}`;
    for (const role of roles) {
      const id = `role-${role}`;
      const email = `${role}@example.com`;
      users.set(email, { id, _id: id, name: role, email, role });
      const token = jwt.sign({ sub: id, role, ver: 0 }, jwtSecret);
      const allowed = await fetch(`${origin}/${role}`, {
        headers: { cookie: `opsrelay_token=${token}` }
      });
      assert.equal(allowed.status, 204, `${role} should be authorized for its role`);
    }

    users.set("other-developer@example.com", {
      id: "other-developer",
      _id: "other-developer",
      name: "Developer",
      email: "other-developer@example.com",
      role: "developer",
      tokenVersion: 0
    });
    const developerToken = jwt.sign({ sub: "other-developer", role: "admin", ver: 0 }, jwtSecret);
    const denied = await fetch(`${origin}/admin`, {
      headers: { cookie: `opsrelay_token=${developerToken}` }
    });
    assert.equal(denied.status, 403);
  } finally {
    await new Promise((resolve, reject) => {
      roleServer.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
