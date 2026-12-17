import jwt from "jsonwebtoken";

const allowedRoles = new Set(["admin", "developer", "tester", "responder"]);

function unauthorized(response) {
  response.status(401).json({ error: { message: "Authentication required" } });
}

export function createAuthMiddleware({ User, jwtSecret }) {
  if (!jwtSecret) {
    throw new Error("JWT_SECRET must be set before using authentication");
  }

  const authenticate = async (request, response, next) => {
    const token = request.cookies?.opsrelay_token;
    if (!token) {
      unauthorized(response);
      return;
    }

    try {
      const payload = jwt.verify(token, jwtSecret);
      if (typeof payload !== "object" || typeof payload.sub !== "string" ||
          !Number.isInteger(payload.ver)) {
        unauthorized(response);
        return;
      }
      const userQuery = User.findById(payload.sub);
      const user = typeof userQuery.select === "function"
        ? await userQuery.select("+tokenVersion")
        : await userQuery;
      if (!user || payload.ver !== (user.tokenVersion ?? 0)) {
        unauthorized(response);
        return;
      }
      request.user = {
        id: user.id ?? user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role
      };
      next();
    } catch (error) {
      if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
        unauthorized(response);
        return;
      }
      next(error);
    }
  };

  const authorize = (...roles) => (request, response, next) => {
    if (!roles.length || roles.some((role) => !allowedRoles.has(role))) {
      next(new Error("Authorization middleware was configured with invalid roles"));
      return;
    }
    if (!request.user) {
      unauthorized(response);
      return;
    }
    if (!roles.includes(request.user.role)) {
      response.status(403).json({ error: { message: "Insufficient permissions" } });
      return;
    }
    next();
  };

  return { authenticate, authorize };
}
