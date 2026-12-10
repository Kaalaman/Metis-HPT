/**
 * Testhelfer (keine eigenen Tests) für den Vergleich mit dem Original, dem früheren eigenen
 * Planer (Verlegerechnung "floor" aus planer.html). Die Datei planer.html liegt nicht mehr im
 * Repo (entfernt in Version 0.11.2; in der Git-Historie bis Commit efb16e3 vorhanden).
 *
 * Statt das Original bei jedem Testlauf zu laden, vergleichen die Tests mit festen Werten in
 * `testdaten/original.json`. Diese wurden einmalig mit dem Original erzeugt, und zwar nur für
 * künstliche Testformen (FORMEN × VARIANTEN unten) – keine echten Raummaße.
 *
 * Enthält: die Datentypen des Originals, die Übersetzung seiner Parameter in die des neuen
 * Kerns (`ausOriginal`), die Testformen und den Lader für die festen Werte.
 * Heißt `*.test.ts`, weil nur Testdateien in `shared/` `node:`-Module benutzen dürfen.
 */
import { readFileSync } from "node:fs";
import { reihenrichtungAusDielen, type Pruefgrenzen, type SystemParameter } from "./parameter.ts";

export interface OrigPunkt {
  x: number;
  y: number;
}

/** Hindernis des Originals: Rechteck (x, y, w, h) oder Vieleck (pts). */
export type OrigHindernis = { x: number; y: number; w: number; h: number; pts?: undefined } | { pts: OrigPunkt[] };

/** Parameter in den Namen des Originals (siehe `defP` und `SYSK` in planer.html). */
export interface OrigParameter {
  system: string;
  dielen: "x" | "y";
  flip: string | number;
  kerf: number;
  reuse: boolean;
  opt: boolean;
  poolEdge: boolean;
  halves: boolean;
  symm: boolean;
  waste: number;
  optStrip?: boolean;
  avoidNarrow?: boolean;
  narrowMin?: number;
  thick?: string;
  plateL: number;
  plateW: number;
  stripW: number;
  stripL: number;
  gap: number;
  stripWall: number;
  stripGap: number;
  minStrip: number;
  offStrip: number;
  minPlate: number;
  offPlate: number;
  minEdgeRow: number;
  firstRow: number;
  edge?: string;
}

export interface OrigRaum {
  name?: string;
  pts: OrigPunkt[];
  obstacles?: OrigHindernis[];
  params: OrigParameter;
}

export interface OrigStueck {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  len: number;
  h: number;
  nr: string;
  seq: number;
  type?: "full" | "start" | "end" | "both";
  part?: boolean;
  full?: boolean;
}

/** Ergebnis von `compute`/`plan` des Originals (nur die im Vergleich benutzten Felder). */
export interface OrigErgebnis {
  ok: boolean;
  warn: string[];
  plates: OrigStueck[];
  strips: OrigStueck[];
  bands: { kind: "plate" | "strip"; v0: number; v1: number; segs?: [number, number][] }[];
  rip: { hF: number; hL: number; fits: boolean; used: boolean; pooled: boolean } | null;
  optInfo: { before: number; after: number; on: boolean } | null;
  optS: { before: number; after: number } | null;
  narrow: { m: number; what: string };
  pool: unknown;
  plateWaste: number;
  firstRow: number;
  rowsP: number;
  rowsS: number;
  area: number;
  edge: number;
  lastRow: number;
  lastKind: "plate" | "strip";
  plateCount: number;
  stripCount: number;
  plateOrder: number;
  stripOrder: number;
  plateFull: number;
  plateCutPieces: number;
  stripFull: number;
  stripCutPieces: number;
  stripCutFrom: number;
  stripMeters: number;
  ruleStrips: number | null;
  noStrips: boolean;
  butt: boolean;
  plateCuts: { k: string; c: string }[];
  stripCuts: { k: string; c: string }[];
  autoRow?: number;
}

export interface OrigSystem {
  name: string;
  short: string;
  thick: string;
  plateL: number;
  plateW: number;
  stripW: number;
  stripL: number;
  gap: number;
  stripWall: number;
  stripGap: number;
  minStrip: number;
  offStrip: number;
  minPlate: number;
  offPlate: number;
  minEdgeRow: number;
  first: number;
  gapR: [number, number] | null;
  sgR: [number, number] | null;
  rulePcs: number;
  ruleTxt: string;
  src: string;
  butt?: boolean;
  noStrips?: boolean;
}


