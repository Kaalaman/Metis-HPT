import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { HealthDto } from "../../shared/api.ts";
import { LIMITS } from "../../shared/protocol.ts";
import { HttpError, sendError, type AppContext } from "./context.ts";
import { openDb } from "./db.ts";
import { libraryRoutes } from "./routes/library.ts";
import { projectRoutes } from "./routes/projects.ts";
import { prueflisteRoutes } from "./routes/pruefliste.ts";
import { todoRoutes } from "./routes/todo.ts";
import { einrichtungRoutes } from "./routes/einrichtung.ts";
import { fotoRoutes } from "./routes/fotos.ts";
import { raeumeFotosAuf } from "./store/fotos.ts";
import { verlegeregelnRoutes } from "./routes/verlegeregeln.ts";
import { wsRoutes } from "./routes/ws.ts";
import { importSeed } from "./seed.ts";
import { EINRICHTUNG_DATEI, importEinrichtungSeed } from "./store/einrichtung.ts";
import { importVerlegeregelnSeed, VERLEGEREGELN_DATEI } from "./store/verlegeregeln.ts";
import { createSyncHub } from "./sync/hub.ts";

const ROOT_DIR = resolve(import.meta.dirname, "../..");

const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, "package.json"), "utf8")) as {
  version: string;
};

export interface AppOptions {
  /** Ordner für die SQLite-Datei. Standard: DATA_DIR bzw. ./data */
  dataDir?: string;
  /** Ordner mit den Stammdaten der Bibliothek. Standard: server/seed. false = nichts einlesen. */
  seedDir?: string | false;
  /** Ordner mit der gebauten Oberfläche. Standard: web/dist */
  webDir?: string;
  /** Ordner mit offene-punkte.json und aenderungen.json für die Startseite. Standard: docs */
  docsDir?: string;
  logger?: boolean;
}

const NO_UI = `<!DOCTYPE html><html lang="de"><meta charset="utf-8"><title>Metis-HPT – Hausplaner</title>
<body style="font:16px system-ui;padding:2rem"><h1>Metis-HPT – Hausplaner</h1>
<p>Der Server läuft, aber die Oberfläche ist noch nicht gebaut. Bitte einmal <code>npm run build</code> ausführen und die Seite neu laden.</p></body></html>`;

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 64 * 1024 * 1024, // Import von Projektdateien
  });

  const db = openDb(options.dataDir);
  const hub = createSyncHub(db);
  const ctx: AppContext = { db, hub };

  app.addHook("onClose", async () => {
    hub.closeAll();
    db.close();
  });

  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) return sendError(reply, error);
    const status = "statusCode" in error && error.statusCode ? error.statusCode : 500;
    if (status >= 500) request.log.error(error);
    return sendError(
      reply,
      new HttpError(
        status,
        status >= 500 ? "internal" : "bad_request",
        status >= 500 ? "Interner Fehler." : error.message,
      ),
    );
  });

  const seedDir = options.seedDir ?? resolve(ROOT_DIR, "server/seed");
  if (seedDir !== false) {
    const seeded = importSeed(db, seedDir);
    if (
      seeded.materialien > 0 ||
      seeded.aufbauten > 0 ||
      seeded.aktualisiert > 0 ||
      seeded.entfallen.length > 0 ||
      seeded.fehler.length > 0
    ) {
      app.log.info(seeded, "Stammdaten der Bibliothek eingelesen");
    }
    // Nach den Materialien, damit unbekannte Materialzuordnungen richtig gemeldet werden.
    const regeln = importVerlegeregelnSeed(db, resolve(seedDir, VERLEGEREGELN_DATEI));
    if (
      regeln.neu > 0 ||
      regeln.aktualisiert > 0 ||
      regeln.entfallen.length > 0 ||
      regeln.fehler.length > 0 ||
      regeln.hinweise.length > 0
    ) {
      app.log.info(regeln, "Verlegeregeln eingelesen");
    }
    const einrichtung = importEinrichtungSeed(db, resolve(seedDir, EINRICHTUNG_DATEI));
    if (einrichtung.neu > 0 || einrichtung.aktualisiert > 0 || einrichtung.entfallen.length > 0 || einrichtung.fehler.length > 0) {
      app.log.info(einrichtung, "Einrichtung eingelesen");
    }
  }

  // Fotos liegen neben der Datenbank. Nicht mehr verwendete Dateien beim Start entfernen.
  const fotoOrdner = join(dirname(db.path), "fotos");
  try {
    const weg = raeumeFotosAuf(db, fotoOrdner);
    if (weg.fotos > 0 || weg.dateien > 0 || weg.bibVerknuepfungen > 0) app.log.info(weg, "Nicht mehr verwendete Fotos entfernt");
  } catch (error) {
    app.log.error(error, "Aufräumen der Fotos fehlgeschlagen");
  }

  app.get("/api/health", async (): Promise<HealthDto> => ({
    ok: true,
    version: pkg.version,
    schemaVersion: db.schemaVersion(),
  }));

  await app.register(fastifyWebsocket, { options: { maxPayload: LIMITS.messageBytes } });
  await app.register(async (scope) => {
    await projectRoutes(scope, ctx);
    await libraryRoutes(scope, ctx);
    await verlegeregelnRoutes(scope, ctx);
    await einrichtungRoutes(scope, ctx);
    await todoRoutes(scope, ctx);
    await fotoRoutes(scope, ctx, { ordner: fotoOrdner });
    await prueflisteRoutes(scope, ctx, { docsDir: options.docsDir ?? resolve(ROOT_DIR, "docs"), version: pkg.version });
    await wsRoutes(scope, ctx);
  });

  const webDir = options.webDir ?? resolve(ROOT_DIR, "web/dist");
  if (existsSync(resolve(webDir, "index.html"))) {
    await app.register(fastifyStatic, { root: webDir });
  } else {
    app.get("/", async (_request, reply) => reply.type("text/html; charset=utf-8").send(NO_UI));
  }

  return app;
}
