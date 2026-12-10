import { werte } from "../state.ts";
import { inAnzeige, nachkommaFuer, umrechnung, type Groesse, type Umrechnung } from "../werte.ts";
import { fmtEingabe } from "./zahl.ts";

/**
 * Längen und Schichtdicken in der Einheit aus den Einstellungen anzeigen.
 * Eingang immer in der Modelleinheit (Längen cm, Schichtdicken mm); `nachkomma`
 * meint die Genauigkeit in der Modelleinheit und wird für die Anzeige mit umgerechnet.
 */

const LEER = "–";

/** Umrechnung für eine Größe nach den aktuellen Einstellungen (liest das Signal: Anzeige folgt einer Änderung). */
export function einheitFuer(g: Groesse): Umrechnung {
  return umrechnung(werte.value, g);
}

/** Feste Nachkommastellen wie `z` in den Räumen: 250 cm, 1 → "250,0 cm" bzw. "2,500 m". */
function fest(wert: number | null | undefined, g: Groesse, nachkomma: number, mitEinheit: boolean): string {
  if (wert == null || !Number.isFinite(wert)) return LEER;
  const u = einheitFuer(g);
  const n = nachkommaFuer(nachkomma, u);
  const t = inAnzeige(wert, u).toLocaleString("de-DE", { minimumFractionDigits: n, maximumFractionDigits: n });
  return mitEinheit ? `${t} ${u.einheit}` : t;
}

/** Länge (cm im Modell) mit festen Nachkommastellen, mit Einheit. */
export const laengeText = (cm: number | null | undefined, nachkomma = 1): string => fest(cm, "laenge", nachkomma, true);
/** Dasselbe ohne Einheit, z. B. für "b × h cm". */
export const laengeZahl = (cm: number | null | undefined, nachkomma = 1): string => fest(cm, "laenge", nachkomma, false);
/** Schichtdicke (mm im Modell) mit festen Nachkommastellen, mit Einheit. */
export const dickeText = (mm: number | null | undefined, nachkomma = 1): string => fest(mm, "dicke", nachkomma, true);
export const dickeZahl = (mm: number | null | undefined, nachkomma = 1): string => fest(mm, "dicke", nachkomma, false);

/** Länge ohne überflüssige Nullen, ohne Einheit (Maßzahlen in der Zeichnung): 250 cm, 1 → "250" bzw. "2,5". */
export function laengeKurz(cm: number | null | undefined, nachkomma = 1): string {
  if (cm == null || !Number.isFinite(cm)) return "";
  const u = einheitFuer("laenge");
  return fmtEingabe(inAnzeige(cm, u), nachkommaFuer(nachkomma, u));
}

/** Dicke ohne überflüssige Nullen, ohne Einheit. */
export function dickeKurz(mm: number | null | undefined, nachkomma = 1): string {
  if (mm == null || !Number.isFinite(mm)) return "";
  const u = einheitFuer("dicke");
  return fmtEingabe(inAnzeige(mm, u), nachkommaFuer(nachkomma, u));
}

/** Angezeigte Einheit, z. B. "cm". */
export const laengenEinheit = (): string => einheitFuer("laenge").einheit;
export const dickenEinheit = (): string => einheitFuer("dicke").einheit;
