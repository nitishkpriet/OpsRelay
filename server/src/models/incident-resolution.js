import mongoose from "mongoose";

const incidentResolutionSchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true,
      immutable: true,
      index: true
    },
    resolver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true
    },
    resolverName: { type: String, required: true, immutable: true },
    summary: { type: String, required: true, trim: true, maxlength: 5000, immutable: true },
    rootCause: { type: String, required: true, trim: true, maxlength: 5000, immutable: true },
    correctiveActions: {
      type: [{ type: String, trim: true, maxlength: 1000 }],
      required: true,
      immutable: true,
      validate: {
        validator: (actions) => actions.length > 0 && actions.length <= 50 && actions.every(Boolean),
        message: "Provide between 1 and 50 non-empty corrective actions"
      }
    },
    evidenceReferences: {
      type: [{ type: String, trim: true, maxlength: 2048 }],
      default: [],
      immutable: true,
      validate: {
        validator: (references) => references.length <= 20 && references.every(Boolean),
        message: "Provide no more than 20 non-empty evidence references"
      }
    }
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

incidentResolutionSchema.index({ incident: 1, createdAt: -1 });

export const IncidentResolution = mongoose.models.IncidentResolution ??
  mongoose.model("IncidentResolution", incidentResolutionSchema);
