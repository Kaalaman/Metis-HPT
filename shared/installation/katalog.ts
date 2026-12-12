/**
 * Katalog der Installation: je Gewerk die angebotenen Arten mit Anzeigename,
 * Symbol und Eigenschaftsfeldern.
 *
 * Bewusst OHNE Vorgabewerte für technische Größen: alle Felder starten leer.
 * Die Symbole sind schlichte, unterscheidbare Zeichen und KEINE normgerechte
 * Darstellung.
 */

import type { Eigenschaften, Gewerk } from "./model.ts";
import { GEWERK_REIHENFOLGE } from "./model.ts";

export interface GewerkInfo {
  kennung: Gewerk;
  name: string;
  /** Name der CSS-Variable für die Linienfarbe, z. B. "--g-el". */
  farbe: string;
}

export const GEWERKE: Readonly<Record<Gewerk, GewerkInfo>> = {
  el: { kennung: "el", name: "Elektro", farbe: "--g-el" },
  wa: { kennung: "wa", name: "Wasser", farbe: "--g-wa" },
  fb: { kennung: "fb", name: "Fußbodenheizung", farbe: "--g-fb" },
  lu: { kennung: "lu", name: "Lüftung", farbe: "--g-lu" },
};

/* ---------- Eigenschaftsfelder ---------- */

export type FeldArt = "text" | "zahl" | "auswahl";

export interface Feld {
  /** Schlüssel in `eigenschaften`. */
  key: string;
  /** Beschriftung. */
  name: string;
  art: FeldArt;
  /** Einheit zur Anzeige, nur bei Zahlen. */
  einheit?: string;
  /** Nur bei art "auswahl". */
  optionen?: readonly string[];
}

const T = (key: string, name: string): Feld => ({ key, name, art: "text" });
const Z = (key: string, name: string, einheit?: string): Feld =>
  einheit === undefined ? { key, name, art: "zahl" } : { key, name, art: "zahl", einheit };
const A = (key: string, name: string, optionen: readonly string[]): Feld => ({ key, name, art: "auswahl", optionen });

/* ---------- Symbole ---------- */

/**
 * Füllung einer Form: "keine" = nur Umriss, "flaeche" = Hintergrundfarbe der Karte
 * (deckt die Unterlage ab), "gewerk" = volle Gewerkfarbe, "gewerk_hell" = Gewerkfarbe
 * stark aufgehellt (im Entwurf fill-opacity .18).
 */
export type Fuellung = "keine" | "flaeche" | "gewerk" | "gewerk_hell";

/** Baustein eines Symbols im Feld 40×40 um den Nullpunkt (−20 … 20). Umriss immer in Gewerkfarbe. */
export type SymbolForm =
  | { form: "kreis"; cx: number; cy: number; r: number; fuellung?: Fuellung }
  | { form: "rechteck"; x: number; y: number; b: number; h: number; rx?: number; fuellung?: Fuellung }
  | { form: "linie"; x1: number; y1: number; x2: number; y2: number; gestrichelt?: boolean }
  | { form: "pfad"; d: string; fuellung?: Fuellung };

const K = (cx: number, cy: number, r: number, fuellung: Fuellung = "flaeche"): SymbolForm => ({ form: "kreis", cx, cy, r, fuellung });
const R = (x: number, y: number, b: number, h: number, fuellung: Fuellung = "flaeche", rx = 0): SymbolForm => ({
  form: "rechteck",
  x,
  y,
  b,
  h,
  rx,
  fuellung,
});
const L = (x1: number, y1: number, x2: number, y2: number): SymbolForm => ({ form: "linie", x1, y1, x2, y2 });
const P = (d: string, fuellung: Fuellung = "keine"): SymbolForm => ({ form: "pfad", d, fuellung });

