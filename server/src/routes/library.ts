import type { FastifyInstance } from "fastify";
import type { LibraryImportResult } from "../../../shared/api.ts";
import type { AufbauRecord, LibraryExport, MaterialRecord } from "../../../shared/library.ts";
import { userOf, type AppContext } from "../context.ts";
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

  // Materialien
  app.get("/api/materials", async (): Promise<MaterialRecord[]> => listMaterials(db));

  app.post("/api/materials", async (request, reply): Promise<MaterialRecord> => {
    const record = createMaterial(db, request.body, userOf(request));
    reply.status(201);
    return record;
  });

  app.put<IdParams>(
    "/api/materials/:id",
    async (request): Promise<MaterialRecord> =>
      updateMaterial(db, request.params.id, request.body, userOf(request)),
  );

  app.delete<IdParams>("/api/materials/:id", async (request, reply) => {
    deleteMaterial(db, request.params.id);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/materials/:id/duplicate", async (request, reply): Promise<MaterialRecord> => {
    const record = duplicateMaterial(db, request.params.id, userOf(request));
    reply.status(201);
    return record;
  });

  // Aufbauten
  app.get("/api/assemblies", async (): Promise<AufbauRecord[]> => listAufbauten(db));

  app.post("/api/assemblies", async (request, reply): Promise<AufbauRecord> => {
    const record = createAufbau(db, request.body, userOf(request));
    reply.status(201);
    return record;
  });

  app.put<IdParams>(
    "/api/assemblies/:id",
    async (request): Promise<AufbauRecord> =>
      updateAufbau(db, request.params.id, request.body, userOf(request)),
  );

  app.delete<IdParams>("/api/assemblies/:id", async (request, reply) => {
    deleteAufbau(db, request.params.id);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/assemblies/:id/duplicate", async (request, reply): Promise<AufbauRecord> => {
    const record = duplicateAufbau(db, request.params.id, userOf(request));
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
    async (request): Promise<LibraryImportResult> =>
      importLibrary(db, request.body, parseImportModus(request.query.modus), userOf(request)),
  );
}
