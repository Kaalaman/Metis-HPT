/**
 * Stückgutbedarf: Welche Stücke kommen aus derselben Platte bzw. Leiste?
 * Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor" (groupPlates, packButt,
 * groupStrips, number). Die Reihenfolge der Zuordnung ist unverändert.
 */
import { EPS } from "./baender.ts";

/**
 * Art eines Plattenstücks in der Reihe:
 * "full" ganze Länge, "start" am Anfang geschnitten (liegt am Reihenende … siehe unten),
 * "end" am Ende geschnitten, "both" an beiden Enden geschnitten.
 * (cs = Schnitt am Stückanfang, ce = Schnitt am Stückende; "start" = nur cs, "end" = nur ce.)
 */
export type StueckArt = "full" | "start" | "end" | "both";

export interface GruppenStueck {
  len: number;
  /** Laufende Nummer in Verlegereihenfolge. */
  seq: number;
  /** Nummer des Stückguts, bei mehreren Teilen mit Buchstabe (7a, 7b …). Wird von `nummeriere` gesetzt. */
  nr?: string;
}

export interface Gruppe<T> {
  /** Stücke aus demselben Stückgut (Platte bzw. Leiste). */
  ps: T[];
  /** Verbleibende nutzbare Restlänge (nur bei Platten mit Nut und Feder und bei Leisten). */
  rem?: number;
}

/**
 * Plattenbedarf bei Nut und Feder: Ein Endstück (Schnitt rechts) und ein Anfangsstück
 * (Schnitt links) können aus einer Platte kommen – aus beliebigen Reihen. Größtes Anfangsstück
 * zuerst, dazu das größte noch passende Endstück. Beidseitig geschnittene Stücke kommen aus
 * dem ersten Rest, der lang genug ist.
 * `paar` (Ergänzung zum Original): Plattenlänge, die ein Endstück und ein Anfangsstück zusammen
 * brauchen. Ohne Angabe die Summe der Längen (Original); der Kern gibt für schräg geschnittene
 * Stücke die Länge beim Ineinanderlegen an (form.ts, `paarLaenge`).
 * Original: groupPlates
 */
export function gruppierePlatten<T extends GruppenStueck & { type: StueckArt }>(ps: readonly T[], L: number, kerf: number, reuse: boolean, paar?: (ende: T, anfang: T) => number): Gruppe<T>[] {
  const G: Gruppe<T>[] = [];
  if (!reuse) {
    ps.forEach((p) => G.push({ ps: [p], rem: 0 }));
    return G;
  }
  const ends = ps.filter((p) => p.type === "end").sort((x, y) => y.len - x.len);
  const used = new Set<T>();
  const pair = new Map<T, T>();
  for (const s of ps.filter((p) => p.type === "start").sort((x, y) => y.len - x.len)) {
    const b = ends.find((e) => !used.has(e) && (paar ? paar(e, s) : e.len + s.len) + kerf <= L + EPS);
    if (b) {
      used.add(b);
      pair.set(s, b);
    }
  }
  for (const p of ps) {
    if (p.type === "full") G.push({ ps: [p], rem: 0 });
    else if (p.type === "start") {
      const e = pair.get(p);
      G.push(e ? { ps: [e, p], rem: L - p.len - e.len - 2 * kerf } : { ps: [p], rem: L - p.len - kerf });
    } else if (p.type === "end" && !used.has(p)) G.push({ ps: [p], rem: L - p.len - kerf });
  }
  for (const b of ps.filter((p) => p.type === "both").sort((x, y) => y.len - x.len)) {
    const g = G.find((x) => x.rem! >= b.len - EPS);
    if (g) {
      g.ps.push(b);
      g.rem! -= b.len + kerf;
    } else G.push({ ps: [b], rem: L - b.len - kerf });
  }
  return G;
}

/** Freies Rechteck in einer angeschnittenen stumpfen Platte. */
export interface FreierRest<T> {
  len: number;
  wid: number;
  g: Gruppe<T>;
}

