import { effect, signal, type ReadonlySignal, type Signal } from "@preact/signals";
import {
  BIB_KANAL,
  bibSchluessel,
  type BibAenderung,
  type BibArt,
  type BibVon,
  type ClientMessage,
  type Peer,
  type ServerMessage,
} from "../../../shared/protocol.ts";
import { setzeClientKennung } from "../api.ts";
import { nutzerName } from "../state.ts";
import {
  aenderungenDerArt,
  bearbeitende,
  holeNach,
  ladenAbgebrochen,
  ladenBeginnt,
  ladenFertig,
  leererAbgleich,
  spieleEin,
  type AbgleichErgebnis,
  type AbgleichZustand,
  type EinspielOptionen,
  type Versioniert,
} from "./bib-abgleich.ts";

/**
 * Live-Abgleich der Bibliothek (Materialien, Aufbauten, Verlegeregeln) über den
 * Bibliothek-Kanal (shared/protocol.ts). Die Verbindung besteht, sobald ein Name gewählt
 * ist – unabhängig davon, ob ein Projekt offen ist – und verbindet sich bei Abbruch selbst
 * neu. Gespeichert wird weiter über REST; hier kommen nur die Meldungen an:
 *  - `bib`: gespeicherte Datensätze bzw. Löschungen → die Stores spielen sie ein,
 *  - `bib-neu`: Import → die Stores laden neu,
 *  - `bib-fotos`: Fotos der Bibliothek geändert → modell/bib-fotos.ts lädt die Fotoliste neu,
 *  - `peers`: wer welchen Datensatz gerade ausgewählt hat.
 * Die Logik dazu steht in bib-abgleich.ts.
 */

const peersSignal = signal<readonly Peer[]>([]);
const selfSignal = signal<Peer | null>(null);
const verbundenSignal = signal(false);

/** Die anderen Personen im Bibliothek-Kanal mit dem Datensatz, den sie gerade ausgewählt haben. */
export const bibPeers: ReadonlySignal<readonly Peer[]> = peersSignal;
/** Ich selbst im Bibliothek-Kanal (Farbe, clientId); null ohne Verbindung. */
export const bibSelf: ReadonlySignal<Peer | null> = selfSignal;
/** true, solange die Verbindung steht (Änderungen anderer kommen sofort an). */
export const bibVerbunden: ReadonlySignal<boolean> = verbundenSignal;

/** Wer (außer mir) hat diesen Datensatz gerade ausgewählt? Liest das Signal. */
export function bearbeitetVon(art: BibArt, id: string): Peer[] {
  return bearbeitende(peersSignal.value, art, id);
}

// ---------- Hinweis "von <Name> geändert" ----------

interface FremdHinweis {
  name: string;
  /** Zeitpunkt in ms; nach HINWEIS_MS verschwindet der Hinweis. */
  zeit: number;
}

const HINWEIS_MS = 12_000;
const hinweise = signal<ReadonlyMap<string, FremdHinweis>>(new Map());

/** Name der Person, die diesen Datensatz eben geändert hat, oder null. Liest das Signal. */
export function ebenGeaendertVon(art: BibArt, id: string): string | null {
  return hinweise.value.get(bibSchluessel(art, id))?.name ?? null;
}

function merkeFremd(art: BibArt, id: string, name: string): void {
  const s = bibSchluessel(art, id);
  const eintrag: FremdHinweis = { name, zeit: Date.now() };
  const neu = new Map(hinweise.peek());
  neu.set(s, eintrag);
  hinweise.value = neu;
  setTimeout(() => {
    if (hinweise.peek().get(s) !== eintrag) return;
    const m = new Map(hinweise.peek());
    m.delete(s);
    hinweise.value = m;
  }, HINWEIS_MS);
}

/** Hinweis entfernen, z. B. wenn man den Datensatz selbst gespeichert hat. */
export function hinweisGelesen(art: BibArt, id: string): void {
  const s = bibSchluessel(art, id);
  if (!hinweise.peek().has(s)) return;
  const m = new Map(hinweise.peek());
  m.delete(s);
  hinweise.value = m;
}

