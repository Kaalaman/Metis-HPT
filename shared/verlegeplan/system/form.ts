/**
 * Form eines Stücks für Schnittliste und Zeichnung (Ergänzung zum Original, das nur Rechtecke
 * kennt) und das Ineinanderpassen zweier schräg geschnittener Stücke in einer Platte.
 *
 * Bezug: Jedes Stück wird aus seinem "Materialrechteck" geschnitten – dem kleinsten Rechteck in
 * Plattenrichtung, das es umschließt (Länge entlang der Reihe × Ausdehnung quer dazu).
 * Was vom Materialrechteck nicht zum Stück gehört, ist Abschnitt:
 *  - Abschnitt, dessen einzige Schnittkante schräg ist            → Schrägschnitt (Winkel, beide Längen)
 *  - Abschnitt mit nur achsparallelen Schnittkanten, Loch im Stück → Ausklinkung / Ausschnitt (Maße, Lage)
 *  - Abschnitt mit schrägen und geraden Schnittkanten             → beides
 * Seiten quer zur Reihe heißen "Vorreihe" (zum Verlegebeginn hin, kleineres v) und "Folgereihe".
 */
import { schneide } from "../poly.ts";
import { querschnittWaagrecht } from "../streifen.ts";
import { EPS, type P2 } from "./baender.ts";

export interface Schraegschnitt {
  /** Winkel zwischen Schnittkante und Längskante der Platte in Grad (90° wäre ein gerader Querschnitt). */
  winkel_grad: number;
  /** Lauf der Schnittkante entlang der Reihe und quer dazu. */
  du_mm: number;
  dv_mm: number;
  /** Am Anfang oder am Ende des Stücks (entlang der Reihe). */
  ende: "anfang" | "ende";
}

export interface Ausklinkung {
  /** Abstand vom Stückanfang (entlang der Reihe) und von der Kante zur Vorreihe. */
  u_mm: number;
  v_mm: number;
  /** Maße entlang der Reihe × quer dazu (umschließendes Rechteck der Ausklinkung). */
  laenge_mm: number;
  breite_mm: number;
  /** true: Ausschnitt innen (ringsum Material), false: am Rand. */
  innen: boolean;
  /** false: Die Ausklinkung ist nicht genau ein Rechteck (abgestuft oder mit schräger Kante). */
  rechteckig: boolean;
  /** Lage in Worten. */
  lage: string;
}

export type FormArt = "gerade" | "schraeg" | "ausklinkung" | "schraeg+ausklinkung";

export interface StueckForm {
  art: FormArt;
  /** Materialrechteck. */
  laenge_mm: number;
  breite_mm: number;
  /** Länge des Stücks an der Kante zur Vorreihe und an der Kante zur Folgereihe. */
  laengeVorreihe_mm: number;
  laengeFolgereihe_mm: number;
  schnitte: Schraegschnitt[];
  ausklinkungen: Ausklinkung[];
  /** Kurzbezeichnung: "gerade", "Schrägschnitt", "Ausklinkung", "Schrägschnitt + Ausklinkung". */
  kurz: string;
  /** Beschreibung mit Maßen für die Schnittliste. */
  text: string;
}

const zahl = (x: number, stellen = 0): string => {
  const f = 10 ** stellen;
  return (Math.round(x * f) / f).toFixed(stellen).replace(".", ",");
};

/** Form eines Rechteckstücks. */
export function geradeForm(laenge_mm: number, breite_mm: number): StueckForm {
  return { art: "gerade", laenge_mm, breite_mm, laengeVorreihe_mm: laenge_mm, laengeFolgereihe_mm: laenge_mm, schnitte: [], ausklinkungen: [], kurz: "gerade", text: "gerade" };
}

/** Kanten, die kürzer sind oder weniger quer laufen, gelten nicht als schräg (mm). */
const SCHRAEG_AB = 0.5;

/**
 * Form eines Stücks aus seiner Kontur bestimmen. `u0…u1 × v0…v1` ist das Materialrechteck
 * (Rahmen der Kontur), `flaeche` der Flächeninhalt des Stücks.
 */
