/**
 * Löser: Adapter auf planegcs (Skizzen-Löser aus FreeCAD als WebAssembly,
 * Paket @salusoft89/planegcs 1.3.0).
 *
 * LADEN
 * Das Paket enthält `dist/planegcs_dist/planegcs.js` (Emscripten-Lader) und
 * daneben `dist/planegcs_dist/planegcs.wasm` (rund 0,5 MB). Der Lader wird
 * hier erst in `createSolver()` per dynamischem import geholt; wer nur
 * zeichnet, lädt ihn nicht.
 *
 * - Node (Tests, Server): `await createSolver()` – der Lader findet die
 *   .wasm-Datei selbst neben seiner .js-Datei.
 * - Browser unter Vite: Die Adresse der .wasm-Datei muss ausdrücklich
 *   übergeben werden, sonst sucht der Lader sie neben dem gebündelten
 *   JavaScript und findet sie nicht:
 *
 *     import wasmUrl from "@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url";
 *     import { createSolver } from "../../shared/sketch/solver.ts";
 *     const solver = await createSolver({ locateFile: () => wasmUrl });
 *
 *   (`?url` ist durch "types": ["vite/client"] in web/tsconfig.json typisiert.)
 *   Der Lader enthält einen Node-Zweig mit `import("node:module")`, der im
 *   Browser nie läuft; Vite meldet dazu höchstens einen Hinweis.
 *
 * ARBEITSWEISE
 * - Immer nur EIN Geschoss je Lauf (die Skizze trägt genau ein Geschoss).
 * - `loese(skizze)` verändert die Skizze nicht. Es liefert neue
 *   Punktkoordinaten als `ops` (put nur für wirklich bewegte Punkte).
 * - Übliche Folge in der Oberfläche: Änderung als Ops bilden (z. B.
 *   `massAendern`), mit `applyOps` vorläufig anwenden, `loese()` aufrufen.
 *   Bei `angewendet: true` Änderung + `ergebnis.ops` zusammen senden und in
 *   den Verlauf legen; sonst die Änderung verwerfen und `meldung` zeigen.
 * - Bei Widerspruch wird NICHTS verändert (`ops` leer, kein stilles Auflösen).
 * - Ziehen: `loese(skizze, { ziehen: [{ punktId, x, y }] })`. Der gezogene
 *   Punkt bekommt eine temporäre Bedingung auf die Cursorlage (planegcs
 *   `temporary`): Er folgt dem Cursor, so weit die übrigen Bedingungen es
 *   erlauben; der Rest folgt den Bedingungen. Gelingt das vom gespeicherten
 *   Stand aus nicht, wird es mit der Cursorlage als Startwert noch einmal
 *   versucht. Ist die Lage nicht erreichbar, bleibt alles, wie es war
 *   (Status "nicht_loesbar").
 * - Anzeigemaße (`treibend: false`) gehen nicht in den Löser; ihren Wert
 *   liefert `massIstwert()` aus constraints.ts.
 * - "fest" wird als Koordinaten-Bedingung auf die gespeicherte Lage
 *   übersetzt (nicht als fixierter Parameter), weil planegcs Widersprüche
 *   mit fixierten Punkten sonst nicht meldet.
 * - Gegenprobe: Nach jedem Lauf werden alle Bedingungen und Maße mit den
 *   neuen Koordinaten nachgerechnet. Erst wenn alle erfüllt sind, gilt das
 *   Ergebnis.
 * - Ruhige Lage: Eine Skizze ohne "fest" darf als Ganzes wandern. Damit sie
 *   das nicht tut, wird das Ergebnis so zurückgeschoben, dass der mittlere
 *   (Median-)Versatz aller Punkte null ist. Beim Ziehen entfällt das.
 *
 * GRENZEN
 * - Die Rechenzeit wächst stark mit der Größe; sehr große Systeme brechen im
 *   WebAssembly mit Speichermangel ab. Deshalb gilt je Skizze eine
 *   Obergrenze: MAX_PUNKTE Punkte und MAX_BEDINGUNGEN Löser-Bedingungen
 *   (eine Bedingung "fest" zählt je Punkt doppelt). Darüber kommt der Status
 *   "zu_gross" statt eines Absturzes. Gemessen (Node, dieser Rechner):
 *   Raster aus 256 Punkten mit ~1000 Bedingungen 35–65 ms; 250 Punkte als
 *   lose Kette nur mit Längenmaßen 0,2 s, beim Ziehen 2 s.
 * - planegcs schreibt bei überzähligen Bedingungen eine Zeile
 *   "Sketcher::RedundantSolving…" auf die Konsole; das lässt sich von außen
 *   nicht abstellen.
 * - Beim Ziehen meldet planegcs überzählige Bedingungen teils als Konflikt;
 *   maßgeblich ist dann die Gegenprobe.
 * - Winkelmaße nahe ±180° und sehr große Sprünge eines Maßes können am
 *   Startwert scheitern (Status "nicht_loesbar", nichts verändert).
 */
