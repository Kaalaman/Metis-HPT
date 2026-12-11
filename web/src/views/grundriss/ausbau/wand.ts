/**
 * Wandansicht im Grundriss-Modus „Ausbau“ – reine Rechnung ohne DOM und ohne Signale
 * (Tests: web/test/ausbau-wand.test.ts).
 *
 * KOORDINATEN
 * Eine Wandfläche wird von vorn, also aus dem Raum, gezeigt – in ihren Flächenkoordinaten wie im
 * Reiter „Räume“ (shared/raum/flaechen.ts): x entlang der Wand (bei `xVonKantenEnde` vom
 * Endpunkt der Kante aus gezählt), y nach unten mit y = bodenY − z, beides um den Versatz eines
 * Aufmaßes verschoben. Dazu kommt n = Abstand zur Wandoberfläche, positiv in den Raum.
 * `zuWand` und `zuRaum` rechnen zwischen (x, y, n) und Raumpunkten (x, y, z) im Grundriss um.
 *
 * WAS GEZEIGT WIRD (`elementeInWand`)
 * Jedes Element des Ausbaus als Rechteck seiner Hülle in der Ansicht, eingeteilt nach der Lage
 * zur Oberfläche (Regeln wie shared/raum/bauteil-schnitt.ts, Toleranz BAUTEIL_TOLERANZ_CM):
 *  - "schneidet": erreicht die Oberfläche (Bauteile sparen hier aus; Einrichtung steht an),
 *  - "davor": ganz im Raum, höchstens `vorne_cm` vor der Wand,
 *  - "dahinter": ganz hinter der Oberfläche (im Aufbau), höchstens `hinten_cm` tief.
 * Elemente, die seitlich neben der Wand liegen, entfallen.
 *
 * SETZEN (`setzeInWand`, `achseInWand`)
 * Ein Klick in der Ansicht gibt die Mitte der Ansichtsfläche des Elements (Stelle und Höhe).
 * Einrichtung und Bauteile stehen mit der Rückseite an der Wand, eine Nische geht in die Wand.
 * Liegt die Unter- bzw. Oberkante näher als `fang_cm` am Boden bzw. an der Decke, rückt sie
 * dorthin. Pfosten und Stützen reichen vom Boden bis zur Decke. Achsen-Bauteile (Balken, Träger,
 * Rohr, Kanal) mit zwei Klicks entlang der Wand, waagrecht auf der mittleren Höhe der Klicks.
 */
import { ARTEN } from "../../../../../shared/ausbau/katalog.ts";
import { ausAchse, ausVorlage, ecken, klasseVonArt, loeseHoehe, OHNE_HOEHE_CM, type AusbauData, type AusbauElement, type Vorlage } from "../../../../../shared/ausbau/model.ts";
import { BAUTEIL_TOLERANZ_CM } from "../../../../../shared/raum/bauteil-schnitt.ts";
import type { Vec } from "../../../../../shared/sketch/geometry.ts";
import type { V3 } from "../../../drei/typen.ts";
import { reichtBisDecke, winkelZurWand, type SetzErgebnis } from "./drei-setzen.ts";

