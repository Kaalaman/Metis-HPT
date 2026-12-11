/**
 * Aussparungen aus Bauteilen des Ausbaus (Balken, Träger, Pfosten, Stützen, Rohre, Kanäle, Nischen).
 * Rein, ohne Oberfläche. Einrichtung wird hier nie betrachtet: Sie spart nie aus.
 *
 * GRUNDLAGE
 *  - Die Flächen aus shared/raum/flaechen.ts liegen auf der fertigen Oberfläche: Boden bei z = 0,
 *    Wände auf der lichten Raumkante, Decke in Raumhöhe bzw. auf der Dachschräge.
 *  - Ein Bauteil ist sein Hüllkörper (Grundfläche gedreht, Unterkante bis Oberkante). Eine stehende
 *    runde Form (ein einzelner senkrechter Zylinder) zählt mit ihrem Kreis, alles andere als Rechteck.
 *  - d ist der Abstand von der Oberfläche, positiv zum Raum hin, negativ in den Aufbau.
 *
 * REGELN (Toleranz `BAUTEIL_TOLERANZ_CM`)
 *  - Bauteil (positiv): spart dort aus, wo es die Oberfläche erreicht (berührt oder durchdringt)
 *    und dabei in den Raum ragt: d_min ≤ Toleranz und d_max > Toleranz. Ein Balken bündig unter der
 *    Decke oder eine Stütze auf dem Boden spart also aus – dort wird nichts verlegt.
 *  - Liegt es ganz hinter der Oberfläche (d_max ≤ Toleranz), bleibt die Fläche ganz; es steht als
 *    „im Aufbau“ mit seinem Tiefenbereich in der Liste (welche Schichten: `schichtenImBereich`).
 *  - Nische (negativ): spart aus, wo sie von der Oberfläche in den Aufbau reicht:
 *    d_min < −Toleranz und d_max ≥ −Toleranz.
 *  - Wand: Schnitt der Grundfläche mit einem schmalen Streifen um die Raumkante (± Toleranz) ergibt
 *    die Breite, Unterkante bis Oberkante die Höhe. Ein Rechteck in der Wandansicht.
 *  - Boden und Decke: Grundfläche geschnitten mit dem Umriss der Fläche; bei Dachschrägen nur der
 *    Teil, in dem die Regel oben gilt (Decke ist je Deckenstück eben).
 *
 * Grenzen: Schräg durch eine Wand laufende Bauteile ergeben in der Wand ein Rechteck über die
 * Schnittbreite; liegende Zylinder (Rohre) zählen als Rechteck. Leibungen um Balken und Nischen
 * werden nicht als Fläche gerechnet.
 */

import type { AusbauData } from "../ausbau/model.ts";
import { ecken } from "../ausbau/model.ts";
import { ARTEN } from "../ausbau/katalog.ts";
import { formTeile } from "../ausbau/form.ts";
import type { RaumFlaechen } from "./flaechen.ts";
import { planZuFlaeche } from "./flaechen.ts";
import type { Punkt } from "./poly.ts";
import { flaeche, flaecheSigniert } from "./poly.ts";

/** Toleranz für „erreicht die Oberfläche“ in cm (Annahme, siehe Prüfliste). */
export const BAUTEIL_TOLERANZ_CM = 0.5;
/** Kleinere Schnittflächen (cm²) gelten als bloße Berührung und entfallen. */
const MIN_FLAECHE_CM2 = 1;
const KREIS_SEGMENTE = 24;

export interface BauteilEingang {
  id: string;
  data: AusbauData;
}

/** Tiefenbereich hinter der Oberfläche (0 = Oberfläche, positiv in den Aufbau), cm. */
export interface Tiefe {
  von_cm: number;
  bis_cm: number;
}

export interface BauteilSchnitt {
  /** id des Ausbau-Elements. */
  id: string;
  name: string;
  negativ: boolean;
  /** Aussparung in Flächenkoordinaten. */
  punkte: Punkt[];
  /** Wie weit das Bauteil hinter die Oberfläche reicht; null = nur an der Oberfläche. */
  tiefe: Tiefe | null;
}

export interface BauteilImAufbau {
  id: string;
  name: string;
  tiefe: Tiefe;
}

export interface BauteilErgebnis {
  /** Aussparungen je `flaecheKey`. */
  schnitte: Map<string, BauteilSchnitt[]>;
  /** Bauteile ganz hinter der Oberfläche je `flaecheKey` (Fläche bleibt ganz). */
  imAufbau: Map<string, BauteilImAufbau[]>;
}

