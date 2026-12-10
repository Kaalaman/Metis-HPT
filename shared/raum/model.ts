/**
 * Gespeicherte Datenformen für Räume und ihre Flächen (Element-`type` + `data`,
 * Hülle siehe shared/element.ts).
 *
 * Die Flächen selbst (Boden, Wände, Decken) werden NICHT gespeichert, sondern bei
 * jedem Aufruf aus dem Raum-Vieleck abgeleitet (flaechen.ts). Gespeichert wird nur,
 * was der Nutzer festgelegt hat: Decke des Raums (`raum_daten`) und je Fläche
 * Aufbau, Aussparungen, Verlegepläne (`flaeche`).
 *
 * Längen in cm, Punkte als { x, y }, y nach unten wie am Bildschirm.
 */

import type { Punkt } from "./poly.ts";

export const RAUM_DATEN = "raum_daten";
export const FLAECHE = "flaeche";

/** Elementtypen dieses Moduls. */
export const RAUM_TYPEN: readonly string[] = [RAUM_DATEN, FLAECHE];

/** Ein Punkt des Querschnitts durch den Raum. */
export interface ProfilPunkt {
  /** Abstand von der Bezugslinie, quer zu ihr gemessen. */
  abstand_cm: number;
  /** Deckenhöhe über dem Boden an dieser Stelle. */
  hoehe_cm: number;
}

/**
 * Deckenprofil: Querschnitt durch den Raum, quer zur Bezugslinie.
 * Die Höhe ändert sich nur quer zur Bezugslinie; entlang der Bezugslinie
 * (in der Regel die Traufwand) ist sie gleich. So bleibt jede Deckenfläche eben,
 * auch wenn die Wände schief stehen.
 */
export interface Deckenprofil {
  /** Bezugslinie im Grundriss (Geschoss-Koordinaten). Nur die Richtung und die Lage zählen, nicht die Länge. */
  bezug: { a: Punkt; b: Punkt };
  /**
   * Querschnitt, aufsteigend nach Abstand. Der erste Punkt hat Abstand 0 (Höhe an
   * der Bezugslinie). Mindestens 2 Punkte. Ein innerer Punkt = First oder Knick,
   * zwei innere Punkte mit gleicher Höhe = waagrechtes Stück.
   * Außerhalb des beschriebenen Bereichs gilt die Höhe des nächstliegenden Endpunkts.
   */
  punkte: ProfilPunkt[];
  /**
   * Auf welcher Seite der Bezugslinie die Abstände positiv zählen.
   * 1 = in Blickrichtung a → b rechts am Bildschirm (y nach unten), -1 = links.
   * Fehlt die Angabe, gilt die Seite, auf der der Schwerpunkt des Raums liegt.
   */
  seite?: 1 | -1 | null;
}

/**
 * RAUMBEZUG (`raumKey` in `raum_daten`, `flaeche` und in der Installation)
 * `raumKey` ist die dauerhafte Raum-id = id des Raum-Elements (Typ `raum`, shared/sketch/model.ts
 * `RaumData`: Name, zuletzt bekannte Wände, Ankerpunkt im Rauminneren). Die Zuordnung "erkannte
 * Raumfläche der Skizze ↔ Raum-Element" steht in shared/sketch/rooms.ts (`ordneRaeume`).
 * Früher stand hier die sortierte Liste der Wand-ids, mit "|" verbunden; solche Werte werden beim
 * Laden überführt (identitaet.ts). Ein Wert mit "|" ist immer ein alter Schlüssel, eine id enthält
 * nie "|".
 */

/** Typ `raum_daten`: Festlegungen zu einem Raum. */
export interface RaumDatenData {
  geschossId: string;
  /** Raum-id (id des Raum-Elements), siehe RAUMBEZUG oben. */
  raumKey: string;
  /** null = waagrechte Decke. */
  deckenprofil: Deckenprofil | null;
  /** Abweichende Raumhöhe bei waagrechter Decke; null/fehlt = Höhe des Geschosses. */
  hoehe_cm?: number | null;
}

/** Seite des umschließenden Rechtecks einer Fläche (x = 0, x = Breite, y = 0, y = Höhe). */
export type FlaechenRand = "links" | "rechts" | "oben" | "unten";

