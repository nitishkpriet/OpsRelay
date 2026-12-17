import mongoose from "mongoose";

export async function connectDatabase(uri = process.env.MONGODB_URI) {
  if (!uri) {
    throw new Error("MONGODB_URI must be set before starting the API");
  }

  await mongoose.connect(uri);
}

export async function assertTransactionCapableTopology(connection = mongoose.connection) {
  if (!connection.db) {
    throw new Error("MongoDB must be connected before checking transaction support");
  }

  const hello = await connection.db.admin().command({ hello: 1 });
  const isReplicaSet = typeof hello.setName === "string";
  const isSharded = hello.msg === "isdbgrid";
  const minimumWireVersion = isSharded ? 8 : 7;

  if (
    (!isReplicaSet && !isSharded) ||
    !Number.isInteger(hello.maxWireVersion) ||
    hello.maxWireVersion < minimumWireVersion
  ) {
    throw new Error(
      "MongoDB transactions require a supported replica set or sharded cluster"
    );
  }
}
