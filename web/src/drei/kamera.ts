/**
 * Umlaufkamera der 3D-Ansicht. Ohne DOM.
 *
 * Welt in cm: x und y wie im Grundriss (y zeigt im Plan nach unten = "vorn"), z nach oben.
 * Die Kamera schaut aus der Entfernung `abstand_cm` auf das `ziel`:
 *   auge = ziel + abstand · (cos h · cos a, cos h · sin a, sin h)
 * mit a = Azimut und h = Höhenwinkel. Azimut 90° = von vorn (aus +y), dann zeigt x auf dem
 * Bildschirm nach rechts; Höhenwinkel 90° = von oben, das Bild entspricht dann dem Grundriss.
 */
import type { V3 } from "./typen.ts";

export interface Kamera3 {
  ziel: V3;
  azimut_grad: number;
  hoehe_grad: number;
  abstand_cm: number;
}

export interface Groesse {
  b: number;
  h: number;
}

export interface Box3 {
  min: V3;
  max: V3;
}

/** Senkrechter Blickwinkel der Perspektive. */
export const BLICKWINKEL_GRAD = 35;
export const HOEHE_MIN_GRAD = 2;
export const HOEHE_MAX_GRAD = 90;
export const ABSTAND_MIN_CM = 10;
export const ABSTAND_MAX_CM = 500_000;

/** Startansicht: schräg von vorn links oben. */
export const START_AZIMUT_GRAD = 120;
export const START_HOEHE_GRAD = 35;
export const STANDARD_KAMERA3: Kamera3 = { ziel: { x: 0, y: 0, z: 0 }, azimut_grad: START_AZIMUT_GRAD, hoehe_grad: START_HOEHE_GRAD, abstand_cm: 1500 };

const RAD = Math.PI / 180;
const begrenze = (w: number, min: number, max: number) => Math.min(max, Math.max(min, w));

/** Brennweite in Pixeln: ein Punkt im Abstand d erscheint um (Versatz · brennweite / d) neben der Mitte. */
export function brennweite(g: Groesse): number {
  return Math.max(g.h, 1) / 2 / Math.tan((BLICKWINKEL_GRAD * RAD) / 2);
}

/** Achsen der Kamera in der Welt: nach rechts, nach oben (Bildschirm) und in Blickrichtung. */
export function achsen(k: Kamera3): { rechts: V3; oben: V3; vor: V3 } {
  const a = k.azimut_grad * RAD;
  const h = k.hoehe_grad * RAD;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const ch = Math.cos(h);
  const sh = Math.sin(h);
  return {
    rechts: { x: sa, y: -ca, z: 0 },
    oben: { x: -sh * ca, y: -sh * sa, z: ch },
    vor: { x: -ch * ca, y: -ch * sa, z: -sh },
  };
}

export function augpunkt(k: Kamera3): V3 {
  const { vor } = achsen(k);
  return { x: k.ziel.x - vor.x * k.abstand_cm, y: k.ziel.y - vor.y * k.abstand_cm, z: k.ziel.z - vor.z * k.abstand_cm };
}

/** Um das Ziel drehen; der Abstand bleibt. Positiver Azimut-Schritt dreht die Szene auf dem Bildschirm nach rechts. */
export function drehe(k: Kamera3, dAzimut_grad: number, dHoehe_grad: number): Kamera3 {
  let a = (k.azimut_grad + dAzimut_grad) % 360;
  if (a < 0) a += 360;
  return { ...k, azimut_grad: a, hoehe_grad: begrenze(k.hoehe_grad + dHoehe_grad, HOEHE_MIN_GRAD, HOEHE_MAX_GRAD) };
}

/** Verschieben um Bildschirm-Pixel: Was in der Tiefe des Ziels liegt, folgt dem Zeiger. */
export function verschiebe(k: Kamera3, g: Groesse, dx: number, dy: number): Kamera3 {
  const { rechts, oben } = achsen(k);
  const m = k.abstand_cm / brennweite(g);
  const u = -dx * m;
  const v = dy * m;
  return { ...k, ziel: { x: k.ziel.x + rechts.x * u + oben.x * v, y: k.ziel.y + rechts.y * u + oben.y * v, z: k.ziel.z + rechts.z * u + oben.z * v } };
}

/**
 * Zoomen um `faktor` (> 1 = näher). Der Punkt, der unter `bei` (Bildschirm) in der Tiefe des
 * Ziels liegt, bleibt unter dem Zeiger stehen.
 */
export function zoome(k: Kamera3, g: Groesse, bei: { x: number; y: number }, faktor: number): Kamera3 {
  const neu = begrenze(k.abstand_cm / faktor, ABSTAND_MIN_CM, ABSTAND_MAX_CM);
  const { rechts, oben } = achsen(k);
  const f = brennweite(g);
  const u = ((bei.x - g.b / 2) / f) * (k.abstand_cm - neu);
  const v = (-(bei.y - g.h / 2) / f) * (k.abstand_cm - neu);
  return {
    ...k,
    abstand_cm: neu,
    ziel: { x: k.ziel.x + rechts.x * u + oben.x * v, y: k.ziel.y + rechts.y * u + oben.y * v, z: k.ziel.z + rechts.z * u + oben.z * v },
  };
}