/** Parameter des Originals in die Parameter des neuen Kerns übersetzen. */
export function ausOriginal(o: OrigParameter, sys: OrigSystem): { p: SystemParameter; grenzen: Pruefgrenzen } {
  return {
    p: {
      plattenlaenge_mm: +o.plateL,
      plattenbreite_mm: +o.plateW,
      kante: sys.butt ? "stumpf" : "nut-feder",
      mitLeisten: !sys.noStrips,
      leistenbreite_mm: +o.stripW,
      leistenlaenge_mm: +o.stripL,
      reihenrichtung: reihenrichtungAusDielen(o.dielen),
      beginnGegenueber: !!+o.flip,
      randabstand_mm: o.gap,
      randreihenGleich: !!o.symm,
      ersteReihe_mm: +o.firstRow,
      randreiheMindestbreite_mm: +o.minEdgeRow || 0,
      schmaleStreifenVermeiden: !!o.avoidNarrow,
      mindestStreifenbreite_mm: +(o.narrowMin ?? 0),
      plattenMindestlaenge_mm: +o.minPlate,
      plattenVersatz_mm: +o.offPlate,
      leistenWandabstand_mm: +o.stripWall || 0,
      leistenStossfuge_mm: +o.stripGap,
      leistenMindestlaenge_mm: +o.minStrip,
      leistenVersatz_mm: +o.offStrip,
      saegeschnitt_mm: +o.kerf,
      resteNutzen: !!o.reuse,
      optimieren: !!o.opt,
      leistenOptimieren: !!o.optStrip,
      randreihenAusResten: !!o.poolEdge,
      laengsrestNutzen: !!o.halves,
      verschnittzuschlag_prozent: +o.waste || 0,
    },
    grenzen: {
      quelle: sys.src,
      randabstand_mm: sys.gapR,
      leistenStossfuge_mm: sys.sgR,
      leistenWandabstandMin_mm: sys.stripWall,
      plattenVersatzMin_mm: sys.offPlate,
      plattenVersatzIstAnnahme: sys.src.startsWith("GUTEX"),
      leistenVersatzMin_mm: sys.offStrip,
      leistenJeM2: sys.rulePcs || null,
    },
  };
}

const rechteck = (b: number, h: number): OrigPunkt[] => [
  { x: 0, y: 0 },
  { x: b, y: 0 },
  { x: b, y: h },
  { x: 0, y: h },
];

/** Künstliche Testformen (keine echten Raummaße). */
export const FORMEN: Record<string, { pts: OrigPunkt[]; obstacles?: OrigHindernis[] }> = {
  Rechteck: { pts: rechteck(5000, 4000) },
  "Rechteck 3300 × 2700": { pts: rechteck(3300, 2700) },
  "Rechteck mit Hindernis": { pts: rechteck(5000, 4000), obstacles: [{ x: 2000, y: 1500, w: 600, h: 900 }] },
  "Rechteck mit Hindernis am Rand": { pts: rechteck(4200, 3100), obstacles: [{ x: -100, y: 1000, w: 500, h: 700 }] },
  "Schiefes Viereck": {
    pts: [
      { x: 0, y: 0 },
      { x: 4600, y: -250 },
      { x: 4900, y: 3700 },
      { x: -200, y: 3300 },
    ],
  },
  "L-Form": {
    pts: [
      { x: 0, y: 0 },
      { x: 6000, y: 0 },
      { x: 6000, y: 2500 },
      { x: 3200, y: 2500 },
      { x: 3200, y: 5200 },
      { x: 0, y: 5200 },
    ],
  },
  // Hindernisse über die volle Reihenhöhe (in beiden Reihenrichtungen: einmal über die
  // ganze Tiefe, einmal über die ganze Breite des Raums, jeweils über den Rand hinaus).
  "Rechteck, Hindernis über die ganze Tiefe": { pts: rechteck(5200, 3800), obstacles: [{ x: 2100, y: -200, w: 450, h: 4200 }] },
  "Rechteck, Hindernis über die ganze Breite": { pts: rechteck(4700, 4100), obstacles: [{ x: -200, y: 1900, w: 5100, h: 380 }] },
  "Vieleck-Hindernis": {
    pts: rechteck(4800, 3600),
    obstacles: [
      {
        pts: [
          { x: 1800, y: 1200 },
          { x: 2600, y: 1400 },
          { x: 2300, y: 2200 },
        ],
      },
    ],
  },
};

/** Formen, die in allen Varianten verglichen werden ("Rechteck 3300 × 2700" nur für pooled). */
export const VARIANTEN_FORMEN = Object.keys(FORMEN).filter((f) => f !== "Rechteck 3300 × 2700");

/** Formen für die flächenübergreifende Restnutzung (pooled). */
export const POOLED_FORMEN = ["Rechteck", "Rechteck 3300 × 2700", "Rechteck, Hindernis über die ganze Breite"];