/** Lage einer Wandfläche im Grundriss. */
export interface WandLage {
  /** Kante im Grundriss (Anfang, Ende). */
  a: Vec;
  b: Vec;
  /** Waagrechte Einheitsnormale in den Raum. */
  innen: Vec;
  xVonKantenEnde: boolean;
  bodenY_cm: number;
  versatz: Vec;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;

function kante(l: WandLage): { L: number; ux: number; uy: number } {
  const L = Math.hypot(l.b.x - l.a.x, l.b.y - l.a.y) || 1;
  return { L, ux: (l.b.x - l.a.x) / L, uy: (l.b.y - l.a.y) / L };
}

/** Raumpunkt → Flächenkoordinaten (x, y) und Abstand n zur Oberfläche (positiv in den Raum). */
export function zuWand(l: WandLage, p: V3): { x: number; y: number; n: number } {
  const { L, ux, uy } = kante(l);
  const s = (p.x - l.a.x) * ux + (p.y - l.a.y) * uy;
  const n = (p.x - l.a.x) * l.innen.x + (p.y - l.a.y) * l.innen.y;
  return { x: (l.xVonKantenEnde ? L - s : s) + l.versatz.x, y: l.bodenY_cm - p.z + l.versatz.y, n };
}

/** Flächenkoordinaten (x, y) und Abstand n → Raumpunkt. */
export function zuRaum(l: WandLage, x: number, y: number, n = 0): V3 {
  const { L, ux, uy } = kante(l);
  const xr = x - l.versatz.x;
  const s = l.xVonKantenEnde ? L - xr : xr;
  return { x: l.a.x + ux * s + l.innen.x * n, y: l.a.y + uy * s + l.innen.y * n, z: l.bodenY_cm - (y - l.versatz.y) };
}

export type WandBezug = "schneidet" | "davor" | "dahinter";

export interface WandUmriss {
  id: string;
  name: string;
  einrichtung: boolean;
  negativ: boolean;
  bezug: WandBezug;
  /** Rechteck in Flächenkoordinaten: links oben, rechts oben, rechts unten, links unten. */
  punkte: Vec[];
  /** Abstand zur Oberfläche, nächster und fernster Punkt (cm, positiv in den Raum). */
  nMin: number;
  nMax: number;
}

/** Elemente in der Ansicht einer Wand; Reihenfolge zum Zeichnen: dahinter, davor (fern zuerst), schneidend. */
export function elementeInWand(
  l: WandLage,
  breite: { x0: number; x1: number },
  elemente: readonly AusbauElement[],
  opt: { vorne_cm: number; hinten_cm: number; tol?: number },
): WandUmriss[] {
  const tol = opt.tol ?? BAUTEIL_TOLERANZ_CM;
  const aus: WandUmriss[] = [];
  for (const e of elemente) {
    const d = e.data;
    const z0 = d.unterkante_cm;
    const z1 = d.unterkante_cm + d.hoehe_cm;
    const q = ecken(d).flatMap((p) => [zuWand(l, { ...p, z: z0 }), zuWand(l, { ...p, z: z1 })]);
    const xs = q.map((p) => p.x);
    const ys = q.map((p) => p.y);
    const ns = q.map((p) => p.n);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    if (x1 <= breite.x0 + tol || x0 >= breite.x1 - tol) continue;
    const nMin = Math.min(...ns);
    const nMax = Math.max(...ns);
    const negativ = ARTEN[d.art]?.negativ === true;
    let bezug: WandBezug;
    if (negativ ? nMin < -tol && nMax >= -tol : nMin <= tol && nMax > tol) bezug = "schneidet";
    else if (nMin > tol) {
      if (nMin > opt.vorne_cm) continue;
      bezug = "davor";
    } else {
      if (nMax < -opt.hinten_cm) continue;
      bezug = "dahinter";
    }
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    aus.push({
      id: e.id,
      name: d.name,
      einrichtung: klasseVonArt(d.art) === "einrichtung",
      negativ,
      bezug,
      punkte: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      nMin,
      nMax,
    });
  }
  const rang = (u: WandUmriss): number => (u.bezug === "dahinter" ? 0 : u.bezug === "davor" ? 1 : 2);
  return aus.sort((p, q) => rang(p) - rang(q) || (p.bezug === "davor" ? q.nMin - p.nMin : 0));
}

const hoeheVon = (v: Pick<Vorlage, "hoehe_cm">): number => (v.hoehe_cm != null && v.hoehe_cm > 0 ? v.hoehe_cm : OHNE_HOEHE_CM);

/** Unterkante auf Boden bzw. Decke rücken, wenn sie näher als `fang_cm` liegt. */
export function fangeHoehe(unterkante: number, h: number, decke_cm: number | null, fang_cm: number): { unterkante_cm: number; anDecke: boolean } {
  if (decke_cm != null && decke_cm > 0 && Math.abs(decke_cm - (unterkante + h)) <= fang_cm) return { unterkante_cm: Math.max(0, decke_cm - h), anDecke: true };
  if (unterkante <= fang_cm) return { unterkante_cm: 0, anDecke: false };
  return { unterkante_cm: unterkante, anDecke: false };
}

/**
 * Neues Element aus einem Klick in der Wandansicht (x, y in Flächenkoordinaten = Mitte der
 * Ansichtsfläche). `decke_cm` = Deckenhöhe am Punkt.
 */
export function setzeInWand(v: Vorlage, geschossId: string, l: WandLage, x: number, y: number, decke_cm: number | null, fang_cm: number, name: string): SetzErgebnis {
  const negativ = ARTEN[v.art]?.negativ === true;
  const h = hoeheVon(v);
  const ort = zuRaum(l, x, y, negativ ? -v.tiefe_cm / 2 : v.tiefe_cm / 2);
  const d = ausVorlage(v, geschossId, ort, winkelZurWand(l.innen), decke_cm, name);
  if (reichtBisDecke(v.art)) {
    if (decke_cm == null || !(decke_cm > 0)) return { ok: false, grund: "Hier ist keine Deckenhöhe bekannt (Raum- oder Geschosshöhe fehlt)." };
    Object.assign(d, loeseHoehe("voll", v.hoehe_cm, 0, decke_cm));
  } else {
    d.hoehe_cm = h;
    const f = fangeHoehe(Math.max(0, ort.z - h / 2), h, decke_cm, fang_cm);
    d.unterkante_cm = f.unterkante_cm;
  }
  d.x = r1(d.x);
  d.y = r1(d.y);
  d.unterkante_cm = r1(d.unterkante_cm);
  d.hoehe_cm = r1(d.hoehe_cm);
  return { ok: true, data: d };
}

/**
 * Achsen-Bauteil entlang der Wand aus zwei Klicks (Flächenkoordinaten), mit der Rückseite an der
 * Oberfläche, waagrecht auf der mittleren Höhe. null bei weniger als 1 cm Länge.
 */
export function achseInWand(v: Vorlage, geschossId: string, l: WandLage, p: Vec, q: Vec, decke_cm: number | null, fang_cm: number, name: string): AusbauData | null {
  const h = hoeheVon(v);
  const a = zuRaum(l, p.x, (p.y + q.y) / 2, v.tiefe_cm / 2);
  const b = zuRaum(l, q.x, (p.y + q.y) / 2, v.tiefe_cm / 2);
  const d = ausAchse(v, geschossId, { x: r1(a.x), y: r1(a.y) }, { x: r1(b.x), y: r1(b.y) }, decke_cm, name);
  if (!d) return null;
  const f = fangeHoehe(Math.max(0, a.z - h / 2), h, decke_cm, fang_cm);
  d.hoehe_cm = h;
  d.unterkante_cm = r1(f.unterkante_cm);
  d.hoehenbezug = f.anDecke ? "decke" : "boden";
  return d;
}