/** Symbolgeometrie je Symbolkennung. */
export const SYMBOLE: Readonly<Record<string, readonly SymbolForm[]>> = {
  /* Elektro */
  steckdose: [K(0, 0, 10), L(-10, 0, 10, 0)],
  schalter: [R(-9, -9, 18, 18), L(0, 0, 9, -9)],
  leuchte: [K(0, 0, 14), L(-10, -10, 10, 10), L(10, -10, -10, 10)],
  wandauslass: [P("M-12 6A12 12 0 0 1 12 6Z", "flaeche"), L(0, 6, 0, -6)],
  unterverteilung: [R(-18, -14, 36, 28, "gewerk_hell", 3)],
  zaehlerschrank: [R(-18, -14, 36, 28, "gewerk_hell", 3), K(0, 0, 8)],
  netzwerkdose: [R(-10, -10, 20, 20), L(-10, -10, 10, 10), L(10, -10, -10, 10)],
  rauchmelder: [K(0, 0, 13), K(0, 0, 5, "gewerk")],
  herdanschluss: [R(-12, -12, 24, 24), K(0, 0, 6, "gewerk")],
  /* Wasser */
  hausanschluss: [R(-18, -14, 36, 28, "gewerk_hell", 3), L(-18, 0, 18, 0)],
  entnahmestelle: [K(0, 0, 11, "gewerk")],
  wc: [R(-10, -18, 20, 10), P("M-10 -8H10V2A10 10 0 0 1 -10 2Z", "flaeche")],
  waschtisch: [P("M-16 -8H16V0A16 16 0 0 1 -16 0Z", "flaeche"), K(0, 0, 3, "gewerk")],
  dusche: [R(-16, -16, 32, 32), L(-16, -16, 16, 16), K(0, 0, 3, "gewerk")],
  badewanne: [R(-19, -11, 38, 22, "flaeche", 3), R(-14, -6, 28, 12, "keine", 6)],
  spuele: [R(-18, -10, 36, 20), R(-14, -6, 14, 12, "keine"), L(4, -6, 14, -6)],
  waschmaschine: [R(-14, -14, 28, 28), K(0, 2, 8, "keine")],
  aussenzapfstelle: [K(0, 0, 11), L(0, -11, 0, 11), L(-11, 0, 11, 0)],
  warmwasserbereiter: [K(0, 0, 15, "gewerk_hell"), P("M-8 3L-3 -4L3 4L8 -3")],
  /* Fußbodenheizung */
  heizkreisverteiler: [R(-18, -10, 36, 20, "gewerk_hell", 3), L(-10, 10, -10, 18), L(0, 10, 0, 18), L(10, 10, 10, 18)],
  raumthermostat: [R(-9, -11, 18, 22, "flaeche", 3), K(0, 3, 3, "gewerk")],
  heizkreis: [P("M-14 -12H14V-4H-14V4H14V12H-14")],
  /* Lüftung */
  lueftungsgeraet: [R(-18, -14, 36, 28, "gewerk_hell", 3), L(-18, -14, 18, 14), L(18, -14, -18, 14)],
  zuluftventil: [K(0, 0, 15), L(-10, 10, 10, -10)],
  abluftventil: [K(0, 0, 15), L(-10, 10, 10, -10), L(-10, -10, 10, 10)],
  durchlass: [R(-14, -14, 28, 28), L(-14, -5, 14, -5), L(-14, 5, 14, 5)],
  luftverteiler: [R(-18, -8, 36, 16, "gewerk_hell", 3), K(-9, 0, 3, "gewerk"), K(0, 0, 3, "gewerk"), K(9, 0, 3, "gewerk")],
  /* Leitungen (für Werkzeugleiste und Legende) */
  linie: [L(-18, 0, 18, 0)],
  linie_gestrichelt: [{ form: "linie", x1: -18, y1: 0, x2: 18, y2: 0, gestrichelt: true }],
};

/* ---------- Arten ---------- */

/** Wie eine Art gezeichnet und gespeichert wird: als `inst_punkt`, `inst_leitung` oder `inst_heizkreis`. */
export type ArtForm = "punkt" | "leitung" | "heizkreis";

export interface KatalogArt {
  /** Eindeutige Kennung, wird im Element als `art` gespeichert. */
  kennung: string;
  gewerk: Gewerk;
  name: string;
  form: ArtForm;
  /** Schlüssel in SYMBOLE. */
  symbol: string;
  /** Nur für Leitungen von Bedeutung: gestrichelt zeichnen. */
  gestrichelt: boolean;
  /** Felder für `eigenschaften`; alle starten leer. */
  felder: readonly Feld[];
  /** Feldschlüssel, nach denen die Auswertung zusätzlich getrennt zählt (z. B. Ausführung). */
  unterscheidend: readonly string[];
  /** Nur Leitungen: zwei Rohre (Vorlauf und Rücklauf) nebeneinander um den Linienzug. */
  paar?: boolean;
}

function punkt(gewerk: Gewerk, kurz: string, name: string, symbol: string, felder: Feld[] = [], unterscheidend: string[] = []): KatalogArt {
  return { kennung: `${gewerk}_${kurz}`, gewerk, name, form: "punkt", symbol, gestrichelt: false, felder, unterscheidend };
}
function leitung(gewerk: Gewerk, kurz: string, name: string, gestrichelt: boolean, felder: Feld[] = []): KatalogArt {
  return {
    kennung: `${gewerk}_${kurz}`,
    gewerk,
    name,
    form: "leitung",
    symbol: gestrichelt ? "linie_gestrichelt" : "linie",
    gestrichelt,
    felder,
    unterscheidend: [],
  };
}