export const VARIANTEN: Record<string, { basis: "floor" | "base"; aenderung: Partial<OrigParameter> }> = {
  "Leisten, Vorgabe": { basis: "floor", aenderung: {} },
  "Leisten, Symmetrie aus": { basis: "floor", aenderung: { symm: false } },
  "Leisten, Reste aus": { basis: "floor", aenderung: { reuse: false } },
  "Leisten, Optimierung aus": { basis: "floor", aenderung: { opt: false, optStrip: false } },
  "Leisten, Randreihen getrennt": { basis: "floor", aenderung: { poolEdge: false } },
  "Leisten, ohne Längsrest": { basis: "floor", aenderung: { halves: false, symm: false, firstRow: 150 } },
  "Leisten, quer + gespiegelt": { basis: "floor", aenderung: { dielen: "y", flip: "1" } },
  "Leisten, Zuschlag 10 %, Schnitt 0": { basis: "floor", aenderung: { waste: 10, kerf: 0 } },
  "Leisten, Regeln verletzt": { basis: "floor", aenderung: { gap: 20, stripWall: 5, stripGap: 8, offPlate: 100, offStrip: 300, minEdgeRow: 200, symm: false, firstRow: 120 } },
  "Leisten, schmale Streifen vermeiden": { basis: "floor", aenderung: { avoidNarrow: true, narrowMin: 150 } },
  "Leisten, System steico60": { basis: "floor", aenderung: { system: "steico60", plateL: 1183, plateW: 363 } },
  "Leisten, System gutex40": {
    basis: "floor",
    aenderung: { system: "gutex40", plateL: 1170, plateW: 360, stripW: 54, stripWall: 20, stripGap: 2, offStrip: 1000, minEdgeRow: 120, firstRow: 360 },
  },
  "stumpf, Vorgabe": { basis: "base", aenderung: {} },
  "stumpf, Symmetrie an": { basis: "base", aenderung: { symm: true } },
  "stumpf, Reste aus": { basis: "base", aenderung: { reuse: false } },
  "stumpf, Optimierung aus": { basis: "base", aenderung: { opt: false } },
  "stumpf, quer, 1. Reihe 300": { basis: "base", aenderung: { dielen: "y", firstRow: 300 } },
};

/** Name eines Falls: "<Form> · <Variante>". */
export const fallName = (form: string, variante: string): string => `${form} · ${variante}`;

/** Felder des Ergebnisses, die verglichen werden (Namen wie im Original). */
export const FELDER = [
  "warn", "rip", "optInfo", "optS", "narrow", "plateWaste", "firstRow", "rowsP", "rowsS", "area", "edge", "lastRow", "lastKind", "plateCount", "stripCount",
  "plateOrder", "stripOrder", "plateFull", "plateCutPieces", "stripFull", "stripCutPieces", "stripCutFrom", "stripMeters", "ruleStrips", "noStrips", "butt",
  "plateCuts", "stripCuts", "plates", "strips", "bands", "autoRow",
] as const;

/** Ergebnis in schlichtes JSON bringen (ohne Funktionen und Rückverweise). */
export function schlicht<T>(wert: T): T {
  return JSON.parse(JSON.stringify(wert, (k, v) => (k === "bd" || typeof v === "function" ? undefined : v))) as T;
}

/** Ergebnis des Originals auf die verglichenen Felder kürzen (so steht es in den festen Werten). */
export function ausOrig(o: OrigErgebnis): OrigErgebnis {
  const s = schlicht(o) as unknown as Record<string, unknown>;
  const aus: Record<string, unknown> = {};
  for (const k of FELDER) aus[k] = s[k];
  aus["bands"] = (s["bands"] as { kind: string; v0: number; v1: number; segs: unknown }[]).map((b) => ({ kind: b.kind, v0: b.v0, v1: b.v1, segs: b.segs }));
  aus["plates"] = (s["plates"] as Record<string, unknown>[]).map((x) => ({ u0: x["u0"], u1: x["u1"], v0: x["v0"], v1: x["v1"], len: x["len"], h: x["h"], part: x["part"], type: x["type"], seq: x["seq"], nr: x["nr"] }));
  aus["strips"] = (s["strips"] as Record<string, unknown>[]).map((x) => ({ u0: x["u0"], u1: x["u1"], v0: x["v0"], v1: x["v1"], len: x["len"], h: x["h"], full: x["full"], seq: x["seq"], nr: x["nr"] }));
  return aus as unknown as OrigErgebnis;
}

/** Feste Werte des Originals (testdaten/original.json). */
export interface Festwerte {
  hinweis: string;
  /** Vorgaben des Originals: defP.floor() und defP.base(). */
  defP: { floor: OrigParameter; base: OrigParameter };
  /** Systemtabelle des Originals (SYS). */
  SYS: Record<string, OrigSystem>;
  /** Ergebnis von plan() je Fall "<Form> · <Variante>", gekürzt auf FELDER. */
  faelle: Record<string, OrigErgebnis>;
  /** Ergebnis von pooled() je Basis. */
  pooled: Record<"floor" | "base", { plates: number; strips: number }>;
  /** Erster Hinweis bei den Fehlerfällen. */
  fehler: { zuWenigPunkte: string; ohnePlattenmass: string };
}

export const FESTWERTE_PFAD = new URL("./testdaten/original.json", import.meta.url);

let festwerte: Festwerte | null = null;

/** Lädt die festen Werte einmal je Prozess. */
export function ladeFestwerte(): Festwerte {
  return (festwerte ??= JSON.parse(readFileSync(FESTWERTE_PFAD, "utf8")) as Festwerte);
}

/** Vorgaben des Originals als frische Kopie (wie defP.floor() / defP.base()). */
export function vorgabe(basis: "floor" | "base"): OrigParameter {
  return structuredClone(ladeFestwerte().defP[basis]);
}
