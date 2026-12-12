/**
 * Materialbibliothek. Gilt gemeinsam für alle Projekte.
 * Feldnamen der Stammdaten folgen den Seed-Dateien (server/seed/*.json).
 * Fehlende Werte sind null und bleiben leer – es wird nichts geschätzt.
 */

export const VERLEGEARTEN = [
  "platten",
  "bahn",
  "masse",
  "anstrich",
  "profil",
  "schuettung",
  "lattung",
  "stein",
  "leitung",
] as const;
export type Verlegeart = (typeof VERLEGEARTEN)[number];

export const VERLEGEART_NAME: Record<Verlegeart, string> = {
  platten: "Platten oder Dielen",
  bahn: "Bahnen oder Matten",
  masse: "Masse, flächig aufgetragen",
  anstrich: "Anstrich",
  profil: "Profile im Raster",
  schuettung: "Schüttung",
  lattung: "Lattung",
  stein: "Steine, gemauert",
  leitung: "Rohre, Kabel und Kanäle",
};

/* ---------- Leitungsmaß (Rohre, Kabel, Kanäle der Installation) ---------- */

export const LEITUNG_QUERSCHNITTE = ["rund", "flach", "rechteckig"] as const;
export type LeitungQuerschnitt = (typeof LEITUNG_QUERSCHNITTE)[number];

export const LEITUNG_QUERSCHNITT_NAME: Record<LeitungQuerschnitt, string> = {
  rund: "rund",
  flach: "flach",
  rechteckig: "rechteckig",
};

/**
 * Querschnitt einer Leitung laut Bibliothek. Maße in mm, ohne Vorgabewerte:
 * rund braucht `d_aussen_mm`, flach und rechteckig brauchen `b_mm` und `h_mm`.
 * `daemmung_mm` ist die Dicke der Dämmung ringsum (fehlt = keine).
 */
export interface Leitungsmass {
  querschnitt: LeitungQuerschnitt;
  d_aussen_mm?: number | null;
  b_mm?: number | null;
  h_mm?: number | null;
  daemmung_mm?: number | null;
}

/** Außenmaß einer Leitung mit Dämmung in mm; bei rund sind Breite und Höhe der Durchmesser. */
export interface LeitungAussenmass {
  querschnitt: LeitungQuerschnitt;
  breite_mm: number;
  hoehe_mm: number;
  /** Maß ohne Dämmung (Rohr, Kanal). */
  kern_breite_mm: number;
  kern_hoehe_mm: number;
  daemmung_mm: number;
}

const positiv = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/**
 * Außenmaß aus dem Leitungsmaß eines Materials. null, wenn das Material kein
 * Leitungsmaß hat oder die nötigen Maße fehlen – dann wird nichts angenommen.
 */
export function leitungsAussenmass(m: Pick<Material, "leitungsmass"> | null | undefined): LeitungAussenmass | null {
  const l = m?.leitungsmass;
  if (!l || !(LEITUNG_QUERSCHNITTE as readonly string[]).includes(l.querschnitt)) return null;
  const d = positiv(l.daemmung_mm) ?? 0;
  let b: number | null;
  let h: number | null;
  if (l.querschnitt === "rund") {
    b = h = positiv(l.d_aussen_mm);
  } else {
    b = positiv(l.b_mm);
    h = positiv(l.h_mm);
  }
  if (b == null || h == null) return null;
  return { querschnitt: l.querschnitt, breite_mm: b + 2 * d, hoehe_mm: h + 2 * d, kern_breite_mm: b, kern_hoehe_mm: h, daemmung_mm: d };
}

const mmText = (v: number): string => String(Math.round(v * 10) / 10).replace(".", ",");

/** Kurztext des Außenmaßes, z. B. „Ø 20 mm + 9 mm Dämmung = Ø 38 mm“ oder „132 × 52 mm“. */
export function leitungsmassText(a: LeitungAussenmass): string {
  const kern = a.querschnitt === "rund" ? `Ø ${mmText(a.kern_breite_mm)} mm` : `${mmText(a.kern_breite_mm)} × ${mmText(a.kern_hoehe_mm)} mm`;
  if (a.daemmung_mm <= 0) return kern;
  const aussen = a.querschnitt === "rund" ? `Ø ${mmText(a.breite_mm)} mm` : `${mmText(a.breite_mm)} × ${mmText(a.hoehe_mm)} mm`;
  return `${kern} + ${mmText(a.daemmung_mm)} mm Dämmung = ${aussen}`;
}

