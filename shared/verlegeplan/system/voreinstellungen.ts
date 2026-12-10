/**
 * Eigene Voreinstellungen (in der Oberfläche: "… – eigene Voreinstellung").
 *
 * Intern: Die Werte stammen 1:1 aus `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/) (Tabelle `SYS` im Block "floor",
 * `defP` und `sysParams` im Block "app"). Es sind die EIGENEN Einstellungen des Eigentümers
 * aus seinem früheren Planer – KEINE geprüften Herstellerangaben. Die Quellenvermerke der
 * Datei (`src`, z. B. "STEICO-Anleitung") werden als Vermerk mitgeführt, aber weder angezeigt
 * noch als Beleg ausgegeben. Diese Werte gehören nicht in die Materialdaten der Bibliothek.
 * In der Oberfläche wird die Herkunftsdatei nicht genannt: Die Werte heißen dort
 * "Eigene Voreinstellung", die allgemeinen Arbeitsvorgaben "Standard der App".
 *
 * Nennt eine gewählte Verlegeregel einen belegten Wert, geht dieser der Voreinstellung vor
 * (siehe vorgaben.ts).
 *
 * Ein Test (system.test.ts) prüft die Tabelle gegen die festen Werte des Originals
 * (testdaten/original.json).
 */
import type { Pruefgrenzen, SystemParameter } from "./parameter.ts";

/** Herkunft eines Werts aus einer gewählten Voreinstellung (Anzeige). Nie eine Herstellerangabe. */
export const HERKUNFT_VOREINSTELLUNG = "Eigene Voreinstellung";
/** Herkunft der allgemeinen Arbeitsvorgaben ohne Herstellerbezug (`GRUNDEINSTELLUNG`). */
export const HERKUNFT_STANDARD = "Standard der App";
/** Quelle der Prüfgrenzen einer Voreinstellung; steht in Klammern hinter den Prüfhinweisen. */
export const QUELLE_VOREINSTELLUNG = "eigene Voreinstellung, kein Herstellerbeleg";

export interface Voreinstellung {
  /** Schlüssel wie im Original (`SYS`). */
  id: string;
  name: string;
  kurz: string;
  /** Plattendicke laut Original (nur Anzeige). Original: thick */
  dicke_mm: number;
  /** Quellenvermerk des Originals (ungeprüft; wird nicht angezeigt). Original: src */
  vermerk: string;
  /** Text des Richtwerts im Original, z. B. "1,3 Leisten/m²". Original: ruleTxt */
  richtwertText: string;
  parameter: SystemParameter;
  grenzen: Pruefgrenzen;
}

/** Allgemeine Vorgaben des Originals für Systeme mit Leisten. Original: defP.floor */
const ALLGEMEIN_MIT_LEISTEN = {
  reihenrichtung: "y", // Original: dielen "x" (Dielen waagrecht ⇒ Reihen senkrecht)
  beginnGegenueber: false, // flip "0"
  saegeschnitt_mm: 3, // kerf
  resteNutzen: true, // reuse
  optimieren: true, // opt
  randreihenAusResten: true, // poolEdge
  laengsrestNutzen: true, // halves
  randreihenGleich: true, // symm
  verschnittzuschlag_prozent: 0, // waste
  leistenOptimieren: true, // optStrip
  schmaleStreifenVermeiden: false, // avoidNarrow
  mindestStreifenbreite_mm: 150, // narrowMin
} as const;

/** Allgemeine Vorgaben des Originals für stumpfe Platten ohne Leisten. Original: defP.base */
const ALLGEMEIN_OHNE_LEISTEN = {
  ...ALLGEMEIN_MIT_LEISTEN,
  randreihenGleich: false, // symm (sysParams schaltet es ohne Leisten zusätzlich aus)
  leistenOptimieren: false, // optStrip
  mindestStreifenbreite_mm: 200, // narrowMin
} as const;

