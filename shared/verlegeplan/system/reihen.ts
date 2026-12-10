/**
 * Stücke in Reihen legen: Stoßlage ("Phase") je Reihe so wählen, dass der Mindestversatz
 * zur Vorreihe und die Mindestlänge der Stücke eingehalten sind; das Reststück der
 * Vorreihe beginnt bevorzugt die nächste Reihe.
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (place, layRow, offCount, layRows).
 * Gilt für Platten (Fuge 0) und Leisten (Stoßfuge g) gleichermaßen.
 *
 * Abweichung vom Original (gewollt): Eine Reihe ist nicht mehr nur eine Liste umschriebener
 * Abschnitte. Ist die freie Fläche im Band kein Rechteck (schräge Kante, Stufe, Hindernis auf
 * einem Teil der Reihenhöhe), trägt die Reihe ihre echte Fläche (`Reihe.echt`); die Stücke sind
 * dann die Schnittflächen aus Plattenrechteck und dieser Fläche (`platziereEcht`). Für
 * rechteckige Bänder läuft unverändert der Rechenweg des Originals (`platziere`).
 */
import { gemeinsameLaenge, querschnittSenkrecht, schneideStreifen, type Teilflaeche } from "../streifen.ts";
import { EPS, type Intervall, type P2 } from "./baender.ts";

/** Echte Form eines Stücks (nur bei Reihen mit echter Fläche). Verlegekoordinaten, mm. */
export interface StueckGeo {
  /** Ausdehnung quer zur Reihe (kann kleiner sein als die Reihenhöhe). */
  v0: number;
  v1: number;
  /** Außenrand (positiver Umlauf) und Löcher. */
  kontur: P2[];
  loecher: P2[][];
  /** Flächeninhalt in mm². */
  flaeche: number;
  /** Unterkante und Höhe des Bandes, in dem das Stück liegt. */
  bv0: number;
  bh: number;
  /** true: Die Schnittfläche konnte nicht bestimmt werden, das Stück ist als Rechteck gerechnet. */
  naeherung?: boolean;
}

/** Echte Fläche einer Reihe: getrennte Flächenstücke des Bandes (Raum minus Hindernisse). */
export interface EchteReihe {
  teile: Teilflaeche[];
  v0: number;
  v1: number;
  /** Kennung der Geometrie (für den Merker der Optimierung). */
  sig: string;
}

/** Eine Reihe: umschriebene Abschnitte entlang u und – wenn das Band kein Rechteck ist – die echte Fläche. */
export interface Reihe {
  segs: readonly Intervall[];
  echt: EchteReihe | null;
}

/** Kleinste Fläche eines Stücks in mm²; kleinere Splitter entfallen. */
export const MIN_STUECK_MM2 = 1;

/** Ein Stück in einer Reihe. */
export interface ReihenStueck {
  /** Anfang und Ende entlang u. */
  a: number;
  b: number;
  len: number;
  /** Am Anfang geschnitten (cut start). */
  cs: boolean;
  /** Am Ende geschnitten (cut end). */
  ce: boolean;
  /** Echte Form; fehlt bei Stücken, die genau das Rechteck a…b × Reihenhöhe sind. */
  geo?: StueckGeo;
}

export interface ReihenLage {
  pieces: ReihenStueck[];
  /** Lage der Stöße (Mitte der Fuge) entlang u. */
  joints: number[];
  /** Anzahl der Stücke unter der Mindestlänge (nur in Abschnitten mit mehr als einem Stück). */
  short: number;
  /** Stöße mit zu wenig Versatz zur Vorreihe. */
  offV: number;
  /** Bewertung: 1000 je Versatzverstoß + 100 je zu kurzem Stück. 0 = regelkonform. */
  score: number;
  /** Reststück des letzten Stücks im Hauptabschnitt (für den Anfang der nächsten Reihe) oder null. */
  left: number | null;
  /** Anfang des Stückrasters: Stück k beginnt bei phase + k · (L + g). */
  phase: number;
}

