/**
 * Einfaches 3D (Etappe 9): gemeinsamer Vertrag zwischen dem Renderer (web/src/drei/)
 * und den Ansichten, die Szenen bauen. Nur Ansicht, kein Bearbeiten.
 *
 * Koordinaten in cm. x und y wie im Grundriss (y zeigt im Plan nach unten),
 * z zeigt nach oben (0 = Oberkante Boden des Geschosses).
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

/** Ebene Fläche als Vieleck im Raum. Löcher liegen in derselben Ebene. */
export interface Flaeche3 {
  /** Für Auswahl und Klick; mehrere Flächen dürfen dieselbe id tragen (z. B. alle Seiten einer Wand). */
  id?: string;
  punkte: V3[];
  loecher?: V3[][];
  /** CSS-Farbe, auch `var(--…)`. Der Renderer schattiert sie je nach Lage zum Licht. */
  fuellung: string;
  /** Randfarbe; ohne Angabe zeichnet der Renderer einen dezenten Rand. `"kein"` = ohne Rand. */
  rand?: string;
  /** 0…1, Vorgabe 1. */
  deckkraft?: number;
  /** Nicht anklickbar (z. B. blasse Unterlage). */
  stumm?: boolean;
  /**
   * Für den Zeiger nur von unten da (Blick nach oben); von oben durchlässig. Für Zielflächen an
   * Decken, damit ein Klick von oben den Boden darunter trifft.
   */
  nurVonUnten?: boolean;
}

export interface Linie3 {
  id?: string;
  punkte: V3[];
  farbe: string;
  /** Strichstärke in Bildschirmpixeln, Vorgabe 1,5. */
  breite_px?: number;
  gestrichelt?: boolean;
  deckkraft?: number;
  stumm?: boolean;
}

/** Punktförmige Marke in Bildschirmgröße (Symbol oder Beschriftung). */
export interface Marke3 {
  id?: string;
  ort: V3;
  farbe: string;
  /** Radius in Bildschirmpixeln, Vorgabe 5. */
  radius_px?: number;
  /** Kurzer Text neben der Marke. */
  text?: string;
  /** Hohl gezeichnet, z. B. für "ohne Höhe". */
  hohl?: boolean;
  /** Lot von der Marke auf z = 0 zeichnen. */
  lot?: boolean;
  stumm?: boolean;
}

/**
 * Bild auf einer ebenen Fläche (z. B. ein entzerrtes Foto auf einer Wand). Nur Ansicht: nicht
 * anklickbar, verdeckt nichts. Das Bild spannt das Parallelogramm `ursprung` + s·`achseU` +
 * t·`achseV` (s, t von 0 bis 1; s nach rechts, t nach unten im Bild) auf; gezeigt wird es nur
 * innerhalb von `punkte` ohne `loecher` (dieselbe Ebene). Nur WebGL; der Rückfall ohne WebGL
 * zeigt keine Bilder.
 */
export interface Bild3 {
  /** Adresse des Bildes (auch `blob:`). */
  url: string;
  punkte: V3[];
  loecher?: V3[][];
  ursprung: V3;
  achseU: V3;
  achseV: V3;
  /** 0…1, Vorgabe 1. */
  deckkraft?: number;
}

export interface Szene {
  flaechen: Flaeche3[];
  linien: Linie3[];
  marken: Marke3[];
  bilder?: Bild3[];
}

export const LEERE_SZENE: Szene = { flaechen: [], linien: [], marken: [] };

/** Mehrere Szenen zu einer zusammenlegen. */
export function vereine(...szenen: readonly Szene[]): Szene {
  return {
    flaechen: szenen.flatMap((s) => s.flaechen),
    linien: szenen.flatMap((s) => s.linien),
    marken: szenen.flatMap((s) => s.marken),
    bilder: szenen.flatMap((s) => s.bilder ?? []),
  };
}
