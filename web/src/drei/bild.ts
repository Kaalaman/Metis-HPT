/**
 * Von der Szene zum Bild: einmal je Szene vorbereiten (Ebenen, Strecken, Umfang),
 * dann je Bild abbilden, kappen und ordnen. Ohne DOM – das Zeichnen selbst macht Ansicht3D.
 */
import { box3Aus } from "./kamera.ts";
import type { Box3 } from "./kamera.ts";
import { helligkeit, kappeNah } from "./projektion.ts";
import type { Sicht } from "./projektion.ts";
import { ordne } from "./sortierung.ts";
import type { Flaeche3, Linie3, Marke3, Szene, V3 } from "./typen.ts";

/** Ein Zeichenelement der vorbereiteten Szene. */
export interface Teil {
  art: "flaeche" | "linie" | "marke";
  /** Laufende Nummer in der Szene (Flächen, dann Linien, dann Marken). */
  nr: number;
  id: string | undefined;
  stumm: boolean;
  /** Weltpunkte x, y, z fortlaufend: Außenkontur, zwei Endpunkte oder der Ort. */
  welt: Float64Array;
  loecher: Float64Array[] | null;
  flaeche: boolean;
  /** Ebene n·p = d (nur Flächen; Normale mit Länge 1). */
  nx: number;
  ny: number;
  nz: number;
  d: number;
  ebene: number;
  /** Umschließender Quader der Fläche in der Welt (min x, y, z, max x, y, z). */
  rahmen: Float64Array | null;
  f: Flaeche3 | null;
  l: Linie3 | null;
  m: Marke3 | null;
  /** Linien: Weg vom Anfang des Linienzugs bis zu diesem Stück in cm (für die Strichelung). */
  weg: number;
  /** Linien: Lot einer Marke (dünn, blass). */
  lot: boolean;
}

export interface Vorbereitet {
  teile: Teil[];
  /** Umfang der ganzen Szene; null, wenn sie leer ist. */
  box: Box3 | null;
  leer: boolean;
}

/** Ein Teil im Bild. */
export interface BildTeil {
  teil: Teil;
  /** Bildpunkte x, y fortlaufend (Fläche: Außenkontur; Linie: zwei Punkte; Marke: Mittelpunkt). */
  pfad: number[];
  loecher: number[][] | null;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Entfernung vom Auge in cm (Linien und Marken minimal nach vorn gerückt). */
  tiefe: number;
  /** Flächen: Helligkeit 0…1. */
  licht: number;
  /** Pixel je cm an dieser Stelle. */
  mass: number;
}

/** Längere Linienstücke werden geteilt, damit sie sich besser zwischen Flächen einordnen. */
const STUECK_CM = 150;
const STUECKE_MAX = 48;

function endlich(p: V3): boolean {
  return Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
}

function flach(punkte: readonly V3[]): Float64Array {
  const a = new Float64Array(punkte.length * 3);
  for (let i = 0; i < punkte.length; i++) {
    const p = punkte[i]!;
    a[i * 3] = p.x;
    a[i * 3 + 1] = p.y;
    a[i * 3 + 2] = p.z;
  }
  return a;
}

function leeresTeil(art: Teil["art"], nr: number, id: string | undefined, stumm: boolean | undefined, welt: Float64Array): Teil {
  return { art, nr, id, stumm: stumm === true, welt, loecher: null, flaeche: false, nx: 0, ny: 0, nz: 0, d: 0, ebene: -1, rahmen: null, f: null, l: null, m: null, weg: 0, lot: false };
}

