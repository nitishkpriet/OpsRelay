import "dotenv/config";
import { createApp } from "./app.js";
import {
  assertTransactionCapableTopology,
  connectDatabase
} from "./config/database.js";
import { Incident } from "./models/incident.js";
import { IncidentActivity } from "./models/incident-activity.js";
import { IncidentCounter } from "./models/incident-counter.js";
import { IncidentResolution } from "./models/incident-resolution.js";
import { IncidentVerification } from "./models/incident-verification.js";

const port = Number(process.env.PORT ?? 3000);

try {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters before starting the API");
  }
  await connectDatabase();
  await assertTransactionCapableTopology();
  await Incident.createIndexes();
  await IncidentActivity.createIndexes();
  await IncidentResolution.createIndexes();
  await IncidentVerification.createIndexes();
  try {
    await IncidentCounter.updateOne(
      { _id: "incident" },
      { $setOnInsert: { sequence: 0 } },
      { upsert: true }
    );
  } catch (error) {
    if (error?.code !== 11000 || !(await IncidentCounter.exists({ _id: "incident" }))) {
      throw error;
    }
  }

  createApp().listen(port, () => {
    console.log(`OpsRelay API listening on port ${port}`);
  });
} catch (error) {
  console.error("Failed to start OpsRelay API:", error);
  process.exitCode = 1;
}
