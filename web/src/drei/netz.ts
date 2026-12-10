/**
 * Dreiecksnetz einer Szene: Grundlage für die WebGL-Darstellung, die Auswahl per Sehstrahl
 * und den Verdeckungstest für Marken und Beschriftungen. Ohne DOM.
 */
import { box3Aus } from "./kamera.ts";
import type { Box3 } from "./kamera.ts";
import { normaleVon, trianguliere } from "./dreiecke.ts";
import type { Bild3, Flaeche3, Linie3, Marke3, Szene, V3 } from "./typen.ts";

export interface NetzFlaeche {
  /** Laufende Nummer im Netz. */
  nr: number;
  id: string | undefined;
  stumm: boolean;
  f: Flaeche3;
  /** Deckkraft aus der Szene, auf 0…1 begrenzt. */
  deckkraft: number;
  /**
   * true = verdeckt, was dahinter liegt (Deckkraft 1). Die Darstellung setzt das auf false,
   * wenn die aufgelöste Füllfarbe selbst durchscheint.
   */
  deckend: boolean;
  /** Normale (Länge 1). */
  nx: number;
  ny: number;
  nz: number;
  /** Erstes Dreieck in `Netz.orte` und Anzahl. */
  ab: number;
  anzahl: number;
  /** Umschließender Quader: min x, y, z, max x, y, z. */
  rahmen: Float64Array;
  /** Mittelpunkt des Quaders (für die Reihenfolge durchscheinender Flächen). */
  mitte: V3;
  /** Umrisskanten (Außenkontur und Löcher): x, y, z je Endpunkt, sechs Zahlen je Strecke. */
  kanten: Float64Array;
}

/** Ein gerades Stück eines Linienzugs (oder das Lot einer Marke). */
export interface NetzStrecke {
  id: string | undefined;
  stumm: boolean;
  l: Linie3;
  lot: boolean;
  a: V3;
  b: V3;
  /** Weg vom Anfang des Linienzugs bis `a` in cm (für die Strichelung). */
  weg: number;
}

export interface NetzMarke {
  id: string | undefined;
  stumm: boolean;
  m: Marke3;
}

/** Bild auf einer Fläche, in Dreiecke zerlegt, mit Bildkoordinaten je Ecke. */
export interface NetzBild {
  b: Bild3;
  /** Weltpunkte x, y, z fortlaufend, neun Zahlen je Dreieck. */
  orte: Float64Array;
  /** Bildkoordinaten s, t je Ecke (0…1 im Bild), sechs Zahlen je Dreieck. */
  uv: Float64Array;
  deckkraft: number;
}

export interface Netz {
  flaechen: NetzFlaeche[];
  /** Bilder auf Flächen (nur Darstellung: kein Treffer, keine Verdeckung). */
  bilder: NetzBild[];
  /** Dreiecke aller Flächen: Weltpunkte x, y, z fortlaufend, neun Zahlen je Dreieck. */
  orte: Float64Array;
  strecken: NetzStrecke[];
  marken: NetzMarke[];
  /** Umfang der ganzen Szene; null, wenn sie leer ist. */
  box: Box3 | null;
  leer: boolean;
}

const endlich = (p: V3): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);

function ringKanten(ziel: number[], ring: readonly V3[]): void {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    ziel.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
}