export function bestimmeForm(kontur: readonly P2[], loecher: readonly (readonly P2[])[], u0: number, u1: number, v0: number, v1: number, flaeche: number): StueckForm {
  const laenge = u1 - u0;
  const breite = v1 - v0;
  const kasten = laenge * breite;
  if (loecher.length === 0 && kasten - flaeche <= Math.max(1, 1e-9 * kasten)) return geradeForm(laenge, breite);
  const d = Math.min(0.01, breite / 4);
  const summe = (iv: [number, number][]): number => iv.reduce((s, i) => s + i[1] - i[0], 0);
  const t = { aussen: kontur as P2[], loecher: loecher as P2[][] };
  const form: StueckForm = {
    art: "gerade",
    laenge_mm: laenge,
    breite_mm: breite,
    laengeVorreihe_mm: summe(querschnittWaagrecht(t, v0 + d)),
    laengeFolgereihe_mm: summe(querschnittWaagrecht(t, v1 - d)),
    schnitte: [],
    ausklinkungen: [],
    kurz: "",
    text: "",
  };
  const rechteck = [
    { x: u0, y: v0 },
    { x: u1, y: v0 },
    { x: u1, y: v1 },
    { x: u0, y: v1 },
  ];
  const aufRand = (a: P2, b: P2): boolean =>
    (Math.abs(a.x - u0) <= EPS && Math.abs(b.x - u0) <= EPS) || (Math.abs(a.x - u1) <= EPS && Math.abs(b.x - u1) <= EPS) || (Math.abs(a.y - v0) <= EPS && Math.abs(b.y - v0) <= EPS) || (Math.abs(a.y - v1) <= EPS && Math.abs(b.y - v1) <= EPS);
  const nimm = (ring: readonly P2[], innen: boolean): void => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let f2 = 0;
    let gerade = 0;
    const schraeg: Schraegschnitt[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      x0 = Math.min(x0, a.x);
      x1 = Math.max(x1, a.x);
      y0 = Math.min(y0, a.y);
      y1 = Math.max(y1, a.y);
      f2 += a.x * b.y - b.x * a.y;
      if (!innen && aufRand(a, b)) continue;
      const du = Math.abs(b.x - a.x);
      const dv = Math.abs(b.y - a.y);
      if (du > SCHRAEG_AB && dv > SCHRAEG_AB) schraeg.push({ winkel_grad: (Math.atan2(dv, du) * 180) / Math.PI, du_mm: du, dv_mm: dv, ende: (a.x + b.x) / 2 < (u0 + u1) / 2 ? "anfang" : "ende" });
      else if (du > EPS || dv > EPS) gerade++;
    }
    const fl = Math.abs(f2) / 2;
    // Abschnitte unter 1 mm² oder unter 1 mm Breite sind kein eigener Schnitt (z. B. das Ende einer
    // schmalen Leiste an einer fast rechtwinkligen Wand).
    if (fl < 1 || Math.min(x1 - x0, y1 - y0) < 1) return;
    form.schnitte.push(...schraeg);
    if (schraeg.length > 0 && gerade === 0 && !innen) return; // reiner Schrägschnitt
    const l = x1 - x0;
    const w = y1 - y0;
    const seiten: string[] = [];
    if (!innen) {
      if (Math.abs(y0 - v0) <= EPS && !(Math.abs(y1 - v1) <= EPS)) seiten.push("Kante zur Vorreihe");
      if (Math.abs(y1 - v1) <= EPS && !(Math.abs(y0 - v0) <= EPS)) seiten.push("Kante zur Folgereihe");
      if (Math.abs(x0 - u0) <= EPS && !(Math.abs(x1 - u1) <= EPS)) seiten.push("Stückanfang");
      if (Math.abs(x1 - u1) <= EPS && !(Math.abs(x0 - u0) <= EPS)) seiten.push("Stückende");
    }
    const lage = innen ? "innen" : seiten.length >= 2 ? "in der Ecke " + seiten.join(" / ") : seiten.length === 1 ? (seiten[0]!.startsWith("Kante") ? "an der " : "am ") + seiten[0] : "am Rand";
    form.ausklinkungen.push({ u_mm: x0 - u0, v_mm: y0 - v0, laenge_mm: l, breite_mm: w, innen, rechteckig: schraeg.length === 0 && l * w - fl <= Math.max(1, 1e-9 * l * w), lage });
  };
  let abschnitte: { punkte: P2[] }[] = [];
  try {
    abschnitte = schneide({ punkte: rechteck, aussparungen: [kontur.map((q) => ({ x: q.x, y: q.y }))] }, rechteck);
  } catch {
    abschnitte = [];
  }
  for (const a of abschnitte) nimm(a.punkte, false);
  for (const l of loecher) nimm(l, true);
  const s = form.schnitte.length > 0;
  const k = form.ausklinkungen.length > 0;
  form.art = s && k ? "schraeg+ausklinkung" : s ? "schraeg" : k ? "ausklinkung" : "gerade";
  form.kurz = s && k ? "Schrägschnitt + Ausklinkung" : s ? "Schrägschnitt" : k ? (form.ausklinkungen.every((x) => x.innen) ? "Ausschnitt" : "Ausklinkung") : "gerade";
  const teile: string[] = [];
  if (s) {
    const winkel = form.schnitte.map((x) => `${zahl(x.winkel_grad, 1)}° (${x.ende === "anfang" ? "Anfang" : "Ende"}, ${zahl(x.du_mm)} auf ${zahl(x.dv_mm)} mm)`).join(", ");
    teile.push(`Schrägschnitt: Länge ${zahl(form.laengeVorreihe_mm)} mm an der Vorreihe, ${zahl(form.laengeFolgereihe_mm)} mm an der Folgereihe; Winkel zur Längskante ${winkel}`);
  }
  for (const a of form.ausklinkungen) {
    const wo = a.innen ? `, ${zahl(a.u_mm)} mm vom Stückanfang, ${zahl(a.v_mm)} mm von der Kante zur Vorreihe` : a.lage.startsWith("an der Kante") ? `, ${zahl(a.u_mm)} mm vom Stückanfang` : a.lage.startsWith("am Stück") ? `, ${zahl(a.v_mm)} mm von der Kante zur Vorreihe` : "";
    teile.push(`${a.innen ? "Ausschnitt" : "Ausklinkung"} ${zahl(a.laenge_mm)} × ${zahl(a.breite_mm)} mm ${a.lage}${wo}${a.rechteckig ? "" : " (nicht rechteckig, Maß des umschließenden Rechtecks)"}`);
  }
  form.text = teile.length > 0 ? teile.join("; ") : "gerade";
  if (!s && !k) {
    form.kurz = "gerade";
    form.art = "gerade";
  }
  return form;
}

