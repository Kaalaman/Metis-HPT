import type { FastifyInstance } from "fastify";
import type { EinrichtungRecord } from "../../../shared/einrichtung.ts";
import { userOf, type AppContext } from "../context.ts";
import { bibliothekMelder } from "../sync/hub.ts";
import { vonAnfrage } from "../sync/von.ts";
import {
  createEinrichtung,
  deleteEinrichtung,
  duplicateEinrichtung,
  listEinrichtung,
  updateEinrichtung,
} from "../store/einrichtung.ts";

type IdParams = { Params: { id: string } };

/** Routen der Einrichtung (siehe shared/api.ts, Abschnitt "Einrichtung"). */
export async function einrichtungRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  // Jede gespeicherte Änderung geht über den Bibliothek-Kanal an alle Oberflächen.
  const hub = bibliothekMelder(ctx.hub);

  app.get("/api/einrichtung", async (): Promise<EinrichtungRecord[]> => listEinrichtung(db));

  app.post("/api/einrichtung", async (request, reply): Promise<EinrichtungRecord> => {
    const record = createEinrichtung(db, request.body, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "einrichtung", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });

  app.put<IdParams>("/api/einrichtung/:id", async (request): Promise<EinrichtungRecord> => {
    const record = updateEinrichtung(db, request.params.id, request.body, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "einrichtung", op: "put", datensatz: record }]);
    return record;
  });

  app.delete<IdParams>("/api/einrichtung/:id", async (request, reply) => {
    deleteEinrichtung(db, request.params.id);
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "einrichtung", op: "del", id: request.params.id }]);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/einrichtung/:id/duplicate", async (request, reply): Promise<EinrichtungRecord> => {
    const record = duplicateEinrichtung(db, request.params.id, userOf(request));
    hub.meldeBibliothek(vonAnfrage(request), [{ art: "einrichtung", op: "put", datensatz: record }]);
    reply.status(201);
    return record;
  });
}
