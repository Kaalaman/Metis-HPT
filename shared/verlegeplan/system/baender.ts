/**
 * Geometrie der System-Verlegung: Vieleck versetzen (Randabstand), Querschnitte,
 * freie Intervalle abzüglich Hindernisse und Bänder (Reihen).
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (dort: area2, clean,
 * offsetPoly, xsect, merge, sub, free, crit, band, areaOf). Rechenweg und
 * Toleranzen sind unverändert, damit die Ergebnisse übereinstimmen.
 *
 * Koordinaten: Verlegekoordinaten in mm; x = u (entlang der Reihe), y = v (quer).
 */

export interface P2 {
  x: number;
  y: number;
}

/** Intervall [von, bis] entlang u. */
export type Intervall = [number, number];

/** Toleranz des Originals (mm). */
export const EPS = 0.01;

/** Doppelte Fläche mit Vorzeichen. Original: area2 */
export function flaeche2(p: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s;
}

/** Doppelte Punkte entfernen. Original: clean */
export function bereinige(p: readonly P2[]): P2[] {
  const o: P2[] = [];
  for (const q of p) {
    const l = o[o.length - 1];
    if (!l || Math.hypot(q.x - l.x, q.y - l.y) > EPS) o.push({ x: q.x, y: q.y });
  }
  if (o.length > 1 && Math.hypot(o[0]!.x - o[o.length - 1]!.x, o[0]!.y - o[o.length - 1]!.y) <= EPS) o.pop();
  return o;
}

/**
 * Vieleck parallel versetzen (auf Gehrung). d > 0: nach innen verkleinern, d < 0: nach außen.
 * Ergebnis hat positiven Umlaufsinn (flaeche2 ≥ 0). Keine Behandlung von Selbstüberschneidungen:
 * bei Abständen, die groß gegen die Form sind, ist das Ergebnis eine Näherung (wie im Original).
 * Original: offsetPoly
 */
export function versetzeVieleck(pts: readonly P2[], d: number): P2[] {
  let p = bereinige(pts);
  if (p.length < 3) return [];
  if (flaeche2(p) < 0) p = p.slice().reverse();
  const n = p.length;
  const out: P2[] = [];
  const un = (a: P2, b: P2): P2 => {
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  };
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n]!;
    const b = p[i]!;
    const c = p[(i + 1) % n]!;
    const d1 = un(a, b);
    const d2 = un(b, c);
    const n1 = { x: -d1.y, y: d1.x };
    const n2 = { x: -d2.y, y: d2.x };
    const cr = d1.x * d2.y - d1.y * d2.x;
    const p1 = { x: b.x + n1.x * d, y: b.y + n1.y * d };
    if (Math.abs(cr) < 1e-9) {
      out.push(p1);
      continue;
    }
    const p2 = { x: b.x + n2.x * d, y: b.y + n2.y * d };
    const t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / cr;
    out.push({ x: p1.x + t * d1.x, y: p1.y + t * d1.y });
  }
  return out;
}

/** Schnitt des Vielecks mit der Geraden y = v: Intervalle im Inneren. Original: xsect */
export function querschnitt(poly: readonly P2[], v: number): Intervall[] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    if (p.y > v !== q.y > v) xs.push(p.x + ((v - p.y) / (q.y - p.y)) * (q.x - p.x));
  }
  xs.sort((a, b) => a - b);
  const r: Intervall[] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1]! - xs[i]! > EPS) r.push([xs[i]!, xs[i + 1]!]);
  return r;
}

/** Überlappende Intervalle vereinigen. Original: merge */
export function vereinige(iv: readonly Intervall[]): Intervall[] {
  const s = iv.slice().sort((a, b) => a[0] - b[0]);
  const r: Intervall[] = [];
  for (const x of s) {
    const l = r[r.length - 1];
    if (l && x[0] <= l[1] + EPS) l[1] = Math.max(l[1], x[1]);
    else r.push([x[0], x[1]]);
  }
  return r;
}

/** A ohne B. Original: sub */
export function ohne(A: readonly Intervall[], B: readonly Intervall[]): Intervall[] {
  let r: Intervall[] = A as Intervall[];
  for (const b of B) {
    const n: Intervall[] = [];
    for (const a of r) {
      if (b[1] <= a[0] || b[0] >= a[1]) {
        n.push(a);
        continue;
      }
      if (b[0] - a[0] > EPS) n.push([a[0], b[0]]);
      if (a[1] - b[1] > EPS) n.push([b[1], a[1]]);
    }
    r = n;
  }
  return r;
}

