/**
 * Verschnitt-Optimierung: Stoßlage aller Reihen gemeinsam so wählen, dass möglichst wenig
 * Stückgut gebraucht wird (simuliertes Abkühlen mit festem Zufallsstartwert).
 * Start ist die regelkonforme Reihe-für-Reihe-Lösung; übernommen wird nur, was weniger
 * Material braucht und keine Regel mehr verletzt. Gleiche Eingabe → gleiches Ergebnis.
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (optimize, memo).
 *
 * Ergebnisse werden je Schlüssel gemerkt (höchstens 81 Einträge); mit `schnell` wird nicht neu
 * gerechnet, sondern nur ein gemerktes Ergebnis benutzt (z. B. während des Ziehens in der Oberfläche).
 */
import { baueReihen, hauptAbschnitt, reiheMitPhase, versatzVerstoesse, type Reihe, type ReihenLage, type ReihenStueck } from "./reihen.ts";

const merk = new Map<string, number[]>();

/** Gemerkte Optimierungsergebnisse verwerfen (für Tests und Laufzeitmessungen). */
export function leereOptimierungsMerker(): void {
  merk.clear();
}

/**
 * @param rows  Reihen (Abschnitte und ggf. echte Fläche)
 * @param init  Ausgangslösung (aus `legeReihen`)
 * @param cost  Zielgröße: Stückgutbedarf für die Stücke aller Reihen
 * @param key   Schlüssel der Eingabe für den Merker
 */
export function optimiere(
  rows: readonly Reihe[],
  init: ReihenLage[],
  L: number,
  g: number,
  minPiece: number,
  minOff: number,
  kerf: number,
  cost: (reihen: ReihenStueck[][]) => number,
  key: string,
  schnell: boolean,
): ReihenLage[] {
  const n = rows.length;
  const P = L + g;
  if (n < 2) return init;
  const build = (ph: readonly number[]): ReihenLage[] => baueReihen(rows, ph, L, P, minPiece, minOff);
  const gemerkt = merk.get(key);
  if (gemerkt) return build(gemerkt);
  if (schnell) return init;
  const mains = rows.map((reihe) => hauptAbschnitt(reihe.segs));
  // Versatzverstöße je Reihe (zur Vorreihe) und Regelteil der Bewertung werden mitgeführt:
  // Ändert sich Reihe i, ändern sich nur die Verstöße von Reihe i und i + 1. Alle Teile sind
  // ganze Zahlen, die Summe ist deshalb genau die vollständig neu gerechnete.
  const off: number[] = new Array<number>(n).fill(0);
  let regel = 0;
  const score = (st: readonly ReihenLage[]): number => regel + cost(st.map((r) => r.pieces));
  // Reihen je Phase merken: dieselbe Phase einer Reihe ergibt immer dieselben Stücke.
  const gelegt: Map<number, ReihenLage>[] = rows.map(() => new Map());
  const lege = (i: number, ph: number): ReihenLage => {
    let r = gelegt[i]!.get(ph);
    if (!r) {
      r = reiheMitPhase(rows[i]!, ph, L, P, minPiece);
      gelegt[i]!.set(ph, r);
    }
    return r;
  };
  // Linearer Kongruenzgenerator mit festem Startwert.
  let seed = 987654321;
  const rnd = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const cur = build(init.map((r) => r.phase));
  for (let i = 0; i < n; i++) {
    off[i] = versatzVerstoesse(cur[i]!, cur[i - 1], minOff);
    regel += off[i]! * 1000 + cur[i]!.short * 100;
  }
  const s0 = score(cur);
  const IT = Math.min(12000, 1500 * n);
  let cs = s0;
  let bs = s0;
  let best = cur.map((r) => r.phase);
  for (let it = 0; it < IT; it++) {
    const i = Math.floor(rnd() * n);
    const old = cur[i]!;
    const m = mains[i]!;
    const u = rnd();
    let ph: number;
    if (u < 0.45) {
      // Reihe i so legen, dass ihr Anfangs- bzw. Endstück genau zum Reststück einer anderen Reihe passt.
      const pj = cur[(i + 1 + Math.floor(rnd() * (n - 1))) % n]!.pieces;
      const e = pj.filter((q) => q.ce && !q.cs).pop();
      const st = pj.find((q) => q.cs && !q.ce);
      if (rnd() < 0.5 && e) ph = m[0] - e.len - kerf;
      else if (st) {
        const f = (((m[1] - m[0] - (L - st.len - kerf)) % P) + P) % P;
        ph = m[0] + f - L;
      } else continue;
    } else if (u < 0.75) ph = m[0] - Math.floor(rnd() * P);
    else ph = old.phase + Math.round((rnd() - 0.5) * 120);
    const r = lege(i, ph);
    cur[i] = r;
    const regelAlt = regel;
    const offI = off[i]!;
    const offN = i + 1 < n ? off[i + 1]! : 0;
    off[i] = versatzVerstoesse(r, cur[i - 1], minOff);
    regel += (off[i]! - offI) * 1000 + (r.short - old.short) * 100;
    if (i + 1 < n) {
      off[i + 1] = versatzVerstoesse(cur[i + 1]!, r, minOff);
      regel += (off[i + 1]! - offN) * 1000;
    }
    const c2 = score(cur);
    const T = 0.8 * (1 - it / IT);
    if (c2 <= cs || rnd() < Math.exp((cs - c2) / Math.max(T, 0.02))) {
      cs = c2;
      if (c2 < bs) {
        bs = c2;
        best = cur.map((q) => q.phase);
      }
    } else {
      cur[i] = old;
      regel = regelAlt;
      off[i] = offI;
      if (i + 1 < n) off[i + 1] = offN;
    }
  }
  const ph = bs < s0 ? best : init.map((r) => r.phase);
  if (merk.size > 80) merk.delete(merk.keys().next().value!);
  merk.set(key, ph);
  return build(ph);
}
