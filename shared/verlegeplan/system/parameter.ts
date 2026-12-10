/**
 * Parameter der System-Verlegung (Plattenreihen mit Versatz, optional mit Leisten
 * zwischen den Reihen). Übernommen aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/), Block "floor";
 * hinter jedem Feld steht der Name im Original.
 *
 * Alle Längen in mm. Die Verlegung rechnet in "Verlegekoordinaten": u läuft entlang
 * der Plattenreihen (Plattenlänge), v quer dazu (Reihe für Reihe).
 */

/** Kante der Platten: Bei Nut und Feder passt ein Reststück nur mit der richtigen Seite, stumpfe Platten sind frei verwendbar. */
export type Kantenart = "nut-feder" | "stumpf";

/**
 * Richtung der Reihen in der Fläche.
 * "x": Reihen (Plattenlänge, Leisten) laufen entlang der x-Achse der Fläche, Reihe für Reihe in y.
 * "y": Reihen laufen entlang der y-Achse, Reihe für Reihe in x.
 * Original: `dielen` – dort ist die Richtung der DIELEN gemeint, die quer auf den Leisten liegen:
 * dielen "x" ⇒ Reihen entlang y, dielen "y" ⇒ Reihen entlang x (siehe `reihenrichtungAusDielen`).
 */
export type Reihenrichtung = "x" | "y";

export interface SystemParameter {
  // ---- Maße
  /** Platte: Deckmaß Länge. Original: plateL */
  plattenlaenge_mm: number;
  /** Platte: Deckmaß Breite (= Breite einer vollen Reihe). Original: plateW */
  plattenbreite_mm: number;
  /** Kante der Platten. Original: sys.butt (true = "stumpf") */
  kante: Kantenart;
  /** Leisten zwischen den Plattenreihen. Original: !sys.noStrips && stripW > 0 */
  mitLeisten: boolean;
  /** Leiste: Deckbreite (liegt als eigenes Band zwischen zwei Plattenreihen). Original: stripW */
  leistenbreite_mm: number;
  /** Leiste: Lieferlänge. Original: stripL */
  leistenlaenge_mm: number;

  // ---- Lage
  /** Richtung der Reihen. Original: dielen (umgekehrt, siehe oben) */
  reihenrichtung: Reihenrichtung;
  /** Verlegebeginn an der anderen Seite (v wird gespiegelt). Original: flip ("1") */
  beginnGegenueber: boolean;
  /** Randabstand der Platten rundum, auch um Aussparungen. Original: gap */
  randabstand_mm: number;
  /** Erste und letzte Plattenreihe gleich breit. Original: symm */
  randreihenGleich: boolean;
  /** Breite der ersten Plattenreihe (gilt nur ohne `randreihenGleich`). Original: firstRow */
  ersteReihe_mm: number;
  /** Mindestbreite der Anfangs- und Endreihe; 0 = keine Prüfung. Original: minEdgeRow */
  randreiheMindestbreite_mm: number;
  /** Erste Reihe automatisch so wählen, dass keine schmalen Streifen entstehen. Original: avoidNarrow */
  schmaleStreifenVermeiden: boolean;
  /** Mindest-Streifenbreite dafür. Original: narrowMin */
  mindestStreifenbreite_mm: number;

  // ---- Platten: Regeln
  /** Mindestlänge eines Plattenstücks in einer Reihe. Original: minPlate */
  plattenMindestlaenge_mm: number;
  /** Mindestversatz der Stoßfugen zur Vorreihe. Original: offPlate */
  plattenVersatz_mm: number;

  // ---- Leisten: Regeln
  /** Abstand der Leistenenden zur Wand. Original: stripWall */
  leistenWandabstand_mm: number;
  /** Stirnfuge zwischen zwei Leisten einer Reihe. Original: stripGap */
  leistenStossfuge_mm: number;
  /** Mindestlänge eines Leistenstücks. Original: minStrip */
  leistenMindestlaenge_mm: number;
  /** Mindestversatz der Leistenstöße zur vorhergehenden Leistenreihe. Original: offStrip */
  leistenVersatz_mm: number;

  // ---- Zuschnitt und Reste
  /** Breite des Sägeschnitts. Original: kerf */
  saegeschnitt_mm: number;
  /** Reststücke weiterverwenden. Original: reuse */
  resteNutzen: boolean;
  /** Stoßlage aller Reihen gemeinsam so wählen, dass weniger Platten nötig sind. Original: opt */
  optimieren: boolean;
  /** Dasselbe für die Leisten. Original: optStrip */
  leistenOptimieren: boolean;
  /** Randreihen mit Teilbreite aus dem gemeinsamen Restepool besäumen. Original: poolEdge */
  randreihenAusResten: boolean;
  /** Längsrest der ersten Reihe in der letzten Reihe nutzen, wenn beide in eine Plattenbreite passen. Original: halves */
  laengsrestNutzen: boolean;
  /** Zuschlag auf die Bestellmenge in %. Original: waste */
  verschnittzuschlag_prozent: number;
}

/**
 * Prüfgrenzen: Werte, gegen die die Einstellungen geprüft werden (nur Hinweise, die Rechnung
 * ändert sich dadurch nicht). Original: die Einträge der Tabelle `SYS` (gapR, sgR, stripWall,
 * offPlate, offStrip, rulePcs, src). null = keine Prüfung.
 */
