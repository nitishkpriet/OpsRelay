import mongoose from "mongoose";

const incidentHandoverSchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true,
      index: true
    },
    outgoingResponder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    outgoingResponderName: { type: String, required: true },
    incomingResponder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },
    incomingResponderName: { type: String, required: true },
    summary: { type: String, required: true, trim: true, maxlength: 5000 },
    currentState: { type: String, required: true, trim: true, maxlength: 5000 },
    risks: {
      type: [{ type: String, trim: true, maxlength: 1000 }],
      default: [],
      validate: {
        validator: (items) => items.length <= 50 && items.every(Boolean),
        message: "Provide no more than 50 non-empty risks"
      }
    },
    nextSteps: {
      type: [{ type: String, trim: true, maxlength: 1000 }],
      default: [],
      validate: {
        validator: (items) => items.length <= 50 && items.every(Boolean),
        message: "Provide no more than 50 non-empty next steps"
      }
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    createdByName: { type: String, required: true }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

incidentHandoverSchema.index({ incident: 1, createdAt: -1 });

export const IncidentHandover = mongoose.models.IncidentHandover ??
  mongoose.model("IncidentHandover", incidentHandoverSchema);
