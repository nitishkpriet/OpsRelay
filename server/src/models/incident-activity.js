import mongoose from "mongoose";

export const INCIDENT_ACTIVITY_TYPES = [
  "created",
  "escalated",
  "status_changed",
  "reopened",
  "investigation_updated",
  "responder_assigned",
  "responder_removed",
  "owner_changed",
  "task_created",
  "task_updated",
  "handover"
];

const incidentActivitySchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true,
      index: true
    },
    type: { type: String, enum: INCIDENT_ACTIVITY_TYPES, required: true },
    message: { type: String, required: true, maxlength: 500 },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

incidentActivitySchema.index({ incident: 1, createdAt: -1 });

export const IncidentActivity = mongoose.models.IncidentActivity ??
  mongoose.model("IncidentActivity", incidentActivitySchema);
