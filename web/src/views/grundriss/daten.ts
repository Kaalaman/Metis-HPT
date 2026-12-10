/**
 * Daten des Grundriss-Editors: Skizze und Räume je Geschoss aus dem Live-Abgleich,
 * der Löser (planegcs, erst beim ersten Bedarf geladen), der Verlauf je
 * Speicherstand und der EINE Weg, auf dem Änderungen gespeichert werden
 * (`fuehreAus`): Ops bilden → vorläufig anwenden → lösen → bei Erfolg eigene Ops
 * und Löser-Ops zusammen senden und als einen Schritt in den Verlauf; sonst
 * nichts ändern und die Meldung zeigen.
 */
import { computed, signal, type ReadonlySignal } from "@preact/signals";
import wasmUrl from "@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url";
import type { ElementOp } from "../../../../shared/element.ts";
import {
  applyOps,
  createSolver,
  erkenneRaeume,
  fromElements,
  ordneRaeume,
  SKIZZEN_TYPEN,
  Verlauf,
  type ErkannterRaum,
  type LoeseErgebnis,
  type LoeseOptionen,
  type LoeseStatus,
  type RaumElement,
  type Sketch,
  type SkizzenElement,
  type Solver,
  type Zustand,
} from "../../../../shared/sketch/index.ts";
import { geschossId } from "../../state.ts";
import * as sync from "../../sync.ts";

// ---------------------------------------------------------------- Skizze und Räume

const typSignale = SKIZZEN_TYPEN.map((t) => sync.byType(t));
const skizzen = new Map<string, ReadonlySignal<Sketch>>();

/**
 * Aktuelle Skizze eines Geschosses aus den Elementen des geöffneten Speicherstands.
 * Je Geschoss wird ein Signal angelegt; es rechnet nur neu, wenn sich Skizzen-Elemente ändern.
 */
export function skizzeFuerGeschoss(id: string): ReadonlySignal<Sketch> {
  let s = skizzen.get(id);
  if (!s) {
    s = computed(() => {
      const alle: SkizzenElement[] = [];
      for (const t of typSignale) for (const el of t.value) alle.push(el);
      return fromElements(alle, id);
    });
    skizzen.set(id, s);
  }
  return s;
}

/** Erkannter Raum mit dem zugeordneten gespeicherten Namen. */
export interface RaumInfo extends ErkannterRaum {
  /** Kennung für die Auswahl: id des Raum-Elements, sonst "raum:" + Schlüssel. */
  id: string;
  /**
   * Dauerhafte Raum-id (shared/sketch/rooms.ts, Abschnitt Raum-Identität): id des Raum-Elements,
   * sonst die vorläufige id, mit der das Raum-Element beim ersten Speichern angelegt wird.
   * An ihr hängen Raumhöhe, Flächen und Heizkreise (`raumKey`).
   */
  raumId: string;
  /** Vergebener Name; leer, wenn der Raum noch nicht benannt ist. */
  name: string;
  /** Name für die Anzeige ("Raum 2", solange keiner vergeben ist). */
  anzeigeName: string;
  element?: RaumElement;
}

/** Räume einer Skizze erkennen und die gespeicherten Namen zuordnen. */
export function raeumeAus(s: Sketch): RaumInfo[] {
  const erkannt = erkenneRaeume(s);
  const zuordnung = ordneRaeume(erkannt, [...s.raeume.values()], s.geschossId);
  return zuordnung.raeume.map((z, i) => {
    const r = z.raum;
    const element = z.element ?? undefined;
    const name = element?.data.name ?? "";
    const info: RaumInfo = { ...r, id: element?.id ?? "raum:" + r.schluessel, raumId: z.raumId, name, anzeigeName: name || `Raum ${i + 1}` };
    if (element) info.element = element;
    return info;
  });
}

const raumSignale = new Map<string, ReadonlySignal<RaumInfo[]>>();

/** Erkannte Räume eines Geschosses mit ihren Namen (lichte Fläche in `flaeche_m2`). */
export function raeumeFuerGeschoss(id: string): ReadonlySignal<RaumInfo[]> {
  let s = raumSignale.get(id);
  if (!s) {
    const skizze = skizzeFuerGeschoss(id);
    s = computed(() => raeumeAus(skizze.value));
    raumSignale.set(id, s);
  }
  return s;
}

const LEER = fromElements([], "");

/** Skizze des aktuellen Geschosses; ohne Geschoss eine leere Skizze. */
export const skizze = computed<Sketch>(() => {
  const id = geschossId.value;
  return id ? skizzeFuerGeschoss(id).value : LEER;
});

