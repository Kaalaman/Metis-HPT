/**
 * Leisten zwischen den Plattenreihen (z. B. Verlegeleisten, auf die später Dielen geschraubt
 * werden). Jede Leistenreihe ist ein eigenes Band zwischen zwei Plattenreihen; die Leisten
 * werden wie Platten in Reihe gelegt (reihen.ts), aber mit Stoßfuge, eigenem Mindestversatz,
 * eigener Mindestlänge und zusätzlichem Abstand der Enden zur Wand.
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (Teile von compute: sd, costS).
 */
import { EPS, type Intervall } from "./baender.ts";
import type { ReihenStueck } from "./reihen.ts";

/**
 * Zusätzlicher Abstand der Leistenenden gegenüber den Platten: Die Bänder sind schon um den
 * Randabstand der Platten verkleinert; ist der Wandabstand der Leisten größer, wird die
 * Differenz an beiden Enden jedes Abschnitts abgezogen. Original: sd
 */
export function leistenZusatzabstand(leistenWandabstand_mm: number, randabstand_mm: number): number {
  return Math.max(0, (leistenWandabstand_mm || 0) - randabstand_mm);
}

/** Abschnitte eines Leistenbandes um den Zusatzabstand kürzen; Abschnitte bis 1 mm entfallen. */
export function leistenAbschnitte(segs: readonly Intervall[], zusatz: number): Intervall[] {
  return segs.map(([x, y]): Intervall => [x + zusatz, y - zusatz]).filter((q) => q[1] - q[0] > 1);
}

/**
 * Zielgröße der Leisten-Optimierung: Anzahl Leisten = ganze + Zuschnitte dicht gepackt
 * (längste zuerst in den ersten Rest, der reicht). Original: costS
 */
export function leistenBedarf(reihen: readonly (readonly ReihenStueck[])[], lieferlaenge: number, kerf: number): number {
  let n = 0;
  const cut: number[] = [];
  for (const ps of reihen)
    for (const q of ps) {
      if (!q.cs && !q.ce) n++;
      else cut.push(q.len);
    }
  cut.sort((x, y) => y - x);
  const bins: number[] = [];
  for (const c of cut) {
    const i = bins.findIndex((r) => r >= c - EPS);
    if (i >= 0) bins[i]! -= c + kerf;
    else bins.push(lieferlaenge - c - kerf);
  }
  return n + bins.length;
}
