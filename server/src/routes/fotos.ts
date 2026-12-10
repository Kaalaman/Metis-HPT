import { createReadStream } from "node:fs";
import type { FastifyInstance } from "fastify";
import type { BibFotoDto, FotoDto } from "../../../shared/fotos.ts";
import { userOf, type AppContext } from "../context.ts";
import { isSyncHub } from "../sync/hub.ts";
import { vonAnfrage } from "../sync/von.ts";
import { aendereBibFoto, findeDatei, holeFoto, listBibFotos, loescheBibFoto, speichereFoto, verknuepfeBibFoto } from "../store/fotos.ts";

type IdParams = { Params: { id: string } };

/** Routen der Fotos (siehe shared/api.ts, Abschnitt "Fotos"). `ordner` = <DATA_DIR>/fotos. */
export async function fotoRoutes(app: FastifyInstance, ctx: AppContext, opt: { ordner: string }): Promise<void> {
  const { db } = ctx;
  const { ordner } = opt;
  // Änderungen an Fotos der Bibliothek melden; Oberflächen laden die Liste dann neu.
  const melde = (request: Parameters<typeof vonAnfrage>[0]): void => {
    if (isSyncHub(ctx.hub)) ctx.hub.meldeBibFotos(vonAnfrage(request));
  };

  app.post("/api/fotos", async (request, reply): Promise<FotoDto> => {
    const foto = speichereFoto(db, ordner, request.body, userOf(request));
    reply.status(201);
    return foto;
  });

  app.get<IdParams>("/api/fotos/:id", async (request): Promise<FotoDto> => holeFoto(db, request.params.id));

  for (const groesse of ["bild", "vorschau"] as const) {
    app.get<IdParams>(`/api/fotos/:id/${groesse}`, async (request, reply) => {
      const { pfad, mime } = findeDatei(db, ordner, request.params.id, groesse);
      // Eine Datei ändert sich nie: darf beliebig lange zwischengespeichert werden.
      return reply.type(mime).header("Cache-Control", "private, max-age=31536000, immutable").send(createReadStream(pfad));
    });
  }

  app.get("/api/bibliothek/fotos", async (): Promise<BibFotoDto[]> => listBibFotos(db));

  app.post("/api/bibliothek/fotos", async (request, reply): Promise<BibFotoDto> => {
    const r = verknuepfeBibFoto(db, request.body, userOf(request));
    melde(request);
    reply.status(201);
    return r;
  });

  app.patch<IdParams>("/api/bibliothek/fotos/:id", async (request): Promise<BibFotoDto> => {
    const r = aendereBibFoto(db, request.params.id, request.body);
    melde(request);
    return r;
  });

  app.delete<IdParams>("/api/bibliothek/fotos/:id", async (request, reply) => {
    loescheBibFoto(db, request.params.id);
    melde(request);
    return reply.status(204).send();
  });
}
