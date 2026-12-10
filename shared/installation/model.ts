/**
 * Gespeicherte Datenformen der Installation (Element-`type` + `data`, Hülle siehe
 * shared/element.ts). Vier Gewerke als gleichrangige Ebenen über dem Grundriss.
 *
 * Längen in cm, Punkte als { x, y } in Geschoss-Koordinaten, y nach unten.
 * Das Feld `art` enthält die Kennung einer Art aus katalog.ts (z. B. "el_steckdose").
 * Technische Größen haben keine Vorgabewerte: Felder bleiben leer (null), bis der
 * Nutzer etwas einträgt.
 *
 * `materialId` (eigenes Feld, nicht in `eigenschaften`): optionaler Verweis auf ein
 * Material der Bibliothek. Die Auswertung reicht ihn nur durch, damit später Kosten
 * gerechnet werden können. Eigenes Feld, weil `eigenschaften` frei vom Nutzer
 * beschriftete Werte enthält und ein Verweis dort leicht überschrieben würde.
 */

import type { Punkt } from "./geo.ts";

export type Gewerk = "el" | "wa" | "fb" | "lu";

/** Reihenfolge der Gewerke in Listen und Auswertung. */
export const GEWERK_REIHENFOLGE: readonly Gewerk[] = ["el", "wa", "fb", "lu"];

export const INST_PUNKT = "inst_punkt";
export const INST_LEITUNG = "inst_leitung";
export const INST_HEIZKREIS = "inst_heizkreis";

/** Elementtypen dieses Moduls. */
export const INST_TYPEN: readonly string[] = [INST_PUNKT, INST_LEITUNG, INST_HEIZKREIS];

/** Frei belegbare Eigenschaften; Schlüssel wie im Katalog (`Feld.key`) oder eigene. */
export type Eigenschaften = Record<string, string | number | null>;

/** Typ `inst_punkt`: Symbol an einer Stelle. */
export interface InstPunktData {
  geschossId: string;
  gewerk: Gewerk;
  /** Kennung der Art aus dem Katalog. */
  art: string;
  name: string;
  x: number;
  y: number;
  winkel_grad?: number;
  /** Montagehöhe über dem Boden. */
  hoehe_cm?: number | null;
  /** Fest zugeordneter Raum; fehlt er, wird der Raum aus der Lage bestimmt. */
  raumKey?: string | null;
  /** Stromkreis, Heizkreis oder Strang – freie Bezeichnung. */
  kreis?: string | null;
  eigenschaften: Eigenschaften;
  materialId?: string | null;
  notiz?: string;
}

/** Typ `inst_leitung`: Leitung, Rohr oder Kanal als Linienzug. */
export interface InstLeitungData {
  geschossId: string;
  gewerk: Gewerk;
  art: string;
  name: string;
  /** Mindestens 2 Punkte. */
  punkte: Punkt[];
  /**
   * Höhe je Stützpunkt über dem Boden des Geschosses, gleiche Reihenfolge wie `punkte`.
   * null oder fehlend = keine Höhe eingetragen (Abschnitte daran zählen nur im Plan).
   * Ein senkrechtes Stück sind zwei aufeinanderfolgende Punkte an derselben Stelle mit
   * verschiedener Höhe. Rechnung siehe rechnen.ts (`leitungLaenge`).
   */
  hoehen_cm?: (number | null)[] | null;
  /** Freie Angabe, z. B. "im Estrich". */
  verlegung?: string | null;
  /** Freie Angabe des Nutzers. */
  dimension?: string | null;
  kreis?: string | null;
  /** Längenzuschlag; wird nur gerechnet, wenn der Nutzer einen einträgt. */
  zuschlag_prozent?: number | null;
  /** Zusätzliche senkrechte Länge, z. B. Steigleitung. */
  senkrecht_cm?: number | null;
  eigenschaften: Eigenschaften;
  materialId?: string | null;
  notiz?: string;
}

export type HeizkreisMuster = "maeander" | "schnecke";

/** Typ `inst_heizkreis`: Fußbodenheizkreis als Fläche. */
export interface InstHeizkreisData {
  geschossId: string;
  gewerk: "fb";
  name: string;
  /** Vieleck, z. B. ein Raum oder ein Teil davon. */
  flaeche: Punkt[];
  raumKey?: string | null;
  /** Ohne Verlegeabstand wird nichts gerechnet. */
  verlegeabstand_cm: number | null;
  /** Abstand der Rohre vom Rand der Fläche; leer = 0. */
  randabstand_cm: number | null;
  muster: HeizkreisMuster;
  /** Richtung der Bahnen gegen die x-Achse. */
  winkel_grad: number;
  /** Punkt am Verteiler. */
  anschluss: Punkt | null;
  /** Frei gezeichneter Weg vom Kreis zum Verteiler; leer = gerade Linie zum Anschluss. */
  zuleitung: Punkt[];
  eigenschaften: Eigenschaften;
  /** Verweis auf das Rohr in der Bibliothek. */
  materialId?: string | null;
  notiz?: string;
}

/** Ein Installationselement, wie es die Auswertung erwartet (passt zu ElementRecord). */
export type InstElement =
  | { id: string; type: typeof INST_PUNKT; data: InstPunktData }
  | { id: string; type: typeof INST_LEITUNG; data: InstLeitungData }
  | { id: string; type: typeof INST_HEIZKREIS; data: InstHeizkreisData };

/** Filtert aus beliebigen Elementen die der Installation heraus. */
export function instElemente(elemente: readonly { id: string; type: string; data: unknown }[]): InstElement[] {
  return elemente.filter((e) => INST_TYPEN.includes(e.type)) as InstElement[];
}

/** Ein Raum als Vieleck, gegen den Punkte und Leitungen geprüft werden. */
export interface RaumFlaeche {
  key: string;
  name: string;
  punkte: Punkt[];
  /** Wenn gesetzt, gilt der Raum nur für Elemente dieses Geschosses. */
  geschossId?: string;
}
