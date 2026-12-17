import "dotenv/config";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { User } from "../src/models/user.js";

const localMongoUri = "mongodb://127.0.0.1:27017/opsrelay?replicaSet=rs0";
const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,128}$/;
const seedableRoles = new Set(["admin", "responder"]);

export class SeedAccountError extends Error {}

function assertSeedableRole(role) {
  if (!seedableRoles.has(role)) {
    throw new SeedAccountError("Only Admin and Responder accounts can be provisioned by this script");
  }
}

function roleLabel(role) {
  return role === "admin" ? "Admin" : "Responder";
}

export function validateSeedTarget(env, role = "admin") {
  assertSeedableRole(role);
  const label = roleLabel(role);
  if (env.NODE_ENV !== "development") {
    throw new SeedAccountError(`${label} seeding requires NODE_ENV=development`);
  }
  if (env.MONGODB_URI !== localMongoUri) {
    throw new SeedAccountError(`${label} seeding is restricted to the configured local OpsRelay database`);
  }
}

export function readSeedCredentials(env, role = "admin") {
  assertSeedableRole(role);
  const prefix = `OPSRELAY_${role.toUpperCase()}`;
  const label = roleLabel(role);
  const name = typeof env[`${prefix}_NAME`] === "string"
    ? env[`${prefix}_NAME`].trim()
    : `Local ${label}`;
  const email = typeof env[`${prefix}_EMAIL`] === "string"
    ? env[`${prefix}_EMAIL`].trim().toLowerCase()
    : "";
  const password = env[`${prefix}_PASSWORD`];

  if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new SeedAccountError(`A valid ${prefix}_EMAIL and name are required`);
  }
  if (typeof password !== "string" || !passwordPattern.test(password)) {
    throw new SeedAccountError(
      `${prefix}_PASSWORD must be 8-128 characters and include uppercase, lowercase, number, and symbol`
    );
  }

  return { name, email, password };
}

async function findExistingRoleAccount(UserModel, email, role) {
  const existing = await UserModel.findOne({ email });
  if (existing && existing.role !== role) {
    if (role === "admin") {
      throw new SeedAccountError("That email already belongs to a non-admin account; refusing to promote it");
    }
    throw new SeedAccountError("That email already belongs to a different role; refusing to change it");
  }
  return existing;
}

export async function ensureRoleAccount({ UserModel, name, email, password, role }) {
  assertSeedableRole(role);
  const existing = await findExistingRoleAccount(UserModel, email, role);
  if (existing) return { created: false };

  const hashedPassword = await bcrypt.hash(password, 12);
  try {
    await UserModel.create({
      name,
      email,
      password: hashedPassword,
      role
    });
    return { created: true };
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const duplicate = await findExistingRoleAccount(UserModel, email, role);
    if (!duplicate) throw error;
    return { created: false };
  }
}

export function ensureAdminAccount(options) {
  return ensureRoleAccount({ ...options, role: "admin" });
}

export function ensureResponderAccount(options) {
  return ensureRoleAccount({ ...options, role: "responder" });
}

export async function runSeedRole({
  role,
  env = process.env,
  UserModel = User,
  connect = (uri) => mongoose.connect(uri),
  disconnect = () => mongoose.disconnect()
} = {}) {
  validateSeedTarget(env, role);
  const credentials = readSeedCredentials(env, role);
  await connect(env.MONGODB_URI);
  try {
    return await ensureRoleAccount({ UserModel, ...credentials, role });
  } finally {
    await disconnect();
  }
}

export function runSeedAdmin(options = {}) {
  return runSeedRole({ ...options, role: "admin" });
}

export function runSeedResponder(options = {}) {
  return runSeedRole({ ...options, role: "responder" });
}

async function main() {
  const result = await runSeedAdmin();
  console.info(result.created
    ? "Local Admin account created."
    : "An Admin account with that email already exists; it was left unchanged.");
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error) => {
    console.error(error instanceof SeedAccountError
      ? error.message
      : "Admin seeding failed; credentials were not printed.");
    process.exitCode = 1;
  });
}
