import type { ElementOp } from "../../../shared/element.ts";
import { newId } from "../../../shared/id.ts";
import {
  LIMITS,
  PEER_COLORS,
  type BibAenderung,
  type BibVon,
  type ErrorCode,
  type Peer,
  type ServerMessage,
} from "../../../shared/protocol.ts";
import { cleanUserName, type SyncHubHandle } from "../context.ts";
import { now, type Db } from "../db.ts";
import { applyOps, listElements, SaveNotFoundError } from "../store/elements.ts";

/**
 * Live-Abgleich: die ganze Logik ohne fastify und ohne echtes Netzwerk.
 * Ein Kanal je Speicherstand, dazu ein Kanal für die Bibliothek (gilt für alle Projekte);
 * die Anbindung an den WebSocket steht in routes/ws.ts.
 */

/** Das Minimum, das die Logik von einer Verbindung braucht. */
export interface Connection {
  /** Darf werfen, wenn die Verbindung tot ist; sie wird dann entfernt. */
  send(text: string): void;
  close(code?: number, reason?: string): void;
}

export interface Session {
  readonly clientId: string;
  onMessage(text: string): void;
  onClose(): void;
}

export interface SyncHub extends SyncHubHandle {
  /**
   * Nimmt eine Verbindung in den Kanal des Speicherstands auf.
   * Gibt es den Speicherstand nicht: Fehlernachricht, Verbindung schließen, null.
   */
  join(saveId: string, rawName: string | null | undefined, conn: Connection): Session | null;
  /**
   * Nimmt eine Verbindung in den Kanal der Bibliothek auf (unabhängig von Speicherständen).
   * Sie bekommt `bib-init`, danach alle Meldungen zur Bibliothek und `peers`.
   */
  joinBibliothek(rawName: string | null | undefined, conn: Connection): Session | null;
  /**
   * Meldet gespeicherte Änderungen an der Bibliothek an alle im Bibliothek-Kanal, auch an
   * den Verursacher. Direkt nach dem Speichern rufen: die Reihenfolge der Aufrufe ist die
   * Reihenfolge beim Empfänger.
   */
  meldeBibliothek(by: BibVon, aenderungen: readonly BibAenderung[]): void;
  /** Meldet, dass viele Datensätze auf einmal geändert wurden (Import): alle laden neu. */
  meldeBibliothekNeu(by: BibVon): void;
  /** Meldet, dass sich Fotos der Bibliothek geändert haben: alle laden die Fotoliste neu. */
  meldeBibFotos(by: BibVon): void;
  closeSave(saveId: string): void;
  closeAll(): void;
  /** Zählt nur die Kanäle der Speicherstände. */
  stats(): { saves: number; connections: number };
  /** Anzahl der Verbindungen im Bibliothek-Kanal. */
  bibliothekVerbindungen(): number;
}

/** Schließcodes (4000–4999 sind für Anwendungen frei). */
export const CLOSE_SAVE_GONE = 4404;
export const CLOSE_SAVE_GONE_REASON = "Speicherstand gelöscht";
const CLOSE_SERVER_STOP = 1001;
const CLOSE_INTERNAL = 1011;

/** Grenzen für einzelne Felder einer Nachricht. */
const MAX_ID_LENGTH = 200;
const MAX_TYPE_LENGTH = 100;
const MAX_CID_LENGTH = 200;
const MAX_SELECTION = 500;

interface Member {
  readonly clientId: string;
  readonly name: string;
  readonly color: string;
  readonly conn: Connection;
  selection: string[];
  /** true, sobald der Teilnehmer aus dem Kanal entfernt ist. */
  gone: boolean;
}

interface Channel {
  readonly saveId: string;
  readonly members: Map<string, Member>;
}

/** Typwächter: ctx.hub ist nur als SyncHubHandle typisiert. */
export function isSyncHub(hub: SyncHubHandle): hub is SyncHub {
  const candidate = hub as Partial<SyncHub>;
  return typeof candidate.join === "function" && typeof candidate.stats === "function";
}

/** Für die Routen der Bibliothek: die beiden Meldefunktionen, oder nichts tun ohne vollen Hub. */
export function bibliothekMelder(hub: SyncHubHandle): Pick<SyncHub, "meldeBibliothek" | "meldeBibliothekNeu"> {
  if (isSyncHub(hub)) return hub;
  return { meldeBibliothek() {}, meldeBibliothekNeu() {} };
}

function isText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value !== "" && value.length <= maxLength;
}