/** Szene in ein Netz umrechnen. Entartete Flächen (weniger als drei Punkte, ohne Inhalt) entfallen. */
export function baueNetz(szene: Szene): Netz {
  const flaechen: NetzFlaeche[] = [];
  const teile: Float64Array[] = [];
  const alle: V3[] = [];
  let dreiecke = 0;

  for (const f of szene.flaechen) {
    const punkte = f.punkte.filter(endlich);
    const n = punkte.length >= 3 ? normaleVon(punkte) : null;
    if (!n) continue;
    const loecher = (f.loecher ?? []).map((l) => l.filter(endlich)).filter((l) => l.length >= 3);
    const orte = trianguliere(punkte, loecher);
    if (orte.length === 0) continue;
    const box = box3Aus(punkte)!;
    const kanten: number[] = [];
    ringKanten(kanten, punkte);
    for (const l of loecher) ringKanten(kanten, l);
    const deckkraft = Math.min(1, Math.max(0, f.deckkraft ?? 1));
    flaechen.push({
      nr: flaechen.length,
      id: f.id,
      stumm: f.stumm === true,
      f,
      deckkraft,
      deckend: deckkraft >= 0.999,
      nx: n.x,
      ny: n.y,
      nz: n.z,
      ab: dreiecke,
      anzahl: orte.length / 9,
      rahmen: new Float64Array([box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]),
      mitte: { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 },
      kanten: new Float64Array(kanten),
    });
    teile.push(orte);
    dreiecke += orte.length / 9;
    for (const p of punkte) alle.push(p);
  }
  const orte = new Float64Array(dreiecke * 9);
  let ab = 0;
  for (const t of teile) {
    orte.set(t, ab);
    ab += t.length;
  }

  const strecken: NetzStrecke[] = [];
  for (const l of szene.linien) {
    const punkte = l.punkte.filter(endlich);
    if (punkte.length < 2) continue;
    let weg = 0;
    for (let i = 0; i + 1 < punkte.length; i++) {
      const a = punkte[i]!;
      const b = punkte[i + 1]!;
      const laenge = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      if (laenge > 1e-9) strecken.push({ id: l.id, stumm: l.stumm === true, l, lot: false, a, b, weg });
      weg += laenge;
    }
    for (const p of punkte) alle.push(p);
  }

  const marken: NetzMarke[] = [];
  for (const m of szene.marken) {
    if (!endlich(m.ort)) continue;
    if (m.lot && Math.abs(m.ort.z) > 1e-6) {
      const fuss = { x: m.ort.x, y: m.ort.y, z: 0 };
      const lot: Linie3 = { punkte: [fuss, m.ort], farbe: m.farbe, breite_px: 1, deckkraft: 0.6 };
      if (m.id !== undefined) lot.id = m.id;
      strecken.push({ id: m.id, stumm: true, l: lot, lot: true, a: fuss, b: m.ort, weg: 0 });
      alle.push(fuss);
    }
    marken.push({ id: m.id, stumm: m.stumm === true, m });
    alle.push(m.ort);
  }

  const bilder: NetzBild[] = [];
  for (const b of szene.bilder ?? []) {
    const nb = bildNetz(b);
    if (nb) bilder.push(nb);
  }

  return { flaechen, bilder, orte, strecken, marken, box: box3Aus(alle), leer: flaechen.length + strecken.length + marken.length === 0 };
}

/**
 * Bild in Dreiecke zerlegen und je Ecke die Bildkoordinaten bestimmen: Punkt − Ursprung in den
 * (nicht unbedingt rechtwinkligen) Achsen ausdrücken (2×2-System über die Gram-Matrix).
 * null bei entarteten Achsen oder Umriss.
 */
export function bildNetz(b: Bild3): NetzBild | null {
  const punkte = b.punkte.filter(endlich);
  if (punkte.length < 3 || ![b.ursprung, b.achseU, b.achseV].every(endlich)) return null;
  const U = b.achseU;
  const V = b.achseV;
  const uu = U.x * U.x + U.y * U.y + U.z * U.z;
  const vv = V.x * V.x + V.y * V.y + V.z * V.z;
  const uv = U.x * V.x + U.y * V.y + U.z * V.z;
  const det = uu * vv - uv * uv;
  if (!(det > 1e-9 * uu * vv)) return null;
  const loecher = (b.loecher ?? []).map((l) => l.filter(endlich)).filter((l) => l.length >= 3);
  const orte = trianguliere(punkte, loecher);
  if (orte.length === 0) return null;
  const st = new Float64Array((orte.length / 3) * 2);
  for (let i = 0, k = 0; i < orte.length; i += 3, k += 2) {
    const dx = orte[i]! - b.ursprung.x;
    const dy = orte[i + 1]! - b.ursprung.y;
    const dz = orte[i + 2]! - b.ursprung.z;
    const pu = dx * U.x + dy * U.y + dz * U.z;
    const pv = dx * V.x + dy * V.y + dz * V.z;
    st[k] = (pu * vv - pv * uv) / det;
    st[k + 1] = (pv * uu - pu * uv) / det;
  }
  return { b, orte, uv: st, deckkraft: Math.min(1, Math.max(0, b.deckkraft ?? 1)) };
}

