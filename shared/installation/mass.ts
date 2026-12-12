/**
 * Größe einer Leitung im Plan und im Raum aus dem Leitungsmaß ihres Materials
 * (shared/library.ts, `leitungsAussenmass`). Rein, ohne DOM.
 *
 * - Maße im Material in mm, hier in cm (Modelleinheit).
 * - Linienzug und Höhen der Leitung sind die Achse; der Querschnitt liegt mittig darum.
 * - rund: Breite = Höhe = Außendurchmesser mit Dämmung.
 * - flach/rechteckig: "liegend" = Materialbreite waagrecht (quer zur Leitung im Plan),
 *   "stehend" = Materialbreite senkrecht. Ohne Angabe gilt "liegend".
 * - Ohne Leitungsmaß gibt es keine Größe (null) – es wird nichts angenommen.
 */
import { leitungsAussenmass, type LeitungQuerschnitt, type Material } from "../library.ts";
import type { LeitungLage } from "./model.ts";

export interface LeitungsQuerschnitt {
  querschnitt: LeitungQuerschnitt;
  /** Waagrecht quer zur Leitung (Breite im Plan), mit Dämmung. */
  breite_cm: number;
  /** Senkrecht, mit Dämmung. */
  hoehe_cm: number;
  /** Ohne Dämmung. */
  kern_breite_cm: number;
  kern_hoehe_cm: number;
  daemmung_cm: number;
}

export function leitungsQuerschnitt(
  material: Pick<Material, "leitungsmass"> | null | undefined,
  lage?: LeitungLage | null,
): LeitungsQuerschnitt | null {
  const a = leitungsAussenmass(material);
  if (!a) return null;
  const stehend = a.querschnitt !== "rund" && lage === "stehend";
  const b = stehend ? a.hoehe_mm : a.breite_mm;
  const h = stehend ? a.breite_mm : a.hoehe_mm;
  const kb = stehend ? a.kern_hoehe_mm : a.kern_breite_mm;
  const kh = stehend ? a.kern_breite_mm : a.kern_hoehe_mm;
  return { querschnitt: a.querschnitt, breite_cm: b / 10, hoehe_cm: h / 10, kern_breite_cm: kb / 10, kern_hoehe_cm: kh / 10, daemmung_cm: a.daemmung_mm / 10 };
}
