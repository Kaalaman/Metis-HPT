import type { FastifyInstance } from "fastify";
import type { LibraryImportResult } from "../../../shared/api.ts";
import type { AufbauRecord, LibraryExport, MaterialRecord } from "../../../shared/library.ts";
import { userOf, type AppContext } from "../context.ts";
import { bibliothekMelder } from "../sync/hub.ts";
import { vonAnfrage } from "../sync/von.ts";
import {
  createAufbau,
  createMaterial,
  deleteAufbau,
  deleteMaterial,
  duplicateAufbau,
  duplicateMaterial,
  exportLibrary,
  importLibrary,
  listAufbauten,
  listMaterials,
  parseImportModus,
  updateAufbau,
  updateMaterial,
} from "../store/library.ts";

type IdParams = { Params: { id: string } };

/** Datum in Ortszeit als JJJJ-MM-TT, für den Dateinamen des Exports. */
function datum(d: Date = new Date()): string {
  const zwei = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

/** Routen der Materialbibliothek (siehe shared/api.ts, Abschnitt "Bibliothek"). */
export async function libraryRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  // Jede gespeicherte Änderung geht über den Bibliothek-Kanal an alle Oberflächen.
  const hub = bibliothekMelder(ctx.hub);

  // Materialien
  app.get("/api/materials", async (): Promise<MaterialRecord[]> => listMaterials(db));

  app.post("/api/materials", async (request, reply): Promise<MaterialRecord> => {
    const record = createMaterial(db, request.body, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "material", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });

  app.put<IdParams>(
    "/api/materials/:id",
    async (request): Promise<MaterialRecord> => {
      const record = updateMaterial(db, request.params.id, request.body, userOf(request));
      hub.meldeBibliothek(vonAnfrage(request), [{ art: "material", op: "put", datensatz: record }]);
      return record;
    },
  );

  app.delete<IdParams>("/api/materials/:id", async (request, reply) => {
    deleteMaterial(db, request.params.id);
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "material", op: "del", id: request.params.id }]);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/materials/:id/duplicate", async (request, reply): Promise<MaterialRecord> => {
    const record = duplicateMaterial(db, request.params.id, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "material", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });

  // Aufbauten
  app.get("/api/assemblies", async (): Promise<AufbauRecord[]> => listAufbauten(db));

  app.post("/api/assemblies", async (request, reply): Promise<AufbauRecord> => {
    const record = createAufbau(db, request.body, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "aufbau", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });

  app.put<IdParams>(
    "/api/assemblies/:id",
    async (request): Promise<AufbauRecord> => {
      const record = updateAufbau(db, request.params.id, request.body, userOf(request));
      hub.meldeBibliothek(vonAnfrage(request), [{ art: "aufbau", op: "put", datensatz: record }]);
      return record;
    },
  );

  app.delete<IdParams>("/api/assemblies/:id", async (request, reply) => {
    deleteAufbau(db, request.params.id);
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "aufbau", op: "del", id: request.params.id }]);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/assemblies/:id/duplicate", async (request, reply): Promise<AufbauRecord> => {
    const record = duplicateAufbau(db, request.params.id, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "aufbau", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });

  // Export und Import
  app.get("/api/library/export", async (_request, reply): Promise<LibraryExport> => {
    reply.header(
      "Content-Disposition",
      `attachment; filename="metis-bibliothek-${datum()}.json"`,
    );
    return exportLibrary(db);
  });

  app.post<{ Querystring: { modus?: string } }>(
    "/api/library/import",
    async (request): Promise<LibraryImportResult> => {
      const ergebnis = importLibrary(db, request.body, parseImportModus(request.query.modus), userOf(request));
      // Ein Import kann sehr viele Datensätze treffen: nur der Hinweis, alle laden neu.
      hub.meldeBibliothekNeu(vonAnfrage(request));
      return ergebnis;
    },
  );
}
