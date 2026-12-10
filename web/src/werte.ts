import { STANDARD_GESCHOSSE } from "../../shared/model.ts";

/**
 * Standardwerte aus den Einstellungen („Einheiten und Standardwerte“): Einheiten der Anzeige für
 * Längen und Schichtdicken, Vorgaben für neue
 * Geschosse und Wände, Verschnitt-Vorgabe für die Mengen und die angezeigte Währung.
 * Reine Funktionen ohne DOM (in web/test geprüft); gemerkt werden die Werte in state.ts.
 *
 * Vorbelegung nur mit dem, was die App vorher fest verwendet hat: Raumhöhe wie das
 * Standard-Erdgeschoss, Wanddicke wie die bisherige Werkzeugvorgabe (für Außen- und
 * Innenwand gleich), kein Verschnittzuschlag, Euro, Längen in cm, Schichtdicken in mm. Keine Norm- oder Herstellerwerte.
 */

/** Bisherige feste Wanddicke des Wandwerkzeugs in cm. */
export const BISHERIGE_WANDDICKE_CM = 20;

export const WAEHRUNGEN = {
  EUR: { zeichen: "€", name: "Euro" },
  CHF: { zeichen: "CHF", name: "Schweizer Franken" },
  USD: { zeichen: "$", name: "US-Dollar" },
  GBP: { zeichen: "£", name: "Pfund Sterling" },
} as const;
export type Waehrung = keyof typeof WAEHRUNGEN;

/**
 * Einheiten der Anzeige. Im Modell bleiben Längen immer in cm und Schichtdicken in mm;
 * umgerechnet wird nur an Eingabefeldern und Texten (`umrechnung`, `inAnzeige`, `ausAnzeige`).
 */
export const LAENGEN_EINHEITEN = {
  mm: { cm_je: 0.1, name: "Millimeter" },
  cm: { cm_je: 1, name: "Zentimeter" },
  m: { cm_je: 100, name: "Meter" },
} as const;
export type LaengenEinheit = keyof typeof LAENGEN_EINHEITEN;

export const DICKEN_EINHEITEN = {
  mm: { mm_je: 1, name: "Millimeter" },
  cm: { mm_je: 10, name: "Zentimeter" },
} as const;
export type DickenEinheit = keyof typeof DICKEN_EINHEITEN;

/** Was ein Zahlenwert ist: Länge (Modell in cm) oder Schichtdicke (Modell in mm). */
export type Groesse = "laenge" | "dicke";

export interface Umrechnung {
  /** Angezeigte Einheit, z. B. "m". */
  einheit: string;
  /** Modellwert je angezeigte Einheit (1 m = 100 cm → 100). */
  faktor: number;
  /** Nachkommastellen mehr (+) oder weniger (−) als in der Modelleinheit, damit die Genauigkeit gleich bleibt. */
  stellen: number;
}

/** Umrechnung für eine Größe nach den Einstellungen. */
export function umrechnung(w: StandardWerte, g: Groesse): Umrechnung {
  const faktor = g === "laenge" ? LAENGEN_EINHEITEN[w.laengen].cm_je : DICKEN_EINHEITEN[w.dicken].mm_je;
  const einheit = g === "laenge" ? w.laengen : w.dicken;
  return { einheit, faktor, stellen: Math.round(Math.log10(faktor)) };
}

/** Kleine Gleitkommareste entfernen (0,1 × 3 = 0,30000000000000004). */
function runde(x: number): number {
  return Math.round(x * 1e9) / 1e9;
}

/** Modellwert (cm bzw. mm) → Wert in der angezeigten Einheit. */
export function inAnzeige(modell: number, u: Umrechnung): number {
  return runde(modell / u.faktor);
}

/** Wert in der angezeigten Einheit → Modellwert (cm bzw. mm). */
export function ausAnzeige(anzeige: number, u: Umrechnung): number {
  return runde(anzeige * u.faktor);
}

/** Nachkommastellen in der angezeigten Einheit für eine Genauigkeit, die in der Modelleinheit `nachkomma` Stellen hat. */
export function nachkommaFuer(nachkomma: number, u: Umrechnung): number {
  return Math.max(0, nachkomma + u.stellen);
}

