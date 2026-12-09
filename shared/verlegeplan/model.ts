/**
 * Einstellungen eines Verlegeplans je Fläche und Plattenschicht.
 * Formate und Abstände in mm, Koordinaten in cm (Flächenkoordinaten).
 */
import type { Material } from "../library.ts";
import type { Pt } from "./poly.ts";

export const VERBAENDE = ["kreuz", "halb", "drittel", "frei", "wild"] as const;
export type Verband = (typeof VERBAENDE)[number];

export const VERBAND_NAME: Record<Verband, string> = {
  kreuz: "Kreuzfuge",
  halb: "Halbverband",
  drittel: "Drittelverband",
  frei: "Freier Versatz je Reihe",
  wild: "Wilder Verband (Reststück beginnt die nächste Reihe)",
};

export interface VerlegeEinstellungen {
  /**
   * Plattenlänge und -breite. Je Schicht überschreibbar: Der Vorschlag kommt
   * aus dem Material; bei Nut und Feder ist teils ungeklärt, ob das Format
   * Deckmaß oder Außenmaß ist – der Nutzer muss es hier ändern können.
   */
  l_mm: number;
  b_mm: number;
  fuge_mm: number;
  /** Dehnungsfuge rundum (auch um Aussparungen). */
  randabstand_mm: number;
  verband: Verband;
  /** Nur bei Verband "frei": Versatz jeder Reihe gegenüber der vorigen. */
  reihenversatz_mm: number;
  /** Verlegerichtung: Winkel der Plattenlänge gegen die x-Achse der Fläche (von +x nach +y), beliebig. */
  winkel_grad: number;
  /** Startpunkt in Flächenkoordinaten (cm): Hier liegt die Ecke der Platte Reihe 0, Spalte 0. */
  start: Pt;
  /** Verschiebung des ganzen Rasters entlang der Verlegerichtung bzw. quer dazu. */
  versatz_x_mm: number;
  versatz_y_mm: number;
  /** Kleinste zulässige Zuschnittlänge/-breite; kleinere Zuschnitte werden markiert. 0 = keine Prüfung. */
  minRest_mm: number;
  saegeschnitt_mm: number;
  /** Reststücke für weitere Zuschnitte verwenden. */
  restNutzen: boolean;
  /** Zuschnitte dürfen im Reststück um 90° gedreht werden (bei gerichteten Materialien: false). */
  drehbar: boolean;
}

export type VerlegeVorschlag =
  | { status: "ok"; einstellungen: VerlegeEinstellungen; hinweise: string[] }
  | { status: "format-fehlt"; grund: string };

/**
 * Vorschlagswerte aus dem Material – nur aus vorhandenen Werten.
 * Fehlt das Format (Länge oder Breite), gibt es keinen Vorschlag.
 * Nicht hinterlegte Werte (Fuge, Verband) werden neutral vorbelegt
 * (0 mm, Kreuzfuge) und als Hinweis gemeldet.
 */
export function vorschlagAusMaterial(m: Material): VerlegeVorschlag {
  const l = m.format?.l_mm ?? null;
  const b = m.format?.b_mm ?? null;
  if (l == null || b == null || !(l > 0) || !(b > 0)) {
    const fehlt = l == null && b == null ? "Länge und Breite" : l == null || !(l! > 0) ? "Länge" : "Breite";
    return { status: "format-fehlt", grund: `Format fehlt (${fehlt}) – bitte Plattenmaß eingeben` };
  }
  const hinweise: string[] = [];
  const v = m.verarbeitung ?? null;
  if (v?.fuge_mm == null) hinweise.push("Keine Fugenbreite hinterlegt – 0 mm vorbelegt");
  if (v?.verband == null) hinweise.push("Kein Verband hinterlegt – Kreuzfuge vorbelegt");
  return {
    status: "ok",
    hinweise,
    einstellungen: {
      l_mm: l,
      b_mm: b,
      fuge_mm: v?.fuge_mm ?? 0,
      randabstand_mm: 0,
      verband: v?.verband ?? "kreuz",
      reihenversatz_mm: 0,
      winkel_grad: 0,
      start: { x: 0, y: 0 },
      versatz_x_mm: 0,
      versatz_y_mm: 0,
      minRest_mm: 0,
      saegeschnitt_mm: 0,
      restNutzen: true,
      drehbar: false,
    },
  };
}

/** Leere Einstellungen, wenn der Nutzer das Format selbst eingibt (kein Vorschlag möglich). */
export function einstellungenMitFormat(l_mm: number, b_mm: number): VerlegeEinstellungen {
  return {
    l_mm,
    b_mm,
    fuge_mm: 0,
    randabstand_mm: 0,
    verband: "kreuz",
    reihenversatz_mm: 0,
    winkel_grad: 0,
    start: { x: 0, y: 0 },
    versatz_x_mm: 0,
    versatz_y_mm: 0,
    minRest_mm: 0,
    saegeschnitt_mm: 0,
    restNutzen: true,
    drehbar: false,
  };
}