/** Stücke einer Reihe bei gegebener Phase platzieren. P = L + Fuge. Original: place */
export function platziere(segs: readonly Intervall[], phase: number, L: number, P: number, minPiece: number): Pick<ReihenLage, "pieces" | "joints" | "short"> {
  const pieces: ReihenStueck[] = [];
  const joints: number[] = [];
  let short = 0;
  for (const [a, b] of segs) {
    const sp: ReihenStueck[] = [];
    for (let k = Math.floor((a - phase) / P); ; k++) {
      const s = phase + k * P;
      if (s >= b - EPS) break;
      const x0 = Math.max(a, s);
      const x1 = Math.min(b, s + L);
      if (x1 - x0 <= EPS) continue;
      sp.push({ a: x0, b: x1, len: x1 - x0, cs: x0 > s + EPS, ce: x1 < s + L - EPS });
    }
    for (let i = 1; i < sp.length; i++) joints.push((sp[i]!.a + sp[i - 1]!.b) / 2);
    if (sp.length > 1) for (const q of sp) if (q.len < minPiece - EPS) short++;
    pieces.push(...sp);
  }
  return { pieces, joints, short };
}

/**
 * Stücke einer Reihe mit echter Fläche: Jedes Stück ist die Schnittfläche aus Plattenrechteck
 * (Rasterfeld phase + k·P … + L × Reihenhöhe) und der freien Fläche; zerfällt sie, sind es
 * getrennte Stücke. Länge eines Stücks = seine Ausdehnung entlang der Reihe (kleinstes Rechteck
 * in Plattenrichtung). Ein Stoß zählt an einer Rasterlinie nur, wenn dort auf beiden Seiten
 * wirklich Material liegt. Zu kurze Stücke zählen wie im Original nur in Flächenstücken mit
 * mehr als einem Stück.
 */
export function platziereEcht(echt: EchteReihe, phase: number, L: number, P: number, minPiece: number): Pick<ReihenLage, "pieces" | "joints" | "short"> {
  const pieces: ReihenStueck[] = [];
  const joints: number[] = [];
  let short = 0;
  const bh = echt.v1 - echt.v0;
  for (const t of echt.teile) {
    const a = t.x0;
    const b = t.x1;
    const sp: ReihenStueck[] = [];
    let vorher: number | null = null;
    for (let k = Math.floor((a - phase) / P); ; k++) {
      const s = phase + k * P;
      if (s >= b - EPS) break;
      const x0 = Math.max(a, s);
      const x1 = Math.min(b, s + L);
      if (x1 - x0 <= EPS) continue;
      const teile = schneideStreifen(t, s, s + L, EPS, MIN_STUECK_MM2);
      const vor = sp.length;
      if (teile === null) {
        // Nicht sauber schneidbar: Rechteck des Rasterfelds über die Höhe des Flächenstücks.
        const kontur = [
          { x: x0, y: t.y0 },
          { x: x1, y: t.y0 },
          { x: x1, y: t.y1 },
          { x: x0, y: t.y1 },
        ];
        sp.push({ a: x0, b: x1, len: x1 - x0, cs: x0 > s + EPS, ce: x1 < s + L - EPS, geo: { v0: t.y0, v1: t.y1, kontur, loecher: [], flaeche: (x1 - x0) * (t.y1 - t.y0), bv0: echt.v0, bh, naeherung: true } });
      } else
        for (const q of teile) {
          if (q.x1 - q.x0 <= EPS || q.y1 - q.y0 <= EPS) continue;
          sp.push({ a: q.x0, b: q.x1, len: q.x1 - q.x0, cs: q.x0 > s + EPS, ce: q.x1 < s + L - EPS, geo: { v0: q.y0, v1: q.y1, kontur: q.aussen, loecher: q.loecher, flaeche: q.flaeche, bv0: echt.v0, bh } });
        }
      if (sp.length > vor) {
        // Stoß zum vorigen Rasterfeld: nur wo links und rechts der Fuge Material liegt.
        if (vorher !== null && Math.abs(vorher + P - s) <= EPS) {
          const links = querschnittSenkrecht(t, vorher + L - 2 * EPS);
          const rechts = querschnittSenkrecht(t, s + 2 * EPS);
          if (gemeinsameLaenge(links, rechts) > EPS) joints.push((s + vorher + L) / 2);
        }
        vorher = s;
      }
    }
    if (sp.length > 1) for (const q of sp) if (q.len < minPiece - EPS) short++;
    pieces.push(...sp);
  }
  return { pieces, joints, short };
}

