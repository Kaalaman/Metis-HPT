/**
 * Kamera der Zeichenfläche: Umrechnung Bildschirm ↔ Modell. Ohne DOM.
 *
 * Modell in cm, y nach unten (wie der Zeichenkern). Bildschirm in CSS-Pixeln
 * relativ zur linken oberen Ecke der Zeichenfläche:
 *   bildschirm = modell * zoom + (tx, ty)
 * `zoom` ist also "Pixel je cm".
 */
import { objektPolygon } from "../../../../shared/sketch/sketch.ts";
import type { Sketch } from "../../../../shared/sketch/sketch.ts";
import { wandKoerper } from "../../../../shared/sketch/walls.ts";
import type { Vec } from "../../../../shared/sketch/geometry.ts";

export interface Kamera {
  /** Pixel je cm. */
  zoom: number;
  tx: number;
  ty: number;
}

export interface Groesse {
  b: number;
  h: number;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const ZOOM_MIN = 0.02;
export const ZOOM_MAX = 20;
/** Startansicht: 1 m = 50 px. */
export const STANDARD_KAMERA: Kamera = { zoom: 0.5, tx: 80, ty: 80 };

export function zuModell(k: Kamera, p: Vec): Vec {
  return { x: (p.x - k.tx) / k.zoom, y: (p.y - k.ty) / k.zoom };
}

export function zuBildschirm(k: Kamera, p: Vec): Vec {
  return { x: p.x * k.zoom + k.tx, y: p.y * k.zoom + k.ty };
}

export function begrenzeZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Zoomen um `faktor`, sodass der Modellpunkt unter `bei` (Bildschirm) stehen bleibt. */
export function zoomeAuf(k: Kamera, bei: Vec, faktor: number): Kamera {
  const zoom = begrenzeZoom(k.zoom * faktor);
  const m = zuModell(k, bei);
  return { zoom, tx: bei.x - m.x * zoom, ty: bei.y - m.y * zoom };
}

/** Verschieben um Bildschirm-Pixel. */
export function verschiebe(k: Kamera, dx: number, dy: number): Kamera {
  return { zoom: k.zoom, tx: k.tx + dx, ty: k.ty + dy };
}

/** Zoomfaktor für einen Mausrad-Schritt (deltaY in Pixeln; nach oben = hinein). */
export function radFaktor(deltaY: number): number {
  const d = Math.max(-240, Math.min(240, deltaY));
  return Math.exp(-d * 0.0015);
}

/** Kamera, die `box` mit `rand` Pixeln Abstand ganz zeigt. Leere Box oder Fläche ohne Größe: Startansicht. */
export function passeEin(box: Box | null, g: Groesse, rand = 60): Kamera {
  if (!box || g.b <= 0 || g.h <= 0) return STANDARD_KAMERA;
  const bb = Math.max(box.maxX - box.minX, 1);
  const bh = Math.max(box.maxY - box.minY, 1);
  const r = Math.min(rand, g.b / 4, g.h / 4);
  const zoom = begrenzeZoom(Math.min((g.b - 2 * r) / bb, (g.h - 2 * r) / bh, 2));
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return { zoom, tx: g.b / 2 - cx * zoom, ty: g.h / 2 - cy * zoom };
}

/**
 * Abstand der gezeichneten Rasterpunkte in cm: das Raster selbst, oder ein
 * Vielfaches (×5, ×10, ×50 …), damit die Punkte auf dem Bildschirm mindestens
 * `minPx` auseinander liegen.
 */
export function rasterSchritt(zoom: number, raster_cm: number, minPx = 9): number {
  const basis = raster_cm > 0 ? raster_cm : 10;
  let schritt = basis;
  const faktoren = [5, 2];
  let i = 0;
  while (schritt * zoom < minPx && schritt < 1e7) {
    schritt *= faktoren[i % 2]!;
    i++;
  }
  return schritt;
}

export function boxAus(punkte: Iterable<Vec>): Box | null {
  let box: Box | null = null;
  for (const p of punkte) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (!box) box = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    else {
      box.minX = Math.min(box.minX, p.x);
      box.minY = Math.min(box.minY, p.y);
      box.maxX = Math.max(box.maxX, p.x);
      box.maxY = Math.max(box.maxY, p.y);
    }
  }
  return box;
}

/** Umschließendes Rechteck einer Skizze (Punkte, Wandkörper, Objekte); null, wenn sie leer ist. */
export function skizzenBox(s: Sketch): Box | null {
  const punkte: Vec[] = [];
  for (const p of s.punkte.values()) punkte.push({ x: p.data.x, y: p.data.y });
  for (const w of wandKoerper(s).values()) punkte.push(...w.polygon);
  for (const o of s.objekte.values()) punkte.push(...objektPolygon(s, o.data));
  return boxAus(punkte);
}
