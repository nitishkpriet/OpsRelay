import { Router } from "express";
import { createBugController } from "../controllers/bug-controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { Bug } from "../models/bug.js";
import { User } from "../models/user.js";
import { createBugService } from "../services/bug-service.js";

export function createBugRouter({
  bugModel = Bug,
  userModel = User,
  jwtSecret = process.env.JWT_SECRET
} = {}) {
  const router = Router();
  const { authenticate } = createAuthMiddleware({ User: userModel, jwtSecret });
  const service = createBugService({ Bug: bugModel, User: userModel });
  const controller = createBugController({ service });

  router.use(authenticate);
  router.get("/developers", controller.listDevelopers);
  router.get("/", controller.list);
  router.post("/", controller.create);
  router.get("/:bugId", controller.get);
  router.patch("/:bugId", controller.update);
  router.post("/:bugId/assignee", controller.assign);
  router.post("/:bugId/status", controller.changeStatus);
  router.post("/:bugId/notes", controller.addNote);

  return router;
}