export interface Pruefgrenzen {
  /** Woher die Grenzen stammen; steht in Klammern hinter jedem Hinweis. Original: sys.src */
  quelle: string;
  /** Zulässiger Bereich für den Randabstand. Original: sys.gapR */
  randabstand_mm: readonly [number, number] | null;
  /** Zulässiger Bereich für die Stirnfuge der Leisten. Original: sys.sgR */
  leistenStossfuge_mm: readonly [number, number] | null;
  /** Kleinster Abstand der Leistenenden zur Wand. Original: sys.stripWall */
  leistenWandabstandMin_mm: number | null;
  /** Kleinster Stoßversatz der Platten. Original: sys.offPlate */
  plattenVersatzMin_mm: number | null;
  /** Der Plattenversatz ist in der Quelle nicht belegt, sondern angenommen. Original: src beginnt mit "GUTEX" */
  plattenVersatzIstAnnahme: boolean;
  /** Kleinster Stoßversatz der Leisten. Original: sys.offStrip */
  leistenVersatzMin_mm: number | null;
  /** Richtwert Leisten je m² zum Vergleich. Original: sys.rulePcs (0 = keiner) */
  leistenJeM2: number | null;
}

/** Zuordnung der Parameter zu den Namen im Original (Nachvollziehbarkeit und Tests). */
export const ORIGINALNAME: Readonly<Record<keyof SystemParameter, string>> = {
  plattenlaenge_mm: "plateL",
  plattenbreite_mm: "plateW",
  kante: "sys.butt",
  mitLeisten: "sys.noStrips",
  leistenbreite_mm: "stripW",
  leistenlaenge_mm: "stripL",
  reihenrichtung: "dielen",
  beginnGegenueber: "flip",
  randabstand_mm: "gap",
  randreihenGleich: "symm",
  ersteReihe_mm: "firstRow",
  randreiheMindestbreite_mm: "minEdgeRow",
  schmaleStreifenVermeiden: "avoidNarrow",
  mindestStreifenbreite_mm: "narrowMin",
  plattenMindestlaenge_mm: "minPlate",
  plattenVersatz_mm: "offPlate",
  leistenWandabstand_mm: "stripWall",
  leistenStossfuge_mm: "stripGap",
  leistenMindestlaenge_mm: "minStrip",
  leistenVersatz_mm: "offStrip",
  saegeschnitt_mm: "kerf",
  resteNutzen: "reuse",
  optimieren: "opt",
  leistenOptimieren: "optStrip",
  randreihenAusResten: "poolEdge",
  laengsrestNutzen: "halves",
  verschnittzuschlag_prozent: "waste",
};

/** Beschriftung je Parameter für die Oberfläche. */
export const PARAMETER_NAME: Readonly<Record<keyof SystemParameter, string>> = {
  plattenlaenge_mm: "Plattenlänge (Deckmaß)",
  plattenbreite_mm: "Plattenbreite (Deckmaß)",
  kante: "Kante",
  mitLeisten: "Leisten zwischen den Reihen",
  leistenbreite_mm: "Leiste: Deckbreite",
  leistenlaenge_mm: "Leiste: Lieferlänge",
  reihenrichtung: "Richtung der Reihen",
  beginnGegenueber: "Verlegebeginn gegenüber",
  randabstand_mm: "Randabstand",
  randreihenGleich: "Randreihen gleich breit",
  ersteReihe_mm: "Breite der 1. Reihe",
  randreiheMindestbreite_mm: "Mindestbreite Randreihe",
  schmaleStreifenVermeiden: "Schmale Streifen vermeiden",
  mindestStreifenbreite_mm: "Mindest-Streifenbreite",
  plattenMindestlaenge_mm: "Platte: Mindestlänge Stück",
  plattenVersatz_mm: "Platte: Mindestversatz zur Vorreihe",
  leistenWandabstand_mm: "Leiste: Abstand Ende zur Wand",
  leistenStossfuge_mm: "Leiste: Stoßfuge",
  leistenMindestlaenge_mm: "Leiste: Mindestlänge",
  leistenVersatz_mm: "Leiste: Mindestversatz der Stöße",
  saegeschnitt_mm: "Sägeschnitt",
  resteNutzen: "Reststücke weiterverwenden",
  optimieren: "Verschnitt optimieren (Platten)",
  leistenOptimieren: "Leisten-Zuschnitt optimieren",
  randreihenAusResten: "Randreihen aus Platten/Resten besäumen",
  laengsrestNutzen: "Längsrest der 1. Reihe in der letzten nutzen",
  verschnittzuschlag_prozent: "Verschnittzuschlag",
};

export const PARAMETER_SCHLUESSEL = Object.keys(ORIGINALNAME) as (keyof SystemParameter)[];

/** Original `dielen` → Richtung der Reihen (die Reihen liegen quer zu den Dielen). */
export function reihenrichtungAusDielen(dielen: "x" | "y"): Reihenrichtung {
  return dielen === "x" ? "y" : "x";
}

/** Richtung der Reihen → Original `dielen`. */
export function dielenAusReihenrichtung(r: Reihenrichtung): "x" | "y" {
  return r === "x" ? "y" : "x";
}

/** Leisten werden gerechnet, wenn sie eingeschaltet sind und eine Breite haben. Original: !noStrips */
export function hatLeisten(p: Pick<SystemParameter, "mitLeisten" | "leistenbreite_mm">): boolean {
  return p.mitLeisten && p.leistenbreite_mm > 0;
}
