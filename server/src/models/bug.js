import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

export const BUG_SEVERITIES = ["Low", "Medium", "High", "Critical"];
export const BUG_PRIORITIES = ["P1", "P2", "P3", "P4"];
export const BUG_STATUSES = [
  "Open",
  "Assigned",
  "In Progress",
  "Fixed",
  "Ready for QA",
  "Closed",
  "Reopened"
];

const noteSchema = new mongoose.Schema(
  {
    body: { type: String, required: true, maxlength: 5000 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    authorName: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const activitySchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    message: { type: String, required: true, maxlength: 500 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const bugSchema = new mongoose.Schema(
  {
    bugId: {
      type: String,
      unique: true,
      required: true,
      immutable: true,
      default: () => `BUG-${randomUUID().toUpperCase()}`
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 10000 },
    reproductionSteps: {
      type: [{ type: String, trim: true, maxlength: 2000 }],
      required: true,
      validate: {
        validator: (steps) => steps.length > 0 && steps.length <= 50 && steps.every(Boolean),
        message: "Provide between 1 and 50 non-empty reproduction steps"
      }
    },
    expectedResult: { type: String, required: true, trim: true, maxlength: 5000 },
    actualResult: { type: String, required: true, trim: true, maxlength: 5000 },
    severity: { type: String, enum: BUG_SEVERITIES, required: true },
    priority: { type: String, enum: BUG_PRIORITIES, required: true },
    status: { type: String, enum: BUG_STATUSES, default: "Open", required: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reporterName: { type: String, required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assigneeName: { type: String, default: null },
    evidenceReferences: {
      type: [{ type: String, trim: true, maxlength: 2048 }],
      default: [],
      validate: {
        validator: (references) => references.length <= 20 && references.every(Boolean),
        message: "Provide no more than 20 non-empty evidence references"
      }
    },
    investigationNotes: { type: [noteSchema], default: [] },
    activity: { type: [activitySchema], default: [] }
  },
  { timestamps: true }
);

bugSchema.index({ bugId: 1 }, { unique: true });
bugSchema.index({ status: 1, updatedAt: -1 });
bugSchema.index({ assignee: 1, updatedAt: -1 });

export const Bug = mongoose.models.Bug ?? mongoose.model("Bug", bugSchema);