const ROHR = (): Feld[] => [T("werkstoff", "Werkstoff"), T("daemmung", "Dämmung")];
// Querschnitt und Maße eines Kanals kommen aus dem Leitungsmaß des Materials (Bibliothek).
const KANAL = (): Feld[] => [T("werkstoff", "Werkstoff"), T("daemmung", "Dämmung")];
const VENTIL = (): Feld[] => [Z("volumenstrom", "Volumenstrom", "m³/h"), A("einbauort", "Einbauort", ["Decke", "Wand", "Boden"])];

export const ARTEN: readonly KatalogArt[] = [
  /* Elektro */
  punkt("el", "steckdose", "Steckdose", "steckdose", [A("ausfuehrung", "Ausführung", ["einfach", "doppelt", "dreifach"]), T("programm", "Schalterprogramm")], ["ausfuehrung"]),
  punkt("el", "schalter", "Schalter", "schalter", [A("schalterart", "Art", ["Aus", "Wechsel", "Kreuz", "Taster", "Dimmer"]), T("schaltet", "schaltet"), T("programm", "Schalterprogramm")], ["schalterart"]),
  punkt("el", "leuchte", "Leuchte / Deckenauslass", "leuchte", [Z("leistung", "Leistung", "W"), T("leuchtmittel", "Leuchtmittel")]),
  punkt("el", "wandauslass", "Wandauslass", "wandauslass", [T("zweck", "Zweck"), Z("leistung", "Leistung", "W")]),
  punkt("el", "unterverteilung", "Unterverteilung", "unterverteilung", [Z("reihen", "Reihen"), T("ausstattung", "Ausstattung")]),
  punkt("el", "zaehlerschrank", "Zählerschrank", "zaehlerschrank", [Z("zaehlerplaetze", "Zählerplätze"), T("ausstattung", "Ausstattung")]),
  punkt("el", "netzwerkdose", "Netzwerkdose", "netzwerkdose", [A("ausfuehrung", "Ausführung", ["einfach", "doppelt"]), T("kategorie", "Kategorie")], ["ausfuehrung"]),
  punkt("el", "rauchmelder", "Rauchmelder", "rauchmelder", [A("versorgung", "Versorgung", ["Batterie", "Netz"]), A("vernetzung", "Vernetzung", ["keine", "Funk", "Draht"])]),
  punkt("el", "herdanschluss", "Herdanschluss", "herdanschluss", [Z("leistung", "Leistung", "kW"), T("absicherung", "Absicherung")]),
  leitung("el", "leitung", "Leitung", false, [T("leitungstyp", "Leitungstyp"), T("absicherung", "Absicherung")]),
  leitung("el", "leerrohr", "Leerrohr", true, [T("zweck", "Zweck")]),

  /* Wasser */
  punkt("wa", "hausanschluss", "Hausanschluss", "hausanschluss", [T("nennweite", "Nennweite"), A("druckminderer", "Druckminderer", ["ja", "nein"]), T("filter", "Filter")]),
  punkt("wa", "entnahmestelle", "Entnahmestelle", "entnahmestelle", [A("anschluss", "Anschluss", ["Kalt", "Warm", "Kalt und Warm"]), T("zweck", "Zweck")], ["anschluss"]),
  punkt("wa", "wc", "WC", "wc", [A("montage", "Montage", ["wandhängend", "bodenstehend"]), T("spuelung", "Spülung")]),
  punkt("wa", "waschtisch", "Waschtisch", "waschtisch", [Z("breite", "Breite", "cm"), T("armatur", "Armatur")]),
  punkt("wa", "dusche", "Dusche", "dusche", [Z("breite", "Breite", "cm"), Z("tiefe", "Tiefe", "cm"), T("ablauf", "Ablauf"), T("armatur", "Armatur")]),
  punkt("wa", "badewanne", "Badewanne", "badewanne", [Z("laenge", "Länge", "cm"), Z("breite", "Breite", "cm"), T("armatur", "Armatur")]),
  punkt("wa", "spuele", "Spüle", "spuele", [Z("breite", "Breite", "cm"), T("armatur", "Armatur")]),
  punkt("wa", "waschmaschine", "Waschmaschine", "waschmaschine", [T("anschluss", "Anschluss")]),
  punkt("wa", "aussenzapfstelle", "Außenzapfstelle", "aussenzapfstelle", [A("frostsicher", "Frostsicher", ["ja", "nein"])]),
  punkt("wa", "warmwasserbereiter", "Warmwasserbereiter", "warmwasserbereiter", [T("bauart", "Bauart"), Z("inhalt", "Inhalt", "l"), Z("leistung", "Leistung", "kW")]),
  leitung("wa", "kaltwasser", "Leitung Kaltwasser", false, ROHR()),
  leitung("wa", "warmwasser", "Leitung Warmwasser", true, ROHR()),
  leitung("wa", "zirkulation", "Zirkulation", true, ROHR()),
  leitung("wa", "abwasser", "Abwasserleitung", false, [T("werkstoff", "Werkstoff"), Z("gefaelle", "Gefälle", "%")]),
  leitung("wa", "fallrohr", "Fallrohr", false, [T("werkstoff", "Werkstoff"), T("entlueftung", "Entlüftung")]),

  /* Fußbodenheizung */
  punkt("fb", "verteiler", "Heizkreisverteiler", "heizkreisverteiler", [Z("heizkreise", "Heizkreise"), Z("vorlauftemperatur", "Vorlauftemperatur", "°C")]),
  {
    kennung: "fb_heizkreis",
    gewerk: "fb",
    name: "Heizkreis",
    form: "heizkreis",
    symbol: "heizkreis",
    gestrichelt: false,
    felder: [T("rohr", "Rohr"), T("system", "Verlegesystem")],
    unterscheidend: [],
  },
  punkt("fb", "raumthermostat", "Raumthermostat", "raumthermostat", [A("anbindung", "Anbindung", ["Draht", "Funk"]), T("regelt", "regelt")]),
  { ...leitung("fb", "zuleitung", "Zuleitung", false, ROHR()), paar: true },

  /* Lüftung */
  punkt("lu", "geraet", "Lüftungsgerät", "lueftungsgeraet", [Z("nennvolumenstrom", "Nennvolumenstrom", "m³/h"), A("waermerueckgewinnung", "Wärmerückgewinnung", ["ja", "nein"])]),
  punkt("lu", "zuluftventil", "Zuluftventil", "zuluftventil", VENTIL()),
  punkt("lu", "abluftventil", "Abluftventil", "abluftventil", VENTIL()),
  punkt("lu", "durchlass", "Außenluft-/Fortluftdurchlass", "durchlass", [A("luftart", "Luftart", ["Außenluft", "Fortluft"]), A("einbauort", "Einbauort", ["Wand", "Dach"])], ["luftart"]),
  punkt("lu", "verteiler", "Verteiler", "luftverteiler", [Z("anschluesse", "Anschlüsse")]),
  leitung("lu", "kanal_zuluft", "Kanal Zuluft", false, KANAL()),
  leitung("lu", "kanal_abluft", "Kanal Abluft", true, KANAL()),
  leitung("lu", "kanal_aussenluft", "Kanal Außenluft", false, KANAL()),
  leitung("lu", "kanal_fortluft", "Kanal Fortluft", true, KANAL()),
];

