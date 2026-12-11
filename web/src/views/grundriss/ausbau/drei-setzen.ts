/**
 * Einrichtung und Bauteile direkt in der 3D-Ansicht setzen – reine Rechnung ohne DOM und ohne
 * Signale (Tests: web/test/ausbau-drei-setzen.test.ts).
 *
 * ABLAUF
 * Ist im Ausbau in 3D eine Vorlage gewählt, liegen Böden, Wände und Decken der Räume als kaum
 * sichtbare Zielflächen in der Szene (drei/ziele.ts). Ein Klick trifft einen Punkt auf der
 * fertigen Oberfläche; daraus und aus der getroffenen Fläche (`Anlage`) folgt die Lage.
 *
 * REGELN (`setzeIn3D`, ein Klick)
 *  - Boden: Mitte am Punkt, Drehung wie gewählt (R), Höhe aus dem Höhenbezug der Vorlage.
 *  - Wand: Rückseite an die Wand, Mitte um die halbe Tiefe in den Raum; Höhe aus der Vorlage
 *    (der Klick bestimmt nur die Stelle entlang der Wand). Nische: in die Wand hinein, ihre
 *    Mitte auf der Höhe des Klicks.
 *  - Decke: Oberkante an der Decke am Punkt (Einrichtung hängt, Bauteile liegen an).
 *  - Pfosten und Stützen reichen immer vom Boden bis zur Decke am Punkt.
 *
 * ACHSEN (`achsPunkt`, `achseAusPunkten`, Balken/Träger mit zwei Klicks, Rohr/Kanal als Kette)
 *  - Jeder Klick gibt einen Achsenpunkt: an der Wand um die halbe Tiefe in den Raum gerückt.
 *  - Balken und Träger: Höhe aus dem Höhenbezug der Vorlage mit der Decke in der Mitte
 *    (Oberkante an der Decke).
 *  - Rohr und Kanal: liegen an der geklickten Fläche – auf dem Boden, an der Wand mittig auf
 *    Klickhöhe, unter der Decke. Jedes Stück der Kette wird ein eigenes, waagrechtes Element auf
 *    der mittleren Höhe seiner beiden Punkte.
 *
 * GRENZEN
 *  Schräge und senkrechte Stücke gibt es nicht (Elemente sind waagrechte Quader). Kein Fang in 3D.
 */
import { ARTEN } from "../../../../../shared/ausbau/katalog.ts";
import { ausAchse, ausVorlage, loeseHoehe, OHNE_HOEHE_CM, type AusbauData, type Vorlage } from "../../../../../shared/ausbau/model.ts";
import type { Vec } from "../../../../../shared/sketch/geometry.ts";
import type { V3 } from "../../../drei/typen.ts";

/** Getroffene Fläche: Boden, Decke oder Wand mit der waagrechten Einheitsnormalen in den Raum. */
export type Anlage = { art: "boden" } | { art: "decke" } | { art: "wand"; innen: Vec };

const r1 = (v: number): number => Math.round(v * 10) / 10;
const norm = (w: number): number => r1(((w % 360) + 360) % 360);

/** Drehung, bei der die Rückseite (bei 0° oben) an der Wand liegt und die Vorderseite in Richtung `innen` zeigt. */
export function winkelZurWand(innen: Vec): number {
  return norm((Math.atan2(-innen.x, innen.y) * 180) / Math.PI);
}

/** Pfosten und Stützen stehen in 3D immer vom Boden bis zur Decke. */
export function reichtBisDecke(art: string): boolean {
  return art === "pfosten" || art === "stuetze";
}

/** Rohr und Kanal liegen an der geklickten Fläche und werden als Kette gezeichnet. */
export function istKettenArt(art: string): boolean {
  return art === "rohr" || art === "kanal";
}

export type SetzErgebnis = { ok: true; data: AusbauData } | { ok: false; grund: string };

/**
 * Neues Element aus einem Klick auf eine Fläche. `decke_cm` = Deckenhöhe am Punkt (null = unbekannt),
 * `winkel_grad` = gewählte Drehung (nur für Boden und Decke).
 */
