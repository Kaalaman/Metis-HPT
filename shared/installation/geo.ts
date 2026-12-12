/**
 * Geometrie-Helfer für die Installation. Eigenständig (kein Import aus shared/sketch),
 * nutzbar in Browser und Node.
 *
 * Koordinaten: Zentimeter, y nach unten wie am Bildschirm.
 * Ein Vieleck ist eine Punktliste ohne wiederholten Schlusspunkt.
 */

export interface Punkt {
  x: number;
  y: number;
}

/** Toleranz für Längen in cm. */
export const EPS = 1e-6;

/** Rundet Rechenrauschen weg (Vorgabe 6 Nachkommastellen). */
export function runde(v: number, stellen = 6): number {
  const f = 10 ** stellen;
  const r = Math.round(v * f) / f;
  return r === 0 ? 0 : r;
}

export function abstand(a: Punkt, b: Punkt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Länge eines offenen Linienzugs in cm. */
export function linienzugLaenge(p: readonly Punkt[]): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += abstand(p[i - 1]!, p[i]!);
  return s;
}

/** Flächeninhalt eines Vielecks in cm² (Gaußsche Trapezformel, ohne Vorzeichen). */
export function flaeche(p: readonly Punkt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Umfang eines Vielecks in cm. */
export function umfang(p: readonly Punkt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) s += abstand(p[i]!, p[(i + 1) % p.length]!);
  return s;
}

/** Flächenschwerpunkt; bei entarteter Fläche der Mittelwert der Ecken. */
export function schwerpunkt(p: readonly Punkt[]): Punkt {
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const k = a.x * b.y - b.x * a.y;
    a2 += k;
    cx += (a.x + b.x) * k;
    cy += (a.y + b.y) * k;
  }
  if (Math.abs(a2) < EPS) {
    const n = Math.max(1, p.length);
    return { x: p.reduce((s, q) => s + q.x, 0) / n, y: p.reduce((s, q) => s + q.y, 0) / n };
  }
  return { x: cx / (3 * a2), y: cy / (3 * a2) };
}

