import type { AppliedOp, ElementOp, ElementRecord } from "./element.ts";

/**
 * Live-Abgleich über WebSocket. Ein Kanal je Speicherstand:
 *   ws://<host>/ws?save=<saveId>&name=<Name, URL-kodiert>
 * Alle Nachrichten sind JSON-Text.
 */

/** Feste Auswahl an Farben für die Anzeige, wer was ausgewählt hat. */
export const PEER_COLORS = ["#2b78c5", "#cf5136", "#23907f", "#b98200", "#8a56c2", "#c2569b"] as const;

export interface Peer {
  /** Vom Server je Verbindung vergeben. */
  clientId: string;
  name: string;
  color: string;
  /** Kennungen der Elemente, die diese Person gerade ausgewählt hat. */
  selection: string[];
}

// ---------- Client → Server ----------

export type ClientMessage =
  /** Eine oder mehrere Änderungen, die zusammen gespeichert werden (alles oder nichts). */
  | { t: "ops"; cid: string; ops: ElementOp[] }
  /** Eigene Auswahl hat sich geändert. */
  | { t: "sel"; ids: string[] };

// ---------- Server → Client ----------

export type ServerMessage =
  /** Erste Nachricht nach dem Verbinden: kompletter Stand und wer sonst da ist. */
  | { t: "init"; self: Peer; peers: Peer[]; elements: ElementRecord[] }
  /**
   * Gespeicherte Änderungen. Geht an alle im Kanal, auch an den Absender;
   * dort dient sie mit `cid` als Bestätigung.
   */
  | { t: "ops"; by: { clientId: string; name: string }; cid: string | null; ops: AppliedOp[] }
  /** Aktuelle Liste aller anderen Personen im Kanal (ohne den Empfänger selbst). */
  | { t: "peers"; peers: Peer[] }
  | { t: "error"; cid: string | null; code: ErrorCode; message: string };

export type ErrorCode = "bad_message" | "save_not_found" | "too_large" | "internal";

/** Obergrenzen, damit eine fehlerhafte Seite den Server nicht überlastet. */
export const LIMITS = {
  opsPerMessage: 5000,
  messageBytes: 4 * 1024 * 1024,
  nameLength: 40,
} as const;
