import type { Form } from "../ausbau/form.ts";
/**
 * Datenformen der Skizzen-Elemente (Zeichenkern).
 *
 * Jedes Skizzen-Element ist ein einzeln gespeichertes Element (Hülle siehe
 * shared/element.ts) mit `type` (eine der Konstanten unten) und `data`
 * (eines der Interfaces unten). Alle tragen `geschossId`: jedes Geschoss ist
 * eine eigene Skizze und wird einzeln gelöst.
 *
 * Einheiten und Achsen
 * - Längen in cm, Winkel in Grad.
 * - Die y-Achse zeigt nach UNTEN (Bildschirm). Daraus folgt überall im Kern:
 *   - Richtungswinkel = atan2(dy, dx); 0° zeigt nach rechts, +90° nach unten.
 *     Positive Winkel drehen auf dem Bildschirm IM Uhrzeigersinn.
 *   - Normale einer Linie a→b: n = (-dy, dx) / Länge. Auf dem Bildschirm liegt
 *     n RECHTS der Laufrichtung a→b. `seite = 1` meint diese Seite, `-1` die linke.
 *   - Vorzeichenbehaftete Polygonfläche (Schuhband) ist positiv, wenn das
 *     Polygon auf dem Bildschirm im Uhrzeigersinn umlaufen wird.
 */

export const PUNKT = "punkt";
export const LINIE = "linie";
export const BEDINGUNG = "bedingung";
export const MASS = "mass";
export const OEFFNUNG = "oeffnung";
export const OBJEKT = "objekt";
export const RAUM = "raum";

/** Alle Typen, die zur Skizze eines Geschosses gehören. */
export const SKIZZEN_TYPEN: readonly string[] = [PUNKT, LINIE, BEDINGUNG, MASS, OEFFNUNG, OBJEKT, RAUM];

/** Element ohne Verwaltungsfelder; ElementRecord und ElementExport passen darauf. */
export interface SkizzenElement<T = unknown> {
  id: string;
  type: string;
  data: T;
}

export interface PunktData {
  geschossId: string;
  x: number;
  y: number;
}

export type LinienArt = "wand" | "hilfslinie";
export type WandBezug = "innen" | "achse" | "aussen";

/**
 * Wand-Eigenschaften einer Linie. Die gezeichnete Linie IST die Bezugslinie.
 *
 * `seite` zeigt von der Innenkante zur Außenkante der Wand, ausgedrückt über
 * die Normale n der Linie (n liegt auf dem Bildschirm rechts von a→b):
 * Richtung nach außen = n * seite. Der Wandkörper liegt, gemessen entlang
 * dieser Richtung, bei
 *   - bezug "innen":  0 … dicke      (Linie = Innenkante des Raums, Standard)
 *   - bezug "achse":  -dicke/2 … +dicke/2
 *   - bezug "aussen": -dicke … 0     (Linie = Außenkante)
 * Die Leertaste kehrt `seite` um.
 */
export interface WandData {
  dicke_cm: number;
  /** null = Raumhöhe des Geschosses. */
  hoehe_cm: number | null;
  bezug: WandBezug;
  seite: 1 | -1;
  name?: string;
}

export interface LinieData {
  geschossId: string;
  /** Punkt-id des Anfangs. */
  a: string;
  /** Punkt-id des Endes. */
  b: string;
  art: LinienArt;
  /** Nur bei art "wand". */
  wand?: WandData;
}

export type BedingungArt =
  | "waagrecht"
  | "senkrecht"
  | "parallel"
  | "rechtwinklig"
  | "deckungsgleich"
  | "punkt_auf_linie"
  | "gleich_lang"
  | "mittig"
  | "symmetrisch"
  | "fest";

/**
 * Bedingung zwischen Elementen. Reihenfolge von `refs` je Art:
 *   waagrecht        [linie]  oder  [punkt, punkt]
 *   senkrecht        [linie]  oder  [punkt, punkt]
 *   parallel         [linie, linie]
 *   rechtwinklig     [linie, linie]
 *   deckungsgleich   [punkt, punkt]
 *   punkt_auf_linie  [punkt, linie]        (auf der Geraden durch die Linie; "fluchtend")
 *   gleich_lang      [linie, linie]
 *   mittig           [punkt, linie]        (Punkt ist Mittelpunkt der Linie)
 *   symmetrisch      [punkt, punkt, linie] (die Linie ist die Spiegelachse)
 *   fest             [punkt]  oder  [linie] (hält die aktuelle Lage fest)
 */
export interface BedingungData {
  geschossId: string;
  art: BedingungArt;
  refs: string[];
  /** true = beim Zeichnen automatisch gesetzt. */
  auto?: boolean;
}

export type MassArt = "laenge" | "abstand" | "winkel";

/**
 * Maß. Reihenfolge von `refs` je Art:
 *   laenge   [linie]                 Länge der Linie in cm
 *   abstand  [punkt, punkt]          Abstand in cm
 *            [punkt, linie]          senkrechter Abstand zur Geraden durch die Linie, ohne Vorzeichen
 *            [linie, linie]          Abstand des Anfangspunkts der ersten Linie zur Geraden durch die
 *                                    zweite (für parallele Linien der Linienabstand; parallel wird
 *                                    dabei NICHT erzwungen)
 *   winkel   [linie, linie]          Drehung von Richtung a→b der ersten zur Richtung a→b der zweiten
 *                                    Linie in Grad, Bereich (-180, 180]; positiv = auf dem Bildschirm
 *                                    im Uhrzeigersinn (y zeigt nach unten)
 * `treibend: false` = reines Anzeigemaß; `wert` ist dann nur der zuletzt
 * angezeigte Stand, maßgeblich ist `massIstwert()` aus constraints.ts.
 */