/** Szene für das Zeichnen vorbereiten. Entartete Flächen (weniger als drei Punkte, ohne Inhalt) entfallen. */
export function bereiteVor(szene: Szene): Vorbereitet {
  const teile: Teil[] = [];
  const ebenen = new Map<string, number>();
  const alle: V3[] = [];
  let nr = 0;

  for (const f of szene.flaechen) {
    const punkte = f.punkte.filter(endlich);
    if (punkte.length < 3) continue;
    // Normale nach Newell: stabil auch bei nicht-konvexen Vielecken
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let mx = 0;
    let my = 0;
    let mz = 0;
    for (let i = 0; i < punkte.length; i++) {
      const a = punkte[i]!;
      const b = punkte[(i + 1) % punkte.length]!;
      nx += (a.y - b.y) * (a.z + b.z);
      ny += (a.z - b.z) * (a.x + b.x);
      nz += (a.x - b.x) * (a.y + b.y);
      mx += a.x;
      my += a.y;
      mz += a.z;
    }
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 1e-9)) continue;
    nx /= len;
    ny /= len;
    nz /= len;
    // Einheitliche Richtung, damit Vorder- und Rückseite dieselbe Ebenennummer bekommen
    const kipp = Math.abs(nz) > 1e-6 ? nz < 0 : Math.abs(ny) > 1e-6 ? ny < 0 : nx < 0;
    if (kipp) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const d = (nx * mx + ny * my + nz * mz) / punkte.length;
    const schluessel = `${Math.round(nx * 5000)},${Math.round(ny * 5000)},${Math.round(nz * 5000)},${Math.round(d * 20)}`;
    let ebene = ebenen.get(schluessel);
    if (ebene === undefined) {
      ebene = ebenen.size;
      ebenen.set(schluessel, ebene);
    }
    const t = leeresTeil("flaeche", nr++, f.id, f.stumm, flach(punkte));
    t.flaeche = true;
    t.nx = nx;
    t.ny = ny;
    t.nz = nz;
    t.d = d;
    t.ebene = ebene;
    const box = box3Aus(punkte)!;
    t.rahmen = new Float64Array([box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]);
    t.f = f;
    const loecher = (f.loecher ?? []).map((l) => l.filter(endlich)).filter((l) => l.length >= 3);
    if (loecher.length) t.loecher = loecher.map(flach);
    teile.push(t);
    for (const p of punkte) alle.push(p);
  }

  const strecke = (l: Linie3, a: V3, b: V3, weg: number, lot: boolean, stumm: boolean | undefined) => {
    const laenge = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const stuecke = Math.min(STUECKE_MAX, Math.max(1, Math.ceil(laenge / STUECK_CM)));
    for (let s = 0; s < stuecke; s++) {
      const t0 = s / stuecke;
      const t1 = (s + 1) / stuecke;
      const welt = new Float64Array([
        a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.z + (b.z - a.z) * t0,
        a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1, a.z + (b.z - a.z) * t1,
      ]);
      const t = leeresTeil("linie", nr, l.id, stumm, welt);
      t.l = l;
      t.weg = weg + laenge * t0;
      t.lot = lot;
      teile.push(t);
    }
    return laenge;
  };

  for (const l of szene.linien) {
    const punkte = l.punkte.filter(endlich);
    let weg = 0;
    for (let i = 0; i + 1 < punkte.length; i++) weg += strecke(l, punkte[i]!, punkte[i + 1]!, weg, false, l.stumm);
    if (punkte.length >= 2) for (const p of punkte) alle.push(p);
    nr++;
  }

  for (const m of szene.marken) {
    if (!endlich(m.ort)) continue;
    if (m.lot && Math.abs(m.ort.z) > 1e-6) {
      const lot: Linie3 = { punkte: [], farbe: m.farbe, breite_px: 1, deckkraft: 0.6 };
      if (m.id !== undefined) lot.id = m.id;
      strecke(lot, { x: m.ort.x, y: m.ort.y, z: 0 }, m.ort, 0, true, true);
      alle.push({ x: m.ort.x, y: m.ort.y, z: 0 });
    }
    const t = leeresTeil("marke", nr++, m.id, m.stumm, flach([m.ort]));
    t.m = m;
    teile.push(t);
    alle.push(m.ort);
  }

  return { teile, box: box3Aus(alle), leer: teile.length === 0 };
}

/** Maschenweite des Bodenrasters in cm: 1 m, bei sehr großen Szenen gröber. */
export function rasterWeite(box: Box3): number {
  const weite = Math.max(box.max.x - box.min.x, box.max.y - box.min.y);
  return weite > 40_000 ? 1000 : weite > 8000 ? 500 : 100;
}