// ---------------------------------------------------------------- Sehstrahl

/**
 * Schnitt des Strahls o + t·d mit dem Dreieck in `orte` ab Stelle `i` (neun Zahlen), beidseitig
 * (Möller–Trumbore). Liefert t > 0 oder −1.
 */
export function strahlDreieck(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, orte: ArrayLike<number>, i: number): number {
  const ax = orte[i]!;
  const ay = orte[i + 1]!;
  const az = orte[i + 2]!;
  const e1x = orte[i + 3]! - ax;
  const e1y = orte[i + 4]! - ay;
  const e1z = orte[i + 5]! - az;
  const e2x = orte[i + 6]! - ax;
  const e2y = orte[i + 7]! - ay;
  const e2z = orte[i + 8]! - az;
  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - ax;
  const ty = oy - ay;
  const tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return -1;
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return -1;
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-9 ? t : -1;
}

/** Trifft der Strahl den Quader vor `tMax`? (Scheibenverfahren, mit etwas Spiel.) */
function trifftRahmen(r: Float64Array, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax: number): boolean {
  let t0 = 0;
  let t1 = tMax;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? ox : a === 1 ? oy : oz;
    const d = a === 0 ? dx : a === 1 ? dy : dz;
    const lo = r[a]! - 1e-6;
    const hi = r[a + 3]! + 1e-6;
    if (Math.abs(d) < 1e-15) {
      if (o < lo || o > hi) return false;
      continue;
    }
    let ta = (lo - o) / d;
    let tb = (hi - o) / d;
    if (ta > tb) {
      const s = ta;
      ta = tb;
      tb = s;
    }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

export interface StrahlTreffer {
  /** Strahlparameter: Trefferpunkt = ursprung + t · richtung. */
  t: number;
  flaeche: NetzFlaeche;
}

/**
 * Vorderster Schnitt des Strahls mit den Flächen des Netzes, für die `zaehlt` gilt
 * (ohne Angabe alle). `tMax` begrenzt die Suche. null = nichts getroffen.
 */
export function strahlTreffer(netz: Netz, ursprung: V3, richtung: V3, zaehlt?: (f: NetzFlaeche) => boolean, tMax = Infinity): StrahlTreffer | null {
  const { x: ox, y: oy, z: oz } = ursprung;
  const { x: dx, y: dy, z: dz } = richtung;
  let best = tMax;
  let wer: NetzFlaeche | null = null;
  for (const f of netz.flaechen) {
    if (zaehlt && !zaehlt(f)) continue;
    if (!trifftRahmen(f.rahmen, ox, oy, oz, dx, dy, dz, best)) continue;
    const ende = (f.ab + f.anzahl) * 9;
    for (let i = f.ab * 9; i < ende; i += 9) {
      const t = strahlDreieck(ox, oy, oz, dx, dy, dz, netz.orte, i);
      if (t > 0 && t < best) {
        best = t;
        wer = f;
      }
    }
  }
  return wer ? { t: best, flaeche: wer } : null;
}

const istDeckend = (f: NetzFlaeche): boolean => f.deckend;

/**
 * Liegt zwischen Auge und Punkt eine deckende Fläche? `spiel_cm`: Flächen, die höchstens so
 * weit vor dem Punkt liegen, verdecken ihn nicht (Marke auf einer Wand, Name auf dem Boden).
 */
export function verdeckt(netz: Netz, auge: V3, punkt: V3, spiel_cm = 2): boolean {
  const dx = punkt.x - auge.x;
  const dy = punkt.y - auge.y;
  const dz = punkt.z - auge.z;
  const weit = Math.hypot(dx, dy, dz);
  if (!(weit > spiel_cm)) return false;
  // Der Strahl läuft mit t = 1 bis zum Punkt.
  return strahlTreffer(netz, auge, { x: dx, y: dy, z: dz }, istDeckend, 1 - spiel_cm / weit) != null;
}