const NACH_KENNUNG: ReadonlyMap<string, KatalogArt> = new Map(ARTEN.map((a) => [a.kennung, a]));

/** Art zu einer Kennung; `undefined`, wenn die Kennung nicht im Katalog steht. */
export function artVon(kennung: string): KatalogArt | undefined {
  return NACH_KENNUNG.get(kennung);
}

/** Alle Arten eines Gewerks in Katalogreihenfolge, wahlweise nur einer Form. */
export function artenVon(gewerk: Gewerk, form?: ArtForm): KatalogArt[] {
  return ARTEN.filter((a) => a.gewerk === gewerk && (form === undefined || a.form === form));
}

/** Kennung der Art "Heizkreis" (Elemente vom Typ `inst_heizkreis` haben kein eigenes `art`-Feld). */
export const ART_HEIZKREIS = "fb_heizkreis";

/** Leere Eigenschaften einer Art: alle Felder des Katalogs mit `null`. */
export function leereEigenschaften(kennung: string): Eigenschaften {
  const e: Eigenschaften = {};
  for (const f of artVon(kennung)?.felder ?? []) e[f.key] = null;
  return e;
}

/** Stelle einer Art in der Sortierung der Auswertung (Gewerk, dann Katalogreihenfolge). */
export function artRang(gewerk: Gewerk, kennung: string): number {
  const i = ARTEN.findIndex((a) => a.kennung === kennung);
  return GEWERK_REIHENFOLGE.indexOf(gewerk) * 1000 + (i < 0 ? 999 : i);
}
