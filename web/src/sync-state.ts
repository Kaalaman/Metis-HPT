import type { ElementOp, ElementRecord } from "../../shared/element.ts";
import type { ClientMessage, Peer, ServerMessage } from "../../shared/protocol.ts";

/**
 * Reine Abgleich-Logik für einen Speicherstand – ohne DOM, WebSocket und Signale,
 * damit sie mit node:test prüfbar ist. Alle Funktionen geben einen neuen Zustand
 * zurück und ändern den alten nicht.
 *
 * Prinzip:
 *  - `server` ist der vom Server bestätigte Stand.
 *  - `pending` sind eigene Änderungen, die noch nicht bestätigt sind (in Sendereihenfolge).
 *  - `elements` ist die Sicht für die Oberfläche: `server`, darauf alle `pending` angewendet.
 * Kommt die Bestätigung (gleiche `cid`), fällt der Eintrag aus `pending` und der
 * Server-Stand gilt. Unveränderte Elemente behalten ihre Objekt-Identität.
 */

export interface AusstehendeAenderung {
  cid: string;
  ops: ElementOp[];
  /** Name und Zeit für die vorläufige Anzeige. */
  name: string;
  zeit: string;
}

export interface SyncZustand {
  /** true, sobald ein `init` angekommen ist. */
  geladen: boolean;
  server: ReadonlyMap<string, ElementRecord>;
  pending: readonly AusstehendeAenderung[];
  elements: ReadonlyMap<string, ElementRecord>;
  self: Peer | null;
  peers: readonly Peer[];
}

export interface SyncFehler {
  cid: string | null;
  code: string;
  message: string;
}

const LEER: ReadonlyMap<string, ElementRecord> = new Map();

export function leererZustand(): SyncZustand {
  return { geladen: false, server: LEER, pending: [], elements: LEER, self: null, peers: [] };
}

