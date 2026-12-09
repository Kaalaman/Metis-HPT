/**
 * Schüttung, Masse und Bahnen: Mengen aus der Nettofläche.
 * Zuschläge werden NUR gerechnet, wenn sie angegeben sind – es wird nichts angenommen.
 */

export interface SchuettungEingang {
  netto_m2: number;
  dicke_mm: number;
  /** Zuschlag für Verdichtung in %; null/fehlend = kein Zuschlag. */
  verdichtung_prozent?: number | null;
}

export interface SchuettungErgebnis {
  /** Eingebautes Volumen = Nettofläche × Dicke. */
  volumen_m3: number;
  /** Zu lieferndes Volumen: mit Verdichtungszuschlag, falls angegeben, sonst gleich volumen_m3. */
  bedarf_m3: number;
  /** Der angewendete Zuschlag oder null. */
  verdichtung_prozent: number | null;
}

export function berechneSchuettung(e: SchuettungEingang): SchuettungErgebnis {
  const volumen_m3 = (e.netto_m2 * e.dicke_mm) / 1000;
  const z = e.verdichtung_prozent != null && Number.isFinite(e.verdichtung_prozent) ? e.verdichtung_prozent : null;
  return { volumen_m3, bedarf_m3: z == null ? volumen_m3 : volumen_m3 * (1 + z / 100), verdichtung_prozent: z };
}

export interface BahnEingang {
  netto_m2: number;
  /** Zuschlag für Überlappung in %; null/fehlend = kein Zuschlag. */
  ueberlappung_prozent?: number | null;
  /**
   * Alternative zum Prozentwert: Bahnbreite und Überlappung in mm. Nur wenn
   * BEIDE angegeben sind (und kein Prozentwert), wird der Zuschlag daraus
   * gerechnet: Bedarf = Netto × Breite / (Breite − Überlappung).
   */
  bahnbreite_mm?: number | null;
  ueberlappung_mm?: number | null;
}

export interface BahnErgebnis {
  netto_m2: number;
  bedarf_m2: number;
  /** Der angewendete Zuschlag in % oder null. */
  ueberlappung_prozent: number | null;
}

export function berechneBahn(e: BahnEingang): BahnErgebnis {
  let z: number | null = null;
  if (e.ueberlappung_prozent != null && Number.isFinite(e.ueberlappung_prozent)) z = e.ueberlappung_prozent;
  else if (
    e.bahnbreite_mm != null &&
    e.ueberlappung_mm != null &&
    e.bahnbreite_mm > e.ueberlappung_mm &&
    e.ueberlappung_mm >= 0
  ) {
    z = (e.bahnbreite_mm / (e.bahnbreite_mm - e.ueberlappung_mm) - 1) * 100;
  }
  return { netto_m2: e.netto_m2, bedarf_m2: z == null ? e.netto_m2 : e.netto_m2 * (1 + z / 100), ueberlappung_prozent: z };
}