export const raeume = computed<RaumInfo[]>(() => {
  const id = geschossId.value;
  return id ? raeumeFuerGeschoss(id).value : [];
});

// ---------------------------------------------------------------- Löser

export type SolverStand = "nein" | "laedt" | "bereit" | "fehler";
export const solverStand = signal<SolverStand>("nein");

let solver: Solver | null = null;
let ladung: Promise<Solver> | null = null;

/** Löser laden (einmal je Sitzung). Schlägt das Laden fehl, wird beim nächsten Aufruf neu versucht. */
export function ladeSolver(): Promise<Solver> {
  if (!ladung) {
    solverStand.value = "laedt";
    ladung = createSolver({ locateFile: () => wasmUrl }).then(
      (s) => {
        solver = s;
        solverStand.value = "bereit";
        return s;
      },
      (e: unknown) => {
        ladung = null;
        solverStand.value = "fehler";
        throw e;
      },
    );
  }
  return ladung;
}

/** Der geladene Löser oder null (dann `ladeSolver()` rufen). */
export function geladenerSolver(): Solver | null {
  return solver;
}

/** Hat die Skizze Bedingungen oder treibende Maße, die ein Löser halten muss? */
export function brauchtLoeser(s: Sketch): boolean {
  if (s.bedingungen.size > 0) return true;
  for (const m of s.masse.values()) if (m.data.treibend) return true;
  return false;
}

/**
 * Lösen für die Vorschau beim Ziehen. null = der Löser lädt noch (wird angestoßen).
 * Ohne Bedingungen rechnet der Kern selbst; dafür ist kein Löser nötig.
 */
export function loeseVorschau(s: Sketch, opt: LoeseOptionen): LoeseErgebnis | null {
  if (!brauchtLoeser(s)) {
    const ops: ElementOp[] = [];
    for (const z of opt.ziehen ?? []) {
      const p = s.punkte.get(z.punktId);
      if (p) ops.push({ op: "put", id: p.id, type: p.type, data: { ...p.data, x: z.x, y: z.y } });
    }
    return {
      status: "unterbestimmt",
      angewendet: true,
      ops,
      punkte: new Map(),
      freiheitsgrade: 2 * s.punkte.size,
      konflikt: [],
      redundant: [],
      verletzt: [],
      ungueltig: [],
      meldung: "",
      dauer_ms: 0,
    };
  }
  if (!solver) {
    void ladeSolver().catch(() => undefined);
    return null;
  }
  return solver.loese(s, opt);
}

// ---------------------------------------------------------------- Zustand der Skizze (Kopfzeile)

export interface SkizzenStatus {
  status: LoeseStatus | "leer" | "laedt";
  freiheitsgrade: number | null;
  /** Überzählige, widersprüchliche oder verletzte Bedingungen/Maße. */
  ids: string[];
  meldung: string;
}

/** Zustand der aktuellen Skizze; rechnet bei jeder Änderung neu (nicht während des Ziehens). */
export const skizzenStatus = computed<SkizzenStatus>(() => {
  const s = skizze.value;
  const stand = solverStand.value;
  if (s.punkte.size === 0) return { status: "leer", freiheitsgrade: 0, ids: [], meldung: "" };
  if (!brauchtLoeser(s)) return { status: "unterbestimmt", freiheitsgrade: 2 * s.punkte.size, ids: [], meldung: "" };
  if (!solver || stand !== "bereit") {
    if (stand === "fehler") return { status: "fehler", freiheitsgrade: null, ids: [], meldung: "Der Löser konnte nicht geladen werden." };
    return { status: "laedt", freiheitsgrade: null, ids: [], meldung: "" };
  }
  const r = solver.loese(s);
  return { status: r.status, freiheitsgrade: r.freiheitsgrade, ids: [...r.konflikt, ...r.redundant, ...r.verletzt], meldung: r.meldung };
});

// ---------------------------------------------------------------- Meldung

export interface Meldung {
  text: string;
  /** Beteiligte Bedingungen/Maße; sie werden im Plan hervorgehoben. */
  ids: string[];
}

/** Letzte Meldung des Lösers zu einer abgelehnten Änderung; null = keine. */
export const meldung = signal<Meldung | null>(null);
/** Zählt abgelehnte Änderungen; die Eigenschaften-Spalte baut ihre Felder dann neu auf, damit wieder der gültige Wert dasteht. */
export const abgelehnt = signal(0);

// ---------------------------------------------------------------- Verlauf

const verlaeufe = new Map<string, Verlauf>();
/** Zählt bei jeder Änderung am Verlauf hoch, damit die Knöpfe neu zeichnen. */
export const verlaufStand = signal(0);