/**
 * Festes Maß einer Aussparung. Ecke i = `punkte[i]`, Kante i = `punkte[i]` → `punkte[(i + 1) % n]`.
 *  - "laenge":  Länge der Kante `kante`.
 *  - "abstand": Abstand der Ecke `ecke` von einer Seite des umschließenden Rechtecks der Fläche,
 *               senkrecht dazu gemessen ("unten" ist bei einer Wand der Boden).
 * Maßgeblich für die Rechnung sind immer die `punkte`. Die Maße halten die Form beim Bearbeiten
 * (Zeichenkern, shared/raum/skizze.ts): Wer eine Ecke zieht oder ein anderes Maß ändert, verletzt
 * sie nicht. Ändert sich die Fläche selbst (Wand wird länger), bleiben die Punkte stehen; ein Maß,
 * das dann nicht mehr stimmt, zeigt die Oberfläche an (`massIstwert` in aussparung.ts).
 */
export type AussparungMass = (
  | { id: string; art: "laenge"; kante: number; wert_cm: number }
  | { id: string; art: "abstand"; ecke: number; rand: FlaechenRand; wert_cm: number }
  /** Abstand zweier Ecken (Diagonale), vor allem beim Aufmaß: legt die Winkel eines Vierecks fest. */
  | { id: string; art: "diagonale"; von: number; bis: number; wert_cm: number }
) & {
  /**
   * Lage der Maßlinie in der Zeichnung: Abstand zur gemessenen Strecke in cm, rechts von der
   * Messrichtung positiv (wie `versatz` der Maße im Grundriss). Fehlt = Vorgabe (Kanten außen
   * neben dem Umriss, Diagonalen und Abstände auf der Messstrecke). Nur Darstellung.
   */
  versatz_cm?: number;
};

/**
 * Bedingung an die Form einer Aussparung (wie die Bedingungen des Grundrisses, nur mit Kanten-
 * nummern statt Element-ids): Kante `kante` liegt waagrecht/senkrecht bzw. rechtwinklig/parallel
 * zur Kante `zu`.
 */
export type AussparungBedingung =
  | { art: "waagrecht" | "senkrecht"; kante: number }
  | { art: "rechtwinklig" | "parallel"; kante: number; zu: number };

/**
 * Aussparung, die der Nutzer in eine Fläche gezeichnet hat (Kamin, Schacht, Nische ...).
 *
 * Die Form ist ein beliebiges einfaches Vieleck (`punkte`, mindestens 3 Ecken, ohne wiederholten
 * Schlusspunkt, Umlaufsinn beliebig). Eine rechteckige Aussparung ist ein Vieleck mit vier Ecken;
 * ältere Daten (nur `id`, `name`, `punkte`) gelten unverändert. `masse` und `bedingungen` sind
 * freiwillig und ändern die Rechnung nicht.
 */
export interface AussparungData {
  id: string;
  name: string;
  /** Vieleck in Flächenkoordinaten (siehe flaechen.ts, Abschnitt Koordinaten). */
  punkte: Punkt[];
  /** Feste Maße (Kantenlängen, Abstände zum Flächenrand). */
  masse?: AussparungMass[];
  /** Formbedingungen (waagrecht, senkrecht, rechtwinklig, parallel). */
  bedingungen?: AussparungBedingung[];
}

/**
 * Aufmaß einer Fläche: der vor Ort gemessene Umriss, der statt des aus dem Grundriss abgeleiteten
 * gilt – für Brutto, Netto, Verlegeplan und Mengen dieser Fläche. Grundriss, Rauminhalt und andere
 * Flächen bleiben unverändert.
 *
 * `punkte`, `masse`, `bedingungen` wie bei einer Aussparung (gleicher Zeichenkern, gleicher Löser);
 * dazu Diagonalen (`art: "diagonale"`). Koordinaten in den Flächenkoordinaten der Fläche.
 *
 * `grundlage`: der abgeleitete Umriss beim Anlegen (ohne `versatz`). Weicht der jetzige davon ab,
 * hat sich der Grundriss seitdem geändert: Das Aufmaß gilt weiter, die Fläche meldet das.
 *
 * Boden: Der gemessene Boden ist der Umriss des Raums für Wände, Decke und Rauminhalt
 * (shared/raum/flaechen.ts, `raumFlaechen`); der Grundriss selbst bleibt unverändert.
 *
 * `versatz`: Rückt eine Ecke beim Bearbeiten nach links oder oben über den Rand, wird die ganze
 * Fläche (Aufmaß und Aussparungen) so verschoben, dass wieder alle Koordinaten >= 0 sind; `versatz`
 * zählt diese Verschiebung gegenüber dem abgeleiteten Umriss. Fehlt er, ist er 0.
 */