/** Zoomfaktor für einen Mausrad-Schritt (deltaY in Pixeln; nach oben = hinein). */
export function radFaktor(deltaY: number): number {
  const d = begrenze(deltaY, -240, 240);
  return Math.exp(-d * 0.0015);
}

export function box3Aus(punkte: Iterable<V3>): Box3 | null {
  let box: Box3 | null = null;
  for (const p of punkte) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) continue;
    if (!box) box = { min: { ...p }, max: { ...p } };
    else {
      box.min.x = Math.min(box.min.x, p.x);
      box.min.y = Math.min(box.min.y, p.y);
      box.min.z = Math.min(box.min.z, p.z);
      box.max.x = Math.max(box.max.x, p.x);
      box.max.y = Math.max(box.max.y, p.y);
      box.max.z = Math.max(box.max.z, p.z);
    }
  }
  return box;
}

function ecken(box: Box3): V3[] {
  const aus: V3[] = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) aus.push({ x, y, z });
  return aus;
}

/**
 * Kamera aus der gegebenen Richtung, die `box` mit `rand` Pixeln Abstand ganz zeigt und im Bild mittig hält.
 * Leere Box oder Fläche ohne Größe: Standardkamera mit den gewünschten Winkeln.
 */
export function passeEin(box: Box3 | null, g: Groesse, azimut_grad = START_AZIMUT_GRAD, hoehe_grad = START_HOEHE_GRAD, rand = 40): Kamera3 {
  const winkel = { azimut_grad, hoehe_grad: begrenze(hoehe_grad, HOEHE_MIN_GRAD, HOEHE_MAX_GRAD) };
  if (!box || g.b <= 0 || g.h <= 0) return { ...STANDARD_KAMERA3, ...winkel };
  const k: Kamera3 = { ...winkel, abstand_cm: 1, ziel: { x: (box.min.x + box.max.x) / 2, y: (box.min.y + box.max.y) / 2, z: (box.min.z + box.max.z) / 2 } };
  const { rechts, oben, vor } = achsen(k);
  const f = brennweite(g);
  const r = Math.min(rand, g.b / 4, g.h / 4);
  const halbB = g.b / 2 - r;
  const halbH = g.h / 2 - r;
  const pkt = ecken(box);
  // Einige Runden: Abstand so wählen, dass alle Ecken ins Bild passen, dann das Bild mittig rücken.
  // Die letzte Runde endet mit dem Abstand – so liegt sicher alles im Bild.
  const RUNDEN = 12;
  for (let runde = 0; runde < RUNDEN; runde++) {
    let d = ABSTAND_MIN_CM;
    for (const p of pkt) {
      const dx = p.x - k.ziel.x;
      const dy = p.y - k.ziel.y;
      const dz = p.z - k.ziel.z;
      const xr = dx * rechts.x + dy * rechts.y + dz * rechts.z;
      const yo = dx * oben.x + dy * oben.y + dz * oben.z;
      const zv = dx * vor.x + dy * vor.y + dz * vor.z;
      d = Math.max(d, (Math.abs(xr) * f) / halbB - zv, (Math.abs(yo) * f) / halbH - zv, 1 - zv);
    }
    k.abstand_cm = begrenze(d, ABSTAND_MIN_CM, ABSTAND_MAX_CM);
    if (runde === RUNDEN - 1) break;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pkt) {
      const dx = p.x - k.ziel.x;
      const dy = p.y - k.ziel.y;
      const dz = p.z - k.ziel.z;
      const t = k.abstand_cm + dx * vor.x + dy * vor.y + dz * vor.z;
      const sx = ((dx * rechts.x + dy * rechts.y + dz * rechts.z) * f) / t;
      const sy = ((dx * oben.x + dy * oben.y + dz * oben.z) * f) / t;
      minX = Math.min(minX, sx);
      maxX = Math.max(maxX, sx);
      minY = Math.min(minY, sy);
      maxY = Math.max(maxY, sy);
    }
    const u = (((minX + maxX) / 2) * k.abstand_cm) / f;
    const v = (((minY + maxY) / 2) * k.abstand_cm) / f;
    if (Math.abs(u) + Math.abs(v) < 1e-6) break;
    k.ziel = { x: k.ziel.x + rechts.x * u + oben.x * v, y: k.ziel.y + rechts.y * u + oben.y * v, z: k.ziel.z + rechts.z * u + oben.z * v };
  }
  return k;
}

/** Prüft einen aus dem Speicher gelesenen Wert; null, wenn er keine brauchbare Kamera ist. */
export function alsKamera(w: unknown): Kamera3 | null {
  if (typeof w !== "object" || w === null) return null;
  const k = w as Partial<Kamera3>;
  const zahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  const z = k.ziel as Partial<V3> | undefined;
  if (!z || !zahl(z.x) || !zahl(z.y) || !zahl(z.z)) return null;
  if (!zahl(k.azimut_grad) || !zahl(k.hoehe_grad) || !zahl(k.abstand_cm)) return null;
  return {
    ziel: { x: z.x, y: z.y, z: z.z },
    azimut_grad: k.azimut_grad,
    hoehe_grad: begrenze(k.hoehe_grad, HOEHE_MIN_GRAD, HOEHE_MAX_GRAD),
    abstand_cm: begrenze(k.abstand_cm, ABSTAND_MIN_CM, ABSTAND_MAX_CM),
  };
}
