/**
 * Perspektivische Abbildung Welt → Bildschirm und zurück, Kappen an der Nahebene. Ohne DOM.
 *
 * Kamerakoordinaten: x nach rechts, y nach oben, z = Tiefe in Blickrichtung (cm).
 * Bildschirm in CSS-Pixeln ab der linken oberen Ecke der Fläche, y nach unten.
 */
import { achsen, augpunkt, brennweite } from "./kamera.ts";
import type { Groesse, Kamera3 } from "./kamera.ts";
import type { V3 } from "./typen.ts";

/** Für ein Bild vorberechnete Kamera. */
export interface Sicht {
  auge: V3;
  rechts: V3;
  oben: V3;
  vor: V3;
  /** Brennweite in Pixeln. */
  f: number;
  /** Bildmitte. */
  cx: number;
  cy: number;
  b: number;
  h: number;
  /** Nahebene: Was näher an der Kamera liegt, wird abgeschnitten. */
  nah: number;
}

export function sichtVon(k: Kamera3, g: Groesse): Sicht {
  return {
    auge: augpunkt(k),
    ...achsen(k),
    f: brennweite(g),
    cx: g.b / 2,
    cy: g.h / 2,
    b: g.b,
    h: g.h,
    nah: Math.max(1, k.abstand_cm * 0.01),
  };
}

/** Weltpunkt in Kamerakoordinaten. */
export function inKamera(s: Sicht, p: V3): V3 {
  const dx = p.x - s.auge.x;
  const dy = p.y - s.auge.y;
  const dz = p.z - s.auge.z;
  return {
    x: dx * s.rechts.x + dy * s.rechts.y + dz * s.rechts.z,
    y: dx * s.oben.x + dy * s.oben.y + dz * s.oben.z,
    z: dx * s.vor.x + dy * s.vor.y + dz * s.vor.z,
  };
}

/** Weltpunkt auf den Bildschirm; `tiefe` = Abstand in Blickrichtung. null, wenn er vor der Nahebene liegt. */
export function projiziere(s: Sicht, p: V3): { x: number; y: number; tiefe: number } | null {
  const k = inKamera(s, p);
  if (k.z < s.nah) return null;
  return { x: s.cx + (k.x * s.f) / k.z, y: s.cy - (k.y * s.f) / k.z, tiefe: k.z };
}

/** Rückprojektion: der Weltpunkt, der unter dem Bildpunkt in der gegebenen Tiefe liegt. */
export function rueckprojektion(s: Sicht, bild: { x: number; y: number }, tiefe: number): V3 {
  const u = ((bild.x - s.cx) / s.f) * tiefe;
  const v = (-(bild.y - s.cy) / s.f) * tiefe;
  return {
    x: s.auge.x + s.rechts.x * u + s.oben.x * v + s.vor.x * tiefe,
    y: s.auge.y + s.rechts.y * u + s.oben.y * v + s.vor.y * tiefe,
    z: s.auge.z + s.rechts.z * u + s.oben.z * v + s.vor.z * tiefe,
  };
}

/** Sehstrahl durch einen Bildpunkt (Richtung mit Länge 1 in Blickrichtung, nicht normiert). */
export function sehstrahl(s: Sicht, bild: { x: number; y: number }): { ursprung: V3; richtung: V3 } {
  const p = rueckprojektion(s, bild, 1);
  return { ursprung: s.auge, richtung: { x: p.x - s.auge.x, y: p.y - s.auge.y, z: p.z - s.auge.z } };
}

/** Schnitt des Sehstrahls mit der waagrechten Ebene in Höhe z; null, wenn er sie vor der Kamera nicht trifft. */
export function aufHoehe(s: Sicht, bild: { x: number; y: number }, z: number): V3 | null {
  const { ursprung, richtung } = sehstrahl(s, bild);
  if (Math.abs(richtung.z) < 1e-12) return null;
  const t = (z - ursprung.z) / richtung.z;
  if (t <= 0) return null;
  return { x: ursprung.x + richtung.x * t, y: ursprung.y + richtung.y * t, z };
}

/**
 * Vieleck in Kamerakoordinaten (x, y, z fortlaufend) an der Nahebene z ≥ nah kappen
 * (Sutherland–Hodgman). Liefert das Eingabefeld selbst, wenn nichts zu kappen ist,
 * und ein leeres Feld, wenn alles davor liegt.
 */
export function kappeNah(kam: ArrayLike<number>, nah: number): ArrayLike<number> {
  const n = kam.length / 3;
  let davor = 0;
  for (let i = 0; i < n; i++) if (kam[i * 3 + 2]! < nah) davor++;
  if (davor === 0) return kam;
  if (davor === n) return [];
  const aus: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * 3;
    const b = ((i + 1) % n) * 3;
    const za = kam[a + 2]!;
    const zb = kam[b + 2]!;
    const aDrin = za >= nah;
    const bDrin = zb >= nah;
    if (aDrin !== bDrin) {
      const t = (nah - za) / (zb - za);
      aus.push(kam[a]! + (kam[b]! - kam[a]!) * t, kam[a + 1]! + (kam[b + 1]! - kam[a + 1]!) * t, nah);
    }
    if (bDrin) aus.push(kam[b]!, kam[b + 1]!, zb);
  }
  return aus;
}

/** Strecke in Kamerakoordinaten an der Nahebene kappen; null, wenn sie ganz davor liegt. */
export function kappeStreckeNah(a: V3, b: V3, nah: number): [V3, V3] | null {
  if (a.z < nah && b.z < nah) return null;
  if (a.z >= nah && b.z >= nah) return [a, b];
  const t = (nah - a.z) / (b.z - a.z);
  const m: V3 = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: nah };
  return a.z < nah ? [m, b] : [a, m];
}

/** Richtung zum festen Licht (Welt): von vorn links oben. */
export const LICHT: V3 = (() => {
  const l = { x: -0.42, y: 0.55, z: 0.72 };
  const n = Math.hypot(l.x, l.y, l.z);
  return { x: l.x / n, y: l.y / n, z: l.z / n };
})();

/**
 * Helligkeit einer Fläche, 0 (abgewandt) … 1 (voll beleuchtet). Die Normale (Länge 1) wird zum
 * Betrachter gedreht, damit Vorder- und Rückseite gleich behandelt werden.
 */
export function helligkeit(normale: V3, punkt: V3, auge: V3): number {
  const zumAuge = (auge.x - punkt.x) * normale.x + (auge.y - punkt.y) * normale.y + (auge.z - punkt.z) * normale.z;
  const v = zumAuge < 0 ? -1 : 1;
  const l = (normale.x * LICHT.x + normale.y * LICHT.y + normale.z * LICHT.z) * v;
  return (l + 1) / 2;
}