function verlauf(): Verlauf | null {
  const save = sync.saveId.peek();
  if (!save) return null;
  let v = verlaeufe.get(save);
  if (!v) {
    v = new Verlauf();
    verlaeufe.set(save, v);
  }
  return v;
}

const zustand: Zustand = (id) => {
  const el = sync.elements.peek().get(id);
  return el ? { type: el.type, data: el.data } : undefined;
};

export function verlaufInfo(): { undo: string | null; redo: string | null } {
  void verlaufStand.value;
  const v = verlauf();
  return {
    undo: v?.kannUndo ? (v.undoName ?? "") : null,
    redo: v?.kannRedo ? (v.redoName ?? "") : null,
  };
}

/** Letzten eigenen Schritt umkehren. Liefert den Namen des Schritts oder null. */
export function rueckgaengig(): string | null {
  const v = verlauf();
  if (!v?.kannUndo) return null;
  const name = v.undoName ?? "";
  sync.send(v.undo(zustand));
  verlaufStand.value++;
  meldung.value = null;
  return name;
}

export function wiederholen(): string | null {
  const v = verlauf();
  if (!v?.kannRedo) return null;
  const name = v.redoName ?? "";
  sync.send(v.redo(zustand));
  verlaufStand.value++;
  meldung.value = null;
  return name;
}

// ---------------------------------------------------------------- Ausführen

export interface AusfuehrOptionen {
  /** false = nicht lösen (reine Eigenschaften, Löschen, schon gelöste Zieh-Ergebnisse). */
  loesen?: boolean;
  /** ids automatisch vorgeschlagener Bedingungen in den Ops: überzählige oder unlösbare davon werden weggelassen. */
  autoIds?: readonly string[];
  /** Punkte, die beim Lösen an eine Stelle gezogen werden (z. B. x/y eines Punkts eintippen). */
  ziehen?: LoeseOptionen["ziehen"];
}

/** true, solange eine Änderung auf das Laden des Lösers wartet; so lange werden keine weiteren angenommen. */
export const beschaeftigt = signal(false);

function eineOpJeId(ops: readonly ElementOp[]): ElementOp[] {
  const letzte = new Map<string, ElementOp>();
  for (const op of ops) {
    letzte.delete(op.id);
    letzte.set(op.id, op);
  }
  return [...letzte.values()];
}

/**
 * Änderung ausführen: lösen (falls nötig), senden, in den Verlauf legen.
 * Liefert false, wenn nichts geändert wurde (Widerspruch, Löser nicht ladbar,
 * gerade beschäftigt); die Begründung steht dann in `meldung`.
 */
export async function fuehreAus(name: string, ops: readonly ElementOp[], opt?: AusfuehrOptionen): Promise<boolean> {
  const gid = geschossId.peek();
  const v = verlauf();
  if (!gid || !v || ops.length === 0 || beschaeftigt.peek()) return false;
  let eigene: ElementOp[] = [...ops];
  let alle = eigene;

  if (opt?.loesen !== false && brauchtLoeser(applyOps(skizzeFuerGeschoss(gid).peek(), eigene))) {
    let l = solver;
    if (!l) {
      beschaeftigt.value = true;
      try {
        l = await ladeSolver();
      } catch {
        meldung.value = { text: "Der Löser konnte nicht geladen werden. Die Änderung wurde nicht übernommen.", ids: [] };
        abgelehnt.value++;
        return false;
      } finally {
        beschaeftigt.value = false;
      }
      if (geschossId.peek() !== gid) return false;
    }
    const s = skizzeFuerGeschoss(gid).peek();
    const lopt: LoeseOptionen | undefined = opt?.ziehen ? { ziehen: opt.ziehen } : undefined;
    let r = l.loese(applyOps(s, eigene), lopt);
    const auto = new Set(opt?.autoIds ?? []);
    if (auto.size > 0) {
      // Vorschläge sind kein Wunsch des Nutzers: was überzählig ist oder das Lösen verhindert, entfällt.
      const weg = !r.angewendet ? auto : new Set(r.redundant.filter((id) => auto.has(id)));
      if (weg.size > 0) {
        eigene = eigene.filter((op) => !weg.has(op.id));
        r = l.loese(applyOps(s, eigene), lopt);
      }
    }
    if (!r.angewendet) {
      meldung.value = { text: r.meldung, ids: [...new Set([...r.konflikt, ...r.verletzt])] };
      abgelehnt.value++;
      return false;
    }
    alle = [...eigene, ...r.ops];
  }

  alle = eineOpJeId(alle);
  v.ausfuehren(zustand, alle, name);
  sync.send(alle);
  verlaufStand.value++;
  meldung.value = null;
  return true;
}
