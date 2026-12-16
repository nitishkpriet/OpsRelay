import { createApp } from "./app.js";
import { connectDatabase } from "./config/database.js";

const port = Number(process.env.PORT ?? 3000);

try {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters before starting the API");
  }
  await connectDatabase();

  createApp().listen(port, () => {
    console.log(`OpsRelay API listening on port ${port}`);
  });
} catch (error) {
  console.error("Failed to start OpsRelay API:", error);
  process.exitCode = 1;
}
