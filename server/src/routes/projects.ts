import type { FastifyInstance, FastifyReply } from "fastify";
import type { ProjectDto, ProjectExport, SaveDto, UserDto } from "../../../shared/api.ts";
import { LIMITS } from "../../../shared/protocol.ts";
import {
  badRequest,
  optionalNumber,
  optionalString,
  requireString,
  userOf,
  type AppContext,
} from "../context.ts";
import {
  NAME_MAX,
  TEXT_MAX,
  createProject,
  createSave,
  deleteProject,
  deleteSave,
  duplicateProject,
  duplicateSave,
  exportProject,
  exportSave,
  importProject,
  listProjects,
  listUsers,
  updateProject,
  updateSave,
  upsertUser,
} from "../store/projects.ts";

type IdParams = { Params: { id: string } };

const UMLAUTE: Record<string, string> = {
  ä: "ae",
  ö: "oe",
  ü: "ue",
  Ä: "Ae",
  Ö: "Oe",
  Ü: "Ue",
  ß: "ss",
};

/** Macht aus einem frei eingegebenen Namen einen Dateinamen aus sicheren Zeichen. */
export function safeFileName(...teile: string[]): string {
  const name = teile
    .map((teil) =>
      teil
        .replace(/[äöüÄÖÜß]/g, (z) => UMLAUTE[z] ?? "_")
        .replace(/[^A-Za-z0-9_-]+/g, "_")
        .replace(/_+/g, "_")
        .replace(/^[_-]+|[_-]+$/g, "")
        .slice(0, 60),
    )
    .filter((teil) => teil !== "")
    .join("_");
  return `${name === "" ? "projekt" : name}.metis.json`;
}

function sendExport(reply: FastifyReply, file: ProjectExport, fileName: string): FastifyReply {
  return reply
    .header("Content-Disposition", `attachment; filename="${fileName}"`)
    .type("application/json; charset=utf-8")
    .send(file);
}

/** Der Körper schreibender Aufrufe muss ein JSON-Objekt sein. */
function objectBody(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("Es wird ein JSON-Objekt erwartet.");
  }
  return body as Record<string, unknown>;
}

/** Name in einem PATCH: darf fehlen, aber nicht leer sein. */
function optionalName(body: Record<string, unknown>): string | undefined {
  return body["name"] === undefined ? undefined : requireString(body, "name", NAME_MAX);
}

export async function projectRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, hub } = ctx;

  // ---------- Projekte ----------

  app.get("/api/projects", async (): Promise<ProjectDto[]> => listProjects(db));

  app.post("/api/projects", async (request): Promise<ProjectDto> => {
    const body = objectBody(request.body);
    return createProject(
      db,
      {
        name: requireString(body, "name", NAME_MAX),
        description: optionalString(body, "description", TEXT_MAX),
        geschosshoehe_cm: optionalNumber(body, "geschosshoehe_cm", 1, 2000),
      },
      userOf(request),
    );
  });

  app.post("/api/projects/import", async (request): Promise<ProjectDto> =>
    importProject(db, request.body, userOf(request)),
  );

  app.patch<IdParams>("/api/projects/:id", async (request): Promise<ProjectDto> => {
    const body = objectBody(request.body);
    return updateProject(
      db,
      request.params.id,
      { name: optionalName(body), description: optionalString(body, "description", TEXT_MAX) },
      userOf(request),
    );
  });

  app.delete<IdParams>("/api/projects/:id", async (request, reply) => {
    for (const saveId of deleteProject(db, request.params.id)) hub.closeSave(saveId);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/projects/:id/duplicate", async (request): Promise<ProjectDto> =>
    duplicateProject(db, request.params.id, userOf(request)),
  );

  app.get<IdParams>("/api/projects/:id/export", async (request, reply) => {
    const file = exportProject(db, request.params.id);
    return sendExport(reply, file, safeFileName(file.projekt.name));
  });

  // ---------- Speicherstände ----------

  app.post<IdParams>("/api/projects/:id/saves", async (request): Promise<SaveDto> => {
    const body = objectBody(request.body);
    return createSave(
      db,
      request.params.id,
      {
        name: requireString(body, "name", NAME_MAX),
        note: optionalString(body, "note", TEXT_MAX),
        fromSaveId: optionalString(body, "fromSaveId", NAME_MAX) || undefined,
      },
      userOf(request),
    );
  });

  app.patch<IdParams>("/api/saves/:id", async (request): Promise<SaveDto> => {
    const body = objectBody(request.body);
    return updateSave(
      db,
      request.params.id,
      { name: optionalName(body), note: optionalString(body, "note", TEXT_MAX) },
      userOf(request),
    );
  });

  app.delete<IdParams>("/api/saves/:id", async (request, reply) => {
    deleteSave(db, request.params.id, userOf(request));
    hub.closeSave(request.params.id);
    return reply.status(204).send();
  });

  app.post<IdParams>("/api/saves/:id/duplicate", async (request): Promise<SaveDto> =>
    duplicateSave(db, request.params.id, userOf(request)),
  );

  app.get<IdParams>("/api/saves/:id/export", async (request, reply) => {
    const file = exportSave(db, request.params.id);
    const save = file.projekt.saves[0];
    return sendExport(reply, file, safeFileName(file.projekt.name, save?.name ?? ""));
  });

  // ---------- Nutzer ----------

  app.get("/api/users", async (): Promise<UserDto[]> => listUsers(db));

  app.post("/api/users", async (request): Promise<UserDto> =>
    upsertUser(db, requireString(objectBody(request.body), "name", LIMITS.nameLength * 4)),
  );
}
