/**
 * Druckverlust einer geraden Leitung durch Rohrreibung (Darcy-Weisbach) – für Heizrohre und
 * Lüftungskanäle gemeinsam.
 *
 *   v  = V̇ / A                         Strömungsgeschwindigkeit [m/s]
 *   Re = v · d / ν                     Reynolds-Zahl, ν = kinematische Viskosität [m²/s]
 *   λ  = 64 / Re                       laminar (Re < RE_LAMINAR)
 *   λ  = 0,3164 / Re^0,25              turbulent, hydraulisch glattes Rohr (Blasius)
 *   Δp = λ · L / d · ρ · v² / 2        [Pa]
 *
 * Grenzen:
 *  - Zwischen RE_LAMINAR und RE_TURBULENT (Übergang) ist die Strömung nicht eindeutig; gerechnet
 *    wird dort mit der Formel für turbulent (der größere Wert) und es gibt den Bereich "uebergang".
 *  - Die Formel für turbulent gilt für glatte Rohre. Raue oder gewellte Rohre (z. B. flexible
 *    Lüftungsrohre) haben mehr Druckverlust.
 *  - Bögen, Abzweige, Ventile und andere Einzelwiderstände sind nicht enthalten.
 *
 * Formeln und Grenzwerte 2300/4000 sind Lehrbuchwissen der Strömungslehre, hier ohne geprüfte
 * Quelle übernommen – in docs/offene-punkte.json als zu prüfen geführt.
 */

export const RE_LAMINAR = 2300;
export const RE_TURBULENT = 4000;

export type Stroemungsbereich = "laminar" | "uebergang" | "turbulent";

export interface Medium {
  /** Dichte in kg/m³. */
  dichte_kg_m3: number;
  /** Kinematische Viskosität in m²/s. */
  nu_m2_s: number;
}

export interface Rohrreibung {
  /** Strömungsgeschwindigkeit in m/s. */
  v_ms: number;
  reynolds: number;
  bereich: Stroemungsbereich;
  /** Rohrreibungszahl λ. */
  lambda: number;
  /** Druckverlust in Pa. */
  druck_pa: number;
}

/** Rohrreibungszahl λ zu einer Reynolds-Zahl; 0 bei Re ≤ 0 (keine Strömung). */
export function reibungszahl(reynolds: number): { lambda: number; bereich: Stroemungsbereich } {
  if (!(reynolds > 0)) return { lambda: 0, bereich: "laminar" };
  if (reynolds < RE_LAMINAR) return { lambda: 64 / reynolds, bereich: "laminar" };
  return { lambda: 0.3164 / Math.pow(reynolds, 0.25), bereich: reynolds < RE_TURBULENT ? "uebergang" : "turbulent" };
}

/**
 * Druckverlust einer geraden Leitung.
 * @param volumenstrom_m3s Volumenstrom in m³/s
 * @param querschnitt_m2   durchströmter Querschnitt in m²
 * @param d_m              Innendurchmesser bzw. hydraulischer Durchmesser in m
 * @param laenge_m         Länge in m
 */
export function rohrreibung(volumenstrom_m3s: number, querschnitt_m2: number, d_m: number, laenge_m: number, medium: Medium): Rohrreibung {
  const v = volumenstrom_m3s / querschnitt_m2;
  const re = (v * d_m) / medium.nu_m2_s;
  const { lambda, bereich } = reibungszahl(re);
  return { v_ms: v, reynolds: re, bereich, lambda, druck_pa: ((lambda * laenge_m) / d_m) * ((medium.dichte_kg_m3 * v * v) / 2) };
}

/** Querschnitt eines Kreisrohrs in m². */
export function kreisflaeche(d_m: number): number {
  return (Math.PI * d_m * d_m) / 4;
}

/** Hydraulischer Durchmesser eines Rechtecks: 4·A/U = 2·b·h/(b+h). */
export function hydraulischerDurchmesser(b_m: number, h_m: number): number {
  return (2 * b_m * h_m) / (b_m + h_m);
}

export const BEREICH_NAME: Readonly<Record<Stroemungsbereich, string>> = {
  laminar: "laminar",
  uebergang: "Übergang",
  turbulent: "turbulent",
};
