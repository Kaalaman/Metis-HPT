import type { AppliedOp, ElementOp, ElementRecord } from "./element.ts";
import type { EinrichtungRecord } from "./einrichtung.ts";
import type { AufbauRecord, MaterialRecord } from "./library.ts";
import type { VerlegeregelRecord } from "./verlegeregeln.ts";

/**
 * Live-Abgleich über WebSocket. Ein Kanal je Speicherstand:
 *   ws://<host>/ws?save=<saveId>&name=<Name, URL-kodiert>
 * Alle Nachrichten sind JSON-Text.
 *
 * Daneben gibt es EINEN Kanal für die Bibliothek (Materialien, Aufbauten, Verlegeregeln, Einrichtung),
 * die für alle Projekte gilt:
 *   ws://<host>/ws?kanal=bibliothek&name=<Name, URL-kodiert>
 * Jede Oberfläche hält diese Verbindung zusätzlich und unabhängig vom geöffneten Projekt.
 * Dort gilt: Server → Client `bib-init`, `bib`, `bib-neu`, `bib-fotos`, `peers`, `error`;
 * Client → Server nur `sel` mit Schlüsseln aus `bibSchluessel` (wer bearbeitet was).
 * Gespeichert wird die Bibliothek weiter über REST (shared/api.ts); der Kanal meldet nur.
 * Unbekannte Nachrichtentypen ignoriert der Client.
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

// ---------- Bibliothek ----------

/** Wert für `kanal` in der Adresse des Bibliothek-Kanals. */
export const BIB_KANAL = "bibliothek";

/**
 * Kopf der REST-Aufrufe: die `clientId` aus `bib-init`. Damit erkennt eine Oberfläche in
 * der Meldung `bib` ihre eigenen Änderungen (der Name allein reicht nicht: zwei Fenster
 * können denselben Namen haben).
 */
export const CLIENT_HEADER = "x-metis-client";

export type BibArt = "material" | "aufbau" | "verlegeregel" | "einrichtung";
export const BIB_ARTEN: readonly BibArt[] = ["material", "aufbau", "verlegeregel", "einrichtung"];

/** Schlüssel eines Bibliothek-Datensatzes für `sel` bzw. `Peer.selection`. */
export function bibSchluessel(art: BibArt, id: string): string {
  return `${art}:${id}`;
}

/**
 * Eine gespeicherte Änderung an der Bibliothek. `put` trägt den ganzen Datensatz mit seiner
 * `version` (steigt bei jedem Speichern): Der Empfänger übernimmt ihn nur, wenn er keinen
 * neueren Stand hat.
 */
export type BibAenderung =
  | { art: "material"; op: "put"; datensatz: MaterialRecord }
  | { art: "aufbau"; op: "put"; datensatz: AufbauRecord }
  | { art: "verlegeregel"; op: "put"; datensatz: VerlegeregelRecord }
  | { art: "einrichtung"; op: "put"; datensatz: EinrichtungRecord }
  | { art: BibArt; op: "del"; id: string };

/** Wer geändert hat. `clientId` ist null, wenn der Aufruf ohne Kopf `CLIENT_HEADER` kam. */
export interface BibVon {
  clientId: string | null;
  name: string;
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
  /** Bibliothek-Kanal: erste Nachricht nach dem Verbinden. Die Daten holt der Client über REST. */
  | { t: "bib-init"; self: Peer; peers: Peer[] }
  /** Bibliothek-Kanal: gespeicherte Änderungen, in der Reihenfolge des Speicherns. Geht an alle. */
  | { t: "bib"; by: BibVon; aenderungen: BibAenderung[] }
  /** Bibliothek-Kanal: viele Datensätze auf einmal geändert (Import) – Bibliothek neu laden. */
  | { t: "bib-neu"; by: BibVon }
  /** Bibliothek-Kanal: Fotos der Bibliothek geändert (shared/fotos.ts) – Fotoliste neu laden. */
  | { t: "bib-fotos"; by: BibVon }
  | { t: "error"; cid: string | null; code: ErrorCode; message: string };

export type ErrorCode = "bad_message" | "save_not_found" | "too_large" | "internal";

/** Obergrenzen, damit eine fehlerhafte Seite den Server nicht überlastet. */
export const LIMITS = {
  opsPerMessage: 5000,
  messageBytes: 4 * 1024 * 1024,
  nameLength: 40,
} as const;