/** Freie Intervalle auf der Höhe v: Raum abzüglich Hindernisse. Original: free */
export function freieIntervalle(raum: readonly P2[], hindernisse: readonly (readonly P2[])[], v: number): Intervall[] {
  let r = querschnitt(raum, v);
  for (const o of hindernisse) r = ohne(r, querschnitt(o, v));
  return r;
}

/** Höhen, an denen sich der Querschnitt ändern kann (Ecken im Band), samt Bandgrenzen. Original: crit */
export function kritischeHoehen(raum: readonly P2[], hindernisse: readonly (readonly P2[])[], v0: number, v1: number): number[] {
  const c = [v0, v1];
  for (const poly of [raum, ...hindernisse]) for (const p of poly) if (p.y > v0 + EPS && p.y < v1 - EPS) c.push(p.y);
  c.sort((a, b) => a - b);
  return c.filter((x, i) => i === 0 || x - c[i - 1]! > 2 * EPS);
}

/**
 * Belegbare Abschnitte eines Bandes [v0, v1]: Vereinigung aller Querschnitte im Band.
 * Ein Abschnitt ist damit das umschriebene Intervall – an schrägen Wänden reicht das Stück
 * bis zur weitesten Stelle und wird dort schräg zugeschnitten. Abschnitte bis 1 mm entfallen.
 * Original: band
 */
export function bandAbschnitte(raum: readonly P2[], hindernisse: readonly (readonly P2[])[], v0: number, v1: number): Intervall[] {
  const c = kritischeHoehen(raum, hindernisse, v0, v1);
  const all: Intervall[] = [];
  for (let i = 0; i + 1 < c.length; i++) {
    const A = freieIntervalle(raum, hindernisse, c[i]! + EPS);
    const B = freieIntervalle(raum, hindernisse, c[i + 1]! - EPS);
    if (A.length === B.length) A.forEach((a, k) => all.push([Math.min(a[0], B[k]![0]), Math.max(a[1], B[k]![1])]));
    else all.push(...A, ...B);
  }
  return vereinige(all).filter((s) => s[1] - s[0] > 1);
}

/** Fläche des Raums abzüglich Hindernisse in mm² (Trapezregel zwischen den Ecken). Original: areaOf */
export function nettoFlaeche_mm2(raum: readonly P2[], hindernisse: readonly (readonly P2[])[]): number {
  if (raum.length < 3) return 0;
  const ys = raum.map((p) => p.y);
  const c = kritischeHoehen(raum, hindernisse, Math.min(...ys), Math.max(...ys));
  let s = 0;
  const len = (v: number): number => freieIntervalle(raum, hindernisse, v).reduce((t, i) => t + i[1] - i[0], 0);
  for (let i = 0; i + 1 < c.length; i++) s += ((len(c[i]! + EPS) + len(c[i + 1]! - EPS)) / 2) * (c[i + 1]! - c[i]!);
  return s;
}

/** Umfang eines Vielecks. */
export function umfang(q: readonly P2[]): number {
  return q.reduce((s, c, i) => s + Math.hypot(q[(i + 1) % q.length]!.x - c.x, q[(i + 1) % q.length]!.y - c.y), 0);
}

/**
 * Ergänzung zum Original: Ist die freie Fläche im Band [v0, v1] genau "Abschnitte × Bandhöhe"?
 * Das gilt, wenn keine schräge Kante das Band kreuzt und der Querschnitt auf jeder Höhe im Band
 * derselbe ist (kein Hindernis und keine Stufe auf nur einem Teil der Bandhöhe). Nur dann stimmen
 * die umschriebenen Abschnitte des Originals mit der wirklichen Fläche überein; sonst rechnet
 * der Kern mit der echten Fläche (streifen.ts). Toleranz: EPS.
 */
export function istRechteckband(raum: readonly P2[], hindernisse: readonly (readonly P2[])[], v0: number, v1: number): boolean {
  for (const poly of [raum, ...hindernisse])
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      if (Math.max(a.y, b.y) <= v0 + EPS || Math.min(a.y, b.y) >= v1 - EPS) continue;
      if (Math.abs(a.x - b.x) > EPS && Math.abs(a.y - b.y) > EPS) return false;
    }
  const c = kritischeHoehen(raum, hindernisse, v0, v1);
  let ref: Intervall[] | null = null;
  for (let i = 0; i + 1 < c.length; i++)
    for (const v of [c[i]! + EPS, c[i + 1]! - EPS]) {
      const A = freieIntervalle(raum, hindernisse, v);
      if (!ref) {
        ref = A;
        continue;
      }
      if (A.length !== ref.length) return false;
      for (let k = 0; k < A.length; k++) if (Math.abs(A[k]![0] - ref[k]![0]) > 2 * EPS || Math.abs(A[k]![1] - ref[k]![1]) > 2 * EPS) return false;
    }
  return true;
}
