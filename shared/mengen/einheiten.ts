/**
 * Einheiten für Mengen, Preise und Ergiebigkeit – tolerant gelesen.
 */

export const MENGEN_EINHEITEN = ["m2", "m3", "m", "stueck", "kg", "l", "sack"] as const;
export type MengenEinheit = (typeof MENGEN_EINHEITEN)[number];

export const EINHEIT_NAME: Record<MengenEinheit, string> = {
  m2: "m²",
  m3: "m³",
  m: "m",
  stueck: "Stück",
  kg: "kg",
  l: "l",
  sack: "Sack",
};

export interface GeleseneEinheit {
  einheit: MengenEinheit;
  /** 1 der geschriebenen Einheit = faktor × Grundeinheit (z. B. "t" → 1000 kg). */
  faktor: number;
}

const TABELLE: Record<string, GeleseneEinheit> = {
  m2: { einheit: "m2", faktor: 1 },
  qm: { einheit: "m2", faktor: 1 },
  "m^2": { einheit: "m2", faktor: 1 },
  m3: { einheit: "m3", faktor: 1 },
  cbm: { einheit: "m3", faktor: 1 },
  "m^3": { einheit: "m3", faktor: 1 },
  m: { einheit: "m", faktor: 1 },
  lfm: { einheit: "m", faktor: 1 },
  lfdm: { einheit: "m", faktor: 1 },
  laufm: { einheit: "m", faktor: 1 },
  laufmeter: { einheit: "m", faktor: 1 },
  meter: { einheit: "m", faktor: 1 },
  stück: { einheit: "stueck", faktor: 1 },
  stueck: { einheit: "stueck", faktor: 1 },
  stk: { einheit: "stueck", faktor: 1 },
  stck: { einheit: "stueck", faktor: 1 },
  st: { einheit: "stueck", faktor: 1 },
  kg: { einheit: "kg", faktor: 1 },
  g: { einheit: "kg", faktor: 0.001 },
  t: { einheit: "kg", faktor: 1000 },
  l: { einheit: "l", faktor: 1 },
  ltr: { einheit: "l", faktor: 1 },
  liter: { einheit: "l", faktor: 1 },
  ml: { einheit: "l", faktor: 0.001 },
  sack: { einheit: "sack", faktor: 1 },
};

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/[.\s]/g, "");
}

/** Eine einzelne Einheit lesen ("m²", "m2", "qm", "lfm", "Stk." …); null, wenn unbekannt. */
export function leseEinheit(text: string): GeleseneEinheit | null {
  return TABELLE[norm(text)] ?? null;
}

/**
 * Preiseinheit lesen: "€/m²", "EUR/m2", "€/m³", "€/m", "€/lfm", "€/Stück",
 * "€/Stk", "€/kg", "€/t", "€/l", "€/Sack", auch "Euro je m²" oder nur "m²".
 * Statt € gehen auch die anderen Währungen der Einstellungen: "CHF/m²", "$/m²", "USD/m²",
 * "£/m²", "GBP/m²" (nur das Zeichen wird überlesen, es wird nichts umgerechnet).
 * null, wenn die Einheit nicht auswertbar ist (z. B. "€/Rolle").
 */
export function lesePreisEinheit(text: string | null | undefined): GeleseneEinheit | null {
  if (text == null) return null;
  const m = /^\s*(?:€|eur(?:o)?|chf|fr\.|\$|usd|£|gbp)?\s*(?:\/|je\s|pro\s)?\s*(.+?)\s*$/i.exec(text);
  if (!m) return null;
  return leseEinheit(m[1]!);
}

export type ErgiebigkeitArt =
  /** Verbrauch je m² Fläche: Menge = Wert × m². */
  | "je-m2"
  /** Verbrauch je m² und mm Schichtdicke: Menge = Wert × m² × Dicke in mm. */
  | "je-m2-mm"
  /** Verbrauch je m³: Menge = Wert × m³. */
  | "je-m3"
  /** Reichweite, z. B. m²/l: Menge = m² / Wert. */
  | "m2-je";

export interface GeleseneErgiebigkeit {
  art: ErgiebigkeitArt;
  /** Einheit der Menge, die sich ergibt (kg, l, Sack, Stück). */
  einheit: MengenEinheit;
  faktor: number;
}

/** Einheit der Ergiebigkeit lesen: "kg/m²", "l/m²", "kg/m²/mm", "kg/m³", "m²/l", "m²/kg". */
export function leseErgiebigkeitEinheit(text: string | null | undefined): GeleseneErgiebigkeit | null {
  if (text == null) return null;
  const teile = text
    .replace(/[()]/g, "")
    .replace(/[·*×]/g, "/")
    .replace(/\s+(?:je|pro)\s+/gi, "/")
    .split("/")
    .map((t) => t.trim())
    .filter((t) => t !== "");
  if (teile.length < 2 || teile.length > 3) return null;
  const e = teile.map((t) => (norm(t) === "mm" ? "mm" : leseEinheit(t)));
  const [a, b, c] = e;
  if (!a || a === "mm" || !b || b === "mm") return null;
  const menge = (x: GeleseneEinheit): boolean => ["kg", "l", "sack", "stueck"].includes(x.einheit);
  if (teile.length === 3) {
    if (c === "mm" && menge(a) && b.einheit === "m2") return { art: "je-m2-mm", einheit: a.einheit, faktor: a.faktor };
    return null;
  }
  if (menge(a) && b.einheit === "m2") return { art: "je-m2", einheit: a.einheit, faktor: a.faktor };
  if (menge(a) && b.einheit === "m3") return { art: "je-m3", einheit: a.einheit, faktor: a.faktor };
  // Reichweite: 1 geschriebene Einheit (z. B. ml) = faktor Grundeinheiten → Menge = m² / Wert × faktor.
  if (a.einheit === "m2" && menge(b)) return { art: "m2-je", einheit: b.einheit, faktor: b.faktor };
  return null;
}
