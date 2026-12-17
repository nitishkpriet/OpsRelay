import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import { createAuthController } from "../controllers/auth-controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { createAuthService } from "../services/auth-service.js";

export function createAuthRouter({ User, jwtSecret }) {
  const router = Router();
  const service = createAuthService({ User, jwt, jwtSecret });
  const { authenticate } = createAuthMiddleware({ User, jwtSecret });
  const controller = createAuthController({ service });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false
  });
  const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false
  });

  router.post("/register", registrationLimiter, controller.register);
  router.post("/login", loginLimiter, controller.login);
  router.get("/me", authenticate, controller.currentUser);
  router.post("/logout", authenticate, controller.logout);

  return router;
}
