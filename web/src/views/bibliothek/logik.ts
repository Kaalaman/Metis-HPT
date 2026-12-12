import {
  VERLEGEARTEN,
  ZUSATZFELDER,
  MATERIAL_HAUPTFELDER,
  type Aufbau,
  type AufbauKennzahlen,
  type Flaechenart,
  type Material,
  type MaterialQuelle,
  type MaterialRecord,
  type Verlegeart,
  type Verwaltung,
} from "../../../../shared/library.ts";

/**
 * Reine Logik der Materialbibliothek: Suche, Filter, Gruppen und die Anzeige von
 * Werten und Bereichen. Ohne DOM, damit mit node:test prüfbar (web/test/bibliothek.test.ts).
 * Grundsatz: Ein fehlender Wert ist "–" und niemals 0. Es wird nichts geschätzt.
 */

export const LEER = "–";

// ---------- Zahlen ----------

/** Zahl in deutscher Schreibweise ohne überflüssige Nullen; fehlt sie: "–". */
export function fmtWert(n: number | null | undefined, maxNachkomma = 4): string {
  if (n == null || !Number.isFinite(n)) return LEER;
  return n.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: maxNachkomma });
}

/** "x – y", bei gleichen Grenzen oder nur einer Grenze der eine Wert, sonst "–". */
export function fmtSpanne(min: number | null | undefined, max: number | null | undefined, maxNachkomma = 4): string {
  const a = min ?? null;
  const b = max ?? null;
  if (a == null && b == null) return LEER;
  if (a == null || b == null || a === b) return fmtWert(a ?? b, maxNachkomma);
  return `${fmtWert(a, maxNachkomma)} – ${fmtWert(b, maxNachkomma)}`;
}

function zahlOderNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

// ---------- Hauptwerte mit Bereich ----------

export type BereichsFeld = "rohdichte_kg_m3" | "lambda_w_mk";

const BEREICH_VON: Record<BereichsFeld, { min: string; max: string }> = {
  rohdichte_kg_m3: { min: "rohdichte_min_kg_m3", max: "rohdichte_max_kg_m3" },
  lambda_w_mk: { min: "lambda_min_w_mk", max: "lambda_max_w_mk" },
};

export interface Hauptwert {
  /** Der Rechenwert; null, wenn keiner festgelegt ist. */
  wert: number | null;
  /** Grenzen aus den Stammdaten, falls vorhanden. */
  min: number | null;
  max: number | null;
  /** true: kein Rechenwert, aber ein Bereich – der Nutzer muss einen Wert wählen. */
  nurBereich: boolean;
  /** Anzeige: der Wert, sonst "x – y", sonst "–". */
  text: string;
}

/** Rohdichte bzw. λ: Rechenwert oder – wenn nur ein Bereich vorliegt – der Bereich. Es wird nichts gemittelt. */
export function hauptwert(m: Material, feld: BereichsFeld): Hauptwert {
  const wert = zahlOderNull(m[feld]);
  const min = zahlOderNull(m[BEREICH_VON[feld].min]);
  const max = zahlOderNull(m[BEREICH_VON[feld].max]);
  const nurBereich = wert == null && (min != null || max != null);
  return { wert, min, max, nurBereich, text: wert != null ? fmtWert(wert) : fmtSpanne(min, max) };
}

export const BEREICH_VERMERK = "Bereich – für Berechnungen bitte einen Wert wählen";

// ---------- Zusatzfelder ----------

export type ZusatzAnzeige =
  | { art: "zahl"; wert: number }
  | { art: "janein"; wert: boolean }
  | { art: "tabelle"; zeilen: { dicke_mm: number; wert: number | null }[] }
  | { art: "text"; wert: string };

export interface Zusatzwert {
  feld: string;
  /** Beschriftung; bei unbekannten Feldern der Feldname. */
  name: string;
  einheit: string;
  bekannt: boolean;
  anzeige: ZusatzAnzeige;
}