/**
 * Bodenraster unter der Szene (in Höhe 0 bzw. an der Unterkante, wenn die Szene tiefer reicht):
 * Bildstrecken x0, y0, x1, y1 fortlaufend, an der Nahebene gekappt.
 */
export function rasterLinien(box: Box3, s: Sicht): number[] {
  const w = rasterWeite(box);
  const z = Math.min(0, box.min.z);
  const x0 = (Math.floor(box.min.x / w) - 1) * w;
  const x1 = (Math.ceil(box.max.x / w) + 1) * w;
  const y0 = (Math.floor(box.min.y / w) - 1) * w;
  const y1 = (Math.ceil(box.max.y / w) + 1) * w;
  const aus: number[] = [];
  const welt = new Float64Array(6);
  const linie = (ax: number, ay: number, bx: number, by: number) => {
    welt[0] = ax;
    welt[1] = ay;
    welt[2] = z;
    welt[3] = bx;
    welt[4] = by;
    welt[5] = z;
    zuKamera(s, welt);
    let az = kam[2]!;
    let bz = kam[5]!;
    if (az < s.nah && bz < s.nah) return;
    let kx0 = kam[0]!;
    let ky0 = kam[1]!;
    let kx1 = kam[3]!;
    let ky1 = kam[4]!;
    if (az < s.nah || bz < s.nah) {
      const k = (s.nah - az) / (bz - az);
      const x = kx0 + (kx1 - kx0) * k;
      const y = ky0 + (ky1 - ky0) * k;
      if (az < s.nah) {
        kx0 = x;
        ky0 = y;
        az = s.nah;
      } else {
        kx1 = x;
        ky1 = y;
        bz = s.nah;
      }
    }
    aus.push(s.cx + (kx0 * s.f) / az, s.cy - (ky0 * s.f) / az, s.cx + (kx1 * s.f) / bz, s.cy - (ky1 * s.f) / bz);
  };
  for (let x = x0; x <= x1 + 1e-6; x += w) linie(x, y0, x, y1);
  for (let y = y0; y <= y1 + 1e-6; y += w) linie(x0, y, x1, y);
  return aus;
}

// Arbeitsfeld für Kamerakoordinaten, wächst bei Bedarf
let kam = new Float64Array(96);

function zuKamera(s: Sicht, welt: Float64Array): number {
  if (kam.length < welt.length) kam = new Float64Array(welt.length * 2);
  const { auge, rechts, oben, vor } = s;
  let zMin = Infinity;
  for (let i = 0; i < welt.length; i += 3) {
    const dx = welt[i]! - auge.x;
    const dy = welt[i + 1]! - auge.y;
    const dz = welt[i + 2]! - auge.z;
    const z = dx * vor.x + dy * vor.y + dz * vor.z;
    kam[i] = dx * rechts.x + dy * rechts.y + dz * rechts.z;
    kam[i + 1] = dx * oben.x + dy * oben.y + dz * oben.z;
    kam[i + 2] = z;
    if (z < zMin) zMin = z;
  }
  return zMin;
}

/** Ring aus dem Arbeitsfeld (Länge n Zahlen) auf den Bildschirm; kappt bei Bedarf an der Nahebene. */
function ringInsBild(s: Sicht, n: number, zMin: number): number[] {
  let quelle: ArrayLike<number> = kam;
  let anzahl = n;
  if (zMin < s.nah) {
    quelle = kappeNah(kam.slice(0, n), s.nah);
    anzahl = quelle.length;
  }
  const pfad: number[] = new Array((anzahl / 3) * 2);
  for (let i = 0, j = 0; i < anzahl; i += 3, j += 2) {
    const k = s.f / quelle[i + 2]!;
    pfad[j] = s.cx + quelle[i]! * k;
    pfad[j + 1] = s.cy - quelle[i + 1]! * k;
  }
  return pfad;
}