/** Affine Funktion im Grundriss: f(p) = a·x + b·y + c. */
interface Affin {
  a: number;
  b: number;
  c: number;
}
const konst = (c: number): Affin => ({ a: 0, b: 0, c });
const wert = (f: Affin, p: Punkt) => f.a * p.x + f.b * p.y + f.c;

/** Teil des Vielecks mit f(p) ≤ grenze (Sutherland–Hodgman an einer Geraden). */
export function schneideHalbebene(poly: readonly Punkt[], f: Affin, grenze: number): Punkt[] {
  const aus: Punkt[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const fp = wert(f, p) - grenze;
    const fq = wert(f, q) - grenze;
    if (fp <= 0) aus.push(p);
    if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
      const t = fp / (fp - fq);
      aus.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    }
  }
  return aus;
}

/** Vieleck mit einem konvexen Vieleck schneiden. */
export function schneideKonvex(poly: readonly Punkt[], konvex: readonly Punkt[]): Punkt[] {
  const s = flaecheSigniert(konvex) >= 0 ? 1 : -1;
  let aus: Punkt[] = [...poly];
  const n = konvex.length;
  for (let i = 0; i < n && aus.length > 0; i++) {
    const a = konvex[i]!;
    const b = konvex[(i + 1) % n]!;
    // Innen liegt links (s = 1) bzw. rechts der Kante: Kreuzprodukt ≥ 0 → behalten wir als f ≤ 0.
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const f: Affin = { a: s * dy, b: -s * dx, c: -s * (dy * a.x - dx * a.y) };
    aus = schneideHalbebene(aus, f, 0);
  }
  return aus;
}

/** Grundfläche eines Bauteils im Grundriss (konvex). */
export function grundflaeche(d: AusbauData): Punkt[] {
  const teile = formTeile(d.form, d.breite_cm, d.tiefe_cm, d.hoehe_cm);
  if (teile.length === 1 && teile[0]!.k === "zylinder_z") {
    const w = (d.winkel_grad * Math.PI) / 180;
    const c = Math.cos(w);
    const s = Math.sin(w);
    const rx = d.breite_cm / 2;
    const ry = d.tiefe_cm / 2;
    const aus: Punkt[] = [];
    for (let i = 0; i < KREIS_SEGMENTE; i++) {
      const t = (2 * Math.PI * i) / KREIS_SEGMENTE;
      const u = rx * Math.cos(t);
      const v = ry * Math.sin(t);
      aus.push({ x: d.x + u * c - v * s, y: d.y + u * s + v * c });
    }
    return aus;
  }
  return ecken(d).map((p) => ({ x: p.x, y: p.y }));
}

/** Ebene durch drei möglichst weit auseinanderliegende Ecken eines Vielecks (Höhe h(p)). */
function ebeneAus(punkte: readonly Punkt[], h: (p: Punkt) => number | null): Affin | null {
  if (punkte.length < 3) return null;
  const p0 = punkte[0]!;
  let best: [Punkt, Punkt] | null = null;
  let bestF = 0;
  for (let i = 1; i < punkte.length; i++)
    for (let j = i + 1; j < punkte.length; j++) {
      const a = punkte[i]!;
      const b = punkte[j]!;
      const f = Math.abs((a.x - p0.x) * (b.y - p0.y) - (a.y - p0.y) * (b.x - p0.x));
      if (f > bestF) {
        bestF = f;
        best = [a, b];
      }
    }
  if (!best || bestF < 1e-6) return null;
  const [p1, p2] = best;
  const h0 = h(p0);
  const h1 = h(p1);
  const h2 = h(p2);
  if (h0 == null || h1 == null || h2 == null) return null;
  // Lineares Gleichungssystem für a, b (c aus p0).
  const x1 = p1.x - p0.x, y1 = p1.y - p0.y, x2 = p2.x - p0.x, y2 = p2.y - p0.y;
  const det = x1 * y2 - x2 * y1;
  const a = ((h1 - h0) * y2 - (h2 - h0) * y1) / det;
  const b = (x1 * (h2 - h0) - x2 * (h1 - h0)) / det;
  return { a, b, c: h0 - a * p0.x - b * p0.y };
}

const minus = (f: Affin, g: Affin): Affin => ({ a: f.a - g.a, b: f.b - g.b, c: f.c - g.c });
const neg = (f: Affin): Affin => ({ a: -f.a, b: -f.b, c: -f.c });