/** Art einer neuen Wand; wählt nur die Vorgabe für die Dicke, wird nicht gespeichert. */
export type WandArt = "aussen" | "innen";

export interface StandardWerte {
  /** Einheit für Längen in Grundriss, Räumen und Installation (Modell: cm). */
  laengen: LaengenEinheit;
  /** Einheit für Schichtdicken in Aufbauten (Modell: mm). */
  dicken: DickenEinheit;
  /** Raumhöhe neuer Geschosse in cm. */
  raumhoehe_cm: number;
  /** Dicke neuer Außenwände in cm. */
  wand_aussen_cm: number;
  /** Dicke neuer Innenwände in cm. */
  wand_innen_cm: number;
  /** Verschnittzuschlag in % für Plattenmaterial ohne eigenen Wert; null = kein Zuschlag. */
  verschnitt_platten_prozent: number | null;
  /** Dasselbe für alles übrige Material. */
  verschnitt_uebrige_prozent: number | null;
  waehrung: Waehrung;
}

export const GRENZEN = {
  raumhoehe_cm: [1, 2000],
  wand_cm: [1, 200],
  verschnitt_prozent: [0, 100],
} as const;

export const STANDARD_WERTE: StandardWerte = {
  laengen: "cm",
  dicken: "mm",
  raumhoehe_cm: STANDARD_GESCHOSSE[0]?.hoehe_cm ?? 250,
  wand_aussen_cm: BISHERIGE_WANDDICKE_CM,
  wand_innen_cm: BISHERIGE_WANDDICKE_CM,
  verschnitt_platten_prozent: null,
  verschnitt_uebrige_prozent: null,
  waehrung: "EUR",
};

function zahl(v: unknown, std: number, [min, max]: readonly [number, number]): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : std;
}

function zahlOderNull(v: unknown, [min, max]: readonly [number, number]): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

/** Gemerkte Werte lesen; Fehlendes oder Ungültiges fällt auf die Vorbelegung zurück. */
export function normiereWerte(roh: unknown): StandardWerte {
  const w = (roh && typeof roh === "object" ? roh : {}) as Partial<Record<keyof StandardWerte, unknown>>;
  const s = STANDARD_WERTE;
  return {
    laengen: typeof w.laengen === "string" && w.laengen in LAENGEN_EINHEITEN ? (w.laengen as LaengenEinheit) : s.laengen,
    dicken: typeof w.dicken === "string" && w.dicken in DICKEN_EINHEITEN ? (w.dicken as DickenEinheit) : s.dicken,
    raumhoehe_cm: zahl(w.raumhoehe_cm, s.raumhoehe_cm, GRENZEN.raumhoehe_cm),
    wand_aussen_cm: zahl(w.wand_aussen_cm, s.wand_aussen_cm, GRENZEN.wand_cm),
    wand_innen_cm: zahl(w.wand_innen_cm, s.wand_innen_cm, GRENZEN.wand_cm),
    verschnitt_platten_prozent: zahlOderNull(w.verschnitt_platten_prozent, GRENZEN.verschnitt_prozent),
    verschnitt_uebrige_prozent: zahlOderNull(w.verschnitt_uebrige_prozent, GRENZEN.verschnitt_prozent),
    waehrung: typeof w.waehrung === "string" && w.waehrung in WAEHRUNGEN ? (w.waehrung as Waehrung) : s.waehrung,
  };
}

/** Wanddicke für ein neues Bauteil: eigene Eingabe im Werkzeug, sonst die Vorgabe der Wandart. */
export function wandDickeVorgabe(w: StandardWerte, art: WandArt, eigene: number | null): number {
  if (eigene != null) return eigene;
  return art === "aussen" ? w.wand_aussen_cm : w.wand_innen_cm;
}

/** Verschnitt-Vorgabe in der Form, die `berechneMengen` erwartet. */
export function verschnittVorgabe(w: StandardWerte): { platten: number | null; uebrige: number | null } {
  return { platten: w.verschnitt_platten_prozent, uebrige: w.verschnitt_uebrige_prozent };
}

export function waehrungsZeichen(w: StandardWerte): string {
  return WAEHRUNGEN[w.waehrung].zeichen;
}