const VERWALTUNG: readonly (keyof Verwaltung)[] = ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"];
const KEIN_ZUSATZ: ReadonlySet<string> = new Set([...MATERIAL_HAUPTFELDER, ...VERWALTUNG]);

function zusatzAnzeige(wert: unknown): ZusatzAnzeige | null {
  if (wert == null) return null;
  if (typeof wert === "number") return Number.isFinite(wert) ? { art: "zahl", wert } : null;
  if (typeof wert === "boolean") return { art: "janein", wert };
  if (typeof wert === "string") return wert.trim() === "" ? null : { art: "text", wert };
  if (typeof wert === "object" && !Array.isArray(wert)) {
    const eintraege = Object.entries(wert as Record<string, unknown>);
    const dicken = eintraege.every(([k, v]) => /^\d+(\.\d+)?$/.test(k) && (v == null || typeof v === "number"));
    if (dicken && eintraege.length > 0) {
      return {
        art: "tabelle",
        zeilen: eintraege
          .map(([k, v]) => ({ dicke_mm: Number(k), wert: zahlOderNull(v) }))
          .sort((a, b) => a.dicke_mm - b.dicke_mm),
      };
    }
  }
  // Unbekannte Form: unverändert zeigen statt zu deuten.
  return { art: "text", wert: JSON.stringify(wert) };
}

/**
 * Alle vorhandenen Zusatzwerte eines Materials: erst die bekannten in der Reihenfolge
 * von ZUSATZFELDER, dann unbekannte mit ihrem Feldnamen. Leere Werte (null) fehlen.
 */
export function zusatzwerte(m: Material): Zusatzwert[] {
  const aus: Zusatzwert[] = [];
  const bekannt = new Set<string>();
  for (const z of ZUSATZFELDER) {
    bekannt.add(z.feld);
    const anzeige = zusatzAnzeige(m[z.feld]);
    if (anzeige) aus.push({ feld: z.feld, name: z.name, einheit: z.einheit, bekannt: true, anzeige });
  }
  for (const feld of Object.keys(m)) {
    if (KEIN_ZUSATZ.has(feld) || bekannt.has(feld)) continue;
    const anzeige = zusatzAnzeige(m[feld]);
    if (anzeige) aus.push({ feld, name: feld, einheit: "", bekannt: false, anzeige });
  }
  return aus;
}

/** Bekannte Zusatzfelder, die am Material als einfache Zahl (oder leer) vorhanden und damit änderbar sind. */
export function aenderbareZusatzfelder(m: Material): { feld: string; name: string; einheit: string; wert: number | null }[] {
  return ZUSATZFELDER.filter((z) => z.feld !== "dampfdicht" && z.feld in m && (m[z.feld] === null || typeof m[z.feld] === "number")).map(
    (z) => ({ feld: z.feld, name: z.name, einheit: z.einheit, wert: zahlOderNull(m[z.feld]) }),
  );
}

// ---------- Quellen ----------

const FELDNAMEN: Record<string, string> = {
  name: "Name",
  kategorie: "Kategorie",
  hersteller: "Hersteller",
  rohdichte_kg_m3: "Rohdichte",
  lambda_w_mk: "λ",
  mu_min: "μ von",
  mu_max: "μ bis",
  sd_m: "sd",
  sd_max_m: "sd bis",
  c_j_kgk: "Wärmekapazität c",
  verlegeart: "Verlegeart",
  format: "Format",
  ergiebigkeit: "Ergiebigkeit",
  preis: "Preis",
  hinweis: "Hinweis",
  verarbeitung: "Verarbeitung",
};

/** Kurzschreibweisen, die in den Quellenangaben der Stammdaten vorkommen. */
const FELD_ALIAS: Record<string, string> = {
  rohdichte_min: "rohdichte_min_kg_m3",
  rohdichte_max: "rohdichte_max_kg_m3",
  lambda_min: "lambda_min_w_mk",
  lambda_max: "lambda_max_w_mk",
};

