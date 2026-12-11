/**
 * Zielflächen zum Zeichnen und Setzen in 3D – rein, ohne DOM (Tests in
 * web/test/installation-drei-zeichnen.test.ts und web/test/ausbau-drei-setzen.test.ts).
 *
 * Gemeinsam genutzt von der Installation (Leitungen in der Installationsebene) und vom
 * Grundriss-Modus „Ausbau“ (Einrichtung und Bauteile setzen). Die Raumflächen liegen als fast
 * durchsichtige, anklickbare Flächen in der Szene; ihre id nennt Raum und Fläche, damit der
 * Klick (`onPunkt` der Ansicht3D) zur Fläche zurückfindet.
 */
import type { Punkt as Pkt } from "../../../shared/installation/geo.ts";
import type { Flaeche3, Linie3, Marke3, V3 } from "./typen.ts";

const VOR = "ziel|";

/** id einer Zielfläche in der Szene. */
export function zielId(raumKey: string, flaecheKey: string): string {
  return `${VOR}${raumKey}|${flaecheKey}`;
}

/** Raum und Fläche aus der id einer Zielfläche; null bei anderen ids. */
export function leseZielId(id: string | null | undefined): { raumKey: string; flaecheKey: string } | null {
  if (!id || !id.startsWith(VOR)) return null;
  const rest = id.slice(VOR.length);
  const i = rest.indexOf("|");
  if (i < 0) return null;
  return { raumKey: rest.slice(0, i), flaecheKey: rest.slice(i + 1) };
}

/** Eine Fläche als Ziel: ihre Lage im Raum (aus `flaecheImRaum`). */
export interface ZielEingang {
  raumKey: string;
  flaecheKey: string;
  art: "wand" | "boden" | "decke";
  punkte: V3[];
  loecher: V3[][];
}

/**
 * Zielflächen für die Szene, kaum sichtbar, aber anklickbar. Decken nur mit `decken: true`
 * (die Installation zeichnet an Decken noch nicht in 3D); sie sind nur von unten anklickbar,
 * damit ein Klick von oben durch die Decke auf Boden und Wände trifft.
 */
export function zielFlaechen(ziele: readonly ZielEingang[], farbe: string, opt: { decken?: boolean } = {}): Flaeche3[] {
  return ziele
    .filter((z) => (opt.decken === true || z.art !== "decke") && z.punkte.length >= 3)
    .map((z) => {
      const f: Flaeche3 = { id: zielId(z.raumKey, z.flaecheKey), punkte: z.punkte, fuellung: farbe, deckkraft: 0.12, rand: farbe };
      if (z.loecher.length) f.loecher = z.loecher;
      if (z.art === "decke") f.nurVonUnten = true;
      return f;
    });
}

export function imVieleck(p: Pkt, poly: readonly Pkt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/**
 * Waagrechte Einheitsnormale einer Wandkante a→b, die in den Raum zeigt (Grundriss-Koordinaten).
 * Entschieden über einen Punkt knapp neben der Kantenmitte: liegt er im Raumumriss, zeigt die
 * Normale in den Raum.
 */
export function wandNachInnen(a: Pkt, b: Pkt, raum: readonly Pkt[]): Pkt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;
  const m = { x: (a.x + b.x) / 2 + nx, y: (a.y + b.y) / 2 + ny };
  // „+ 0“ macht aus −0 eine 0.
  return imVieleck(m, raum) ? { x: nx + 0, y: ny + 0 } : { x: -nx + 0, y: -ny + 0 };
}

/** Vorschau einer Punktkette in der Szene (stumm, damit sie Klicks nicht abfängt). */
export function kettenVorschau(kette: readonly V3[], farbe: string): { linien: Linie3[]; marken: Marke3[] } {
  const linien: Linie3[] = kette.length >= 2 ? [{ punkte: [...kette], farbe, breite_px: 3, gestrichelt: true, stumm: true }] : [];
  const marken: Marke3[] = kette.map((p) => ({ ort: p, farbe, radius_px: 4, stumm: true }));
  return { linien, marken };
}
