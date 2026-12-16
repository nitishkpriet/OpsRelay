import express from "express";
import cookieParser from "cookie-parser";
import { errorHandler } from "./middleware/error-handler.js";
import { notFoundHandler } from "./middleware/not-found-handler.js";
import { Bug } from "./models/bug.js";
import { User } from "./models/user.js";
import { createAuthRouter } from "./routes/auth.js";
import { createBugRouter } from "./routes/bugs.js";
import { createContextPackageRouter } from "./routes/context-packages.js";
import { healthRouter } from "./routes/health.js";

export function createApp({
  bugModel = Bug,
  contextPackageModel,
  userModel = User,
  jwtSecret = process.env.JWT_SECRET
} = {}) {
  const app = express();

  app.use(express.json());
  app.use(cookieParser());
  app.use("/api", healthRouter);
  app.use("/api/auth", createAuthRouter({ User: userModel, jwtSecret }));
  app.use("/api/bugs", createBugRouter({ bugModel, userModel, jwtSecret }));
  app.use("/api/context-packages/bugs", createContextPackageRouter({
    ...(contextPackageModel ? { contextPackageModel } : {}),
    bugModel,
    userModel,
    jwtSecret
  }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
