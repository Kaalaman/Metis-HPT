/**
 * Testhelfer (nur von Tests benutzt): lädt die Verlegerechnung aus der Referenzdatei
 * `docs/referenz/planer.html` unverändert in Node.
 *
 * Aus der Datei wird der Skriptblock `id="floor"` als Text geschnitten und in `node:vm`
 * ausgeführt. Der Block ist DOM-frei und in sich geschlossen (er bringt seine Tabelle `SYS`
 * selbst mit), deshalb sind keine Attrappen für `document` nötig. Aus dem Block `id="app"`
 * werden nur die Zeilen `SYSK`, `sysParams` und `defP` (floor, base) geschnitten, damit die
 * Vorgabewerte des Originals 1:1 zur Verfügung stehen. Der Block `id="legacy"` (JSON) liefert
 * die eingebetteten Räume.
 *
 * Die Datei heißt `*.test.ts`, weil nur Testdateien in `shared/` `node:`-Module benutzen
 * dürfen (die Oberfläche schließt `*.test.ts` vom Typecheck aus). Am Original wird nichts
 * geändert; es wird nur gelesen.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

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

export interface OrigFloor {
  compute(raum: OrigRaum, opt?: { fast?: boolean }): OrigErgebnis;
  plan(raum: OrigRaum, opt?: { fast?: boolean }): OrigErgebnis;
  pooled(liste: { r: OrigErgebnis; p: OrigParameter }[]): { plates: number; strips: number };
  SYS: Record<string, OrigSystem>;
  offsetPoly(pts: OrigPunkt[], d: number): OrigPunkt[];
  band(raum: OrigPunkt[], hindernisse: OrigPunkt[][], v0: number, v1: number): [number, number][];
  areaOf(raum: OrigPunkt[], hindernisse: OrigPunkt[][]): number;
}

export interface Referenz {
  Floor: OrigFloor;
  /** Vorgaben des Originals: `defP.floor()` und `defP.base()`. */
  defP: { floor(): OrigParameter; base(): OrigParameter };
  /** Räume des eingebetteten Datensatzes, die Bodenplatten betreffen (Name endet auf _Floor / _Base). */
  raeume: OrigRaum[];
}

const PFAD = fileURLToPath(new URL("../../../docs/referenz/planer.html", import.meta.url));

function block(html: string, id: string): string {
  const m = new RegExp(`<script id="${id}"[^>]*>([\\s\\S]*?)</script>`).exec(html);
  if (!m) throw new Error(`Skriptblock "${id}" in planer.html nicht gefunden`);
  return m[1]!;
}

/** Eine Zeile des app-Blocks, die mit dem angegebenen Text beginnt (bis zum Zeilenende). */
function zeile(app: string, anfang: string): string {
  const z = app.split(/\r?\n/).find((l) => l.trimStart().startsWith(anfang));
  if (!z) throw new Error(`Zeile "${anfang}" im app-Block nicht gefunden`);
  return z;
}

let geladen: Referenz | null = null;

/** Lädt das Original einmal je Prozess. */
export function ladeReferenz(): Referenz {
  if (geladen) return geladen;
  const html = readFileSync(PFAD, "utf8");
  const floor = block(html, "floor");
  const app = block(html, "app");
  // Vorgaben: SYSK-Liste, sysParams und die beiden Boden-Einträge von defP (ohne heat).
  const sysk = zeile(app, "const SYS=Floor.SYS,SYSK=");
  const sysParams = zeile(app, "function sysParams(");
  const defFloor = zeile(app, "floor:()=>sysParams(");
  const defBase = zeile(app, "base:()=>sysParams(");
  const quelltext = `${floor}\n${sysk}\n${sysParams}\nconst defP={\n${defFloor}\n${defBase}\n};\n({Floor,defP});`;
  const kontext = vm.createContext({ Math, JSON, Map, Set, Float64Array, Int32Array, Infinity, isFinite, String, Object, Array });
  const r = vm.runInContext(quelltext, kontext, { filename: "planer.html#floor" }) as { Floor: OrigFloor; defP: Referenz["defP"] };
  const legacy = JSON.parse(block(html, "legacy")) as { rooms: OrigRaum[] }[];
  const raeume = legacy.flatMap((d) => d.rooms).filter((x) => /_(Floor|Base)$/.test(x.name ?? ""));
  geladen = { Floor: r.Floor, defP: r.defP, raeume };
  return geladen;
}

/** Ergebnis des Originals in schlichtes JSON bringen (ohne Funktionen und Rückverweise). */
export function schlicht<T>(wert: T): T {
  return JSON.parse(JSON.stringify(wert, (k, v) => (k === "bd" || typeof v === "function" ? undefined : v))) as T;
}

// Kleiner Selbsttest – nur, wenn diese Datei selbst als Test läuft (nicht beim Import durch andere Tests).
if ((process.argv[1] ?? "").replace(/\\/g, "/").endsWith("referenz/lade.test.ts")) {
  test("Referenz: floor-Block aus planer.html lädt und rechnet", () => {
    const { Floor, defP, raeume } = ladeReferenz();
    assert.equal(typeof Floor.compute, "function");
    assert.equal(typeof Floor.plan, "function");
    assert.ok(raeume.length >= 8, "eingebettete Räume gefunden");
    const p = defP.floor();
    assert.equal(p.system, "steico40");
    const r = Floor.compute({ pts: [{ x: 0, y: 0 }, { x: 5000, y: 0 }, { x: 5000, y: 4000 }, { x: 0, y: 4000 }], params: p });
    assert.equal(r.ok, true);
    assert.ok(r.plateCount > 0 && r.stripCount > 0);
    for (const raum of raeume) assert.equal(Floor.plan(raum).ok, true, raum.name);
  });
}
