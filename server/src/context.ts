import type { FastifyReply, FastifyRequest } from "fastify";
import { UNKNOWN_USER, USER_HEADER, type ApiError } from "../../shared/api.ts";
import { LIMITS } from "../../shared/protocol.ts";
import type { Db } from "./db.ts";

/** Was die Routen vom Live-Abgleich brauchen. Die volle Schnittstelle steht in sync/hub.ts. */
export interface SyncHubHandle {
  /** Trennt alle Verbindungen eines Speicherstands, z. B. wenn er gelöscht wird. */
  closeSave(saveId: string): void;
}

/** Wird jeder Routen-Datei mitgegeben. */
export interface AppContext {
  db: Db;
  hub: SyncHubHandle;
}

/** Fehler mit HTTP-Status; der Fehler-Handler in app.ts macht daraus { error: { code, message } }. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}

export const notFound = (was: string): HttpError =>
  new HttpError(404, "not_found", `${was} gibt es nicht.`);
export const badRequest = (message: string): HttpError => new HttpError(400, "bad_request", message);
export const conflict = (message: string): HttpError => new HttpError(409, "conflict", message);

/** Bringt einen frei eingegebenen Namen in Form; leer wird zu "unbekannt". */
export function cleanUserName(raw: string | null | undefined): string {
  const name = (raw ?? "").replace(/\s+/g, " ").trim().slice(0, LIMITS.nameLength);
  return name === "" ? UNKNOWN_USER : name;
}

/** Name der Person aus dem Kopf X-Metis-User. */
export function userOf(request: FastifyRequest): string {
  const raw = request.headers[USER_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return UNKNOWN_USER;
  try {
    return cleanUserName(decodeURIComponent(value));
  } catch {
    return cleanUserName(value);
  }
}

/** Liest ein Pflichtfeld vom Typ Text aus einem JSON-Körper. */
export function requireString(body: unknown, field: string, maxLength = 200): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw badRequest(`Feld "${field}" fehlt oder ist leer.`);
  }
  return value.trim().slice(0, maxLength);
}

/** Liest ein freiwilliges Textfeld; undefined, wenn es fehlt. */
export function optionalString(body: unknown, field: string, maxLength = 2000): string | undefined {
  const value = (body as Record<string, unknown> | null | undefined)?.[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`Feld "${field}" muss Text sein.`);
  return value.trim().slice(0, maxLength);
}

/** Liest eine freiwillige Zahl im Bereich [min, max]; undefined, wenn sie fehlt. */
export function optionalNumber(body: unknown, field: string, min: number, max: number): number | undefined {
  const value = (body as Record<string, unknown> | null | undefined)?.[field];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw badRequest(`Feld "${field}" muss eine Zahl von ${min} bis ${max} sein.`);
  }
  return value;
}

export function sendError(reply: FastifyReply, error: HttpError): FastifyReply {
  const body: ApiError = { error: { code: error.code, message: error.message } };
  return reply.status(error.status).send(body);
}
