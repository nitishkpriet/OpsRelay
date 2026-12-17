import { Router } from "express";
import { createContextPackageController } from "../controllers/context-package-controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { Bug } from "../models/bug.js";
import { ContextPackage } from "../models/context-package.js";
import { User } from "../models/user.js";
import { createContextPackageService } from "../services/context-package-service.js";

export function createContextPackageRouter({
  contextPackageModel = ContextPackage,
  bugModel = Bug,
  userModel = User,
  jwtSecret = process.env.JWT_SECRET
} = {}) {
  const router = Router();
  const { authenticate } = createAuthMiddleware({ User: userModel, jwtSecret });
  const service = createContextPackageService({
    ContextPackage: contextPackageModel,
    Bug: bugModel
  });
  const controller = createContextPackageController({ service });

  router.use(authenticate);
  router.post("/:bugId", controller.create);
  router.get("/:bugId/validate", controller.validate);
  router.get("/:bugId", controller.get);
  router.patch("/:bugId", controller.update);

  return router;
}
