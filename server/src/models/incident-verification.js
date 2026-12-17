import mongoose from "mongoose";

export const INCIDENT_VERIFICATION_RESULTS = ["Pass", "Fail"];

const incidentVerificationSchema = new mongoose.Schema(
  {
    incident: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Incident",
      required: true,
      immutable: true,
      index: true
    },
    resolution: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "IncidentResolution",
      required: true,
      immutable: true
    },
    verifier: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true
    },
    verifierName: { type: String, required: true, immutable: true },
    result: {
      type: String,
      enum: INCIDENT_VERIFICATION_RESULTS,
      required: true,
      immutable: true
    },
    comments: { type: String, required: true, trim: true, maxlength: 5000, immutable: true },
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

incidentVerificationSchema.index({ incident: 1, createdAt: -1 });
incidentVerificationSchema.index({ resolution: 1 }, { unique: true });

export const IncidentVerification = mongoose.models.IncidentVerification ??
  mongoose.model("IncidentVerification", incidentVerificationSchema);