import type { ElementOp } from "../element.ts";
import { PUNKT } from "./model.ts";
import type { Sketch } from "./sketch.ts";
import { bedingungAbweichung, bedingungForm, benenne, massAbweichung, massForm } from "./constraints.ts";
import { abstand } from "./geometry.ts";
import type { Vec } from "./geometry.ts";

/** Höchste Zahl von Punkten je Skizze, die an den Löser geht. */
export const MAX_PUNKTE = 250;
/** Höchste Zahl von Löser-Bedingungen (Bedingungen + treibende Maße, "fest" zählt je Koordinate). */
export const MAX_BEDINGUNGEN = 800;

export type LoeseStatus =
  /** Alle Bedingungen erfüllt, nichts mehr frei beweglich. */
  | "geloest"
  /** Erfüllt, aber noch `freiheitsgrade` frei (der Normalfall beim Zeichnen). */
  | "unterbestimmt"
  /** Erfüllt, aber mit überzähligen (doppelten) Bedingungen, siehe `redundant`. */
  | "ueberbestimmt"
  /** Bedingungen widersprechen sich, siehe `konflikt`. Nichts verändert. */
  | "widerspruechlich"
  /** Keine Lösung gefunden, siehe `verletzt`. Nichts verändert. */
  | "nicht_loesbar"
  /** Skizze über der Obergrenze. Nichts verändert. */
  | "zu_gross"
  /** Der Löser ist ausgefallen (z. B. Speichermangel). Nichts verändert. */
  | "fehler";

export interface LoeseErgebnis {
  status: LoeseStatus;
  /** true = `ops` und `punkte` sind gültig und sollen übernommen werden. */
  angewendet: boolean;
  /** put-Ops für alle Punkte, die sich um mehr als die Toleranz bewegt haben. */
  ops: ElementOp[];
  /** Neue Lage aller Punkte (bei `angewendet: false` die alte). */
  punkte: Map<string, Vec>;
  /** Verbleibende Freiheitsgrade; null, wenn nicht bestimmbar. */
  freiheitsgrade: number | null;
  /** ids der Bedingungen/Maße, die sich widersprechen. */
  konflikt: string[];
  /** ids überzähliger Bedingungen/Maße. */
  redundant: string[];
  /** ids der Bedingungen/Maße, die in der Gegenprobe nicht erfüllt sind. */
  verletzt: string[];
  /** ids von Bedingungen/Maßen mit fehlenden oder unpassenden Verweisen (übergangen). */
  ungueltig: string[];
  /** Klartext für die Anzeige, mit den beteiligten Bedingungen benannt. */
  meldung: string;
  dauer_ms: number;
}

export interface LoeseOptionen {
  /** Punkte, die dem Cursor folgen sollen. */
  ziehen?: readonly { punktId: string; x: number; y: number }[];
  /** Ab welcher Bewegung (cm) ein Punkt als verändert gilt, Standard 1e-4. */
  toleranz_cm?: number;
}

