import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildApp } from "../src/app.ts";
import { SCHEMA_VERSION } from "../src/db.ts";

test("GET /api/health meldet ok, Version und Schema-Stand", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "metis-test-"));
  const previous = process.env["DATA_DIR"];
  process.env["DATA_DIR"] = dataDir;

  const app = await buildApp({ seedDir: false });
  t.after(async () => {
    await app.close();
    if (previous === undefined) delete process.env["DATA_DIR"];
    else process.env["DATA_DIR"] = previous;
    rmSync(dataDir, { recursive: true, force: true });
  });

  const response = await app.inject({ method: "GET", url: "/api/health" });

  assert.equal(response.statusCode, 200);
  const body = response.json() as { ok: boolean; version: string; schemaVersion: number };
  assert.equal(body.ok, true);
  assert.equal(body.schemaVersion, SCHEMA_VERSION);
  assert.match(body.version, /^\d+\.\d+\.\d+/);
  assert.ok(existsSync(join(dataDir, "metis.sqlite")), "SQLite-Datei wurde angelegt");
});
