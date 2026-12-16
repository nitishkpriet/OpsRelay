import mongoose from "mongoose";

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) {
    throw new Error("MONGODB_URI must be set before starting the API");
  }

  await mongoose.connect(uri);
}
