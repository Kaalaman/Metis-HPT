/**
 * Elementtypen, die nicht zur Skizze gehören. Die Typen der Skizze
 * (Punkte, Linien, Wände, Bedingungen, Öffnungen, Objekte, Räume)
 * stehen in shared/sketch/model.ts.
 * Längen im Modell immer in Zentimetern, Winkel in Grad.
 */

export const GESCHOSS = "geschoss";

/** Ein Geschoss. Jedes Geschoss ist eine eigene Skizze. */
export interface GeschossData {
  /** Anzeigename, z. B. "Erdgeschoss". */
  name: string;
  /** Kurzform für die Geschosswahl, z. B. "EG". */
  kuerzel: string;
  /** Sortierung von unten nach oben. */
  reihenfolge: number;
  /** Vorgabe für die Raumhöhe in cm. */
  hoehe_cm: number;
}

/** Vorschlag für ein neues, leeres Projekt. */
export const STANDARD_GESCHOSSE: readonly GeschossData[] = [
  { name: "Erdgeschoss", kuerzel: "EG", reihenfolge: 0, hoehe_cm: 250 },
];

/**
 * Daten für ein neues Geschoss über `oben` (null = es gibt noch keins: dann das
 * Standard-Erdgeschoss). Die Raumhöhe kommt vom Aufrufer (Vorgabe aus den Einstellungen).
 */
export function neuesGeschoss(oben: GeschossData | null, anzahl: number, hoehe_cm: number): GeschossData {
  const standard = STANDARD_GESCHOSSE[0];
  if (!oben && standard) return { ...standard, hoehe_cm };
  return {
    name: "Neues Geschoss",
    kuerzel: "G" + (anzahl + 1),
    reihenfolge: (oben?.reihenfolge ?? -1) + 1,
    hoehe_cm,
  };
}
