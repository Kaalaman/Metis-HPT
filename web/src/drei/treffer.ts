/**
 * Treffertest im Bild: Welches Teil liegt unter dem Zeiger? Ohne DOM.
 */
import type { BildTeil } from "./bild.ts";

/** Punkt in einem Ring (x, y fortlaufend)? Zählt Kantenwechsel – für evenodd geeignet. */
export function imRing(x: number, y: number, ring: ArrayLike<number>): boolean {
  let drin = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i]!;
    const yi = ring[i + 1]!;
    const xj = ring[j]!;
    const yj = ring[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) drin = !drin;
  }
  return drin;
}

/** Punkt in der Fläche (Außenkontur ohne Löcher, Regel evenodd)? */
export function inFlaeche(x: number, y: number, aussen: ArrayLike<number>, loecher?: readonly ArrayLike<number>[] | null): boolean {
  let drin = imRing(x, y, aussen);
  if (loecher) for (const l of loecher) if (imRing(x, y, l)) drin = !drin;
  return drin;
}

/** Abstand eines Punkts von der Strecke a–b. */
export function abstandZurStrecke(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

function trifft(t: BildTeil, x: number, y: number, toleranz: number): boolean {
  const teil = t.teil;
  if (teil.art === "flaeche") {
    if (x < t.minX || x > t.maxX || y < t.minY || y > t.maxY) return false;
    return inFlaeche(x, y, t.pfad, t.loecher);
  }
  if (teil.art === "linie") {
    const r = (teil.l?.breite_px ?? 1.5) / 2 + toleranz;
    if (x < t.minX - r || x > t.maxX + r || y < t.minY - r || y > t.maxY + r) return false;
    return abstandZurStrecke(x, y, t.pfad[0]!, t.pfad[1]!, t.pfad[2]!, t.pfad[3]!) <= r;
  }
  const r = (teil.m?.radius_px ?? 5) + toleranz;
  return Math.hypot(x - t.pfad[0]!, y - t.pfad[1]!) <= r;
}

/**
 * Vorderstes getroffenes Teil. `bild` in Zeichenreihenfolge (hinten zuerst).
 * Stumme Teile sind für den Zeiger durchlässig. Ein getroffenes Teil ohne id verdeckt, was
 * dahinter liegt: Das Ergebnis ist dann das Teil mit `id` = undefined.
 * null = nichts getroffen.
 */
export function vorderstes(bild: readonly BildTeil[], x: number, y: number, toleranz = 4): BildTeil | null {
  for (let i = bild.length - 1; i >= 0; i--) {
    const t = bild[i]!;
    if (t.teil.stumm) continue;
    if (trifft(t, x, y, toleranz)) return t;
  }
  return null;
}

/** id des vordersten getroffenen, nicht stummen Teils; null bei Klick ins Leere oder auf ein Teil ohne id. */
export function trefferId(bild: readonly BildTeil[], x: number, y: number, toleranz = 4): string | null {
  return vorderstes(bild, x, y, toleranz)?.teil.id ?? null;
}