/** Dreht einen Punkt um den Nullpunkt (Bildschirmkoordinaten, positiver Winkel dreht x nach y). */
export function drehe(p: Punkt, grad: number): Punkt {
  const w = (grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Kürzester Abstand eines Punkts zu einer Strecke. */
export function abstandPunktStrecke(p: Punkt, a: Punkt, b: Punkt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 < EPS * EPS) return abstand(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Kürzester Abstand eines Punkts zum Rand eines Vielecks. */
export function abstandZumRand(p: Punkt, vieleck: readonly Punkt[]): number {
  let m = Infinity;
  for (let i = 0; i < vieleck.length; i++) {
    m = Math.min(m, abstandPunktStrecke(p, vieleck[i]!, vieleck[(i + 1) % vieleck.length]!));
  }
  return m;
}

/** Punkt im Vieleck; Punkte auf dem Rand zählen als innen. */
export function punktInVieleck(p: Punkt, vieleck: readonly Punkt[], tol = EPS): boolean {
  if (vieleck.length < 3) return false;
  if (abstandZumRand(p, vieleck) <= tol) return true;
  let innen = false;
  for (let i = 0, j = vieleck.length - 1; i < vieleck.length; j = i++) {
    const a = vieleck[i]!;
    const b = vieleck[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) innen = !innen;
  }
  return innen;
}

/**
 * Länge des Teils eines Linienzugs, der in mindestens einem der Vielecke liegt (cm).
 * Stücke genau auf einem Rand zählen mit.
 */
export function laengeInVielecken(linie: readonly Punkt[], vielecke: readonly (readonly Punkt[])[]): number {
  let summe = 0;
  for (let i = 1; i < linie.length; i++) {
    const p = linie[i - 1]!;
    const q = linie[i]!;
    const l = abstand(p, q);
    if (l < EPS) continue;
    const ts: number[] = [0, 1];
    for (const v of vielecke) {
      for (let k = 0; k < v.length; k++) {
        const a = v[k]!;
        const b = v[(k + 1) % v.length]!;
        const nenner = (q.x - p.x) * (b.y - a.y) - (q.y - p.y) * (b.x - a.x);
        if (Math.abs(nenner) < 1e-12) continue;
        const t = ((a.x - p.x) * (b.y - a.y) - (a.y - p.y) * (b.x - a.x)) / nenner;
        const u = ((a.x - p.x) * (q.y - p.y) - (a.y - p.y) * (q.x - p.x)) / nenner;
        if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
      }
    }
    ts.sort((a, b) => a - b);
    for (let k = 1; k < ts.length; k++) {
      const t0 = ts[k - 1]!;
      const t1 = ts[k]!;
      if (t1 - t0 < 1e-12) continue;
      const tm = (t0 + t1) / 2;
      const m = { x: p.x + (q.x - p.x) * tm, y: p.y + (q.y - p.y) * tm };
      if (vielecke.some((v) => punktInVieleck(m, v))) summe += (t1 - t0) * l;
    }
  }
  return summe;
}

/** Größte Länge des Versatzes an einem Knick, als Vielfaches des Abstands (begrenzt spitze Winkel). */
export const VERSATZ_GEHRUNG_MAX = 4;

/**
 * Linienzug parallel versetzt, mit Gehrung an den Knicken. Gleiche Punktzahl wie die
 * Eingabe, damit Höhen je Stützpunkt weiter passen.
 *
 * - Positiver Abstand: Seite der Normalen (−dy, dx), am Bildschirm (y nach unten) rechts
 *   der Zeichenrichtung; negativer Abstand: links.
 * - Stücke ohne Länge im Plan (senkrechte Stücke: zwei Punkte an derselben Stelle) haben
 *   keine eigene Richtung; dort gilt die Normale des vorigen Stücks mit Länge (am Anfang
 *   die des ersten).
 * - Gehrung: Punkt auf der Winkelhalbierenden im Abstand d / cos(φ/2). Bei spitzen
 *   Winkeln auf VERSATZ_GEHRUNG_MAX · d begrenzt; bei voller Umkehr senkrecht zum
 *   vorigen Stück.
 * - Ohne Stück mit Länge: unveränderte Kopie.
 */
export function versetzeLinienzug(punkte: readonly Punkt[], abstand_cm: number): Punkt[] {
  const n = punkte.length;
  const kopie = punkte.map((p) => ({ x: p.x, y: p.y }));
  if (n < 2 || abstand_cm === 0) return kopie;
  // Normale je Stück (Index i = Stück i → i+1); null = ohne Länge.
  const roh: (Punkt | null)[] = [];
  for (let i = 1; i < n; i++) {
    const a = punkte[i - 1]!;
    const b = punkte[i]!;
    const l = abstand(a, b);
    roh.push(l > EPS ? { x: -(b.y - a.y) / l, y: (b.x - a.x) / l } : null);
  }
  const erste = roh.find((r) => r != null);
  if (!erste) return kopie;
  const normale: Punkt[] = [];
  let vorige = erste;
  for (const r of roh) {
    if (r) vorige = r;
    normale.push(vorige);
  }
  return punkte.map((p, i) => {
    const n1 = normale[Math.max(0, i - 1)]!;
    const n2 = normale[Math.min(normale.length - 1, i)]!;
    const sx = n1.x + n2.x;
    const sy = n1.y + n2.y;
    const s = Math.hypot(sx, sy);
    if (s < 1e-9) return { x: p.x + n1.x * abstand_cm, y: p.y + n1.y * abstand_cm };
    // Länge des Versatzes: d / cos(φ/2) mit cos(φ/2) = |n1 + n2| / 2.
    const faktor = Math.min(2 / s, VERSATZ_GEHRUNG_MAX);
    return { x: p.x + (sx / s) * abstand_cm * faktor, y: p.y + (sy / s) * abstand_cm * faktor };
  });
}
