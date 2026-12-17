import assert from "node:assert/strict";
import { test } from "node:test";
import { assertTransactionCapableTopology } from "../src/config/database.js";

function fakeConnection(hello) {
  return {
    db: {
      admin: () => ({
        command: async () => hello
      })
    }
  };
}

test("transaction topology accepts supported replica sets and sharded clusters", async () => {
  await assertTransactionCapableTopology(fakeConnection({
    setName: "opsrelay-rs",
    maxWireVersion: 25
  }));
  await assertTransactionCapableTopology(fakeConnection({
    msg: "isdbgrid",
    maxWireVersion: 25
  }));
});

test("transaction topology rejects standalone and unsupported MongoDB deployments", async () => {
  await assert.rejects(
    assertTransactionCapableTopology(fakeConnection({ maxWireVersion: 25 })),
    /replica set or sharded cluster/
  );
  await assert.rejects(
    assertTransactionCapableTopology(fakeConnection({
      setName: "old-rs",
      maxWireVersion: 6
    })),
    /replica set or sharded cluster/
  );
});
