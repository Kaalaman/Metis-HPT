import { computed, signal, type ReadonlySignal } from "@preact/signals";
import type { ElementOp, ElementRecord } from "../../shared/element.ts";
import { newId } from "../../shared/id.ts";
import { LIMITS, type ClientMessage, type Peer, type ServerMessage } from "../../shared/protocol.ts";
import { nutzerName } from "./state.ts";
import {
  auswaehlende,
  elementeVomTyp,
  leererZustand,
  nachrichtFuer,
  offeneNachrichten,
  wendeLokalAn,
  wendeNachrichtAn,
  wirksameOps,
  type SyncZustand,
} from "./sync-state.ts";

/**
 * Live-Abgleich für EINEN geöffneten Speicherstand (shared/protocol.ts).
 * Hält alle Elemente in Signalen, wendet eigene Änderungen sofort an und gleicht
 * mit dem Server ab. Verbindet sich bei Abbruch selbst neu (wachsende Pause) und
 * holt dann über `init` den kompletten Stand; noch nicht bestätigte eigene
 * Änderungen werden danach erneut geschickt.
 * Die Abgleich-Logik selbst steht in sync-state.ts.
 */

export type SyncStatus = "verbunden" | "verbindet" | "getrennt";

const zustand = signal<SyncZustand>(leererZustand());
const offenerSave = signal<string | null>(null);
const statusSignal = signal<SyncStatus>("getrennt");
const fehlerSignal = signal<string | null>(null);
const meldungSignal = signal<string | null>(null);

/** Verbindungsstatus. "getrennt" auch, wenn kein Speicherstand geöffnet ist. */
export const status: ReadonlySignal<SyncStatus> = statusSignal;
/** Kennung des geöffneten Speicherstands oder null. */
export const saveId: ReadonlySignal<string | null> = offenerSave;
/** true, sobald der komplette Stand einmal angekommen ist. Vorher sind `elements` leer. */
export const geladen = computed(() => zustand.value.geladen);
/** Alle Elemente des Speicherstands (inklusive eigener, noch nicht bestätigter Änderungen). */
export const elements = computed<ReadonlyMap<string, ElementRecord>>(() => zustand.value.elements);
/** Die anderen Personen im Speicherstand mit ihrer Auswahl. */
export const peers = computed<readonly Peer[]>(() => zustand.value.peers);
/** Ich selbst, wie der Server mich führt (Farbe, clientId). */
export const self = computed<Peer | null>(() => zustand.value.self);
/** Anzahl eigener Änderungen, die der Server noch nicht bestätigt hat. */
export const ausstehend = computed(() => zustand.value.pending.length);
/**
 * Endgültiger Fehler: Der Speicherstand existiert nicht (mehr). Es wird nicht neu verbunden;
 * der Rahmen zeigt den Text und führt zur Startseite.
 */
export const fehler: ReadonlySignal<string | null> = fehlerSignal;
/** Letzte Fehlermeldung des Servers zu einer Änderung (z. B. abgelehnt). Der Rahmen zeigt sie als Toast. */
export const meldung: ReadonlySignal<string | null> = meldungSignal;

const jeTyp = new Map<string, ReadonlySignal<ElementRecord[]>>();

/**
 * Elemente eines Typs als Signal (sortiert nach Kennung). Das Signal wird je Typ nur
 * einmal angelegt; das Array bleibt dasselbe, solange sich an diesem Typ nichts ändert.
 */
export function byType<T = unknown>(type: string): ReadonlySignal<ElementRecord<T>[]> {
  let s = jeTyp.get(type);
  if (!s) {
    let vorher: ElementRecord[] = [];
    s = computed(() => {
      const neu = elementeVomTyp(zustand.value.elements, type);
      if (neu.length === vorher.length && neu.every((el, i) => el === vorher[i])) return vorher;
      vorher = neu;
      return neu;
    });
    jeTyp.set(type, s);
  }
  return s as ReadonlySignal<ElementRecord<T>[]>;
}

/** Ein Element lesen. In einer Komponente oder einem `computed` gelesen, wird bei Änderungen neu gerechnet. */
export function get<T = unknown>(id: string): ElementRecord<T> | undefined {
  return zustand.value.elements.get(id) as ElementRecord<T> | undefined;
}

/** Wer (außer mir) hat dieses Element gerade ausgewählt? */
export function selectedBy(id: string): Peer[] {
  return auswaehlende(zustand.value.peers, id);
}

// ---------- Verbindung ----------

let socket: WebSocket | null = null;
let wartet: ReturnType<typeof setTimeout> | null = null;
let pause = 0;
let auswahlIds: string[] = [];

const PAUSE_START = 500;
const PAUSE_MAX = 15_000;
/** Schließcode des Servers: Speicherstand gibt es nicht (mehr). */
const CLOSE_SAVE_GONE = 4404;