export const VOREINSTELLUNGEN: readonly Voreinstellung[] = [
  {
    id: "steico40",
    name: "STEICOfloor 40 mm",
    kurz: "STEICOfloor 40",
    dicke_mm: 40,
    vermerk: "STEICO-Anleitung",
    richtwertText: "1,3 Leisten/m²",
    parameter: {
      ...ALLGEMEIN_MIT_LEISTEN,
      plattenlaenge_mm: 1186,
      plattenbreite_mm: 366,
      kante: "nut-feder",
      mitLeisten: true,
      leistenbreite_mm: 50,
      leistenlaenge_mm: 2000,
      randabstand_mm: 10,
      leistenWandabstand_mm: 10,
      leistenStossfuge_mm: 3,
      leistenMindestlaenge_mm: 500,
      leistenVersatz_mm: 500,
      plattenMindestlaenge_mm: 250,
      plattenVersatz_mm: 250,
      randreiheMindestbreite_mm: 0,
      ersteReihe_mm: 183, // plateW × first (0,5)
    },
    grenzen: {
      quelle: QUELLE_VOREINSTELLUNG,
      randabstand_mm: [5, 12],
      leistenStossfuge_mm: [1, 5],
      leistenWandabstandMin_mm: 10,
      plattenVersatzMin_mm: 250,
      plattenVersatzIstAnnahme: false,
      leistenVersatzMin_mm: 500,
      leistenJeM2: 1.3,
    },
  },
  {
    id: "steico60",
    name: "STEICOfloor 60 mm",
    kurz: "STEICOfloor 60",
    dicke_mm: 60,
    vermerk: "STEICO-Anleitung",
    richtwertText: "1,3 Leisten/m²",
    parameter: {
      ...ALLGEMEIN_MIT_LEISTEN,
      plattenlaenge_mm: 1183,
      plattenbreite_mm: 363,
      kante: "nut-feder",
      mitLeisten: true,
      leistenbreite_mm: 50,
      leistenlaenge_mm: 2000,
      randabstand_mm: 10,
      leistenWandabstand_mm: 10,
      leistenStossfuge_mm: 3,
      leistenMindestlaenge_mm: 500,
      leistenVersatz_mm: 500,
      plattenMindestlaenge_mm: 250,
      plattenVersatz_mm: 250,
      randreiheMindestbreite_mm: 0,
      ersteReihe_mm: 181.5, // plateW × first (0,5)
    },
    grenzen: {
      quelle: QUELLE_VOREINSTELLUNG,
      randabstand_mm: [5, 12],
      leistenStossfuge_mm: [1, 5],
      leistenWandabstandMin_mm: 10,
      plattenVersatzMin_mm: 250,
      plattenVersatzIstAnnahme: false,
      leistenVersatzMin_mm: 500,
      leistenJeM2: 1.3,
    },
  },
  {
    id: "base40",
    name: "STEICObase 40 mm (stumpf, ohne Leisten)",
    kurz: "STEICObase 40",
    dicke_mm: 40,
    vermerk: "STEICObase-Merkblatt",
    richtwertText: "",
    parameter: {
      ...ALLGEMEIN_OHNE_LEISTEN,
      plattenlaenge_mm: 1350,
      plattenbreite_mm: 600,
      kante: "stumpf",
      mitLeisten: false,
      leistenbreite_mm: 0,
      leistenlaenge_mm: 2000,
      randabstand_mm: 10,
      leistenWandabstand_mm: 0,
      leistenStossfuge_mm: 0,
      leistenMindestlaenge_mm: 0,
      leistenVersatz_mm: 0,
      plattenMindestlaenge_mm: 250,
      plattenVersatz_mm: 250,
      randreiheMindestbreite_mm: 0,
      ersteReihe_mm: 600, // plateW × first (1)
    },
    grenzen: {
      quelle: QUELLE_VOREINSTELLUNG,
      randabstand_mm: null,
      leistenStossfuge_mm: null,
      leistenWandabstandMin_mm: 0,
      plattenVersatzMin_mm: 250,
      plattenVersatzIstAnnahme: false,
      leistenVersatzMin_mm: 0,
      leistenJeM2: null,
    },
  },
  {
    id: "gutex40",
    name: "GUTEX Thermosafe-nf 40 mm",
    kurz: "Thermosafe-nf 40",
    dicke_mm: 40,
    vermerk: "GUTEX-Datenblatt",
    richtwertText: "2,7 lfm Leiste/m²",
    parameter: {
      ...ALLGEMEIN_MIT_LEISTEN,
      plattenlaenge_mm: 1170,
      plattenbreite_mm: 360,
      kante: "nut-feder",
      mitLeisten: true,
      leistenbreite_mm: 54,
      leistenlaenge_mm: 2000,
      randabstand_mm: 10,
      leistenWandabstand_mm: 20,
      leistenStossfuge_mm: 2,
      leistenMindestlaenge_mm: 500,
      leistenVersatz_mm: 1000,
      plattenMindestlaenge_mm: 250,
      plattenVersatz_mm: 250,
      randreiheMindestbreite_mm: 120,
      ersteReihe_mm: 360, // plateW × first (1)
    },
    grenzen: {
      quelle: QUELLE_VOREINSTELLUNG,
      randabstand_mm: null,
      leistenStossfuge_mm: [1, 3],
      leistenWandabstandMin_mm: 20,
      plattenVersatzMin_mm: 250,
      plattenVersatzIstAnnahme: true,
      leistenVersatzMin_mm: 1000,
      leistenJeM2: 1.35,
    },
  },
];

export function voreinstellung(id: string | null | undefined): Voreinstellung | undefined {
  return id ? VOREINSTELLUNGEN.find((v) => v.id === id) : undefined;
}

/** Name einer Voreinstellung für die Oberfläche: "STEICOfloor 40 mm – eigene Voreinstellung". */
export function voreinstellungName(v: Pick<Voreinstellung, "name">): string {
  return `${v.name} – eigene Voreinstellung`;
}

/**
 * Grundeinstellung ohne gewählte Voreinstellung ("Standard der App"): nur die allgemeinen
 * Arbeitsvorgaben ohne Herstellerbezug (Sägeschnitt 3 mm, Reste nutzen, optimieren …; intern: die
 * Schalter aus `defP` des Originals). Maße und Regeln (Versatz, Mindestlänge, Randabstand, Leisten)
 * gehören NICHT dazu – sie kommen aus der Verlegeregel bzw. dem Material oder bleiben ohne Vorgabe.
 */
export const GRUNDEINSTELLUNG: Readonly<
  Pick<
    SystemParameter,
    | "saegeschnitt_mm"
    | "resteNutzen"
    | "optimieren"
    | "leistenOptimieren"
    | "randreihenAusResten"
    | "laengsrestNutzen"
    | "verschnittzuschlag_prozent"
    | "schmaleStreifenVermeiden"
    | "mindestStreifenbreite_mm"
    | "beginnGegenueber"
  >
> = {
  saegeschnitt_mm: 3,
  resteNutzen: true,
  optimieren: true,
  leistenOptimieren: true,
  randreihenAusResten: true,
  laengsrestNutzen: true,
  verschnittzuschlag_prozent: 0,
  schmaleStreifenVermeiden: false,
  mindestStreifenbreite_mm: 150,
  beginnGegenueber: false,
};