export interface SolverOptionen {
  /** Adresse der Datei planegcs.wasm (im Browser unter Vite nötig, siehe Kopfkommentar). */
  locateFile?: () => string;
  maxPunkte?: number;
  maxBedingungen?: number;
}

export interface Solver {
  loese(skizze: Sketch, opt?: LoeseOptionen): LoeseErgebnis;
  /**
   * Nach einem Ausfall (Status "fehler") wird das WebAssembly-Modul von
   * selbst neu geladen; dieses Promise ist erfüllt, sobald der Löser wieder
   * bereit ist.
   */
  bereit(): Promise<void>;
}

// --- Schmale Sicht auf planegcs (die mitgelieferten Typen sind hier bewusst nicht durchgereicht) ---

type Primitiv = { id: string; type: string } & Record<string, string | number | boolean>;

interface GcsWrapperLike {
  gcs: { dof(): number };
  push_primitives_and_params(p: Primitiv[]): void;
  solve(algorithmus?: number): number;
  apply_solution(): void;
  get_gcs_conflicting_constraints(): string[];
  get_gcs_redundant_constraints(): string[];
  sketch_index: { get_primitives(): Primitiv[] };
  destroy_gcs_module(): void;
}

interface PlanegcsApi {
  modul: { GcsSystem: new () => unknown };
  neuerWrapper(gcs: unknown): GcsWrapperLike;
}

/** planegcs: SolveStatus.Failed */
const FEHLGESCHLAGEN = 2;
/** planegcs: Algorithm.DogLeg, LevenbergMarquardt, BFGS – in dieser Reihenfolge versucht. */
const ALGORITHMEN = [2, 1, 0] as const;
/** Zulässige Abweichung in der Gegenprobe (cm). */
const PROBE_TOLERANZ = 1e-3;

async function ladePlanegcs(locateFile?: () => string): Promise<PlanegcsApi> {
  const paket = await import("@salusoft89/planegcs");
  const modul = await (locateFile ? paket.init_planegcs_module({ locateFile }) : paket.init_planegcs_module());
  const Wrapper = paket.GcsWrapper as unknown as new (gcs: unknown) => GcsWrapperLike;
  return {
    modul: modul as unknown as PlanegcsApi["modul"],
    neuerWrapper: (gcs) => new Wrapper(gcs),
  };
}

interface Aufbau {
  primitive: Primitiv[];
  /** Löser-Bedingung → id der Bedingung / des Maßes. */
  herkunft: Map<string, string>;
  ungueltig: string[];
  anzahlBedingungen: number;
  hatFest: boolean;
}

