import { resolve } from "node:path";
import type { FastifyInstance } from "fastify";
import type { AenderungenDto, PrueflisteDto, PruefStatus } from "../../../shared/pruefliste.ts";
import { userOf, type AppContext } from "../context.ts";
import {
  AENDERUNGEN_DATEI,
  gesehenVon,
  ladeAenderungen,
  ladeOffenePunkte,
  listPruefstatus,
  OFFENE_PUNKTE_DATEI,
  setGesehen,
  setPruefstatus,
} from "../store/pruefliste.ts";

export interface PrueflisteOptionen {
  /** Ordner mit `offene-punkte.json` und `aenderungen.json` (im Repo: docs/). */
  docsDir: string;
  /** Version der laufenden App (package.json). */
  version: string;
}

/** Routen der Startseite: Prüfliste und Änderungsprotokoll (siehe shared/api.ts). */
export async function prueflisteRoutes(app: FastifyInstance, ctx: AppContext, opt: PrueflisteOptionen): Promise<void> {
  const { db } = ctx;
  const punkteDatei = resolve(opt.docsDir, OFFENE_PUNKTE_DATEI);
  const aenderungenDatei = resolve(opt.docsDir, AENDERUNGEN_DATEI);

  // Die Dateien werden bei jedem Abruf gelesen: Eine Korrektur gilt ohne Neustart.
  app.get("/api/pruefliste", async (): Promise<PrueflisteDto> => {
    const { punkte, fehler } = ladeOffenePunkte(punkteDatei);
    return { punkte, status: listPruefstatus(db), fehler };
  });

  app.put("/api/pruefliste/status", async (request): Promise<PruefStatus> => setPruefstatus(db, request.body, userOf(request)));

  app.get("/api/aenderungen", async (request): Promise<AenderungenDto> => {
    const { versionen, fehler } = ladeAenderungen(aenderungenDatei);
    return { version: opt.version, versionen, gesehen: gesehenVon(db, userOf(request)), fehler };
  });

  app.put("/api/aenderungen/gesehen", async (request): Promise<{ gesehen: string }> => ({
    gesehen: setGesehen(db, userOf(request), request.body),
  }));
}