function schicke(msg: ClientMessage): void {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

function verbinde(): void {
  const save = offenerSave.peek();
  if (!save) return;
  statusSignal.value = "verbindet";
  const schema = location.protocol === "https:" ? "wss" : "ws";
  const name = nutzerName.peek();
  const url = `${schema}://${location.host}/ws?save=${encodeURIComponent(save)}${name ? "&name=" + encodeURIComponent(name) : ""}`;
  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    planeNeuverbinden();
    return;
  }
  socket = ws;

  ws.onmessage = (ev) => {
    if (socket !== ws || typeof ev.data !== "string") return;
    let msg: ServerMessage;
    try {
      msg = JSON.parse(ev.data) as ServerMessage;
    } catch {
      return;
    }
    const r = wendeNachrichtAn(zustand.peek(), msg);
    zustand.value = r.zustand;
    if (msg.t === "init") {
      statusSignal.value = "verbunden";
      pause = 0;
      // Was vor dem Abbruch nicht mehr bestätigt wurde, noch einmal schicken (letzte Änderung gewinnt).
      for (const m of offeneNachrichten(r.zustand)) schicke(m);
      if (auswahlIds.length) schicke({ t: "sel", ids: auswahlIds });
    }
    if (r.fehler) {
      if (r.fehler.code === "save_not_found") endgueltig(r.fehler.message);
      else meldungSignal.value = r.fehler.message;
    }
  };
  ws.onclose = (ev) => {
    if (socket !== ws) return;
    socket = null;
    if (ev.code === CLOSE_SAVE_GONE) {
      endgueltig(ev.reason || "Diesen Speicherstand gibt es nicht (mehr).");
      return;
    }
    if (fehlerSignal.peek() != null) return;
    planeNeuverbinden();
  };
  ws.onerror = () => {
    // `close` folgt immer; dort wird neu verbunden.
  };
}

function planeNeuverbinden(): void {
  if (!offenerSave.peek()) return;
  statusSignal.value = "getrennt";
  pause = pause === 0 ? PAUSE_START : Math.min(PAUSE_MAX, pause * 2);
  if (wartet) clearTimeout(wartet);
  wartet = setTimeout(() => {
    wartet = null;
    verbinde();
  }, pause);
}

function endgueltig(text: string): void {
  fehlerSignal.value = text;
  statusSignal.value = "getrennt";
  trenne();
}

function trenne(): void {
  if (wartet) clearTimeout(wartet);
  wartet = null;
  const ws = socket;
  socket = null;
  if (ws) {
    ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {
      // schon zu
    }
  }
}

/**
 * Speicherstand öffnen und verbinden. Ein anderer offener Speicherstand wird vorher geschlossen.
 * Der Name kommt aus state.nutzerName. Derselbe Speicherstand noch einmal: nichts passiert.
 */
export function openSave(id: string): void {
  if (offenerSave.peek() === id && fehlerSignal.peek() == null) return;
  closeSave();
  offenerSave.value = id;
  pause = 0;
  verbinde();
}

/** Verbindung schließen und den Speicher leeren. */
export function closeSave(): void {
  trenne();
  auswahlIds = [];
  pause = 0;
  offenerSave.value = null;
  zustand.value = leererZustand();
  statusSignal.value = "getrennt";
  fehlerSignal.value = null;
  meldungSignal.value = null;
}

/** Verbindung neu aufbauen, z. B. nach einer Namensänderung. Der lokale Stand bleibt bis zum `init`. */
export function reconnect(): void {
  if (!offenerSave.peek() || fehlerSignal.peek() != null) return;
  trenne();
  pause = 0;
  verbinde();
}

/**
 * Änderungen speichern: sofort lokal sichtbar, dann an den Server. Mehrere Ops in einem
 * Aufruf gelten zusammen (alles oder nichts). Ops ohne Wirkung werden weggelassen.
 * Ohne Verbindung bleiben sie vorgemerkt und gehen nach dem Wiederverbinden raus.
 * Rückgabe: die `cid` der Nachricht, oder null, wenn nichts zu tun war.
 */
export function send(ops: readonly ElementOp[]): string | null {
  if (!offenerSave.peek() || fehlerSignal.peek() != null) return null;
  const wirksam = wirksameOps(zustand.peek(), ops);
  if (wirksam.length === 0) return null;
  let letzte: string | null = null;
  let z = zustand.peek();
  const zeit = new Date().toISOString();
  // Sehr große Änderungen in mehrere Nachrichten teilen (Obergrenze des Servers).
  for (let i = 0; i < wirksam.length; i += LIMITS.opsPerMessage) {
    const cid = newId();
    z = wendeLokalAn(z, cid, wirksam.slice(i, i + LIMITS.opsPerMessage), nutzerName.peek() || "ich", zeit);
    const p = z.pending[z.pending.length - 1];
    if (p && zustand.peek().geladen) schicke(nachrichtFuer(p));
    letzte = cid;
  }
  zustand.value = z;
  return letzte;
}

/** Kurzformen für ein einzelnes Element. */
export function put(id: string, type: string, data: unknown): string | null {
  return send([{ op: "put", id, type, data }]);
}
export function del(...ids: string[]): string | null {
  return send(ids.map((id) => ({ op: "del", id }) as const));
}

/** Eigene Auswahl den anderen mitteilen. */
export function setSelection(ids: readonly string[]): void {
  if (ids.length === auswahlIds.length && ids.every((id, i) => id === auswahlIds[i])) return;
  auswahlIds = [...ids];
  if (zustand.peek().geladen) schicke({ t: "sel", ids: auswahlIds });
}

/** Gezeigte Meldung als erledigt markieren. */
export function meldungGelesen(): void {
  meldungSignal.value = null;
}