/** Skizze in planegcs-Primitive übersetzen. */
function baueAuf(s: Sketch, ziehen: readonly { punktId: string; x: number; y: number }[], startAmCursor: boolean): Aufbau {
  const primitive: Primitiv[] = [];
  const herkunft = new Map<string, string>();
  const ungueltig: string[] = [];
  const ziel = new Map<string, Vec>();
  for (const z of ziehen) if (s.punkte.has(z.punktId)) ziel.set(z.punktId, { x: z.x, y: z.y });

  for (const p of s.punkte.values()) {
    const z = startAmCursor ? ziel.get(p.id) : undefined;
    primitive.push({ id: p.id, type: "point", x: z ? z.x : p.data.x, y: z ? z.y : p.data.y, fixed: false });
  }
  for (const l of s.linien.values()) {
    if (!s.punkte.has(l.data.a) || !s.punkte.has(l.data.b) || l.data.a === l.data.b) continue;
    primitive.push({ id: l.id, type: "line", p1_id: l.data.a, p2_id: l.data.b });
  }
  const linieGueltig = (id: string): boolean => {
    const l = s.linien.get(id);
    return !!l && s.punkte.has(l.data.a) && s.punkte.has(l.data.b) && l.data.a !== l.data.b;
  };

  let anzahl = 0;
  let hatFest = false;
  const neu = (elId: string, type: string, felder: Record<string, string | number | boolean>): void => {
    let id = elId;
    for (let k = 2; herkunft.has(id); k++) id = `${elId}~${k}`;
    herkunft.set(id, elId);
    primitive.push({ id, type, ...felder });
    anzahl++;
  };
  const fest = (elId: string, punktId: string): void => {
    const p = s.punkte.get(punktId);
    if (!p) return;
    // Gespeicherte Lage, nicht die Cursorlage: ein fester Punkt lässt sich nicht wegziehen.
    neu(elId, "coordinate_x", { p_id: punktId, x: p.data.x });
    neu(elId, "coordinate_y", { p_id: punktId, y: p.data.y });
    hatFest = true;
  };

  for (const b of s.bedingungen.values()) {
    const f = bedingungForm(s, b.data);
    const linienOk =
      f !== null &&
      (f.form === "linie"
        ? linieGueltig(f.linieId)
        : f.form === "linie_linie"
          ? linieGueltig(f.l1) && linieGueltig(f.l2) && f.l1 !== f.l2
          : f.form === "punkt_linie" || f.form === "punkt_punkt_linie"
            ? linieGueltig(f.l)
            : f.form === "punkt_punkt"
              ? f.p1 !== f.p2
              : true);
    if (!f || !linienOk) {
      ungueltig.push(b.id);
      continue;
    }
    switch (b.data.art) {
      case "waagrecht":
        if (f.form === "linie") neu(b.id, "horizontal_l", { l_id: f.linieId });
        else if (f.form === "punkt_punkt") neu(b.id, "horizontal_pp", { p1_id: f.p1, p2_id: f.p2 });
        break;
      case "senkrecht":
        if (f.form === "linie") neu(b.id, "vertical_l", { l_id: f.linieId });
        else if (f.form === "punkt_punkt") neu(b.id, "vertical_pp", { p1_id: f.p1, p2_id: f.p2 });
        break;
      case "parallel":
        if (f.form === "linie_linie") neu(b.id, "parallel", { l1_id: f.l1, l2_id: f.l2 });
        break;
      case "rechtwinklig":
        if (f.form === "linie_linie") neu(b.id, "perpendicular_ll", { l1_id: f.l1, l2_id: f.l2 });
        break;
      case "gleich_lang":
        if (f.form === "linie_linie") neu(b.id, "equal_length", { l1_id: f.l1, l2_id: f.l2 });
        break;
      case "deckungsgleich":
        if (f.form === "punkt_punkt") neu(b.id, "p2p_coincident", { p1_id: f.p1, p2_id: f.p2 });
        break;
      case "punkt_auf_linie":
        if (f.form === "punkt_linie") neu(b.id, "point_on_line_pl", { p_id: f.p, l_id: f.l });
        break;
      case "mittig":
        // Die Endpunkte der Linie liegen symmetrisch zum Punkt: Er ist ihr Mittelpunkt.
        if (f.form === "punkt_linie") {
          const l = s.linien.get(f.l)!;
          neu(b.id, "p2p_symmetric_ppp", { p1_id: l.data.a, p2_id: l.data.b, p_id: f.p });
        }
        break;
      case "symmetrisch":
        if (f.form === "punkt_punkt_linie") neu(b.id, "p2p_symmetric_ppl", { p1_id: f.p1, p2_id: f.p2, l_id: f.l });
        break;
      case "fest":
        if (f.form === "punkt") fest(b.id, f.punktId);
        else if (f.form === "linie") {
          const l = s.linien.get(f.linieId)!;
          fest(b.id, l.data.a);
          fest(b.id, l.data.b);
        }
        break;
      default:
        ungueltig.push(b.id);
    }
  }

  for (const m of s.masse.values()) {
    if (!m.data.treibend) continue;
    const f = massForm(s, m.data);
    const ok =
      f !== null &&
      Number.isFinite(m.data.wert) &&
      (f.form === "linie"
        ? linieGueltig(f.linieId)
        : f.form === "linie_linie"
          ? linieGueltig(f.l1) && linieGueltig(f.l2) && f.l1 !== f.l2
          : f.form === "punkt_linie"
            ? linieGueltig(f.l)
            : f.form === "punkt_punkt"
              ? f.p1 !== f.p2
              : false);
    if (!f || !ok) {
      ungueltig.push(m.id);
      continue;
    }
    if (f.form === "linie") {
      const l = s.linien.get(f.linieId)!;
      neu(m.id, "p2p_distance", { p1_id: l.data.a, p2_id: l.data.b, distance: m.data.wert });
    } else if (f.form === "punkt_punkt") {
      neu(m.id, "p2p_distance", { p1_id: f.p1, p2_id: f.p2, distance: m.data.wert });
    } else if (f.form === "punkt_linie") {
      neu(m.id, "p2l_distance", { p_id: f.p, l_id: f.l, distance: m.data.wert });
    } else if (f.form === "linie_linie") {
      if (m.data.art === "winkel") {
        // planegcs misst wie atan2 in Modellkoordinaten; mit y nach unten ist das der Uhrzeigersinn am Bildschirm.
        neu(m.id, "l2l_angle_ll", { l1_id: f.l1, l2_id: f.l2, angle: (m.data.wert * Math.PI) / 180 });
      } else {
        neu(m.id, "p2l_distance", { p_id: s.linien.get(f.l1)!.data.a, l_id: f.l2, distance: m.data.wert });
      }
    }
  }

  // Temporäre Bedingungen fürs Ziehen zuletzt; sie zählen nicht als Bedingungen der Skizze.
  let t = 0;
  for (const [punktId, z] of ziel) {
    primitive.push({ id: `~zieh${++t}x`, type: "coordinate_x", p_id: punktId, x: z.x, temporary: true });
    primitive.push({ id: `~zieh${t}y`, type: "coordinate_y", p_id: punktId, y: z.y, temporary: true });
  }
  return { primitive, herkunft, ungueltig, anzahlBedingungen: anzahl, hatFest };
}

