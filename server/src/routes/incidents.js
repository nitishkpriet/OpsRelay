import { Router } from "express";
import { createIncidentController } from "../controllers/incident-controller.js";
import { createAuthMiddleware } from "../middleware/auth.js";
import { Bug } from "../models/bug.js";
import { ContextPackage } from "../models/context-package.js";
import { Incident } from "../models/incident.js";
import { IncidentActivity } from "../models/incident-activity.js";
import { IncidentCounter } from "../models/incident-counter.js";
import { IncidentHandover } from "../models/incident-handover.js";
import { IncidentResolution } from "../models/incident-resolution.js";
import { IncidentTask } from "../models/incident-task.js";
import { IncidentVerification } from "../models/incident-verification.js";
import { User } from "../models/user.js";
import { createIncidentService } from "../services/incident-service.js";

export function createIncidentRouter({
  incidentModel = Incident,
  incidentCounterModel = IncidentCounter,
  incidentActivityModel = IncidentActivity,
  incidentTaskModel = IncidentTask,
  incidentHandoverModel = IncidentHandover,
  incidentResolutionModel = IncidentResolution,
  incidentVerificationModel = IncidentVerification,
  bugModel = Bug,
  contextPackageModel = ContextPackage,
  userModel = User,
  jwtSecret = process.env.JWT_SECRET,
  transactionRunner,
  idFactory
} = {}) {
  const router = Router();
  const { authenticate } = createAuthMiddleware({ User: userModel, jwtSecret });
  const service = createIncidentService({
    Incident: incidentModel,
    IncidentCounter: incidentCounterModel,
    IncidentActivity: incidentActivityModel,
    IncidentTask: incidentTaskModel,
    IncidentHandover: incidentHandoverModel,
    IncidentResolution: incidentResolutionModel,
    IncidentVerification: incidentVerificationModel,
    Bug: bugModel,
    ContextPackage: contextPackageModel,
    User: userModel,
    transactionRunner,
    idFactory
  });
  const controller = createIncidentController({ service });

  router.use(authenticate);
  router.get("/", controller.list);
  router.post("/", controller.create);
  router.get("/from-bug/:bugId", controller.getBySourceBug);
  router.post("/from-bug/:bugId", controller.escalate);
  router.get("/:incidentId/eligible-responders", controller.listEligibleResponders);
  router.post("/:incidentId/responders", controller.addResponder);
  router.delete("/:incidentId/responders/:userId", controller.removeResponder);
  router.patch("/:incidentId/owner", controller.changeOwner);
  router.patch("/:incidentId/status", controller.changeStatus);
  router.post("/:incidentId/reopen", controller.reopen);
  router.get("/:incidentId/resolutions", controller.resolutions);
  router.post("/:incidentId/resolutions", controller.createResolution);
  router.post(
    "/:incidentId/resolutions/:resolutionId/verifications",
    controller.createVerification
  );
  router.post("/:incidentId/updates", controller.addInvestigationUpdate);
  router.get("/:incidentId/tasks", controller.listTasks);
  router.post("/:incidentId/tasks", controller.createTask);
  router.patch("/:incidentId/tasks/:taskId", controller.updateTask);
  router.get("/:incidentId/timeline", controller.timeline);
  router.get("/:incidentId/handovers", controller.handovers);
  router.post("/:incidentId/handovers", controller.createHandover);
  router.get("/:incidentId", controller.get);

  return router;
}
