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
import type { V3 } from "../../drei/typen.ts";
import { wandNachInnen } from "../../drei/ziele.ts";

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

// Zielflächen: gemeinsam mit dem Ausbau in drei/ziele.ts (hier weitergereicht).
export { kettenVorschau, leseZielId, zielFlaechen, zielId, type ZielEingang } from "../../drei/ziele.ts";

// ---------------------------------------------------------------- Punkt in der Ebene

const r1 = (v: number): number => Math.round(v * 10) / 10;

/** Wie die getroffene Fläche liegt: Wand mit ihrer Kante im Grundriss und dem Raumumriss, oder Boden. */
export type ZielLage = { art: "wand"; a: Pkt; b: Pkt; raum: readonly Pkt[] } | { art: "boden" };

/**
 * Getroffenen Punkt auf der Oberfläche um `tiefe_cm` in die Fläche hinein schieben: bei Wänden
 * waagrecht vom Raum weg, bei Böden nach unten. Ergebnis auf 0,1 cm gerundet.
 */
export function punktInEbene(treffer: V3, lage: ZielLage, tiefe_cm: number): V3 {
  if (lage.art === "boden") return { x: r1(treffer.x), y: r1(treffer.y), z: r1(treffer.z - tiefe_cm) };
  const n = wandNachInnen(lage.a, lage.b, lage.raum);
  const nx = -n.x;
  const ny = -n.y;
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
