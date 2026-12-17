import mongoose from "mongoose";

export const INCIDENT_SEVERITIES = ["SEV-1", "SEV-2", "SEV-3", "SEV-4"];
export const INCIDENT_STATUSES = [
  "Open",
  "Investigating",
  "Mitigated",
  "Resolved",
  "Closed"
];

const sourceBugSnapshotSchema = new mongoose.Schema(
  {
    bugId: { type: String, required: true },
    title: { type: String, required: true },
    description: { type: String, required: true },
    reproductionSteps: { type: [String], required: true },
    expectedResult: { type: String, required: true },
    actualResult: { type: String, required: true },
    severity: { type: String, required: true },
    priority: { type: String, required: true },
    status: { type: String, required: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reporterName: { type: String, required: true },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assigneeName: { type: String, default: null },
    bugCreatedAt: { type: Date, required: true },
    bugUpdatedAt: { type: Date, required: true }
  },
  { _id: false }
);

const contextNoteSchema = new mongoose.Schema(
  {
    body: { type: String, required: true },
    author: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    authorName: { type: String, required: true },
    createdAt: { type: Date, required: true }
  },
  { _id: true }
);

const contextActivitySchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    message: { type: String, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    createdAt: { type: Date, required: true }
  },
  { _id: true }
);

const contextSnapshotSchema = new mongoose.Schema(
  {
    capturedAt: { type: Date, required: true },
    readyAt: { type: Date, default: null },
    source: { type: sourceBugSnapshotSchema, required: true },
    evidenceReferences: { type: [String], default: [] },
    investigationNotes: { type: [contextNoteSchema], default: [] },
    completedTasks: { type: [String], default: [] },
    pendingTasks: { type: [String], default: [] },
    relevantActivity: { type: [contextActivitySchema], default: [] }
  },
  { _id: false, id: false }
);

const responderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    name: { type: String, required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    assignedByName: { type: String, required: true },
    assignedAt: { type: Date, default: Date.now, required: true }
  },
  { _id: true }
);

const incidentSchema = new mongoose.Schema(
  {
    incidentId: {
      type: String,
      unique: true,
      required: true,
      immutable: true
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 10000 },
    severity: { type: String, enum: INCIDENT_SEVERITIES, required: true },
    impact: { type: String, required: true, trim: true, maxlength: 5000 },
    affectedServices: {
      type: [{ type: String, trim: true, maxlength: 200 }],
      required: true,
      validate: {
        validator: (services) =>
          services.length > 0 && services.length <= 30 && services.every(Boolean),
        message: "Provide between 1 and 30 non-empty affected services"
      }
    },
    status: { type: String, enum: INCIDENT_STATUSES, default: "Open", required: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reporterName: { type: String, required: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    ownerName: { type: String, default: null },
    responders: { type: [responderSchema], default: [] },
    sourceBug: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Bug",
      immutable: true
    },
    sourceBugId: { type: String, immutable: true },
    contextPackage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ContextPackage",
      immutable: true
    },
    contextSnapshot: {
      type: contextSnapshotSchema,
      immutable: true
    },
    activeResolution: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "IncidentResolution",
      default: null
    },
    activeVerification: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "IncidentVerification",
      default: null
    },
    investigationUpdateRequired: { type: Boolean, default: false }
  },
  { timestamps: true }
);

incidentSchema.index({ incidentId: 1 }, { unique: true });
incidentSchema.index({ status: 1, updatedAt: -1 });
incidentSchema.index({ severity: 1, updatedAt: -1 });
incidentSchema.index({ reporter: 1, updatedAt: -1 });
incidentSchema.index({ "responders.user": 1, updatedAt: -1 });
incidentSchema.index(
  { sourceBug: 1 },
  { unique: true, sparse: true, name: "unique_incident_source_bug" }
);

export const Incident = mongoose.models.Incident ??
  mongoose.model("Incident", incidentSchema);
