import mongoose from "mongoose";

const contextNoteSchema = new mongoose.Schema(
  {
    body: { type: String, required: true, trim: true, maxlength: 5000 },
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    authorName: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const contextActivitySchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    message: { type: String, required: true, maxlength: 500 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const sourceSnapshotSchema = new mongoose.Schema(
  {
    bugId: { type: String, required: true, immutable: true },
    title: { type: String, required: true, immutable: true },
    description: { type: String, required: true, immutable: true },
    reproductionSteps: { type: [String], required: true, immutable: true },
    expectedResult: { type: String, required: true, immutable: true },
    actualResult: { type: String, required: true, immutable: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    reporterName: { type: String, required: true, immutable: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assigneeName: { type: String, default: null },
    bugCreatedAt: { type: Date, required: true, immutable: true },
    bugUpdatedAt: { type: Date, required: true, immutable: true }
  },
  { _id: false }
);

const contextPackageSchema = new mongoose.Schema(
  {
    bug: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bug",
      required: true,
      unique: true,
      immutable: true
    },
    source: { type: sourceSnapshotSchema, required: true },
    evidenceReferences: {
      type: [{ type: String, trim: true, maxlength: 2048 }],
      default: [],
      validate: {
        validator: (references) => references.length <= 20 && references.every(Boolean),
        message: "Provide no more than 20 non-empty evidence references"
      }
    },
    investigationNotes: { type: [contextNoteSchema], default: [] },
    completedTasks: {
      type: [{ type: String, trim: true, maxlength: 500 }],
      default: [],
      validate: {
        validator: (tasks) => tasks.length <= 50 && tasks.every(Boolean),
        message: "Provide no more than 50 non-empty completed tasks"
      }
    },
    pendingTasks: {
      type: [{ type: String, trim: true, maxlength: 500 }],
      default: [],
      validate: {
        validator: (tasks) => tasks.length <= 50 && tasks.every(Boolean),
        message: "Provide no more than 50 non-empty pending tasks"
      }
    },
    relevantActivity: { type: [contextActivitySchema], default: [] },
    ready: { type: Boolean, default: false, required: true },
    readyAt: { type: Date, default: null },
    readyBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true }
);

contextPackageSchema.index({ bug: 1 }, { unique: true });

export const ContextPackage = mongoose.models.ContextPackage ??
  mongoose.model("ContextPackage", contextPackageSchema);