/** Größtes x der Kontur auf der Höhe v (−∞, wenn die Kontur die Höhe nicht trifft). */
function rechterRand(kontur: readonly P2[], v: number): number {
  let m = -Infinity;
  for (let i = 0; i < kontur.length; i++) {
    const a = kontur[i]!;
    const b = kontur[(i + 1) % kontur.length]!;
    if (a.y > v !== b.y > v) m = Math.max(m, a.x + ((v - a.y) / (b.y - a.y)) * (b.x - a.x));
  }
  return m;
}

function linkerRand(kontur: readonly P2[], v: number): number {
  let m = Infinity;
  for (let i = 0; i < kontur.length; i++) {
    const a = kontur[i]!;
    const b = kontur[(i + 1) % kontur.length]!;
    if (a.y > v !== b.y > v) m = Math.min(m, a.x + ((v - a.y) / (b.y - a.y)) * (b.x - a.x));
  }
  return m;
}

/** Ein Stück für `paarLaenge`: Kontur (Verlegekoordinaten), Rahmen entlang der Reihe, Bandunterkante. */
export interface PaarStueck {
  kontur: readonly P2[];
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Unterkante des Bandes (Reihe), in dem das Stück liegt. */
  bv0: number;
}

/**
 * Wie viel Plattenlänge brauchen ein Endstück `e` (Werkskante am Anfang, Schnitt am Ende) und ein
 * Anfangsstück `s` (Schnitt am Anfang, Werkskante am Ende) zusammen, wenn sie aus derselben
 * Platte kommen und ihre Lage quer zur Platte behalten (Nut und Feder: nur verschieben, nicht drehen)?
 *
 * e liegt am Plattenanfang, s am Plattenende. Auf jeder Höhe v (ab Bandunterkante) reicht e bis
 * e(v) und s beginnt s(v) vor dem Plattenende; beide passen, wenn überall e(v) + Schnittfuge + s(v) ≤ L.
 * Ergebnis: max über v von e(v) + s(v), mindestens die größere der beiden Stücklängen.
 * Für zwei Rechtecke ist das die Summe der Längen; liegt der schräge Abschnitt des einen dort,
 * wo das andere kürzer ist (passendes Gegenstück), ist es weniger.
 * e(v) und s(v) sind stückweise linear; das Maximum liegt an einer Ecke – geprüft wird knapp
 * über und unter jeder Eckenhöhe beider Stücke.
 */
export function paarLaenge(e: PaarStueck, s: PaarStueck): number {
  const lenE = e.u1 - e.u0;
  const lenS = s.u1 - s.u0;
  let m = Math.max(lenE, lenS);
  const lo = Math.max(e.v0 - e.bv0, s.v0 - s.bv0);
  const hi = Math.min(e.v1 - e.bv0, s.v1 - s.bv0);
  if (hi - lo <= EPS) return m;
  const d = Math.min(1e-4, (hi - lo) / 4);
  const hoehen: number[] = [lo + d, hi - d];
  for (const q of e.kontur) {
    const v = q.y - e.bv0;
    if (v > lo + 2 * d && v < hi - 2 * d) hoehen.push(v - d, v + d);
  }
  for (const q of s.kontur) {
    const v = q.y - s.bv0;
    if (v > lo + 2 * d && v < hi - 2 * d) hoehen.push(v - d, v + d);
  }
  for (const v of hoehen) {
    const re = rechterRand(e.kontur, v + e.bv0);
    const ls = linkerRand(s.kontur, v + s.bv0);
    if (re === -Infinity || ls === Infinity) continue;
    m = Math.max(m, re - e.u0 + (s.u1 - ls));
  }
  return m;
}
