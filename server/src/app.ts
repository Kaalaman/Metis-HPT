import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { openDb } from "./db.ts";

const ROOT_DIR = resolve(import.meta.dirname, "../..");

const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, "package.json"), "utf8")) as {
  version: string;
};

export interface AppOptions {
  /** Ordner für die SQLite-Datei. Standard: DATA_DIR bzw. ./data */
  dataDir?: string;
  logger?: boolean;
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });

  const db = openDb(options.dataDir);
  app.addHook("onClose", async () => {
    db.close();
  });

  app.get("/api/health", async () => ({
    ok: true,
    version: pkg.version,
    schemaVersion: db.schemaVersion(),
  }));

  await app.register(fastifyStatic, { root: resolve(ROOT_DIR, "web") });

  return app;
}