export interface MaterialFormat {
  l_mm: number | null;
  b_mm: number | null;
  dicken_mm: number[];
}

export interface MaterialQuelle {
  /** Feldnamen, die diese Quelle belegt, z. B. ["lambda_w_mk", "mu_min"]. */
  felder: string[];
  url: string;
  titel: string;
}

/** Vorgaben für die Verarbeitung; nicht Teil der Seed-Daten, vom Nutzer pflegbar. */
export interface MaterialVerarbeitung {
  /** Platten: Vorschlag für den Verband. */
  verband?: "kreuz" | "halb" | "drittel" | null;
  /** Platten: Fugenbreite. */
  fuge_mm?: number | null;
  /** Lattung, Profile: Achsabstand. */
  achsabstand_mm?: number | null;
  /** Lattung: Querschnitt. */
  querschnitt_b_mm?: number | null;
  querschnitt_h_mm?: number | null;
  /** Schüttung: Zuschlag für Verdichtung. */
  verdichtung_prozent?: number | null;
  /** Zuschlag für Verschnitt. */
  verschnitt_prozent?: number | null;
}

/** Stammdaten eines Materials, so wie sie in einer Seed- oder Exportdatei stehen. */
export interface Material {
  id: string;
  name: string;
  kategorie: string;
  hersteller: string | null;
  rohdichte_kg_m3: number | null;
  lambda_w_mk: number | null;
  mu_min: number | null;
  mu_max: number | null;
  /** sd-Wert bei Bahnen; bei feuchtevariablen Bahnen die untere Grenze. */
  sd_m: number | null;
  /** Obere Grenze bei feuchtevariablen Bahnen. */
  sd_max_m: number | null;
  c_j_kgk: number | null;
  verlegeart: Verlegeart | null;
  format: MaterialFormat | null;
  ergiebigkeit: {
    wert: number | null;
    einheit: string | null;
    min?: number | null;
    max?: number | null;
  } | null;
  /** Nur Materialpreis, keine Lohnkosten. */
  preis: {
    wert: number | null;
    einheit: string | null;
    stand: string | null;
    quelle_url: string | null;
  } | null;
  quellen: MaterialQuelle[];
  /** Enthält auch Unsicherheiten und Widersprüche der Quellen – gut sichtbar anzeigen. */
  hinweis: string | null;
  verarbeitung?: MaterialVerarbeitung | null;
  /** Nur bei Rohren, Kabeln und Kanälen der Installation: Querschnitt für die Darstellung in echter Größe. */
  leitungsmass?: Leitungsmass | null;
  /** Gruppe der Stammdaten: massiv, daemmung, holz-platten, belaege-bahnen. */
  bereich?: string | null;
  /**
   * Weitere Werte aus den Stammdaten (siehe ZUSATZFELDER) und alles, was eine
   * Datei sonst noch mitbringt. Wird verlustfrei gespeichert und angezeigt.
   * Liegt für einen Hauptwert nur ein Bereich vor (z. B. rohdichte_min/max ohne
   * rohdichte_kg_m3), wird in Berechnungen KEIN Wert angenommen.
   */
  [zusatz: string]: unknown;
}

/**
 * Bekannte Zusatzfelder mit Beschriftung und Einheit, in der Reihenfolge der Anzeige.
 * Ein Wert ist eine Zahl, null oder – wenn er von der Dicke abhängt – ein Objekt
 * { "<Dicke in mm>": Zahl }, z. B. die dynamische Steifigkeit je Plattendicke.
 */