export interface MassData {
  geschossId: string;
  art: MassArt;
  refs: string[];
  wert: number;
  treibend: boolean;
  /** Lage der Maßlinie: senkrechter Abstand zur gemessenen Strecke in cm (Vorzeichen = Seite der Normalen). */
  versatz?: number;
}

export type OeffnungArt = "tuer" | "fenster";

/**
 * Tür oder Fenster. Hängt an der Wand und wandert mit: gespeichert ist nur
 * der Abstand vom Wandanfang (Punkt a der Linie) entlang der Bezugslinie bis
 * zur näheren Öffnungskante. Ändert sich die Wand, bleibt dieser Abstand.
 */
export interface OeffnungData {
  geschossId: string;
  wandId: string;
  art: OeffnungArt;
  abstand_cm: number;
  breite_cm: number;
  hoehe_cm: number | null;
  bruestung_cm: number | null;
  /**
   * Aufschlag: 0 = keiner (Fenster, Durchgang); 1 = Flügel schlägt zur Seite
   * der Normalen n auf (rechts von a→b), -1 = zur anderen Seite.
   */
  aufschlag: -1 | 0 | 1;
  name?: string;
}

export type ObjektArt = "moebel" | "treppe" | "kamin" | "schacht";

export interface ObjektData {
  geschossId: string;
  art: ObjektArt;
  name: string;
  /** Mitte des Objekts. */
  x: number;
  y: number;
  /** Ausdehnung entlang der eigenen x-Achse (bei Winkel 0 waagrecht). */
  breite_cm: number;
  tiefe_cm: number;
  /**
   * Drehwinkel in Grad, positiv im Uhrzeigersinn (Bildschirm). Ohne
   * `bezugWandId` absolut (0° = Breite waagrecht), mit `bezugWandId` relativ
   * zur Richtung a→b dieser Wand; das Objekt dreht dann mit der Wand mit.
   */
  winkel_grad: number;
  bezugWandId?: string;
  /**
   * Nur Möbel aus der Bibliothek (shared/einrichtung.ts): Kennung des Eintrags, aus dem das
   * Möbel gesetzt wurde. Nur ein Merker – Name, Maße und Symbol sind beim Setzen kopiert und
   * ändern sich nicht mit dem Eintrag; fehlt der Eintrag später, bleibt das Möbel.
   */
  vorlageId?: string;
  /** Zeichen der Draufsicht (`EinrichtungSymbol`); fehlt es, nur der Umriss. Gilt nur für Art "moebel". */
  symbol?: string;
  /** Höhe in cm für die 3D-Ansicht; fehlt sie, gilt die Darstellungshöhe der Art. */
  hoehe_cm?: number | null;
  /** 3D-Form aus der Vorlage der Bibliothek (Störkonturen, shared/ausbau/form.ts); fehlt sie: Block. */
  form?: Form | null;
}

/**
 * Raum. Räume werden aus geschlossenen Wandzügen ERKANNT (rooms.ts);
 * gespeichert wird nur, was der Nutzer vergibt.
 *
 * Dauerhafte Raum-Kennung ist die id dieses Elements: Alles, was am Raum
 * hängt (`raum_daten`, `flaeche`, Installation), verweist mit `raumKey` auf
 * sie – nicht mehr auf die Wandmenge (siehe rooms.ts, Abschnitt
 * Raum-Identität, und shared/raum/identitaet.ts für die Übernahme alter Daten).
 *
 * `wandIds` (zuletzt bekannte begrenzende Wände) und `anker` (Punkt im
 * Rauminneren) dienen nur dazu, das Element seinem erkannten Raum wieder
 * zuzuordnen (`ordneRaeume()`): erst gleiche Wandmenge, sonst nach Überdeckung
 * der Wandmengen und Anker im Raum. Beide werden nach jeder gelungenen
 * Zuordnung nachgeführt (`pflegeRaumElement`); `name` darf leer sein
 * (unbenannter Raum mit gespeicherten Daten).
 */
export interface RaumData {
  geschossId: string;
  name: string;
  wandIds: string[];
  anker?: { x: number; y: number };
}

export type PunktElement = SkizzenElement<PunktData>;
export type LinieElement = SkizzenElement<LinieData>;
export type BedingungElement = SkizzenElement<BedingungData>;
export type MassElement = SkizzenElement<MassData>;
export type OeffnungElement = SkizzenElement<OeffnungData>;
export type ObjektElement = SkizzenElement<ObjektData>;
export type RaumElement = SkizzenElement<RaumData>;

/** Vorgabe für eine neue Wand; die Dicke ist nur ein Startwert für die Eingabe. */
export const STANDARD_WAND: Readonly<WandData> = { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: 1 };

/** Ids, auf die ein Element verweist (für Löschen mit Abhängigen und für den Verlauf). */
export function referenzenVon(type: string, data: unknown): string[] {
  if (typeof data !== "object" || data === null) return [];
  const d = data as Record<string, unknown>;
  const str = (v: unknown): string[] => (typeof v === "string" ? [v] : []);
  switch (type) {
    case LINIE:
      return [...str(d.a), ...str(d.b)];
    case BEDINGUNG:
    case MASS:
      return Array.isArray(d.refs) ? d.refs.filter((r): r is string => typeof r === "string") : [];
    case OEFFNUNG:
      return str(d.wandId);
    case OBJEKT:
      return str(d.bezugWandId);
    default:
      return [];
  }
}