/** Prüft die Form einer Änderung und gibt sie ohne fremde Felder zurück; null = ungültig. */
function parseOp(raw: unknown): ElementOp | null {
  if (typeof raw !== "object" || raw === null) return null;
  const op = raw as Record<string, unknown>;
  if (!isText(op["id"], MAX_ID_LENGTH)) return null;
  if (op["op"] === "del") return { op: "del", id: op["id"] };
  if (op["op"] === "put") {
    if (!isText(op["type"], MAX_TYPE_LENGTH)) return null;
    return { op: "put", id: op["id"], type: op["type"], data: op["data"] ?? null };
  }
  return null;
}

function toPeer(member: Member): Peer {
  return {
    clientId: member.clientId,
    name: member.name,
    color: member.color,
    selection: member.selection,
  };
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function createSyncHub(db: Db): SyncHub {
  const channels = new Map<string, Channel>();
  /** Kanal der Bibliothek; steht nicht in `channels` und bleibt auch leer bestehen. */
  const bib: Channel = { saveId: "", members: new Map() };

  /** Schickt eine Nachricht; false, wenn die Verbindung tot ist. */
  function trySend(member: Member, message: ServerMessage | string): boolean {
    if (member.gone) return true;
    try {
      member.conn.send(typeof message === "string" ? message : JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  function tryClose(conn: Connection, code: number, reason: string): void {
    try {
      conn.close(code, reason);
    } catch {
      // Verbindung war schon weg.
    }
  }

  function sendError(member: Member, cid: string | null, code: ErrorCode, message: string): void {
    if (!trySend(member, { t: "error", cid, code, message })) remove(member, true);
  }

  /** Farbe, die im Kanal noch frei ist; sonst die am seltensten benutzte. */
  function pickColor(channel: Channel): string {
    const used = new Map<string, number>();
    for (const member of channel.members.values()) {
      used.set(member.color, (used.get(member.color) ?? 0) + 1);
    }
    let best: string = PEER_COLORS[0];
    let bestCount = Infinity;
    for (const color of PEER_COLORS) {
      const count = used.get(color) ?? 0;
      if (count < bestCount) {
        best = color;
        bestCount = count;
      }
    }
    return best;
  }

  function channelOf(member: Member): Channel | undefined {
    if (bib.members.get(member.clientId) === member) return bib;
    for (const channel of channels.values()) {
      if (channel.members.get(member.clientId) === member) return channel;
    }
    return undefined;
  }

  /** Nimmt Teilnehmer aus dem Kanal, ohne jemanden zu benachrichtigen. */
  function detach(channel: Channel, member: Member): void {
    member.gone = true;
    channel.members.delete(member.clientId);
    if (channel.members.size === 0 && channels.get(channel.saveId) === channel) {
      channels.delete(channel.saveId);
    }
  }

  /**
   * Schickt jedem im Kanal seine eigene Nachricht. Tote Verbindungen stören die
   * anderen nicht; sie werden danach entfernt, und die übrigen bekommen `peers`.
   */
  function broadcast(channel: Channel, build: (to: Member) => ServerMessage | string | null): void {
    const dead: Member[] = [];
    for (const member of [...channel.members.values()]) {
      if (member.gone) continue;
      const message = build(member);
      if (message !== null && !trySend(member, message)) dead.push(member);
    }
    if (dead.length === 0) return;
    for (const member of dead) {
      detach(channel, member);
      tryClose(member.conn, CLOSE_INTERNAL, "Verbindung gestört");
    }
    broadcastPeers(channel);
  }

  /** Jeder bekommt alle außer sich selbst. */
  function broadcastPeers(channel: Channel, except?: Member): void {
    broadcast(channel, (to) => {
      if (to === except) return null;
      const peers: Peer[] = [];
      for (const other of channel.members.values()) {
        if (other !== to) peers.push(toPeer(other));
      }
      return { t: "peers", peers };
    });
  }

  function remove(member: Member, closeConnection: boolean): void {
    if (member.gone) return;
    const channel = channelOf(member);
    member.gone = true;
    if (closeConnection) tryClose(member.conn, CLOSE_INTERNAL, "Verbindung gestört");
    if (!channel) return;
    detach(channel, member);
    broadcastPeers(channel);
  }

  function closeChannel(channel: Channel, code: number, reason: string): void {
    if (channels.get(channel.saveId) === channel) channels.delete(channel.saveId);
    const members = [...channel.members.values()];
    channel.members.clear();
    for (const member of members) {
      member.gone = true;
      tryClose(member.conn, code, reason);
    }
  }

  function closeSave(saveId: string): void {
    const channel = channels.get(saveId);
    if (channel) closeChannel(channel, CLOSE_SAVE_GONE, CLOSE_SAVE_GONE_REASON);
  }

  function touchUser(name: string): void {
    const at = now();
    db.sqlite
      .prepare(
        `INSERT INTO users (name, created_at, last_seen_at) VALUES (?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET last_seen_at = excluded.last_seen_at`,
      )
      .run(name, at, at);
  }

  function handleOps(channel: Channel, member: Member, msg: Record<string, unknown>): void {
    const cid = isText(msg["cid"], MAX_CID_LENGTH) ? msg["cid"] : null;
    const rawOps = msg["ops"];
    if (cid === null) {
      sendError(member, null, "bad_message", 'Feld "cid" fehlt oder ist ungültig.');
      return;
    }
    if (!Array.isArray(rawOps)) {
      sendError(member, cid, "bad_message", 'Feld "ops" muss eine Liste sein.');
      return;
    }
    if (rawOps.length > LIMITS.opsPerMessage) {
      sendError(
        member,
        cid,
        "too_large",
        `Höchstens ${LIMITS.opsPerMessage} Änderungen je Nachricht.`,
      );
      return;
    }
    const ops: ElementOp[] = [];
    for (let i = 0; i < rawOps.length; i++) {
      const op = parseOp(rawOps[i]);
      if (!op) {
        sendError(member, cid, "bad_message", `Änderung ${i + 1} ist ungültig; nichts gespeichert.`);
        return;
      }
      ops.push(op);
    }

    const by = { clientId: member.clientId, name: member.name };
    if (ops.length === 0) {
      // Nichts zu speichern: nur dem Absender bestätigen.
      if (!trySend(member, { t: "ops", by, cid, ops: [] })) remove(member, true);
      return;
    }

    let applied;
    try {
      applied = applyOps(db, channel.saveId, ops, member.name);
    } catch (error) {
      if (error instanceof SaveNotFoundError) {
        const text = JSON.stringify({
          t: "error",
          cid: null,
          code: "save_not_found",
          message: error.message,
        } satisfies ServerMessage);
        const own = JSON.stringify({
          t: "error",
          cid,
          code: "save_not_found",
          message: error.message,
        } satisfies ServerMessage);
        for (const other of channel.members.values()) trySend(other, other === member ? own : text);
        closeChannel(channel, CLOSE_SAVE_GONE, CLOSE_SAVE_GONE_REASON);
        return;
      }
      sendError(member, cid, "internal", "Änderung konnte nicht gespeichert werden.");
      return;
    }

    // Einmal serialisieren; nur der Absender bekommt seine cid zurück.
    const forOthers = JSON.stringify({ t: "ops", by, cid: null, ops: applied } satisfies ServerMessage);
    const forSender = JSON.stringify({ t: "ops", by, cid, ops: applied } satisfies ServerMessage);
    broadcast(channel, (to) => (to === member ? forSender : forOthers));
  }

  function handleSel(channel: Channel, member: Member, msg: Record<string, unknown>): void {
    const rawIds = msg["ids"];
    if (!Array.isArray(rawIds)) {
      sendError(member, null, "bad_message", 'Feld "ids" muss eine Liste sein.');
      return;
    }
    const ids: string[] = [];
    for (const id of rawIds) {
      if (ids.length >= MAX_SELECTION) break;
      if (isText(id, MAX_ID_LENGTH) && !ids.includes(id)) ids.push(id);
    }
    if (sameList(ids, member.selection)) return;
    member.selection = ids;
    broadcastPeers(channel, member);
  }

  function handleMessage(member: Member, text: string): void {
    if (member.gone) return;
    const channel = channelOf(member);
    if (!channel) return;

    // text.length zählt UTF-16-Einheiten; in UTF-8 sind es höchstens dreimal so viele Bytes.
    if (
      text.length > LIMITS.messageBytes ||
      (text.length * 3 > LIMITS.messageBytes && Buffer.byteLength(text, "utf8") > LIMITS.messageBytes)
    ) {
      sendError(member, null, "too_large", "Nachricht ist zu groß.");
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      sendError(member, null, "bad_message", "Nachricht ist kein gültiges JSON.");
      return;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      sendError(member, null, "bad_message", "Nachricht muss ein JSON-Objekt sein.");
      return;
    }
    const msg = parsed as Record<string, unknown>;
    if (channel === bib && msg["t"] !== "sel") {
      // Die Bibliothek wird über REST gespeichert; hier kommt nur die Auswahl an.
      sendError(member, null, "bad_message", "Unbekannte Nachricht.");
    } else if (msg["t"] === "ops") handleOps(channel, member, msg);
    else if (msg["t"] === "sel") handleSel(channel, member, msg);
    else sendError(member, null, "bad_message", "Unbekannte Nachricht.");
  }

  function join(
    saveId: string,
    rawName: string | null | undefined,
    conn: Connection,
  ): Session | null {
    const refuse = (code: ErrorCode, message: string, closeCode: number): null => {
      try {
        conn.send(JSON.stringify({ t: "error", cid: null, code, message } satisfies ServerMessage));
      } catch {
        // Verbindung war schon weg.
      }
      tryClose(conn, closeCode, message);
      return null;
    };

    const name = cleanUserName(rawName);
    let elements;
    try {
      elements = listElements(db, typeof saveId === "string" ? saveId : "");
      touchUser(name);
    } catch (error) {
      if (error instanceof SaveNotFoundError) {
        return refuse("save_not_found", "Diesen Speicherstand gibt es nicht.", CLOSE_SAVE_GONE);
      }
      return refuse("internal", "Speicherstand konnte nicht geladen werden.", CLOSE_INTERNAL);
    }

    let channel = channels.get(saveId);
    if (!channel) {
      channel = { saveId, members: new Map() };
      channels.set(saveId, channel);
    }
    const member: Member = {
      clientId: newId(),
      name,
      color: pickColor(channel),
      conn,
      selection: [],
      gone: false,
    };
    const peers = [...channel.members.values()].map(toPeer);
    channel.members.set(member.clientId, member);

    if (!trySend(member, { t: "init", self: toPeer(member), peers, elements })) {
      detach(channel, member);
      tryClose(conn, CLOSE_INTERNAL, "Verbindung gestört");
      return null;
    }
    broadcastPeers(channel, member);

    return {
      clientId: member.clientId,
      onMessage: (text) => handleMessage(member, text),
      onClose: () => remove(member, false),
    };
  }

  function joinBibliothek(rawName: string | null | undefined, conn: Connection): Session | null {
    const name = cleanUserName(rawName);
    try {
      touchUser(name);
    } catch {
      // Nur "zuletzt gesehen"; kein Grund, die Verbindung abzulehnen.
    }
    const member: Member = {
      clientId: newId(),
      name,
      color: pickColor(bib),
      conn,
      selection: [],
      gone: false,
    };
    const peers = [...bib.members.values()].map(toPeer);
    bib.members.set(member.clientId, member);
    if (!trySend(member, { t: "bib-init", self: toPeer(member), peers })) {
      detach(bib, member);
      tryClose(conn, CLOSE_INTERNAL, "Verbindung gestört");
      return null;
    }
    broadcastPeers(bib, member);
    return {
      clientId: member.clientId,
      onMessage: (text) => handleMessage(member, text),
      onClose: () => remove(member, false),
    };
  }

  function meldeBibliothek(by: BibVon, aenderungen: readonly BibAenderung[]): void {
    if (aenderungen.length === 0 || bib.members.size === 0) return;
    const text = JSON.stringify({ t: "bib", by, aenderungen: [...aenderungen] } satisfies ServerMessage);
    broadcast(bib, () => text);
  }

  function meldeBibliothekNeu(by: BibVon): void {
    if (bib.members.size === 0) return;
    const text = JSON.stringify({ t: "bib-neu", by } satisfies ServerMessage);
    broadcast(bib, () => text);
  }

  function meldeBibFotos(by: BibVon): void {
    if (bib.members.size === 0) return;
    const text = JSON.stringify({ t: "bib-fotos", by } satisfies ServerMessage);
    broadcast(bib, () => text);
  }

  return {
    join,
    joinBibliothek,
    meldeBibliothek,
    meldeBibliothekNeu,
    meldeBibFotos,
    bibliothekVerbindungen: () => bib.members.size,
    closeSave,
    closeAll() {
      closeChannel(bib, CLOSE_SERVER_STOP, "Server wird beendet");
      for (const channel of [...channels.values()]) {
        closeChannel(channel, CLOSE_SERVER_STOP, "Server wird beendet");
      }
    },
    stats() {
      let connections = 0;
      for (const channel of channels.values()) connections += channel.members.size;
      return { saves: channels.size, connections };
    },
  };
}