export const ZUSATZFELDER: readonly { feld: string; name: string; einheit: string }[] = [
  { feld: "rohdichte_min_kg_m3", name: "Rohdichte von", einheit: "kg/m³" },
  { feld: "rohdichte_max_kg_m3", name: "Rohdichte bis", einheit: "kg/m³" },
  { feld: "lambda_min_w_mk", name: "λ von", einheit: "W/(m·K)" },
  { feld: "lambda_max_w_mk", name: "λ bis", einheit: "W/(m·K)" },
  { feld: "lambda_nennwert_w_mk", name: "λ Nennwert", einheit: "W/(m·K)" },
  { feld: "lambda_at_w_mk", name: "λ Österreich", einheit: "W/(m·K)" },
  { feld: "lambda_trocken_w_mk", name: "λ trocken", einheit: "W/(m·K)" },
  { feld: "lambda_belueftet_w_mk", name: "λ belüftet", einheit: "W/(m·K)" },
  { feld: "dampfdicht", name: "Dampfdicht", einheit: "" },
  { feld: "r_m2k_w", name: "Wärmedurchlasswiderstand R", einheit: "m²K/W" },
  { feld: "r_aufwaerts_m2k_w", name: "R aufwärts", einheit: "m²K/W" },
  { feld: "r_abwaerts_m2k_w", name: "R abwärts", einheit: "m²K/W" },
  { feld: "rsi_m2k_w", name: "Rsi", einheit: "m²K/W" },
  { feld: "rse_m2k_w", name: "Rse", einheit: "m²K/W" },
  { feld: "dyn_steifigkeit_mn_m3", name: "Dynamische Steifigkeit", einheit: "MN/m³" },
  { feld: "schuetthoehe_min_mm", name: "Schütthöhe von", einheit: "mm" },
  { feld: "schuetthoehe_max_mm", name: "Schütthöhe bis", einheit: "mm" },
];

/** Die festen Felder eines Materials; alles andere gilt als Zusatzfeld. */
export const MATERIAL_HAUPTFELDER: readonly string[] = [
  "id",
  "name",
  "kategorie",
  "bereich",
  "hersteller",
  "rohdichte_kg_m3",
  "lambda_w_mk",
  "mu_min",
  "mu_max",
  "sd_m",
  "sd_max_m",
  "c_j_kgk",
  "verlegeart",
  "format",
  "ergiebigkeit",
  "preis",
  "quellen",
  "hinweis",
  "verarbeitung",
  "leitungsmass",
];

/** Zahlenfelder eines Materials, in der Reihenfolge der Anzeige. */
export const MATERIAL_ZAHLENFELDER = [
  "rohdichte_kg_m3",
  "lambda_w_mk",
  "mu_min",
  "mu_max",
  "sd_m",
  "sd_max_m",
  "c_j_kgk",
] as const;

export interface Verwaltung {
  /** "seed" = aus den mitgelieferten Stammdaten, "nutzer" = selbst angelegt. */
  herkunft: "seed" | "nutzer";
  /** true, sobald jemand einen Seed-Eintrag geändert hat. */
  geaendert: boolean;
  version: number;
  geaendertVon: string;
  geaendertAm: string;
}

export type MaterialRecord = Material & Verwaltung;

export const FLAECHENARTEN = ["boden", "wand", "decke"] as const;
export type Flaechenart = (typeof FLAECHENARTEN)[number];

/** Richtung des Wärmestroms durch ein Bauteil (für die Wärmeübergangswiderstände). */
export const WAERMESTROMRICHTUNGEN = ["aufwaerts", "horizontal", "abwaerts"] as const;
export type Waermestromrichtung = (typeof WAERMESTROMRICHTUNGEN)[number];

/**
 * Zweites Material einer inhomogenen Schicht (Gefach), z. B. die Holzrippe neben der Dämmung.
 * Der Flächenanteil des zweiten Materials steht entweder als Breite/Achsabstand oder als Prozent
 * da. Sind beide Angaben vorhanden, gilt Breite/Achsabstand.
 */
export interface SchichtZweitmaterial {
  materialId: string;
  /** Flächenanteil des zweiten Materials in Prozent (größer 0, kleiner 100). */
  anteil_prozent?: number;
  /** Breite des zweiten Materials (z. B. der Rippe) in mm. */
  breite_mm?: number;
  /** Achsabstand in mm; Anteil = Breite / Achsabstand. */
  achsabstand_mm?: number;
  /** Vom Nutzer gewähltes λ, wenn das zweite Material λ nur als Bereich führt. */
  lambda_w_mk?: number;
}

/**
 * Eine Schicht. Die Angaben nach `dicke_mm` sind optional und dienen nur der Bauphysik
 * (shared/bauphysik); fehlen sie, steht das Feld gar nicht im Satz.
 */
