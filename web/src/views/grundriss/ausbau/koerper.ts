/**
 * Teile einer Form (shared/ausbau/form.ts) als 3D-Flächen – rein, ohne DOM (Tests in
 * web/test/ausbau-koerper.test.ts).
 *
 * Lage: Mitte der Grundfläche (x, y) im Plan, Drehung wie im Grundriss (0° = Breite entlang +x,
 * positiv im Uhrzeigersinn auf dem Bildschirm, y nach unten) und Unterkante z0 (cm über dem
 * Boden des Geschosses). Objektkoordinaten: siehe Kopf von form.ts (Rückseite bei y = −t/2).
 */
import type { Teil, Ton } from "../../../../../shared/ausbau/form.ts";
import { prisma, type P2, type Stil } from "../../../drei/bau.ts";
import type { Flaeche3, V3 } from "../../../drei/typen.ts";

export interface Lage {
  x: number;
  y: number;
  winkel_grad: number;
  z0: number;
}

/** Farbe je Ton (Darstellung, keine Materialangabe). */
export const TON_FARBE: Record<Ton, string> = {
  korpus: "var(--surface)",
  holz: "color-mix(in srgb,#b8864f 38%,var(--surface))",
  polster: "color-mix(in srgb,var(--ink) 16%,var(--surface))",
  platte: "color-mix(in srgb,#b8864f 26%,var(--surface))",
  keramik: "color-mix(in srgb,#ffffff 55%,var(--surface))",
  metall: "color-mix(in srgb,var(--ink) 30%,var(--surface))",
  glas: "color-mix(in srgb,#6fa8cf 40%,var(--surface))",
};

/** Segmente eines Zylinders (Umfang). */
export const ZYLINDER_SEGMENTE = 20;

function zuPlan(l: Lage): (u: number, v: number) => P2 {
  const w = (l.winkel_grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  return (u, v) => ({ x: l.x + u * c - v * s, y: l.y + u * s + v * c });
}

function ellipse(mu: number, mv: number, ru: number, rv: number, n: number): [number, number][] {
  const aus: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    aus.push([mu + ru * Math.cos(a), mv + rv * Math.sin(a)]);
  }
  return aus;
}

/** Liegender Zylinder: Querschnitt-Ring (Objektkoordinaten) entlang einer waagrechten Achse ausziehen. */
function liegend(ring: readonly V3[], richtung: V3, laenge: number, zuWelt: (p: V3) => V3, stil: Omit<Flaeche3, "punkte">): Flaeche3[] {
  const ende = ring.map((p) => ({ x: p.x + richtung.x * laenge, y: p.y + richtung.y * laenge, z: p.z }));
  const a = ring.map(zuWelt);
  const b = ende.map(zuWelt);
  const aus: Flaeche3[] = [];
  for (let i = 0; i < a.length; i++) {
    const j = (i + 1) % a.length;
    aus.push({ ...stil, punkte: [a[i]!, a[j]!, b[j]!, b[i]!] });
  }
  aus.push({ ...stil, punkte: a }, { ...stil, punkte: [...b].reverse() });
  return aus;
}

/**
 * Flächen aller Teile. `stil` gibt id, Rand, Deckkraft und stumm vor; die Füllung kommt aus dem
 * Ton des Teils (ohne Ton: `stil.fuellung`). Glas wird leicht durchscheinend.
 */
export function teileFlaechen(teile: readonly Teil[], lage: Lage, stil: Stil): Flaeche3[] {
  const plan = zuPlan(lage);
  const zuWelt = (p: V3): V3 => {
    const q = plan(p.x, p.y);
    return { x: q.x, y: q.y, z: lage.z0 + p.z };
  };
  const aus: Flaeche3[] = [];
  for (const t of teile) {
    const fuellung = t.ton ? TON_FARBE[t.ton] : stil.fuellung;
    const deck = t.ton === "glas" ? Math.min(stil.deckkraft ?? 1, 0.7) : stil.deckkraft;
    const s: Stil = { ...stil, fuellung };
    if (deck !== undefined) s.deckkraft = deck;
    const z0 = lage.z0 + t.z0;
    const z1 = lage.z0 + t.z1;
    if (t.k === "quader") {
      aus.push(...prisma([plan(t.x0, t.y0), plan(t.x1, t.y0), plan(t.x1, t.y1), plan(t.x0, t.y1)], z0, z1, s));
    } else if (t.k === "zylinder_z") {
      const ring = ellipse((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, (t.x1 - t.x0) / 2, (t.y1 - t.y0) / 2, ZYLINDER_SEGMENTE).map(([u, v]) => plan(u, v));
      aus.push(...prisma(ring, z0, z1, s));
    } else {
      const { id: _id, ...rest } = s;
      const st: Omit<Flaeche3, "punkte"> = s.id !== undefined ? { ...rest, id: s.id } : rest;
      if (t.k === "zylinder_x") {
        const ring = ellipse((t.y0 + t.y1) / 2, (t.z0 + t.z1) / 2, (t.y1 - t.y0) / 2, (t.z1 - t.z0) / 2, ZYLINDER_SEGMENTE).map(([v, z]) => ({ x: t.x0, y: v, z }));
        aus.push(...liegend(ring, { x: 1, y: 0, z: 0 }, t.x1 - t.x0, zuWelt, st));
      } else {
        const ring = ellipse((t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2, (t.x1 - t.x0) / 2, (t.z1 - t.z0) / 2, ZYLINDER_SEGMENTE).map(([u, z]) => ({ x: u, y: t.y0, z }));
        aus.push(...liegend(ring, { x: 0, y: 1, z: 0 }, t.y1 - t.y0, zuWelt, st));
      }
    }
  }
  return aus;
}

/** Umriss eines Teils in der Draufsicht (Planpunkte), für die 2D-Darstellung. */
export function teilUmriss(t: Teil, lage: Pick<Lage, "x" | "y" | "winkel_grad">): P2[] {
  const plan = zuPlan({ ...lage, z0: 0 });
  if (t.k === "zylinder_z") return ellipse((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, (t.x1 - t.x0) / 2, (t.y1 - t.y0) / 2, ZYLINDER_SEGMENTE).map(([u, v]) => plan(u, v));
  return [plan(t.x0, t.y0), plan(t.x1, t.y0), plan(t.x1, t.y1), plan(t.x0, t.y1)];
}