function grenzwerte(poly: readonly Punkt[], f: Affin): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of poly) {
    const v = wert(f, p);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [lo, hi];
}

/**
 * Waagrechte Fläche (Boden, Deckenstück): Bereich im Grundriss, in dem das Bauteil ausspart,
 * und Bereich, in dem es ganz hinter der Oberfläche liegt. dLo/dHi: Abstand von der Oberfläche
 * (zum Raum positiv) der Unter- bzw. Oberseite des Bauteils an einem Punkt.
 */
function waagrecht(bereich: readonly Punkt[], dLo: Affin, dHi: Affin, negativ: boolean, tol: number) {
  if (bereich.length < 3 || flaeche(bereich) < MIN_FLAECHE_CM2) return { schnitt: null, hinter: null };
  let schnitt: Punkt[];
  let hinter: Punkt[] = [];
  if (!negativ) {
    schnitt = schneideHalbebene(schneideHalbebene(bereich, dLo, tol), neg(dHi), -tol);
    hinter = schneideHalbebene(bereich, dHi, tol);
  } else {
    schnitt = schneideHalbebene(schneideHalbebene(bereich, dLo, -tol), neg(dHi), tol);
  }
  const s = schnitt.length >= 3 && flaeche(schnitt) >= MIN_FLAECHE_CM2 ? schnitt : null;
  const h = hinter.length >= 3 && flaeche(hinter) >= MIN_FLAECHE_CM2 ? hinter : null;
  const tiefeVon = (poly: readonly Punkt[]): Tiefe | null => {
    const [lo] = grenzwerte(poly, dLo);
    return lo < -tol ? { von_cm: 0, bis_cm: -lo } : null;
  };
  const tiefeHinter = (poly: readonly Punkt[]): Tiefe => {
    const [lo] = grenzwerte(poly, dLo);
    const [, hi] = grenzwerte(poly, dHi);
    return { von_cm: Math.max(0, -hi), bis_cm: Math.max(0, -lo) };
  };
  return {
    schnitt: s ? { punkte: s, tiefe: tiefeVon(s) } : null,
    hinter: h ? { tiefe: tiefeHinter(h) } : null,
  };
}

/**
 * Aussparungen aller Bauteile in den Flächen eines Raums.
 * @param rf Flächen des Raums (shared/raum/flaechen.ts)
 * @param decke Deckenhöhe an einem Punkt des Grundrisses (null = unbekannt, dann keine Decke)
 * @param bauteile Ausbau-Elemente des Geschosses; nur Arten der Klasse Bauteil zählen
 */