/**
 * Bindung eines Linienendes an eine Ecke, wie ein gemeinsamer Punkt im Grundriss: `form` ist
 * "umriss", die Kennung einer Aussparung oder "hl:" + Kennung einer Hilfslinie (Ecke 0 = a, 1 = b).
 */
export interface LinienBezug {
  form: string;
  ecke: number;
}

/**
 * Hilfslinie einer Fläche: eine Strecke von a nach b, nur zum Messen und Fangen. Ein Ende mit
 * Bezug (`anA`, `anB`) folgt der Ecke, an der es beim Zeichnen eingerastet ist; a bzw. b halten
 * die zuletzt bekannte Lage (gilt, wenn es die Ecke nicht mehr gibt).
 */
export interface HilfslinieData {
  id: string;
  a: Punkt;
  b: Punkt;
  anA?: LinienBezug;
  anB?: LinienBezug;
}

export interface AufmassData {
  punkte: Punkt[];
  masse?: AussparungMass[];
  bedingungen?: AussparungBedingung[];
  grundlage: Punkt[];
  versatz?: { x: number; y: number };
  /**
   * Nur Boden: je Kante des Aufmaßes (punkte[j] → punkte[j+1]) der Index der Raumkante im Grundriss,
   * aus der sie hervorgeht. Eine eingefügte Ecke teilt eine Kante in zwei Stücke derselben Raumkante.
   * Fehlt die Liste und hat das Aufmaß so viele Ecken wie der Grundriss, gilt Kante j ↔ Kante j.
   */
  kanten?: number[];
}

/**
 * Typ `flaeche`: Festlegungen zu einer Fläche eines Raums. Wird erst angelegt,
 * wenn der Nutzer für die Fläche etwas festlegt.
 *
 * `flaecheKey` (gebildet in flaechen.ts):
 *   - "boden"
 *   - "decke:<abschnitt>"  Abschnitt des Deckenprofils: Index des ersten Profilpunkts
 *                          des Abschnitts ("decke:0", "decke:1" ...), "vor" / "nach" für
 *                          Raumteile außerhalb des Profils. Waagrechte Decke: "decke:0".
 *                          Zerfällt ein Abschnitt im Raum in mehrere getrennte Stücke:
 *                          "decke:1", "decke:1:1", "decke:1:2" ...
 *   - "wand:<wandId>"      wenn die Kante eine Wand hat; begrenzt dieselbe Wand den Raum
 *                          mit mehreren Kanten: "wand:<wandId>", "wand:<wandId>:1" ...
 *   - "wand:k<index>"      Kante ohne Wand (Kantenindex im Raum-Vieleck).
 *
 * Begründung: Der Schlüssel hängt an der id der Wand bzw. am Abschnitt des Profils,
 * nicht an Koordinaten oder an der Reihenfolge der Punkte. Er bleibt gleich, wenn
 * Punkte verschoben werden, wenn die Raumerkennung das Vieleck an einer anderen Ecke
 * beginnt oder wenn eine andere Wand geteilt wird. Der Kantenindex wäre das nicht.
 *
 * Wird die Wand selbst geteilt, behält ein Stück die Wand-id und damit den Schlüssel, das andere
 * bekommt einen neuen. Beide Wandflächen erben dann die Festlegungen der alten (erben.ts) und
 * tragen `neuPruefen: true`.
 */
export interface FlaecheData {
  geschossId: string;
  /** Raum-id (id des Raum-Elements), siehe RAUMBEZUG oben. */
  raumKey: string;
  flaecheKey: string;
  /** Aufbau aus der Bibliothek; null = noch keiner gewählt. */
  aufbauId: string | null;
  aussparungen: AussparungData[];
  /** Hilfslinien zum Messen und Fangen (Flächenkoordinaten wie Aussparungen); gehen in keine Rechnung ein. */
  hilfslinien?: HilfslinieData[];
  /** Aufmaß: gemessener Umriss statt des abgeleiteten; null/fehlt = Umriss aus dem Grundriss. */
  aufmass?: AufmassData | null;
  /** Verlegepläne je Plattenschicht; füllt Etappe 6. */
  verlegeplaene?: Record<string, unknown>;
  /**
   * true = "neu, bitte prüfen": Die Fläche ist durch eine Änderung am Grundriss entstanden oder
   * verändert worden (Wand geteilt) und hat ihre Festlegungen geerbt. Der Nutzer nimmt die Marke
   * in der Räume-Ansicht mit "geprüft" zurück (das Feld entfällt dann). Die Prüfliste der
   * Startseite zeigt solche Flächen.
   */
  neuPruefen?: boolean;
}