/**
 * Stumpfe Platten (ohne Nut und Feder): Jedes Reststück ist überall verwendbar. Stücke
 * (Länge × Reihenbreite) werden per Sägeschnitt-Aufteilung in Platten gelegt: bestpassender
 * freier Rest, danach bleibt ein Rest in der Länge (volle Breite) und einer daneben.
 * Reste unter 50 × 20 mm entfallen.
 * `reste` (Ergänzung zum Original, ohne Einfluss auf die Zuordnung): die am Ende übrigen freien Reste.
 * Original: packButt
 */
export function packeStumpf<T extends { len: number; h: number }>(ps: readonly T[], L: number, W: number, kerf: number, reuse: boolean, reste?: FreierRest<T>[]): Gruppe<T>[] {
  const G: Gruppe<T>[] = [];
  const free: FreierRest<T>[] = [];
  for (const q of ps.slice().sort((a, b) => b.h - a.h || b.len - a.len)) {
    if (!reuse || (q.len >= L - EPS && q.h >= W - EPS)) {
      G.push({ ps: [q] });
      continue;
    }
    let bi = -1;
    let bw = Infinity;
    for (let i = 0; i < free.length; i++) {
      const f = free[i]!;
      if (f.len >= q.len - EPS && f.wid >= q.h - EPS) {
        const w = (f.wid - q.h) * 1e4 + (f.len - q.len);
        if (w < bw) {
          bw = w;
          bi = i;
        }
      }
    }
    let f: FreierRest<T>;
    if (bi < 0) {
      f = { len: L, wid: W, g: { ps: [] } };
      G.push(f.g);
    } else f = free.splice(bi, 1)[0]!;
    f.g.ps.push(q);
    const a = { len: f.len - q.len - kerf, wid: f.wid, g: f.g };
    const b = { len: q.len, wid: f.wid - q.h - kerf, g: f.g };
    if (a.len >= 50 && a.wid >= 20) free.push(a);
    if (b.len >= 50 && b.wid >= 20) free.push(b);
  }
  if (reste) reste.push(...free);
  return G;
}

/**
 * Leistenbedarf: ganze Leisten einzeln; Zuschnitte (längste zuerst) in die erste angeschnittene
 * Leiste, deren Rest reicht, sonst eine neue. Leisten haben keine Profilenden, jeder Rest passt.
 * Original: groupStrips
 */
export function gruppiereLeisten<T extends GruppenStueck & { full: boolean }>(ps: readonly T[], L: number, kerf: number, reuse: boolean): Gruppe<T>[] {
  const G: Gruppe<T>[] = [];
  for (const p of ps) if (p.full || !reuse) G.push({ ps: [p], rem: 0 });
  if (reuse)
    for (const c of ps.filter((p) => !p.full).sort((x, y) => y.len - x.len)) {
      const g = G.find((x) => x.rem! >= c.len - EPS);
      if (g) {
        g.ps.push(c);
        g.rem! -= c.len + kerf;
      } else G.push({ ps: [c], rem: L - c.len - kerf });
    }
  return G;
}

const ersteNummer = (g: Gruppe<{ seq: number }>): number => Math.min(...g.ps.map((p) => p.seq));

/** Kleinste laufende Nummer einer Gruppe. Original: firstSeq */
export function ersteFolge(g: Gruppe<{ seq: number }>): number {
  return ersteNummer(g);
}

/**
 * Stückgut aufsteigend in Verlegereihenfolge nummerieren; mehrere genutzte Teile eines Stücks
 * bekommen Buchstaben: 7a, 7b … Original: number
 */
export function nummeriere<T extends { seq: number; nr?: string }>(G: Gruppe<T>[], vorsatz: string): Gruppe<T>[] {
  G.sort((a, b) => ersteNummer(a) - ersteNummer(b));
  G.forEach((g, i) => {
    g.ps.sort((a, b) => a.seq - b.seq);
    g.ps.forEach((p, k) => {
      p.nr = vorsatz + (i + 1) + (g.ps.length > 1 ? String.fromCharCode(97 + k) : "");
    });
  });
  return G;
}