function median(werte: number[]): number {
  if (werte.length === 0) return 0;
  const w = [...werte].sort((a, b) => a - b);
  const m = w.length >> 1;
  return w.length % 2 ? w[m]! : (w[m - 1]! + w[m]!) / 2;
}

const runde = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;

/** Alle treibenden Bedingungen/Maße nachrechnen; liefert die ids der nicht erfüllten. */
function gegenprobe(s: Sketch, lagen: ReadonlyMap<string, Vec>, ungueltig: readonly string[]): string[] {
  const aus: string[] = [];
  const skip = new Set(ungueltig);
  for (const b of s.bedingungen.values()) {
    if (skip.has(b.id)) continue;
    let abw: number | null;
    if (b.data.art === "fest") {
      // fest: neue Lage gegen die gespeicherte Lage
      abw = 0;
      const punktIds = b.data.refs.flatMap((r) => {
        const l = s.linien.get(r);
        return l ? [l.data.a, l.data.b] : [r];
      });
      for (const id of punktIds) {
        const alt = s.punkte.get(id);
        const neu = lagen.get(id);
        if (alt && neu) abw = Math.max(abw, abstand(neu, { x: alt.data.x, y: alt.data.y }));
      }
    } else {
      abw = bedingungAbweichung(s, b.data, lagen);
    }
    if (abw !== null && abw > PROBE_TOLERANZ) aus.push(b.id);
  }
  for (const m of s.masse.values()) {
    if (!m.data.treibend || skip.has(m.id)) continue;
    const abw = massAbweichung(s, m.data, lagen);
    if (abw !== null && abw > PROBE_TOLERANZ) aus.push(m.id);
  }
  return aus;
}

