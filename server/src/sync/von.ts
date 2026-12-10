import type { FastifyRequest } from "fastify";
import { CLIENT_HEADER, type BibVon } from "../../../shared/protocol.ts";
import { userOf } from "../context.ts";

/** Kennungen sind kurze Zeichenketten aus newId(); alles andere gilt als nicht angegeben. */
const KENNUNG = /^[A-Za-z0-9_-]{1,200}$/;

/**
 * Wer eine Änderung an der Bibliothek ausgelöst hat: Name aus X-Metis-User und, wenn die
 * Oberfläche sie mitschickt, ihre Kennung aus dem Bibliothek-Kanal (Kopf X-Metis-Client).
 */
export function vonAnfrage(request: FastifyRequest): BibVon {
  const roh = request.headers[CLIENT_HEADER];
  const wert = Array.isArray(roh) ? roh[0] : roh;
  return { clientId: wert && KENNUNG.test(wert) ? wert : null, name: userOf(request) };
}