/**
 * Ein Bild berechnen: alle Teile abbilden, an der Nahebene kappen, außerhalb Liegendes
 * weglassen und in Zeichenreihenfolge bringen (hinten zuerst). `pruefGrenze` begrenzt den
 * Aufwand der Ordnung (siehe sortierung.ts); ohne Angabe gilt die Vorgabe.
 */
export function berechneBild(v: Vorbereitet, s: Sicht, ordnen = true, pruefGrenze?: number): BildTeil[] {
  const bild: BildTeil[] = [];
  const { auge } = s;
  for (const t of v.teile) {
    const w = t.welt;
    const zMin = zuKamera(s, w);
    if (t.art === "flaeche") {
      // Schwerpunkt der ungekappten Kontur bestimmt die Entfernung
      let mx = 0;
      let my = 0;
      let mz = 0;
      for (let i = 0; i < w.length; i += 3) {
        mx += kam[i]!;
        my += kam[i + 1]!;
        mz += kam[i + 2]!;
      }
      const n = w.length / 3;
      const pfad = ringInsBild(s, w.length, zMin);
      if (pfad.length < 6) continue;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < pfad.length; i += 2) {
        const x = pfad[i]!;
        const y = pfad[i + 1]!;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      if (maxX < 0 || minX > s.b || maxY < 0 || minY > s.h) continue;
      let loecher: number[][] | null = null;
      if (t.loecher) {
        for (const l of t.loecher) {
          const zl = zuKamera(s, l);
          const p = ringInsBild(s, l.length, zl);
          if (p.length >= 6) (loecher ??= []).push(p);
        }
      }
      const tiefe = Math.hypot(mx / n, my / n, mz / n);
      const licht = helligkeit({ x: t.nx, y: t.ny, z: t.nz }, { x: w[0]!, y: w[1]!, z: w[2]! }, auge);
      bild.push({ teil: t, pfad, loecher, minX, maxX, minY, maxY, tiefe, licht, mass: s.f / Math.max(mz / n, s.nah) });
    } else if (t.art === "linie") {
      let ax = kam[0]!;
      let ay = kam[1]!;
      let az = kam[2]!;
      let bx = kam[3]!;
      let by = kam[4]!;
      let bz = kam[5]!;
      if (az < s.nah && bz < s.nah) continue;
      if (az < s.nah || bz < s.nah) {
        const k = (s.nah - az) / (bz - az);
        const x = ax + (bx - ax) * k;
        const y = ay + (by - ay) * k;
        if (az < s.nah) {
          ax = x;
          ay = y;
          az = s.nah;
        } else {
          bx = x;
          by = y;
          bz = s.nah;
        }
      }
      const x0 = s.cx + (ax * s.f) / az;
      const y0 = s.cy - (ay * s.f) / az;
      const x1 = s.cx + (bx * s.f) / bz;
      const y1 = s.cy - (by * s.f) / bz;
      const minX = Math.min(x0, x1) - 3;
      const maxX = Math.max(x0, x1) + 3;
      const minY = Math.min(y0, y1) - 3;
      const maxY = Math.max(y0, y1) + 3;
      if (maxX < 0 || minX > s.b || maxY < 0 || minY > s.h) continue;
      const tiefe = Math.hypot((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2) - 1;
      bild.push({ teil: t, pfad: [x0, y0, x1, y1], loecher: null, minX, maxX, minY, maxY, tiefe, licht: 1, mass: s.f / ((az + bz) / 2) });
    } else {
      if (zMin < s.nah) continue;
      const x = s.cx + (kam[0]! * s.f) / zMin;
      const y = s.cy - (kam[1]! * s.f) / zMin;
      const r = (t.m?.radius_px ?? 5) + 2;
      if (x + r < 0 || x - r > s.b || y + r < 0 || y - r > s.h) continue;
      const tiefe = Math.hypot(kam[0]!, kam[1]!, zMin) - 2;
      bild.push({ teil: t, pfad: [x, y], loecher: null, minX: x - r, maxX: x + r, minY: y - r, maxY: y + r, tiefe, licht: 1, mass: s.f / zMin });
    }
  }
  return ordnen ? ordne(bild, auge, { b: s.b, h: s.h }, pruefGrenze) : bild;
}