function aufzaehlung(s: Sketch, ids: readonly string[]): string {
  const namen = ids.slice(0, 6).map((id) => benenne(s, id));
  if (ids.length > 6) namen.push(`${ids.length - 6} weitere`);
  return namen.join("; ");
}

/**
 * Löser anlegen. Lädt das WebAssembly-Modul einmal; `loese()` ist danach
 * synchron. Ein Löser reicht für alle Geschosse und Skizzen.
 */
export async function createSolver(optionen?: SolverOptionen): Promise<Solver> {
  const maxPunkte = optionen?.maxPunkte ?? MAX_PUNKTE;
  const maxBedingungen = optionen?.maxBedingungen ?? MAX_BEDINGUNGEN;
  let api: PlanegcsApi | null = await ladePlanegcs(optionen?.locateFile);
  let laden: Promise<void> = Promise.resolve();

  /** Ein Lauf; wirft bei Ausfall des WebAssembly-Moduls. */
  function lauf(primitive: Primitiv[], algorithmus: number): { status: number; dof: number; konflikt: string[]; redundant: string[]; lagen: Map<string, Vec> } {
    if (!api) throw new Error("Löser nicht geladen");
    const w = api.neuerWrapper(new api.modul.GcsSystem());
    try {
      // Kopien: der Wrapper schreibt die Lösung in die übergebenen Objekte zurück.
      w.push_primitives_and_params(primitive.map((p) => ({ ...p })));
      const status = w.solve(algorithmus);
      const dof = w.gcs.dof();
      const konflikt = w.get_gcs_conflicting_constraints();
      const redundant = w.get_gcs_redundant_constraints();
      const lagen = new Map<string, Vec>();
      if (status !== FEHLGESCHLAGEN) {
        w.apply_solution();
        for (const p of w.sketch_index.get_primitives()) {
          if (p.type === "point" && typeof p.x === "number" && typeof p.y === "number") lagen.set(p.id, { x: p.x, y: p.y });
        }
      }
      return { status, dof, konflikt, redundant, lagen };
    } finally {
      try {
        w.destroy_gcs_module();
      } catch {
        // Nach einem Abbruch des Moduls schlägt auch das Aufräumen fehl; das Modul wird ohnehin neu geladen.
      }
    }
  }

  function loese(s: Sketch, opt?: LoeseOptionen): LoeseErgebnis {
    const beginn = performance.now();
    const alt = new Map<string, Vec>();
    for (const p of s.punkte.values()) alt.set(p.id, { x: p.data.x, y: p.data.y });
    const ergebnis = (teil: Partial<LoeseErgebnis> & { status: LoeseStatus; meldung: string }): LoeseErgebnis => ({
      angewendet: false,
      ops: [],
      punkte: alt,
      freiheitsgrade: null,
      konflikt: [],
      redundant: [],
      verletzt: [],
      ungueltig: [],
      ...teil,
      dauer_ms: performance.now() - beginn,
    });

    const ziehen = (opt?.ziehen ?? []).filter((z) => s.punkte.has(z.punktId));
    const bau = baueAuf(s, ziehen, false);
    const tol = opt?.toleranz_cm ?? 1e-4;

    const fertig = (lagen: Map<string, Vec>, dof: number, redundant: string[]): LoeseErgebnis => {
      const ops: ElementOp[] = [];
      const punkte = new Map<string, Vec>();
      for (const p of s.punkte.values()) {
        const n = lagen.get(p.id);
        const neu = n ? { x: runde(n.x), y: runde(n.y) } : { x: p.data.x, y: p.data.y };
        punkte.set(p.id, neu);
        if (Math.abs(neu.x - p.data.x) > tol || Math.abs(neu.y - p.data.y) > tol) {
          ops.push({ op: "put", id: p.id, type: PUNKT, data: { ...p.data, x: neu.x, y: neu.y } });
        }
      }
      const status: LoeseStatus = redundant.length > 0 ? "ueberbestimmt" : dof > 0 ? "unterbestimmt" : "geloest";
      const meldung =
        status === "ueberbestimmt"
          ? `Überbestimmt: überzählig ${redundant.length === 1 ? "ist" : "sind"} ${aufzaehlung(s, redundant)}.`
          : status === "unterbestimmt"
            ? `Gelöst, noch ${dof} Freiheitsgrad${dof === 1 ? "" : "e"} frei.`
            : "Vollständig bestimmt.";
      return ergebnis({ status, meldung, angewendet: true, ops, punkte, freiheitsgrade: dof, redundant, ungueltig: bau.ungueltig });
    };

    if (s.punkte.size > maxPunkte || bau.anzahlBedingungen > maxBedingungen) {
      return ergebnis({
        status: "zu_gross",
        meldung: `Die Skizze ist zu groß für den Löser (${s.punkte.size} Punkte, ${bau.anzahlBedingungen} Bedingungen; Grenze ${maxPunkte} Punkte, ${maxBedingungen} Bedingungen).`,
        ungueltig: bau.ungueltig,
      });
    }
    // Ohne Bedingungen gibt es nichts zu lösen: gezogene Punkte gehen direkt zum Cursor.
    if (bau.anzahlBedingungen === 0) {
      const lagen = new Map(alt);
      for (const z of ziehen) lagen.set(z.punktId, { x: z.x, y: z.y });
      return fertig(lagen, 2 * s.punkte.size, []);
    }
    if (!api) {
      return ergebnis({ status: "fehler", meldung: "Der Löser wird gerade neu geladen. Bitte noch einmal versuchen.", ungueltig: bau.ungueltig });
    }

    const zuElement = (ids: readonly string[]): string[] => {
      const aus: string[] = [];
      for (const id of ids) {
        const el = bau.herkunft.get(id);
        if (el !== undefined && !aus.includes(el)) aus.push(el);
      }
      return aus;
    };

    type Lauf = ReturnType<typeof lauf>;
    interface Bewertung {
      r: Lauf;
      lagen: Map<string, Vec>;
      verletzt: string[];
      zusammengefallen: boolean;
      ok: boolean;
    }
    /** Lauf prüfen: gelöst, Gegenprobe bestanden, keine Linie auf null geschrumpft. */
    const bewerte = (r: Lauf, mitRuhigerLage: boolean): Bewertung => {
      const geloest = r.status !== FEHLGESCHLAGEN;
      let lagen = r.lagen;
      if (geloest && mitRuhigerLage && !bau.hatFest) {
        // Ruhige Lage: Median-Versatz herausnehmen (siehe Kopfkommentar).
        const dx: number[] = [];
        const dy: number[] = [];
        for (const [id, n] of lagen) {
          const a = alt.get(id);
          if (a) {
            dx.push(n.x - a.x);
            dy.push(n.y - a.y);
          }
        }
        const mx = median(dx);
        const my = median(dy);
        if (mx !== 0 || my !== 0) {
          const verschoben = new Map<string, Vec>();
          for (const [id, n] of lagen) verschoben.set(id, { x: n.x - mx, y: n.y - my });
          lagen = verschoben;
        }
      }
      // Gegenprobe; bei gescheitertem Lauf gegen die alte Lage, um die offenen Bedingungen zu benennen.
      const verletzt = gegenprobe(s, geloest ? lagen : alt, bau.ungueltig);
      let zusammengefallen = false;
      if (geloest) {
        for (const l of s.linien.values()) {
          const a0 = alt.get(l.data.a);
          const b0 = alt.get(l.data.b);
          const a1 = lagen.get(l.data.a);
          const b1 = lagen.get(l.data.b);
          if (a0 && b0 && a1 && b1 && abstand(a0, b0) > 1 && abstand(a1, b1) < 1e-3) zusammengefallen = true;
        }
      }
      return { r, lagen, verletzt, zusammengefallen, ok: geloest && verletzt.length === 0 && !zusammengefallen };
    };

    let b: Bewertung;
    let ziehenGescheitert = false;
    try {
      if (ziehen.length > 0) {
        // Erst vom gespeicherten Stand aus ziehen, dann mit dem gezogenen Punkt schon am Cursor.
        // (Der zweite Start hilft bei weiten Sprüngen, scheitert aber, wenn dabei eine Linie auf null fällt.)
        b = bewerte(lauf(bau.primitive, ALGORITHMEN[0]), false);
        if (!b.ok) b = bewerte(lauf(baueAuf(s, ziehen, true).primitive, ALGORITHMEN[0]), false);
        if (!b.ok) {
          // Liegt es am Ziehen oder an der Skizze selbst? Ohne Ziehen noch einmal lösen.
          ziehenGescheitert = true;
          b = bewerte(lauf(baueAuf(s, [], false).primitive, ALGORITHMEN[0]), true);
        }
      } else {
        b = bewerte(lauf(bau.primitive, ALGORITHMEN[0]), true);
        // Gescheitert ohne benannten Widerspruch: mit den anderen Verfahren noch einmal versuchen.
        for (let i = 1; i < ALGORITHMEN.length && !b.ok && b.r.konflikt.length === 0; i++) {
          b = bewerte(lauf(bau.primitive, ALGORITHMEN[i]!), true);
        }
      }
    } catch (e) {
      // Das Modul ist nach einem Abbruch (z. B. Speichermangel) nicht mehr verlässlich: neu laden.
      api = null;
      laden = ladePlanegcs(optionen?.locateFile).then(
        (neu) => {
          api = neu;
        },
        () => undefined,
      );
      const grund = e instanceof Error ? e.message : String(e);
      return ergebnis({ status: "fehler", meldung: `Der Löser ist ausgefallen (${grund}). Nichts wurde verändert.`, ungueltig: bau.ungueltig });
    }

    const redundant = zuElement(b.r.redundant);
    const konflikt = zuElement(b.r.konflikt);
    if (b.ok && ziehenGescheitert) {
      // Die Skizze selbst ist in Ordnung, nur die gewünschte Lage ist nicht erreichbar.
      return ergebnis({
        status: "nicht_loesbar",
        meldung: "Der Punkt lässt sich nicht an diese Stelle ziehen. Nichts wurde verändert.",
        freiheitsgrade: Math.max(0, b.r.dof),
        redundant,
        ungueltig: bau.ungueltig,
      });
    }
    if (b.ok) {
      // Beim Ziehen meldet planegcs Überzähliges teils als Konflikt; die Gegenprobe ist bestanden, also ist es überzählig.
      for (const k of konflikt) if (!redundant.includes(k)) redundant.push(k);
      return fertig(b.lagen, Math.max(0, b.r.dof), redundant);
    }
    if (konflikt.length > 0) {
      return ergebnis({
        status: "widerspruechlich",
        meldung: `Widerspruch zwischen: ${aufzaehlung(s, konflikt)}. Nichts wurde verändert.`,
        freiheitsgrade: b.r.dof,
        konflikt,
        redundant,
        verletzt: b.verletzt,
        ungueltig: bau.ungueltig,
      });
    }
    return ergebnis({
      status: "nicht_loesbar",
      meldung:
        (b.zusammengefallen
          ? "Keine brauchbare Lösung: eine Linie würde auf die Länge null schrumpfen."
          : b.verletzt.length > 0
            ? `Keine Lösung gefunden. Nicht erfüllbar: ${aufzaehlung(s, b.verletzt)}.`
            : "Keine Lösung gefunden.") + " Nichts wurde verändert.",
      freiheitsgrade: b.r.dof,
      redundant,
      verletzt: b.verletzt,
      ungueltig: bau.ungueltig,
    });
  }

  return { loese, bereit: () => laden };
}
