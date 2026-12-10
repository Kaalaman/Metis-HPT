import type { FastifyInstance } from "fastify";
import type { VerlegeregelRecord } from "../../../shared/verlegeregeln.ts";
import { userOf, type AppContext } from "../context.ts";
import {
  createVerlegeregel,
  deleteVerlegeregel,
  duplicateVerlegeregel,
  listVerlegeregeln,
  updateVerlegeregel,
} from "../store/verlegeregeln.ts";

type IdParams = { Params: { id: string } };

/** Routen der Verlegeregeln (siehe shared/api.ts, Abschnitt "Verlegeregeln"). */
export async function verlegeregelnRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;

  app.get("/api/verlegeregeln", async (): Promise<VerlegeregelRecord[]> => listVerlegeregeln(db));

  app.post("/api/verlegeregeln", async (request, reply): Promise<VerlegeregelRecord> => {
    const record = createVerlegeregel(db, request.body, userOf(request));
    reply.status(201);
    return record;
  });

  app.put<IdParams>(
    "/api/verlegeregeln/:id",
    async (request): Promise<VerlegeregelRecord> =>
      updateVerlegeregel(db, request.params.id, request.body, userOf(request)),
  );

  app.delete<IdParams>("/api/verlegeregeln/:id", async (request, reply) => {
    deleteVerlegeregel(db, request.params.id);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/verlegeregeln/:id/duplicate", async (request, reply): Promise<VerlegeregelRecord> => {
    const record = duplicateVerlegeregel(db, request.params.id, userOf(request));
    reply.status(201);
    return record;
  });
}