/** Anzahl der Stöße, die näher als minOff an einem Stoß der Vorreihe liegen. Original: offCount */
export function versatzVerstoesse(r: Pick<ReihenLage, "joints">, prev: Pick<ReihenLage, "joints"> | null | undefined, minOff: number): number {
  if (!prev) return 0;
  // Schleifen statt some() mit Funktion: wird in der Optimierung sehr oft aufgerufen. Gleiches Ergebnis.
  const q = prev.joints;
  const t = minOff - EPS;
  let n = 0;
  for (const j of r.joints)
    for (let k = 0; k < q.length; k++)
      if (Math.abs(q[k]! - j) < t) {
        n++;
        break;
      }
  return n;
}

function mitPhase(reihe: Reihe, phase: number, L: number, P: number, minPiece: number): ReihenLage {
  const r = reihe.echt ? platziereEcht(reihe.echt, phase, L, P, minPiece) : platziere(reihe.segs, phase, L, P, minPiece);
  return { pieces: r.pieces, joints: r.joints, short: r.short, offV: 0, score: 0, left: null, phase };
}

/** Längster Abschnitt einer Reihe (bei Gleichstand der erste). */
export function hauptAbschnitt(segs: readonly Intervall[]): Intervall {
  return segs.reduce((m, s) => (s[1] - s[0] > m[1] - m[0] ? s : m));
}

/**
 * Beste Phase für eine Reihe suchen. Kandidaten in dieser Reihenfolge: Reststück der Vorreihe,
 * ganze Platte, ½, ⅔, ⅓, dann Lagen genau im Mindestversatz zu den Stößen der Vorreihe, dann
 * Anfangsstücke in 10-mm-Schritten. Der erste Kandidat ohne Verstoß gewinnt.
 * Original: layRow
 */
export function legeReihe(reihe: Reihe, L: number, g: number, minPiece: number, minOff: number, prev: ReihenLage | null, kerf: number): ReihenLage {
  const P = L + g;
  const segs = reihe.segs;
  if (!segs.length) return { pieces: [], joints: [], short: 0, offV: 0, score: 0, left: null, phase: 0 };
  const main = hauptAbschnitt(segs);
  const c: number[] = [];
  if (prev && prev.left != null && prev.left >= minPiece && prev.left < L - EPS) c.push(prev.left);
  c.push(L, L / 2, (2 * L) / 3, L / 3);
  if (prev)
    for (const q of prev.joints)
      for (const d of [minOff, -minOff, minOff + g, -minOff - g]) {
        const f = (((q + d - main[0]) % P) + P) % P;
        if (f > EPS && f <= L) c.push(f);
      }
  for (let f = L - 10; f >= Math.max(minPiece, 10); f -= 10) c.push(f);
  let best: ReihenLage | null = null;
  for (const f of c) {
    const r = mitPhase(reihe, main[0] + f - L, L, P, minPiece);
    r.offV = versatzVerstoesse(r, prev, minOff);
    r.score = r.offV * 1000 + r.short * 100;
    if (!best || r.score < best.score) {
      best = r;
      if (r.score === 0) break;
    }
  }
  const b = best!;
  const inMain = b.pieces.filter((q) => q.a >= main[0] - EPS && q.b <= main[1] + EPS);
  const last = inMain[inMain.length - 1];
  b.left = last && last.ce && inMain.length > 1 ? L - last.len - (kerf || 0) : null;
  return b;
}

/**
 * Alle Reihen einer Art. Erst Reihe für Reihe (Reststück-Verlegung); geht das nicht regelkonform
 * auf, wird über alle Reihen gemeinsam der günstigste Weg durch die Phasen-Kandidaten gesucht
 * (dynamische Programmierung) und nur übernommen, wenn er besser ist.
 * Original: layRows
 */
