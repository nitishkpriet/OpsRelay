import mongoose from "mongoose";

export const INVESTIGATION_TASK_STATUSES = [
  "pending",
  "in-progress",
  "completed"
];

const incidentTaskSchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true,
      index: true
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", trim: true, maxlength: 5000 },
    status: {
      type: String,
      enum: INVESTIGATION_TASK_STATUSES,
      default: "pending",
      required: true
    },
    assignee: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    assigneeName: { type: String, default: null },
    assignedAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    createdByName: { type: String, required: true },
    completedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

incidentTaskSchema.index({ incident: 1, status: 1, updatedAt: -1 });

export const IncidentTask = mongoose.models.IncidentTask ??
  mongoose.model("IncidentTask", incidentTaskSchema);
