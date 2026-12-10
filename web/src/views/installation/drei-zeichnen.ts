/**
 * Leitungen in der 3D-Ansicht zeichnen – reine Rechnung ohne DOM und ohne Signale (Tests in
 * web/test/installation-drei-zeichnen.test.ts).
 *
 * ABLAUF
 * Ist in 3D ein Leitungswerkzeug gewählt, liegen die Wände und Böden der Räume als fast
 * durchsichtige, anklickbare Zielflächen in der Szene (`zielFlaechen`). Ein Klick trifft einen
 * Punkt auf der raumseitigen Oberfläche. Von dort wird der Punkt senkrecht in die Fläche hinein
 * bis in die Mitte der Installationsebene des gewählten Aufbaus geschoben (`punktInEbene`).
 *
 * TIEFE DER INSTALLATIONSEBENE (`ebeneImAufbau`)
 * Die Schichten eines Aufbaus stehen von außen bzw. unten nach innen bzw. oben; bei Wand und
 * Boden liegt die letzte Schicht am Raum. Tiefe = Summe der Schichten zwischen Raum und
 * Installationsebene + halbe Dicke der Installationsebene. Sind mehrere Schichten als
 * Installationsebene gekennzeichnet, gilt die dem Raum nächste.
 * Annahmen: Die raumseitige Oberfläche der Wand im Modell ist die fertige Oberfläche des Aufbaus;
 * die Oberkante des Bodens (z = 0) ist die Oberseite der obersten Bodenschicht.
 * Decken sind ausgenommen: Die Schichtfolge einer Decke ist nicht eindeutig festgelegt.
 *
 * GRENZEN
 * Zwischen Punkten auf verschiedenen Flächen (Wand → Boden, Wand → Nachbarwand) verläuft die
 * Leitung gerade; Ecken werden nicht von selbst eingefügt.
 */
import type { Punkt as Pkt } from "../../../../shared/installation/geo.ts";
import type { Flaeche3, Linie3, Marke3, V3 } from "../../drei/typen.ts";

/** Schicht, soweit hier gebraucht. */
export interface SchichtTiefe {
  dicke_mm: number;
  installationsebene?: boolean;
}

export type EbenenErgebnis =
  | { ok: true; index: number; tiefe_cm: number }
  | { ok: false; grund: "kein-aufbau" | "keine-ebene" | "decke" };

/** Lage der Installationsebene im Aufbau einer Wand oder eines Bodens, gemessen von der Raumseite. */
export function ebeneImAufbau(art: "wand" | "boden" | "decke", schichten: readonly SchichtTiefe[] | null | undefined): EbenenErgebnis {
  if (art === "decke") return { ok: false, grund: "decke" };
  if (!schichten) return { ok: false, grund: "kein-aufbau" };
  for (let i = schichten.length - 1; i >= 0; i--) {
    if (schichten[i]!.installationsebene !== true) continue;
    let mm = schichten[i]!.dicke_mm / 2;
    for (let j = i + 1; j < schichten.length; j++) mm += schichten[j]!.dicke_mm;
    return { ok: true, index: i, tiefe_cm: mm / 10 };
  }
  return { ok: false, grund: "keine-ebene" };
}

/** Meldung für den Nutzer, wenn auf einer Fläche nicht gezeichnet werden kann. */
export function ebenenMeldung(grund: "kein-aufbau" | "keine-ebene" | "decke", flaeche: string, aufbau: string | null): string {
  if (grund === "decke") return `${flaeche}: An Decken kann in 3D noch nicht gezeichnet werden – bitte in 2D mit Höhe zeichnen.`;
  if (grund === "kein-aufbau") return `${flaeche}: Für diese Fläche ist kein Aufbau gewählt. Im Reiter „Räume“ einen Aufbau wählen, der eine Installationsebene hat.`;
  return `${flaeche}: Der Aufbau „${aufbau ?? "?"}“ hat keine Installationsebene. In der Bibliothek beim Aufbau eine Schicht als Installationsebene kennzeichnen.`;
}

// ---------------------------------------------------------------- Zielflächen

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

/** Zielflächen für die Szene: Wände und Böden, kaum sichtbar, aber anklickbar. */
export function zielFlaechen(ziele: readonly ZielEingang[], farbe: string): Flaeche3[] {
  return ziele
    .filter((z) => z.art !== "decke" && z.punkte.length >= 3)
    .map((z) => {
      const f: Flaeche3 = { id: zielId(z.raumKey, z.flaecheKey), punkte: z.punkte, fuellung: farbe, deckkraft: 0.12, rand: farbe };
      if (z.loecher.length) f.loecher = z.loecher;
      return f;
    });
}

// ---------------------------------------------------------------- Punkt in der Ebene

const r1 = (v: number): number => Math.round(v * 10) / 10;

function imVieleck(p: Pkt, poly: readonly Pkt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/** Wie die getroffene Fläche liegt: Wand mit ihrer Kante im Grundriss und dem Raumumriss, oder Boden. */
export type ZielLage = { art: "wand"; a: Pkt; b: Pkt; raum: readonly Pkt[] } | { art: "boden" };

/**
 * Getroffenen Punkt auf der Oberfläche um `tiefe_cm` in die Fläche hinein schieben: bei Wänden
 * waagrecht vom Raum weg, bei Böden nach unten. Ergebnis auf 0,1 cm gerundet.
 */
export function punktInEbene(treffer: V3, lage: ZielLage, tiefe_cm: number): V3 {
  if (lage.art === "boden") return { x: r1(treffer.x), y: r1(treffer.y), z: r1(treffer.z - tiefe_cm) };
  const dx = lage.b.x - lage.a.x;
  const dy = lage.b.y - lage.a.y;
  const l = Math.hypot(dx, dy) || 1;
  let nx = -dy / l;
  let ny = dx / l;
  // n zeigt in den Raum, wenn ein Punkt knapp neben der Kantenmitte in dieser Richtung im Raum liegt.
  const m = { x: (lage.a.x + lage.b.x) / 2 + nx, y: (lage.a.y + lage.b.y) / 2 + ny };
  if (imVieleck(m, lage.raum)) {
    nx = -nx;
    ny = -ny;
  }
  return { x: r1(treffer.x + nx * tiefe_cm), y: r1(treffer.y + ny * tiefe_cm), z: r1(treffer.z) };
}

/** Nächsten Punkt an die Kette hängen; ein Punkt an (fast) derselben Stelle wie der letzte zählt nicht. */
export function haengeAn(kette: readonly V3[], p: V3): V3[] {
  const l = kette[kette.length - 1];
  if (l && Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) < 0.5) return [...kette];
  return [...kette, p];
}

/** Grundrisspunkte und Höhen für `inst_leitung` aus der Kette; null bei weniger als zwei Punkten. */
export function leitungAusKette(kette: readonly V3[]): { punkte: Pkt[]; hoehen_cm: number[] } | null {
  if (kette.length < 2) return null;
  return { punkte: kette.map((p) => ({ x: p.x, y: p.y })), hoehen_cm: kette.map((p) => p.z) };
}

/** Vorschau der Kette in der Szene (stumm, damit sie Klicks nicht abfängt). */
export function kettenVorschau(kette: readonly V3[], farbe: string): { linien: Linie3[]; marken: Marke3[] } {
  const linien: Linie3[] = kette.length >= 2 ? [{ punkte: [...kette], farbe, breite_px: 3, gestrichelt: true, stumm: true }] : [];
  const marken: Marke3[] = kette.map((p) => ({ ort: p, farbe, radius_px: 4, stumm: true }));
  return { linien, marken };
}