/** Feldname einer Quellenangabe auf den Feldnamen des Materials bringen. */
export function feldSchluessel(feld: string): string {
  const f = feld.trim();
  return FELD_ALIAS[f] ?? f;
}

/** Feldname in Klartext; unbekannte Namen bleiben, wie sie sind. */
export function feldName(feld: string): string {
  const f = feldSchluessel(feld);
  return FELDNAMEN[f] ?? ZUSATZFELDER.find((z) => z.feld === f)?.name ?? feld;
}

/** Erste Quelle, die eines der Felder nennt. */
export function quelleFuer(m: Pick<Material, "quellen">, ...felder: string[]): MaterialQuelle | undefined {
  const gesucht = new Set(felder);
  return (m.quellen ?? []).find((q) => q.felder.some((f) => gesucht.has(feldSchluessel(f))));
}

/** Nur http(s)-Adressen werden als Link angeboten (keine javascript:-Adressen aus Importdateien). */
export function sichereUrl(url: string | null | undefined): string | null {
  const u = (url ?? "").trim();
  return /^https?:\/\/\S+$/i.test(u) ? u : null;
}

/** "lambda_w_mk, mu_min" → Feldliste; leere Teile fallen weg. */
export function parseFelder(text: string): string[] {
  return text
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

// ---------- Format ----------

export interface FormatNamen {
  l: string;
  b: string;
  d: string;
}

/** Wie die drei Formatangaben je Verlegeart heißen. */
export function formatNamen(v: Verlegeart | null): FormatNamen {
  if (v === "stein") return { l: "Länge", b: "Höhe", d: "Wanddicke" };
  if (v === "lattung" || v === "profil") return { l: "Lieferlänge", b: "Breite", d: "Höhe" };
  if (v === "bahn") return { l: "Rollenlänge", b: "Rollenbreite", d: "Dicken" };
  return { l: "Länge", b: "Breite", d: "Dicken" };
}

export function fmtDicken(dicken: readonly number[] | null | undefined): string {
  if (!dicken || dicken.length === 0) return LEER;
  return dicken.map((d) => fmtWert(d)).join("; ");
}

/**
 * Dickenliste lesen: Zahlen, getrennt durch Strichpunkt, Schrägstrich oder Leerraum;
 * Komma oder Punkt als Dezimalzeichen. Leer → []. Ungültig → null.
 */
export function parseDicken(text: string): number[] | null {
  const teile = text
    .split(/[;/\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const aus: number[] = [];
  for (const t of teile) {
    if (!/^\d+([.,]\d+)?$/.test(t)) return null;
    const n = Number(t.replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) return null;
    if (!aus.includes(n)) aus.push(n);
  }
  return aus.sort((a, b) => a - b);
}

// ---------- Suche und Filter ----------

export const BEREICHE: readonly (readonly [string, string])[] = [
  ["massiv", "Massiv"],
  ["daemmung", "Dämmung"],
  ["holz-platten", "Holz/Platten"],
  ["belaege-bahnen", "Beläge/Bahnen"],
  ["installation", "Installation"],
];

export function bereichName(bereich: string | null | undefined): string {
  if (!bereich) return LEER;
  return BEREICHE.find(([k]) => k === bereich)?.[1] ?? bereich;
}

export interface MaterialFilter {
  suche: string;
  /** "" = alle, "eigene" = selbst angelegte, sonst ein Bereich der Stammdaten. */
  bereich: string;
  verlegeart: Verlegeart | "";
  nurMitPreis: boolean;
  nurGeaenderte: boolean;
}

export const KEIN_FILTER: MaterialFilter = { suche: "", bereich: "", verlegeart: "", nurMitPreis: false, nurGeaenderte: false };

export function filterAktiv(f: MaterialFilter): boolean {
  return f.suche.trim() !== "" || f.bereich !== "" || f.verlegeart !== "" || f.nurMitPreis || f.nurGeaenderte;
}

/** Für die Suche: klein, ohne Akzente, ß → ss; Umlaute bleiben auch als ae/oe/ue auffindbar. */
export function normalisiere(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

function suchtext(m: Pick<Material, "id" | "name" | "kategorie" | "hersteller">): string {
  return normalisiere([m.name, m.hersteller ?? "", m.kategorie, m.id].join(" \n "));
}

/** Alle Suchwörter müssen vorkommen (Name, Hersteller, Kategorie, Kennung). */
export function passtZurSuche(m: Pick<Material, "id" | "name" | "kategorie" | "hersteller">, suche: string): boolean {
  const woerter = normalisiere(suche).split(/\s+/).filter(Boolean);
  if (woerter.length === 0) return true;
  const text = suchtext(m);
  return woerter.every((w) => text.includes(w));
}

export function hatPreis(m: Pick<Material, "preis">): boolean {
  return m.preis?.wert != null;
}

export function istPlatte(m: Pick<Material, "verlegeart"> | undefined | null): boolean {
  return m?.verlegeart === "platten";
}

export function passt(m: MaterialRecord, f: MaterialFilter): boolean {
  if (f.bereich === "eigene") {
    if (m.herkunft !== "nutzer") return false;
  } else if (f.bereich !== "" && m.bereich !== f.bereich) return false;
  if (f.verlegeart !== "" && m.verlegeart !== f.verlegeart) return false;
  if (f.nurMitPreis && !hatPreis(m)) return false;
  if (f.nurGeaenderte && !m.geaendert) return false;
  return passtZurSuche(m, f.suche);
}

export function filtereMaterialien<T extends MaterialRecord>(liste: readonly T[], f: MaterialFilter): T[] {
  return liste.filter((m) => passt(m, f));
}

export interface Gruppe<T> {
  name: string;
  eintraege: T[];
}

const vergleiche = (a: string, b: string) => a.localeCompare(b, "de", { sensitivity: "base", numeric: true });

/** Nach Kategorie gruppieren; Gruppen und Einträge alphabetisch. */
export function gruppiereNachKategorie<T extends Pick<Material, "name" | "kategorie">>(liste: readonly T[]): Gruppe<T>[] {
  const gruppen = new Map<string, T[]>();
  for (const m of liste) {
    const k = m.kategorie || "Sonstiges";
    const g = gruppen.get(k);
    if (g) g.push(m);
    else gruppen.set(k, [m]);
  }
  return [...gruppen.entries()]
    .sort(([a], [b]) => vergleiche(a, b))
    .map(([name, eintraege]) => ({ name, eintraege: eintraege.sort((a, b) => vergleiche(a.name, b.name)) }));
}

/** Ab so vielen Treffern bleiben Gruppen zugeklappt, bis man sie öffnet. */
export const AUTO_OFFEN_BIS = 60;

/**
 * Ist eine Gruppe aufgeklappt? Eine ausdrückliche Wahl des Nutzers gilt immer.
 * Sonst: offen, wenn sie den gewählten Eintrag enthält oder wenn ein Filter die
 * Treffer auf eine überschaubare Zahl eingrenzt.
 */
export function gruppeOffen(wahl: boolean | undefined, enthaeltAuswahl: boolean, gefiltert: boolean, treffer: number): boolean {
  if (wahl !== undefined) return wahl;
  return enthaeltAuswahl || (gefiltert && treffer <= AUTO_OFFEN_BIS);
}

// ---------- Aufbauten ----------

export const FLAECHENART_NAME: Record<Flaechenart, string> = { boden: "Boden", wand: "Wand", decke: "Decke" };

/** In welcher Reihenfolge die Schichten gezählt werden (wie am Typ `Aufbau` festgelegt). */
export function schichtRichtung(f: Flaechenart): string {
  if (f === "boden") return "von unten nach oben";
  if (f === "wand") return "von außen nach innen";
  return "von außen bzw. unten nach innen bzw. oben";
}

export function verwendetIn<T extends Pick<Aufbau, "schichten">>(aufbauten: readonly T[], materialId: string): T[] {
  return aufbauten.filter((a) => a.schichten.some((s) => s.materialId === materialId));
}

/** R = d/λ einer Schicht in m²K/W; null ohne λ. */
export function schichtR(dicke_mm: number, m: Pick<Material, "lambda_w_mk"> | undefined): number | null {
  const l = m?.lambda_w_mk;
  if (l == null || !(l > 0)) return null;
  return dicke_mm / 1000 / l;
}

export interface KennzahlAnzeige {
  /** null = keine einzige Schicht hat den Wert → "–". */
  wert: number | null;
  /** Schichten, die mangels Wert (oder mangels Material) nicht mitgerechnet sind. */
  fehlend: number;
}

export interface KennzahlenAnzeige {
  schichten: number;
  dicke_mm: number | null;
  flaechengewicht: KennzahlAnzeige;
  r: KennzahlAnzeige;
  sd: { min: number | null; max: number | null; fehlend: number };
}

/** Kennzahlen ehrlich aufbereiten: "kein Wert" bleibt null statt 0, und es steht dabei, was fehlt. */
export function kennzahlenAnzeige(k: AufbauKennzahlen, schichten: number): KennzahlenAnzeige {
  const teil = (summe: number, ohne: number): KennzahlAnzeige => {
    const fehlend = ohne + k.unbekannt;
    return { wert: schichten - fehlend > 0 ? summe : null, fehlend: Math.min(fehlend, schichten) };
  };
  const sd = teil(0, k.ohneDiffusion);
  return {
    schichten,
    dicke_mm: schichten > 0 ? k.dicke_mm : null,
    flaechengewicht: teil(k.flaechengewicht_kg_m2, k.ohneRohdichte),
    r: teil(k.r_m2k_w, k.ohneLambda),
    sd: { min: sd.wert == null ? null : k.sd_min_m, max: sd.wert == null ? null : k.sd_max_m, fehlend: sd.fehlend },
  };
}

/** "2 von 5 Schichten ohne λ nicht mitgerechnet"; leer, wenn nichts fehlt. */
export function fehlVermerk(fehlend: number, schichten: number, was: string): string {
  if (fehlend <= 0 || schichten <= 0) return "";
  if (fehlend >= schichten) return `keine Schicht hat ${was}`;
  return `${fehlend} von ${schichten} Schichten ohne ${was} nicht mitgerechnet`;
}

// ---------- Speichern ----------

/** Verwaltungsfelder entfernen; alle Stammdaten samt Zusatzfeldern bleiben erhalten. */
export function ohneVerwaltung<T extends object>(record: T): Omit<T, keyof Verwaltung> {
  const kopie: Record<string, unknown> = { ...(record as Record<string, unknown>) };
  for (const k of VERWALTUNG) delete kopie[k];
  return kopie as Omit<T, keyof Verwaltung>;
}

/** Sind alle Werte eines Teilobjekts leer (null, undefined, "", leere Liste)? Dann wird es als null gespeichert. */
export function allesLeer(o: object): boolean {
  return Object.values(o).every((v) => v == null || v === "" || (Array.isArray(v) && v.length === 0));
}

/** Leeres Material zum Anlegen: nur Name und Kategorie, sonst nichts – keine vorbelegten Zahlen. */
export function leeresMaterial(): Omit<Material, "id"> {
  return {
    name: "Neues Material",
    kategorie: "Sonstiges",
    bereich: null,
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: null,
    mu_min: null,
    mu_max: null,
    sd_m: null,
    sd_max_m: null,
    c_j_kgk: null,
    verlegeart: null,
    format: null,
    ergiebigkeit: null,
    preis: null,
    quellen: [],
    hinweis: null,
    verarbeitung: null,
  };
}

export function istVerlegeart(v: string): v is Verlegeart {
  return (VERLEGEARTEN as readonly string[]).includes(v);
}