// ---------- Anbindung der Stores ----------

interface Empfaenger {
  aenderungen(aenderungen: readonly BibAenderung[], by: BibVon, eigene: boolean): void;
  /** Alles neu laden: Import eines anderen oder Verbindung war unterbrochen. */
  neuLaden(wiederVerbunden: boolean): void;
}

const empfaenger: Empfaenger[] = [];

/** Wer bei `bib-fotos` (und nach dem Verbinden) die Fotos der Bibliothek neu laden will. */
const fotoEmpfaenger: (() => void)[] = [];
export function beiBibFotos(fn: () => void): void {
  fotoEmpfaenger.push(fn);
}

export interface Abgleicher<T extends Versioniert> {
  /** Vor dem Laden der ganzen Liste rufen. */
  ladenBeginnt(): void;
  /** Geladene Liste übernehmen (setzt das Signal). */
  ladenFertig(geladen: readonly T[]): void;
  ladenAbgebrochen(): void;
  /** Antwort des Servers auf eine eigene Änderung übernehmen (nie über eine neuere Fassung). */
  antwort(datensatz: T): void;
  /** Eigene Änderung an `id` ist beantwortet oder gescheitert: Zurückgestelltes einspielen. */
  nachholen(id: string): void;
}

/**
 * Hängt eine Liste (Signal) an den Bibliothek-Kanal: eintreffende Datensätze dieser Art
 * werden mit Versionsvergleich eingespielt.
 */
export function abgleicher<T extends Versioniert>(opt: {
  art: BibArt;
  liste: Signal<T[]>;
  /** Ist die Liste geladen? Vorher wird nichts eingespielt. */
  geladen: () => boolean;
  /** Läuft zu dieser Kennung gerade eine eigene Änderung zum Server? */
  offen: (id: string) => boolean;
  sortiere?: (a: T, b: T) => number;
  /** Jemand anderes hat einen Datensatz gelöscht. */
  beiGeloescht?: (datensatz: T, name: string) => void;
  /** Neu laden (Import eines anderen, Verbindung war unterbrochen). */
  neuLaden: (wiederVerbunden: boolean) => void;
}): Abgleicher<T> {
  let z: AbgleichZustand<T> = leererAbgleich<T>();
  const optionen = (): EinspielOptionen<T> => ({ offen: opt.offen, sortiere: opt.sortiere, geladen: opt.geladen() });

  /** Zustand der Logik mit der Liste im Signal zusammenführen (andere Stellen setzen das Signal direkt). */
  const mitListe = (): AbgleichZustand<T> => (z.liste === opt.liste.peek() ? z : { ...z, liste: opt.liste.peek() });
  const uebernimm = (r: AbgleichErgebnis<T>): void => {
    z = r.zustand;
    if (z.liste !== opt.liste.peek()) opt.liste.value = z.liste as T[];
    for (const e of r.ereignisse) {
      if (e.art === "geaendert") merkeFremd(opt.art, e.id, e.name);
      else opt.beiGeloescht?.(e.datensatz, e.name);
    }
  };

  empfaenger.push({
    aenderungen(aenderungen, by, eigene) {
      for (const aenderung of aenderungenDerArt<T>(aenderungen, opt.art)) {
        uebernimm(spieleEin(mitListe(), { aenderung, name: by.name, eigene }, optionen()));
      }
    },
    neuLaden: opt.neuLaden,
  });

  return {
    ladenBeginnt() {
      z = ladenBeginnt(mitListe());
    },
    ladenFertig(geladen) {
      uebernimm({ zustand: ladenFertig(z, geladen, optionen()), ereignisse: [] });
    },
    ladenAbgebrochen() {
      z = ladenAbgebrochen(z);
    },
    antwort(datensatz) {
      uebernimm(spieleEin(mitListe(), { aenderung: { op: "put", datensatz }, name: "", eigene: true }, { sortiere: opt.sortiere, geladen: true, still: true }));
    },
    nachholen(id) {
      uebernimm(holeNach(mitListe(), id, optionen()));
    },
  };
}

