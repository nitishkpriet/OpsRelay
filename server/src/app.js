import express from "express";
import cookieParser from "cookie-parser";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found-handler.js";
import { Bug } from "./models/bug.js";
import { ContextPackage } from "./models/context-package.js";
import { Incident } from "./models/incident.js";
import { IncidentActivity } from "./models/incident-activity.js";
import { IncidentCounter } from "./models/incident-counter.js";
import { IncidentHandover } from "./models/incident-handover.js";
import { IncidentResolution } from "./models/incident-resolution.js";
import { IncidentTask } from "./models/incident-task.js";
import { IncidentVerification } from "./models/incident-verification.js";
import { User } from "./models/user.js";
import { createAuthRouter } from "./routes/auth.js";
import { createBugRouter } from "./routes/bugs.js";
import { createContextPackageRouter } from "./routes/context-packages.js";
import { createIncidentRouter } from "./routes/incidents.js";
import { healthRouter } from "./routes/health.js";

export function createApp({
  bugModel = Bug,
  contextPackageModel = ContextPackage,
  incidentModel = Incident,
  incidentCounterModel = IncidentCounter,
  incidentActivityModel = IncidentActivity,
  incidentTaskModel = IncidentTask,
  incidentHandoverModel = IncidentHandover,
  incidentResolutionModel = IncidentResolution,
  incidentVerificationModel = IncidentVerification,
  transactionRunner,
  userModel = User,
  jwtSecret = process.env.JWT_SECRET
} = {}) {
  const app = express();

  app.use(express.json());
  app.use(cookieParser());
  app.use("/api", healthRouter);
  app.use("/api/auth", createAuthRouter({ User: userModel, jwtSecret }));
  app.use("/api/bugs", createBugRouter({
    bugModel,
    contextPackageModel,
    userModel,
    jwtSecret,
    transactionRunner
  }));
  app.use("/api/context-packages/bugs", createContextPackageRouter({
    contextPackageModel,
    bugModel,
    userModel,
    jwtSecret
  }));
  app.use("/api/incidents", createIncidentRouter({
    incidentModel,
    incidentCounterModel,
    incidentActivityModel,
    incidentTaskModel,
    incidentHandoverModel,
    incidentResolutionModel,
    incidentVerificationModel,
    bugModel,
    contextPackageModel,
    userModel,
    jwtSecret,
    transactionRunner
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
