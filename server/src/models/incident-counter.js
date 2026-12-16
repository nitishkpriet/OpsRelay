import mongoose from "mongoose";

const incidentCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    sequence: { type: Number, default: 0, min: 0, required: true }
  },
  { versionKey: false }
);

export const IncidentCounter = mongoose.models.IncidentCounter ??
  mongoose.model("IncidentCounter", incidentCounterSchema);