// ---------- Verbindung ----------

let socket: WebSocket | null = null;
let wartet: ReturnType<typeof setTimeout> | null = null;
let pause = 0;
let warVerbunden = false;
let auswahl: string[] = [];

const PAUSE_START = 500;
const PAUSE_MAX = 15_000;

function schicke(msg: ClientMessage): void {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

function aufNachricht(msg: ServerMessage): void {
  switch (msg.t) {
    case "bib-init": {
      selfSignal.value = msg.self;
      peersSignal.value = msg.peers;
      verbundenSignal.value = true;
      setzeClientKennung(msg.self.clientId);
      pause = 0;
      if (auswahl.length) schicke({ t: "sel", ids: auswahl });
      // Was vor dem Verbinden oder während einer Unterbrechung geändert wurde, kam nicht an.
      const wieder = warVerbunden;
      warVerbunden = true;
      for (const e of empfaenger) e.neuLaden(wieder);
      for (const f of fotoEmpfaenger) f();
      break;
    }
    case "peers":
      peersSignal.value = msg.peers;
      break;
    case "bib": {
      const eigene = msg.by.clientId != null && msg.by.clientId === selfSignal.peek()?.clientId;
      for (const e of empfaenger) e.aenderungen(msg.aenderungen, msg.by, eigene);
      break;
    }
    case "bib-fotos":
      for (const f of fotoEmpfaenger) f();
      break;
    case "bib-neu":
      // Der eigene Import lädt selbst neu.
      if (msg.by.clientId != null && msg.by.clientId === selfSignal.peek()?.clientId) break;
      for (const e of empfaenger) e.neuLaden(false);
      break;
    default:
      // Unbekannte oder hier nicht erwartete Nachricht: ignorieren.
      break;
  }
}

function getrennt(): void {
  verbundenSignal.value = false;
  selfSignal.value = null;
  peersSignal.value = [];
  setzeClientKennung(null);
}

function verbinde(): void {
  const name = nutzerName.peek();
  if (!name) return;
  const schema = location.protocol === "https:" ? "wss" : "ws";
  const url = `${schema}://${location.host}/ws?kanal=${BIB_KANAL}&name=${encodeURIComponent(name)}`;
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
    if (typeof msg !== "object" || msg === null) return;
    aufNachricht(msg);
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    getrennt();
    planeNeuverbinden();
  };
  ws.onerror = () => {
    // `close` folgt immer; dort wird neu verbunden.
  };
}

function planeNeuverbinden(): void {
  if (!nutzerName.peek()) return;
  pause = pause === 0 ? PAUSE_START : Math.min(PAUSE_MAX, pause * 2);
  if (wartet) clearTimeout(wartet);
  wartet = setTimeout(() => {
    wartet = null;
    verbinde();
  }, pause);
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
  getrennt();
}

/**
 * Den anderen mitteilen, welchen Datensatz der Bibliothek ich gerade ausgewählt habe
 * (null = keinen, z. B. beim Verlassen der Bibliothek).
 */
export function setzeBibAuswahl(wahl: { art: BibArt; id: string } | null): void {
  const ids = wahl ? [bibSchluessel(wahl.art, wahl.id)] : [];
  if (ids.length === auswahl.length && ids[0] === auswahl[0]) return;
  auswahl = ids;
  if (verbundenSignal.peek()) schicke({ t: "sel", ids });
}

// Im Browser: verbinden, sobald ein Name gewählt ist; bei neuem Namen neu verbinden,
// damit die anderen ihn sehen. (In Tests ohne Fenster passiert hier nichts.)
if (typeof window !== "undefined" && typeof WebSocket !== "undefined") {
  effect(() => {
    const name = nutzerName.value;
    trenne();
    pause = 0;
    if (name) verbinde();
  });
}