export interface Schicht {
  materialId: string;
  dicke_mm: number;
  /** Vom Nutzer gewähltes λ in W/(m·K), wenn das Material λ nur als Bereich führt. */
  lambda_w_mk?: number;
  /** Ausdrücklich gesetzt: Die Schicht (Bahn, Folie) zählt ohne Wärmewiderstand (R = 0). */
  ohne_waermewiderstand?: boolean;
  /** Inhomogene Schicht: zweites Material mit Flächenanteil. */
  zweites?: SchichtZweitmaterial;
  /**
   * Ausdrücklich gesetzt: In dieser Schicht liegen Leitungen (Installationsebene). Reine Kennzeichnung –
   * sie ändert keine Rechnung; Fotos einer Fläche lassen sich auf eine Schicht legen (shared/fotos.ts).
   */
  installationsebene?: boolean;
}

/** Wand-, Boden- oder Deckenaufbau als Schichtfolge, von außen bzw. unten nach innen bzw. oben. */
export interface Aufbau {
  id: string;
  name: string;
  flaechenart: Flaechenart;
  schichten: Schicht[];
  hinweis: string | null;
  /** Bauphysik: Richtung des Wärmestroms; fehlt sie, gilt die Vorbelegung aus der Flächenart. */
  waermestrom?: Waermestromrichtung;
  /** Bauphysik: eigener innerer Wärmeübergangswiderstand in m²K/W statt der Vorgabe. */
  rsi_m2k_w?: number;
  /** Bauphysik: eigener äußerer Wärmeübergangswiderstand in m²K/W statt der Vorgabe. */
  rse_m2k_w?: number;
}

export type AufbauRecord = Aufbau & Verwaltung;

/** Kennzahlen eines Aufbaus. Schichten ohne Wert zählen nicht mit und werden gemeldet. */
export interface AufbauKennzahlen {
  dicke_mm: number;
  /** kg/m², nur Schichten mit Rohdichte. */
  flaechengewicht_kg_m2: number;
  /** m²K/W, Summe d/λ ohne Übergangswiderstände, nur Schichten mit λ. */
  r_m2k_w: number;
  /** sd in m, Summe μ·d je Schicht bzw. sd der Bahn; untere und obere Grenze. */
  sd_min_m: number;
  sd_max_m: number;
  ohneRohdichte: number;
  ohneLambda: number;
  ohneDiffusion: number;
  /** Schichten, deren Material es in der Bibliothek nicht (mehr) gibt. */
  unbekannt: number;
}

export function aufbauKennzahlen(
  aufbau: Pick<Aufbau, "schichten">,
  material: (id: string) => Material | undefined,
): AufbauKennzahlen {
  const k: AufbauKennzahlen = {
    dicke_mm: 0,
    flaechengewicht_kg_m2: 0,
    r_m2k_w: 0,
    sd_min_m: 0,
    sd_max_m: 0,
    ohneRohdichte: 0,
    ohneLambda: 0,
    ohneDiffusion: 0,
    unbekannt: 0,
  };
  for (const s of aufbau.schichten) {
    const d = s.dicke_mm / 1000;
    k.dicke_mm += s.dicke_mm;
    const m = material(s.materialId);
    if (!m) {
      k.unbekannt++;
      continue;
    }
    if (m.rohdichte_kg_m3 != null) k.flaechengewicht_kg_m2 += m.rohdichte_kg_m3 * d;
    else k.ohneRohdichte++;
    if (m.lambda_w_mk != null && m.lambda_w_mk > 0) k.r_m2k_w += d / m.lambda_w_mk;
    else k.ohneLambda++;
    if (m.sd_m != null) {
      k.sd_min_m += m.sd_m;
      k.sd_max_m += m.sd_max_m ?? m.sd_m;
    } else if (m.mu_min != null || m.mu_max != null) {
      const lo = m.mu_min ?? m.mu_max!;
      const hi = m.mu_max ?? m.mu_min!;
      k.sd_min_m += lo * d;
      k.sd_max_m += hi * d;
    } else k.ohneDiffusion++;
  }
  return k;
}

export interface LibraryExport {
  format: "metis-hpt";
  art: "bibliothek";
  version: 1;
  exportiertAm: string;
  materialien: Material[];
  aufbauten: Aufbau[];
}
