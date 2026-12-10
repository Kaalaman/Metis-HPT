import { STANDARD_GESCHOSSE } from "../../shared/model.ts";

/**
 * Standardwerte aus den Einstellungen („Einheiten und Standardwerte“): Vorgaben für neue
 * Geschosse und Wände, Verschnitt-Vorgabe für die Mengen und die angezeigte Währung.
 * Reine Funktionen ohne DOM (in web/test geprüft); gemerkt werden die Werte in state.ts.
 *
 * Vorbelegung nur mit dem, was die App vorher fest verwendet hat: Raumhöhe wie das
 * Standard-Erdgeschoss, Wanddicke wie die bisherige Werkzeugvorgabe (für Außen- und
 * Innenwand gleich), kein Verschnittzuschlag, Euro. Keine Norm- oder Herstellerwerte.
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

/** Art einer neuen Wand; wählt nur die Vorgabe für die Dicke, wird nicht gespeichert. */
export type WandArt = "aussen" | "innen";

export interface StandardWerte {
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
