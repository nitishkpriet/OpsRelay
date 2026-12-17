import bcrypt from "bcryptjs";

const roles = new Set(["admin", "developer", "tester", "responder"]);
const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,128}$/;

function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function publicUser(user) {
  return {
    id: user.id ?? user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role
  };
}

export function createAuthService({ User, jwt, jwtSecret }) {
  if (!jwtSecret) {
    throw new Error("JWT_SECRET must be set before using authentication");
  }

  return {
    async register({ name, email, password }) {
      const cleanName = typeof name === "string" ? name.trim() : "";
      const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      if (!cleanName || cleanName.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw createHttpError(400, "A valid name and email are required");
      }
      if (typeof password !== "string" || !passwordPattern.test(password)) {
        throw createHttpError(
          400,
          "Password must be 8-128 characters and include uppercase, lowercase, number, and symbol"
        );
      }

      const existing = await User.findOne({ email: cleanEmail });
      if (existing) {
        throw createHttpError(409, "An account with this email already exists");
      }

      const hashedPassword = await bcrypt.hash(password, 12);
      let user;
      try {
        user = await User.create({
          name: cleanName,
          email: cleanEmail,
          password: hashedPassword,
          role: "developer"
        });
      } catch (error) {
        if (error?.code === 11000) {
          throw createHttpError(409, "An account with this email already exists");
        }
        throw error;
      }

      return this.createSession(user);
    },

    async login({ email, password }) {
      const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
      const user = cleanEmail
        ? await User.findOne({ email: cleanEmail }).select("+password +tokenVersion")
        : null;
      if (!user || typeof password !== "string" || !(await bcrypt.compare(password, user.password))) {
        throw createHttpError(401, "Invalid email or password");
      }

      return this.createSession(user);
    },

    createSession(user) {
      if (!roles.has(user.role)) {
        throw new Error("User has an invalid role");
      }
      const safeUser = publicUser(user);
      const token = jwt.sign(
        { sub: safeUser.id, role: safeUser.role, ver: user.tokenVersion ?? 0 },
        jwtSecret,
        { expiresIn: "1d" }
      );
      return { user: safeUser, token };
    },

    async revokeSessions(userId) {
      await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    }
  };
}