export function bauteilSchnitte(
  rf: Pick<RaumFlaechen, "umriss" | "boden" | "waende" | "decken">,
  decke: (p: Punkt) => number | null,
  bauteile: readonly BauteilEingang[],
  tol: number = BAUTEIL_TOLERANZ_CM,
): BauteilErgebnis {
  const schnitte = new Map<string, BauteilSchnitt[]>();
  const imAufbau = new Map<string, BauteilImAufbau[]>();
  const dazu = <T>(m: Map<string, T[]>, k: string, v: T) => {
    const l = m.get(k);
    if (l) l.push(v);
    else m.set(k, [v]);
  };
  const umlauf = flaecheSigniert(rf.umriss) >= 0 ? 1 : -1;

  for (const b of bauteile) {
    const art = ARTEN[b.data.art];
    if (!art || art.klasse !== "bauteil" || !art.spartAus) continue;
    const negativ = art.negativ === true;
    const d = b.data;
    const z0 = d.unterkante_cm;
    const z1 = d.unterkante_cm + d.hoehe_cm;
    if (!(d.hoehe_cm > 0) || !(d.breite_cm > 0) || !(d.tiefe_cm > 0)) continue;
    const fuss = grundflaeche(d);
    const name = d.name;

    // Boden: d = z.
    {
      const r = waagrecht(schneideKonvex(rf.umriss, fuss), konst(z0), konst(z1), negativ, tol);
      const key = rf.boden.key;
      if (r.schnitt) dazu(schnitte, key, { id: b.id, name, negativ, punkte: r.schnitt.punkte.map((p) => planZuFlaeche(rf.boden.abbildung, p)), tiefe: r.schnitt.tiefe });
      if (r.hinter) dazu(imAufbau, key, { id: b.id, name, tiefe: r.hinter.tiefe });
    }

    // Decken: d = H(p) − z.
    for (const dk of rf.decken) {
      const bereich = schneideKonvex(dk.grundriss, fuss);
      if (bereich.length < 3 || flaeche(bereich) < MIN_FLAECHE_CM2) continue;
      const H = ebeneAus(dk.grundriss, decke);
      if (!H) continue;
      const r = waagrecht(bereich, minus(H, konst(z1)), minus(H, konst(z0)), negativ, tol);
      if (r.schnitt) dazu(schnitte, dk.key, { id: b.id, name, negativ, punkte: r.schnitt.punkte.map((p) => planZuFlaeche(dk.abbildung, p)), tiefe: r.schnitt.tiefe });
      if (r.hinter) dazu(imAufbau, dk.key, { id: b.id, name, tiefe: r.hinter.tiefe });
    }

    // Wände: Kantenkoordinaten s (entlang), n (zum Raum).
    for (const w of rf.waende) {
      const a = w.kanteVon;
      const e = w.kanteBis;
      const L = Math.hypot(e.x - a.x, e.y - a.y);
      if (L < 1e-6) continue;
      const ux = (e.x - a.x) / L;
      const uy = (e.y - a.y) / L;
      // Innen liegt links der Kante, wenn der Umriss positiv umläuft.
      const nx = -uy * umlauf;
      const ny = ux * umlauf;
      const sd = fuss.map((p) => ({ x: (p.x - a.x) * ux + (p.y - a.y) * uy, y: (p.x - a.x) * nx + (p.y - a.y) * ny }));
      const [dmin, dmax] = grenzwerte(sd, { a: 0, b: 1, c: 0 });
      const [smin, smax] = grenzwerte(sd, { a: 1, b: 0, c: 0 });
      if (smax <= tol || smin >= L - tol) continue;
      const zLo = Math.max(0, z0);
      const zHi = Math.min(w.bodenY_cm, z1);
      if (zHi - zLo <= tol) continue;
      const schneidet = negativ ? dmin < -tol && dmax >= -tol : dmin <= tol && dmax > tol;
      if (!schneidet) {
        if (!negativ && dmax <= tol) dazu(imAufbau, w.key, { id: b.id, name, tiefe: { von_cm: Math.max(0, -dmax), bis_cm: Math.max(0, -dmin) } });
        continue;
      }
      const streifen = schneideHalbebene(schneideHalbebene(sd, { a: 0, b: 1, c: 0 }, tol), { a: 0, b: -1, c: 0 }, tol);
      if (streifen.length === 0) continue;
      const [s0, s1] = grenzwerte(streifen, { a: 1, b: 0, c: 0 });
      const x0 = Math.max(0, s0);
      const x1 = Math.min(L, s1);
      if (x1 - x0 <= tol) continue;
      const v = w.aufmass?.versatz ?? { x: 0, y: 0 };
      const xs = w.xVonKantenEnde ? [L - x1, L - x0] : [x0, x1];
      const ya = w.bodenY_cm - zHi;
      const yb = w.bodenY_cm - zLo;
      const punkte = [
        { x: xs[0]! + v.x, y: ya + v.y },
        { x: xs[1]! + v.x, y: ya + v.y },
        { x: xs[1]! + v.x, y: yb + v.y },
        { x: xs[0]! + v.x, y: yb + v.y },
      ];
      dazu(schnitte, w.key, { id: b.id, name, negativ, punkte, tiefe: dmin < -tol ? { von_cm: 0, bis_cm: -dmin } : null });
    }
  }
  return { schnitte, imAufbau };
}

/**
 * Schichten eines Aufbaus, die ein Tiefenbereich berührt. `dicken_mm` in der Reihenfolge des
 * Aufbaus; die letzte Schicht liegt am Raum (wie bei der Installationsebene). Ergebnis: Indizes
 * in `dicken_mm`, vom Raum aus gezählt in Tiefenrichtung. Reicht der Bereich hinter den ganzen
 * Aufbau, steht das in `dahinter`.
 */
export function schichtenImBereich(dicken_mm: readonly number[], t: Tiefe): { schichten: number[]; dahinter: boolean } {
  const aus: number[] = [];
  let tiefe = 0;
  for (let i = dicken_mm.length - 1; i >= 0; i--) {
    const dick = Math.max(0, dicken_mm[i]!) / 10;
    const von = tiefe;
    const bis = tiefe + dick;
    tiefe = bis;
    if (dick > 0 && t.bis_cm > von + 1e-6 && t.von_cm < bis - 1e-6) aus.push(i);
  }
  return { schichten: aus, dahinter: t.bis_cm > tiefe + 1e-6 };
}