export function setzeIn3D(v: Vorlage, geschossId: string, punkt: V3, anlage: Anlage, decke_cm: number | null, winkel_grad: number, name: string): SetzErgebnis {
  const negativ = ARTEN[v.art]?.negativ === true;
  const h = v.hoehe_cm != null && v.hoehe_cm > 0 ? v.hoehe_cm : OHNE_HOEHE_CM;
  if (negativ && anlage.art !== "wand") return { ok: false, grund: "Eine Nische wird an einer Wand gesetzt." };

  let ort: Vec = { x: punkt.x, y: punkt.y };
  let winkel = norm(winkel_grad);
  if (anlage.art === "wand") {
    const s = negativ ? -1 : 1;
    ort = { x: punkt.x + s * anlage.innen.x * (v.tiefe_cm / 2), y: punkt.y + s * anlage.innen.y * (v.tiefe_cm / 2) };
    winkel = winkelZurWand(anlage.innen);
  }
  const d = ausVorlage(v, geschossId, ort, winkel, decke_cm, name);

  if (reichtBisDecke(v.art)) {
    if (decke_cm == null || !(decke_cm > 0)) return { ok: false, grund: "Hier ist keine Deckenhöhe bekannt (Raum- oder Geschosshöhe fehlt)." };
    Object.assign(d, loeseHoehe("voll", v.hoehe_cm, 0, decke_cm));
  } else if (negativ) {
    d.unterkante_cm = r1(Math.max(0, punkt.z - h / 2));
    d.hoehe_cm = h;
  } else if (anlage.art === "decke") {
    const decke = decke_cm != null && decke_cm > 0 ? decke_cm : punkt.z;
    Object.assign(d, loeseHoehe("decke", v.hoehe_cm, 0, decke));
  }
  d.unterkante_cm = r1(d.unterkante_cm);
  d.hoehe_cm = r1(d.hoehe_cm);
  return { ok: true, data: d };
}

/**
 * Achsenpunkt aus einem Klick: an der Wand um die halbe Tiefe in den Raum gerückt. z = Höhe der
 * Achsmitte, wenn das Bauteil an der Fläche liegt (Rohr/Kanal): Boden h/2, Wand Klickhöhe,
 * Decke Decke − h/2.
 */
export function achsPunkt(v: Pick<Vorlage, "tiefe_cm" | "hoehe_cm">, punkt: V3, anlage: Anlage, decke_cm: number | null): V3 {
  const h = v.hoehe_cm != null && v.hoehe_cm > 0 ? v.hoehe_cm : OHNE_HOEHE_CM;
  if (anlage.art === "wand") return { x: r1(punkt.x + anlage.innen.x * (v.tiefe_cm / 2)), y: r1(punkt.y + anlage.innen.y * (v.tiefe_cm / 2)), z: r1(punkt.z) };
  if (anlage.art === "boden") return { x: r1(punkt.x), y: r1(punkt.y), z: r1(h / 2) };
  const decke = decke_cm != null && decke_cm > 0 ? decke_cm : punkt.z;
  return { x: r1(punkt.x), y: r1(punkt.y), z: r1(decke - h / 2) };
}

/**
 * Achsen-Bauteil von a nach b (Achsenpunkte aus `achsPunkt`). `decke_mitte` = Deckenhöhe in der
 * Mitte. null, wenn die Punkte im Grundriss zusammenfallen (senkrechtes Stück).
 */
export function achseAusPunkten(v: Vorlage, geschossId: string, a: V3, b: V3, decke_mitte: number | null, name: string): AusbauData | null {
  const d = ausAchse(v, geschossId, a, b, decke_mitte, name);
  if (!d) return null;
  if (istKettenArt(v.art)) {
    const h = v.hoehe_cm != null && v.hoehe_cm > 0 ? v.hoehe_cm : OHNE_HOEHE_CM;
    d.hoehe_cm = h;
    d.unterkante_cm = r1(Math.max(0, (a.z + b.z) / 2 - h / 2));
    d.hoehenbezug = "boden";
  }
  return d;
}

/** Nächsten Punkt an die Kette hängen; ein Punkt an (fast) derselben Stelle wie der letzte zählt nicht. */
export function haengeAchsPunkt(kette: readonly V3[], p: V3): V3[] {
  const l = kette[kette.length - 1];
  if (l && Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) < 0.5) return [...kette];
  return [...kette, p];
}