function gleicheDaten(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Sicht berechnen: bestätigter Stand plus alle noch offenen eigenen Änderungen. */
function sicht(
  server: ReadonlyMap<string, ElementRecord>,
  pending: readonly AusstehendeAenderung[],
  vorher: ReadonlyMap<string, ElementRecord>,
): ReadonlyMap<string, ElementRecord> {
  if (pending.length === 0) return server;
  const out = new Map(server);
  for (const p of pending) {
    for (const op of p.ops) {
      if (op.op === "del") {
        out.delete(op.id);
        continue;
      }
      const basis = out.get(op.id);
      const alt = vorher.get(op.id);
      // Gleiche vorläufige Fassung wie bisher: Objekt wiederverwenden.
      if (alt && alt.updatedAt === p.zeit && alt.type === op.type && alt.data === op.data) {
        out.set(op.id, alt);
        continue;
      }
      out.set(op.id, {
        id: op.id,
        type: op.type,
        data: op.data,
        version: (basis?.version ?? 0) + 1,
        updatedBy: p.name,
        updatedAt: p.zeit,
      });
    }
  }
  return out;
}

/**
 * Eigene Änderung sofort lokal anwenden (optimistisch). Die zugehörige Nachricht
 * an den Server baut `nachrichtFuer`.
 */
export function wendeLokalAn(
  z: SyncZustand,
  cid: string,
  ops: readonly ElementOp[],
  name: string,
  zeit: string,
): SyncZustand {
  if (ops.length === 0) return z;
  const pending = [...z.pending, { cid, ops: [...ops], name, zeit }];
  return { ...z, pending, elements: sicht(z.server, pending, z.elements) };
}

export function nachrichtFuer(p: AusstehendeAenderung): ClientMessage {
  return { t: "ops", cid: p.cid, ops: p.ops };
}

/** Alle noch nicht bestätigten Änderungen als Nachrichten – nach dem Wiederverbinden erneut zu senden. */
export function offeneNachrichten(z: SyncZustand): ClientMessage[] {
  return z.pending.map(nachrichtFuer);
}

/**
 * Nachricht des Servers anwenden. Der Server-Stand gewinnt; eigene, noch offene
 * Änderungen bleiben darüber sichtbar, bis ihre Bestätigung oder Ablehnung kommt.
 */
export function wendeNachrichtAn(
  z: SyncZustand,
  msg: ServerMessage,
): { zustand: SyncZustand; fehler: SyncFehler | null } {
  switch (msg.t) {
    case "init": {
      // Kompletter Neuabgleich. Unveränderte Elemente behalten ihr Objekt.
      const server = new Map<string, ElementRecord>();
      for (const el of msg.elements) {
        const alt = z.server.get(el.id);
        server.set(el.id, alt && alt.version === el.version && alt.updatedAt === el.updatedAt ? alt : el);
      }
      return {
        zustand: {
          geladen: true,
          server,
          pending: z.pending,
          elements: sicht(server, z.pending, z.elements),
          self: msg.self,
          peers: msg.peers,
        },
        fehler: null,
      };
    }
    case "ops": {
      const server = new Map(z.server);
      for (const op of msg.ops) {
        if (op.op === "del") server.delete(op.id);
        else {
          const alt = server.get(op.el.id);
          // Ältere Fassung nie über eine neuere legen (z. B. verspätete Nachricht nach einem init).
          if (alt && alt.version > op.el.version) continue;
          server.set(op.el.id, op.el);
        }
      }
      const pending = msg.cid == null ? z.pending : z.pending.filter((p) => p.cid !== msg.cid);
      return { zustand: { ...z, server, pending, elements: sicht(server, pending, z.elements) }, fehler: null };
    }
    case "peers":
      return { zustand: { ...z, peers: msg.peers }, fehler: null };
    case "error": {
      // Abgelehnte eigene Änderung zurücknehmen: Sicht fällt auf den Server-Stand zurück.
      const fehler: SyncFehler = { cid: msg.cid, code: msg.code, message: msg.message };
      if (msg.cid == null || !z.pending.some((p) => p.cid === msg.cid)) return { zustand: z, fehler };
      const pending = z.pending.filter((p) => p.cid !== msg.cid);
      return { zustand: { ...z, pending, elements: sicht(z.server, pending, z.elements) }, fehler };
    }
    default:
      // Unbekannte Nachricht (z. B. von einem neueren Server oder aus dem Bibliothek-Kanal): ignorieren.
      return { zustand: z, fehler: null };
  }
}

/** Ops weglassen, die am sichtbaren Stand nichts ändern (gleiche Daten bzw. Löschen von Unbekanntem). */
export function wirksameOps(z: SyncZustand, ops: readonly ElementOp[]): ElementOp[] {
  const sichtbar = new Map<string, { type: string; data: unknown } | null>();
  const out: ElementOp[] = [];
  for (const op of ops) {
    const jetzt = sichtbar.has(op.id) ? sichtbar.get(op.id)! : (z.elements.get(op.id) ?? null);
    if (op.op === "del") {
      if (jetzt == null) continue;
      sichtbar.set(op.id, null);
    } else {
      if (jetzt != null && jetzt.type === op.type && gleicheDaten(jetzt.data, op.data)) continue;
      sichtbar.set(op.id, { type: op.type, data: op.data });
    }
    out.push(op);
  }
  return out;
}

/** Elemente eines Typs, in stabiler Reihenfolge (nach Kennung). */
export function elementeVomTyp(elements: ReadonlyMap<string, ElementRecord>, type: string): ElementRecord[] {
  const out: ElementRecord[] = [];
  for (const el of elements.values()) if (el.type === type) out.push(el);
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

/** Wer (außer mir) hat dieses Element gerade ausgewählt? */
export function auswaehlende(peers: readonly Peer[], id: string): Peer[] {
  return peers.filter((p) => p.selection.includes(id));
}