export function legeReihen(rows: readonly Reihe[], L: number, g: number, minPiece: number, minOff: number, kerf: number): ReihenLage[] {
  const P = L + g;
  const n = rows.length;
  const greedy: ReihenLage[] = [];
  let prev: ReihenLage | null = null;
  for (const reihe of rows) {
    prev = legeReihe(reihe, L, g, minPiece, minOff, prev, kerf);
    greedy.push(prev);
  }
  if (!n || greedy.every((r) => r.score === 0)) return greedy;
  const mod = (x: number): number => ((x % P) + P) % P;
  const key = (x: number): number => Math.round(mod(x) * 100);
  const base = rows[0]!.segs[0]![0];
  const set = new Map<number, number>();
  const add = (x: number): void => {
    const k = key(x);
    if (!set.has(k)) set.set(k, mod(x));
  };
  for (let k = 0; k * 10 < P; k++) add(base + k * 10);
  rows.forEach((reihe, i) => {
    const m = hauptAbschnitt(reihe.segs);
    add(greedy[i]!.phase);
    for (const f of [L, L / 2, (2 * L) / 3, L / 3]) for (const d of [0, minOff, -minOff, minOff + g, -minOff - g]) add(m[0] + f - L + d);
  });
  const ph = [...set.values()];
  const C = ph.length;
  let cost: Float64Array | null = null;
  const back: Int32Array[] = [];
  type Knoten = ReihenLage & { node: number };
  const st: Knoten[][] = [];
  for (let i = 0; i < n; i++) {
    const gk = key(greedy[i]!.phase);
    st.push(
      ph.map((x) => {
        const r = mitPhase(rows[i]!, x, L, P, minPiece) as Knoten;
        r.node = r.short * 100 + (key(x) === gk ? 0 : 0.3);
        return r;
      }),
    );
    const nc = new Float64Array(C);
    const bk = new Int32Array(C);
    // Vorgänger nach Kosten aufsteigend (bei Gleichstand nach Index). Gesucht ist je Zustand der
    // Vorgänger mit den kleinsten Gesamtkosten, bei Gleichstand der mit dem kleinsten Index –
    // genau das, was die Suche über alle Vorgänger in Index-Reihenfolge liefert. Da Verstöße
    // nur Kosten hinzufügen, kann kein Vorgänger mit höheren Kosten als dem bisher besten
    // gewinnen: Die Suche endet dort. Das spart den Großteil der Versatzprüfungen.
    let ord: Int32Array | null = null;
    if (cost) {
      const cv = cost;
      ord = Int32Array.from({ length: C }, (_, k) => k).sort((x, y) => cv[x]! - cv[y]! || x - y);
    }
    for (let j = 0; j < C; j++) {
      const r = st[i]![j]!;
      if (!cost || !ord) {
        nc[j] = r.node;
        continue;
      }
      let b = Infinity;
      let bi = 0;
      for (let t = 0; t < C; t++) {
        const k = ord[t]!;
        if (cost[k]! > b) break;
        const c = cost[k]! + (r.joints.length ? 1000 * versatzVerstoesse(r, st[i - 1]![k]!, minOff) : 0);
        if (c < b || (c === b && k < bi)) {
          b = c;
          bi = k;
        }
      }
      nc[j] = b + r.node;
      bk[j] = bi;
    }
    cost = nc;
    back.push(bk);
  }
  let j = 0;
  for (let k = 1; k < C; k++) if (cost![k]! < cost![j]!) j = k;
  const out: ReihenLage[] = new Array<ReihenLage>(n);
  for (let i = n - 1; i >= 0; i--) {
    out[i] = st[i]![j]!;
    j = back[i]![j]!;
  }
  out.forEach((r, i) => {
    r.offV = versatzVerstoesse(r, out[i - 1], minOff);
    r.score = r.offV * 1000 + r.short * 100;
  });
  const sum = (a: readonly ReihenLage[]): number => a.reduce((t, r) => t + r.score, 0);
  return sum(out) < sum(greedy) ? out : greedy;
}

/** Reihen mit vorgegebenen Phasen aufbauen und bewerten. Original: build (in optimize) */
export function baueReihen(rows: readonly Reihe[], phasen: readonly number[], L: number, P: number, minPiece: number, minOff: number): ReihenLage[] {
  const st = phasen.map((x, i) => mitPhase(rows[i]!, x, L, P, minPiece));
  st.forEach((r, i) => {
    r.offV = versatzVerstoesse(r, st[i - 1], minOff);
    r.score = r.offV * 1000 + r.short * 100;
  });
  return st;
}

/** Eine Reihe mit gegebener Phase (ohne Bewertung). */
export function reiheMitPhase(reihe: Reihe, phase: number, L: number, P: number, minPiece: number): ReihenLage {
  return mitPhase(reihe, phase, L, P, minPiece);
}
