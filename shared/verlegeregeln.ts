/**
 * Verlegeregeln: recherchierte Herstellerangaben zum Verlegen von Platten, als eigener
 * Datensatz neben den Materialien (Seed: server/seed/verlegeregeln.json).
 *
 * Grundsätze:
 *  - Fehlende Werte sind null oder fehlen ganz und bleiben leer – es wird NIE 0 angenommen.
 *  - Einlesen ist tolerant und verlustfrei: unbekannte Felder und unerwartete Formen bleiben
 *    erhalten. Deshalb sind die Wertfelder als `unknown` getypt; zum Rechnen gibt es die
 *    Helfer `zahlVon`, `bereichVon`, `massVon`, `querschnittVon`, zum Anzeigen `wertText`.
 *  - Abgelehnt wird nur klar Falsches (Datei keine Liste, Eintrag kein Objekt,
 *    `material_ids` keine Liste).
 */

export const ANWENDUNGEN = ["boden", "wand", "decke", "dach"] as const;
export type Anwendung = (typeof ANWENDUNGEN)[number];

export const ANWENDUNG_NAME: Record<Anwendung, string> = {
  boden: "Boden",
  wand: "Wand",
  decke: "Decke",
  dach: "Dach",
};

/** Zubehör zur Verlegung (Leiste, Kleber, Schraube, Randstreifen …). */
export interface VerlegeregelZubehoer {
  name?: unknown;
  /** z. B. "leiste", "kleber", "schraube", "randstreifen"; weitere Arten sind frei. */
  art?: unknown;
  /** Erwartet: [b, h] in mm. */
  querschnitt_mm?: unknown;
  laenge_mm?: unknown;
  /** Bei Schrauben und Klammern ist das der Befestigungsabstand. */
  achsabstand_mm?: unknown;
  abstand_wand_mm?: unknown;
  /** Erwartet: { wert, einheit }. */
  verbrauch?: unknown;
  hinweis?: unknown;
  /**
   * Optional: Kennung eines Materials der Bibliothek, dem dieses Zubehör entspricht. Nur dann
   * zählt es in Mengen und Kosten: als eigene Zubehör-Zeile der Materialliste
   * (shared/mengen/zubehoerkosten.ts) – jedes Zubehör, auch die Leisten des Verlegeplans.
   */
  material_id?: unknown;
  /** Optional, bei Leisten: Fuge am Stoß zweier Leisten, mm – eine Zahl oder ein Bereich { min, max } (über `bereichVon` lesen). */
  stossfuge_mm?: unknown;
  /** Optional, bei Leisten: kürzestes zulässiges Stück, mm. */
  mindestlaenge_mm?: unknown;
  /** Optional, bei Leisten: Mindestversatz der Stöße benachbarter Reihen, mm. */
  mindestversatz_mm?: unknown;
  /**
   * Optional, bei Leisten: Plattendicke in mm, zu der diese Leiste gehört. Führt ein Regelsatz
   * mehrere Leisten, wählt der Verlegeplan die Leiste zur Schichtdicke (`leisteAusRegel`).
   */
  fuer_dicke_mm?: unknown;
  [weitere: string]: unknown;
}

/** Beleg (Quelle) für einzelne Felder eines Regelsatzes. */
export interface VerlegeregelBeleg {
  /** Feldnamen, die dieser Beleg stützt, z. B. ["mindestversatz_mm"]. */
  felder: string[];
  url?: unknown;
  titel?: unknown;
  zitat?: unknown;
  [weitere: string]: unknown;
}

/** Ein Regelsatz: ein Produkt eines Herstellers in einer Anwendung. */
export interface Verlegeregel {
  /** Stabile Kennung; fehlt sie in der Datei, wird sie aus Hersteller, Produkt und Anwendung abgeleitet. */
  id: string;
  /** Kennungen aus der Materialbibliothek; darf leer sein und auf unbekannte Materialien zeigen. */
  material_ids: string[];
  produkt: string | null;
  hersteller: string | null;
  /** Erwartet einer aus ANWENDUNGEN; ein anderer Text bleibt erhalten. */
  anwendung: string | null;
  /** Erwartet: Zahl in mm. */
  mindestversatz_mm?: unknown;
  /** Erwartet: Zahl in mm. */
  mindestlaenge_reststueck_mm?: unknown;
  /** Erwartet: Zahl in mm. */
  randabstand_mm?: unknown;
  /** Erwartet: Zahl in mm oder ein Bereich. */
  fugenbreite_mm?: unknown;
  /** Erwartet: true/false. */
  kreuzfugen_erlaubt?: unknown;
  verband?: unknown;
  kante?: unknown;
  /** Erwartet: { l_mm, b_mm }. */
  deckmass?: unknown;
  /** Erwartet: { l_mm, b_mm }. */
  aussenmass?: unknown;
  /** Vermutlich Zuordnung Dicke in mm → Deckmaß. */
  deckmass_je_dicke_mm?: unknown;
  zubehoer: VerlegeregelZubehoer[];
  hinweise: string[];
  belege: VerlegeregelBeleg[];
  /** Text, wenn die Angaben unsicher sind; sonst null. */
  unsicher?: unknown;
  [weitere: string]: unknown;
}

/** Wie bei den Materialien (siehe shared/library.ts, Verwaltung). */
export interface VerlegeregelVerwaltung {
  herkunft: "seed" | "nutzer";
  geaendert: boolean;
  version: number;
  geaendertVon: string;
  geaendertAm: string;
}

export type VerlegeregelRecord = Verlegeregel & VerlegeregelVerwaltung;

/** Die Wertfelder eines Regelsatzes mit Beschriftung, in der Reihenfolge der Anzeige. */
export const VERLEGEREGEL_FELDER: readonly {
  feld: string;
  name: string;
  einheit: string;
  art: "wert" | "janein" | "mass";
}[] = [
  { feld: "mindestversatz_mm", name: "Mindestversatz der Stöße", einheit: "mm", art: "wert" },
  { feld: "mindestlaenge_reststueck_mm", name: "Mindestlänge Reststück", einheit: "mm", art: "wert" },
  { feld: "randabstand_mm", name: "Randabstand", einheit: "mm", art: "wert" },
  { feld: "fugenbreite_mm", name: "Fugenbreite", einheit: "mm", art: "wert" },
  { feld: "kreuzfugen_erlaubt", name: "Kreuzfugen erlaubt", einheit: "", art: "janein" },
  { feld: "verband", name: "Verband", einheit: "", art: "wert" },
  { feld: "kante", name: "Kante", einheit: "", art: "wert" },
  { feld: "deckmass", name: "Deckmaß L × B", einheit: "mm", art: "mass" },
  { feld: "aussenmass", name: "Außenmaß L × B", einheit: "mm", art: "mass" },
];

/** Alle Felder, die der Typ kennt; alles andere gilt als Zusatzfeld. */
export const VERLEGEREGEL_BEKANNTE_FELDER: readonly string[] = [
  "id",
  "material_ids",
  "produkt",
  "hersteller",
  "anwendung",
  ...VERLEGEREGEL_FELDER.map((f) => f.feld),
  "deckmass_je_dicke_mm",
  "zubehoer",
  "hinweise",
  "belege",
  "unsicher",
];

export const ZUBEHOER_BEKANNTE_FELDER: readonly string[] = [
  "name",
  "art",
  "querschnitt_mm",
  "laenge_mm",
  "achsabstand_mm",
  "abstand_wand_mm",
  "verbrauch",
  "hinweis",
  "material_id",
  "stossfuge_mm",
  "mindestlaenge_mm",
  "mindestversatz_mm",
  "fuer_dicke_mm",
];

/** Die optionalen benannten Felder am Zubehör mit Beschriftung (Anzeige nur, wenn vorhanden). */
export const ZUBEHOER_ZUSATZ_FELDER: readonly { feld: string; name: string; einheit: string }[] = [
  { feld: "fuer_dicke_mm", name: "Für Plattendicke", einheit: "mm" },
  { feld: "stossfuge_mm", name: "Stoßfuge", einheit: "mm" },
  { feld: "mindestlaenge_mm", name: "Mindestlänge", einheit: "mm" },
  { feld: "mindestversatz_mm", name: "Mindestversatz der Stöße", einheit: "mm" },
];

/** Kennung des zugeordneten Bibliotheksmaterials eines Zubehörs; null, wenn keine (brauchbare) da ist. */
export function zubehoerMaterialId(z: Pick<VerlegeregelZubehoer, "material_id"> | null | undefined): string | null {
  const m = z?.material_id;
  return typeof m === "string" && m.trim() !== "" ? m.trim() : null;
}

/** Text der Anzeige für einen leeren Wert. */
export const NICHT_ANGEGEBEN = "nicht angegeben";

/** Schlüssel, die nie aus einer Datei übernommen werden (Verwaltung, Prototyp). */
const GESPERRT: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "herkunft",
  "geaendert",
  "version",
  "geaendertVon",
  "geaendertAm",
]);

const MAX_ID = 100;

type Obj = Record<string, unknown>;

function istObj(wert: unknown): wert is Obj {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

function leer(wert: unknown): boolean {
  return wert === undefined || wert === null || (typeof wert === "string" && wert.trim() === "");
}

// ---------------------------------------------------------------------------
// Werte lesen (für Berechnungen) und anzeigen
// ---------------------------------------------------------------------------

/** Die Zahl, wenn der Wert eine endliche Zahl ist; sonst null. Text wird nicht umgedeutet. */
export function zahlVon(wert: unknown): number | null {
  return typeof wert === "number" && Number.isFinite(wert) ? wert : null;
}

/**
 * Bereich aus einer Zahl (min = max), aus { min, max } bzw. { von, bis } (auch mit Endung _mm)
 * oder aus einer Liste mit genau zwei Zahlen. Sonst null.
 */
export function bereichVon(wert: unknown): { min: number | null; max: number | null } | null {
  const z = zahlVon(wert);
  if (z !== null) return { min: z, max: z };
  if (Array.isArray(wert)) {
    if (wert.length !== 2) return null;
    const a = zahlVon(wert[0]);
    const b = zahlVon(wert[1]);
    return a === null || b === null ? null : { min: a, max: b };
  }
  if (!istObj(wert)) return null;
  const schluessel = Object.keys(wert);
  const erlaubt = ["min", "max", "von", "bis", "min_mm", "max_mm", "von_mm", "bis_mm"];
  if (schluessel.length === 0 || schluessel.some((k) => !erlaubt.includes(k))) return null;
  const min = zahlVon(wert["min"] ?? wert["von"] ?? wert["min_mm"] ?? wert["von_mm"]);
  const max = zahlVon(wert["max"] ?? wert["bis"] ?? wert["max_mm"] ?? wert["bis_mm"]);
  return min === null && max === null ? null : { min, max };
}

/** Maß { l_mm, b_mm }; null, wenn der Wert kein Objekt ist oder beide Maße fehlen. */
export function massVon(wert: unknown): { l_mm: number | null; b_mm: number | null } | null {
  if (!istObj(wert)) return null;
  const l_mm = zahlVon(wert["l_mm"]);
  const b_mm = zahlVon(wert["b_mm"]);
  return l_mm === null && b_mm === null ? null : { l_mm, b_mm };
}

/** Querschnitt aus [b, h] oder { b, h } bzw. { b_mm, h_mm }; sonst null. */
export function querschnittVon(wert: unknown): { b: number | null; h: number | null } | null {
  let b: number | null = null;
  let h: number | null = null;
  if (Array.isArray(wert)) {
    if (wert.length !== 2) return null;
    b = zahlVon(wert[0]);
    h = zahlVon(wert[1]);
  } else if (istObj(wert)) {
    b = zahlVon(wert["b"] ?? wert["b_mm"]);
    h = zahlVon(wert["h"] ?? wert["h_mm"]);
  }
  return b === null && h === null ? null : { b, h };
}

function fmt(n: number): string {
  return n.toLocaleString("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 4 });
}

/**
 * Beliebigen Wert als Text für die Anzeige; null = nicht angegeben.
 * Zahlen und Bereiche bekommen die Einheit, alles Unerwartete wird ausgeschrieben
 * (Listen mit Komma, Objekte als "schlüssel: wert").
 */
export function wertText(wert: unknown, einheit = ""): string | null {
  if (leer(wert)) return null;
  const e = einheit ? " " + einheit : "";
  if (typeof wert === "number") return Number.isFinite(wert) ? fmt(wert) + e : String(wert);
  if (typeof wert === "boolean") return wert ? "ja" : "nein";
  if (typeof wert === "string") return wert.trim();
  const b = bereichVon(wert);
  if (b && !Array.isArray(wert)) {
    if (b.min !== null && b.max !== null) return b.min === b.max ? fmt(b.min) + e : `${fmt(b.min)} – ${fmt(b.max)}${e}`;
    return b.min !== null ? `ab ${fmt(b.min)}${e}` : `bis ${fmt(b.max!)}${e}`;
  }
  if (Array.isArray(wert)) {
    if (wert.length === 0) return null;
    return wert.map((w) => wertText(w) ?? NICHT_ANGEGEBEN).join(", ") + (wert.every((w) => typeof w === "number") ? e : "");
  }
  if (istObj(wert)) {
    const teile = Object.entries(wert).map(([k, w]) => `${k}: ${wertText(w) ?? NICHT_ANGEGEBEN}`);
    return teile.length === 0 ? null : teile.join("; ");
  }
  return String(wert);
}

/**
 * Zahl oder Bereich in Worten: "3 mm", "1 bis 5 mm", "ab 1 mm", "bis 5 mm". null, wenn der Wert
 * weder Zahl noch Bereich ist (dann `wertText` benutzen).
 */
export function bereichText(wert: unknown, einheit = ""): string | null {
  const b = bereichVon(wert);
  if (!b) return null;
  const e = einheit ? " " + einheit : "";
  if (b.min !== null && b.max !== null) return b.min === b.max ? fmt(b.min) + e : `${fmt(b.min)} bis ${fmt(b.max)}${e}`;
  return b.min !== null ? `ab ${fmt(b.min)}${e}` : `bis ${fmt(b.max!)}${e}`;
}

/** Maß als "L × B mm"; unerwartete Formen als Text; null = nicht angegeben. */
export function massText(wert: unknown): string | null {
  const m = massVon(wert);
  if (m && istObj(wert) && Object.keys(wert).every((k) => k === "l_mm" || k === "b_mm")) {
    return `${m.l_mm === null ? "?" : fmt(m.l_mm)} × ${m.b_mm === null ? "?" : fmt(m.b_mm)} mm`;
  }
  if (istObj(wert) && Object.values(wert).every(leer)) return null;
  return wertText(wert);
}

/** Querschnitt als "b × h mm"; unerwartete Formen als Text; null = nicht angegeben. */
export function querschnittText(wert: unknown): string | null {
  const q = querschnittVon(wert);
  if (q && Array.isArray(wert)) return `${q.b === null ? "?" : fmt(q.b)} × ${q.h === null ? "?" : fmt(q.h)} mm`;
  if (Array.isArray(wert) && wert.every(leer)) return null;
  return wertText(wert);
}

/** Verbrauch { wert, einheit } als "1,5 kg/m²"; unerwartete Formen als Text. */
export function verbrauchText(wert: unknown): string | null {
  if (istObj(wert) && Object.keys(wert).every((k) => k === "wert" || k === "einheit")) {
    const w = wertText(wert["wert"]);
    if (w === null) return null;
    const e = wertText(wert["einheit"]);
    return e ? `${w} ${e}` : w;
  }
  return wertText(wert);
}

/** Text eines Wertfelds aus VERLEGEREGEL_FELDER; null = nicht angegeben. */
export function feldText(regel: Verlegeregel, feld: string): string | null {
  const f = VERLEGEREGEL_FELDER.find((x) => x.feld === feld);
  const wert = regel[feld];
  if (f?.art === "mass") return massText(wert);
  return wertText(wert, f?.einheit ?? "");
}

/**
 * Text zur Unsicherheit; null, wenn nichts vermerkt ist (null, leer oder false).
 * `true` ohne Erläuterung wird ausgeschrieben.
 */
export function unsicherText(regel: Pick<Verlegeregel, "unsicher">): string | null {
  const u = regel.unsicher;
  if (leer(u) || u === false) return null;
  if (u === true) return "Als unsicher gekennzeichnet (ohne Erläuterung).";
  return wertText(u);
}

/** Anwendung als bekannter Wert oder null (unbekannter Text, leer). */
export function anwendungVon(regel: Pick<Verlegeregel, "anwendung">): Anwendung | null {
  const a = regel.anwendung;
  return a !== null && (ANWENDUNGEN as readonly string[]).includes(a) ? (a as Anwendung) : null;
}

/** Beschriftung der Anwendung; unbekannter Text bleibt, leer = "Anwendung nicht angegeben". */
export function anwendungName(regel: Pick<Verlegeregel, "anwendung">): string {
  const a = anwendungVon(regel);
  return a ? ANWENDUNG_NAME[a] : (regel.anwendung ?? "Anwendung nicht angegeben");
}

/** "Hersteller Produkt" für Listen und Überschriften. */
export function regelTitel(regel: Pick<Verlegeregel, "hersteller" | "produkt">): string {
  return [regel.hersteller, regel.produkt].filter(Boolean).join(" ") || "Ohne Bezeichnung";
}

/**
 * Zuordnung Dicke → Wert aus `deckmass_je_dicke_mm`, nach Dicke sortiert. null, wenn der
 * Wert kein Objekt mit Zahlen als Schlüsseln ist (dann als Text anzeigen: wertText).
 */
export function jeDickeVon(wert: unknown): { dicke_mm: number; wert: unknown }[] | null {
  if (!istObj(wert)) return null;
  const eintraege = Object.entries(wert);
  if (eintraege.length === 0 || eintraege.some(([k]) => !/^\d+([.,]\d+)?$/.test(k.trim()))) return null;
  return eintraege
    .map(([k, w]) => ({ dicke_mm: Number(k.trim().replace(",", ".")), wert: w }))
    .sort((a, b) => a.dicke_mm - b.dicke_mm);
}

// ---------------------------------------------------------------------------
// Suchen
// ---------------------------------------------------------------------------

/**
 * Regelsätze eines Materials. Mit `anwendung` zuerst die Sätze genau dieser Anwendung,
 * danach Sätze ohne Angabe einer Anwendung (gelten als allgemein). Sätze einer anderen
 * Anwendung fallen weg.
 */
export function regelnFuerMaterial<T extends Verlegeregel>(
  regeln: readonly T[],
  materialId: string,
  anwendung?: Anwendung | null,
): T[] {
  const zum = regeln.filter((r) => r.material_ids.includes(materialId));
  if (anwendung === undefined || anwendung === null) return zum;
  return [...zum.filter((r) => r.anwendung === anwendung), ...zum.filter((r) => r.anwendung === null)];
}

/**
 * Der Regelsatz, der für einen Verlegeplan gilt: der mit der gewählten Kennung, wenn er unter
 * den passenden ist; sonst der erste (Vorgabe). null, wenn keiner passt.
 */
export function gewaehlteRegel<T extends Pick<Verlegeregel, "id">>(passende: readonly T[], regelId?: string | null): T | null {
  return (regelId ? passende.find((r) => r.id === regelId) : undefined) ?? passende[0] ?? null;
}

function feldPasst(belegFeldRoh: string, feldRoh: string): boolean {
  // Die Belege nennen Felder auch mit Zusatz in Klammern ("hinweise (Spachtelfuge)") und Zubehör ohne
  // Nummer ("zubehoer.achsabstand_mm"). Der Zusatz wird überlesen, die Nummer zählt nicht: Ein Beleg für
  // "zubehoer…" gilt deshalb für jedes Zubehör des Satzes (welches gemeint ist, sagt die Datei nicht).
  // Nennt der Beleg selbst eine Nummer ("zubehoer[0]…"), gilt er nur für dieses Zubehör.
  const belegFeld = belegFeldRoh.replace(/\s*\(.*$/, "").trim();
  const feld = /\[\d+\]/.test(belegFeld) ? feldRoh.trim() : feldRoh.replace(/\[\d+\]/g, "").trim();
  if (belegFeld === "") return false;
  if (belegFeld === feld) return true;
  // "deckmass" belegt auch "deckmass.l_mm" und umgekehrt; ebenso "zubehoer" ↔ "zubehoer[0].name".
  const beginnt = (lang: string, kurz: string): boolean =>
    lang.startsWith(kurz) && (lang[kurz.length] === "." || lang[kurz.length] === "[");
  return beginnt(belegFeld, feld) || beginnt(feld, belegFeld);
}

/** Alle Belege, die das Feld nennen, jeweils mit ihrer Stelle in `regel.belege`. */
export function belegeFuerFeld(
  regel: Pick<Verlegeregel, "belege">,
  feld: string,
): { index: number; beleg: VerlegeregelBeleg }[] {
  const treffer: { index: number; beleg: VerlegeregelBeleg }[] = [];
  regel.belege.forEach((beleg, index) => {
    if (beleg.felder.some((f) => feldPasst(f, feld))) treffer.push({ index, beleg });
  });
  return treffer;
}

/** Der erste Beleg, der das Feld nennt; undefined, wenn keiner es nennt. */
export function belegFuerFeld(regel: Pick<Verlegeregel, "belege">, feld: string): VerlegeregelBeleg | undefined {
  return belegeFuerFeld(regel, feld)[0]?.beleg;
}

/** Felder, die es am Regelsatz gibt, die der Typ aber nicht kennt (für die Anzeige als Text). */
export function zusatzfelder(regel: Verlegeregel): { feld: string; wert: unknown }[] {
  const bekannt = new Set([...VERLEGEREGEL_BEKANNTE_FELDER, ...GESPERRT]);
  return Object.entries(regel)
    .filter(([k, w]) => !bekannt.has(k) && !leer(w))
    .map(([feld, wert]) => ({ feld, wert }));
}

/** Kennungen in `material_ids`, die es in der Bibliothek nicht gibt. */
export function unbekannteMaterialien(regel: Pick<Verlegeregel, "material_ids">, gibtEs: (id: string) => boolean): string[] {
  return regel.material_ids.filter((id) => !gibtEs(id));
}

// ---------------------------------------------------------------------------
// Einlesen
// ---------------------------------------------------------------------------

function teil(text: unknown): string {
  if (typeof text !== "string") return "";
  return text
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Stabile Kennung aus Hersteller, Produkt und Anwendung, z. B.
 * "vr-testhersteller-testplatte-boden". Gleiche Angaben ergeben immer dieselbe Kennung.
 */
export function verlegeregelId(roh: { hersteller?: unknown; produkt?: unknown; anwendung?: unknown }): string {
  const teile = [teil(roh.hersteller), teil(roh.produkt), teil(roh.anwendung)].filter((t) => t !== "");
  const id = teile.length === 0 ? "vr-ohne-angabe" : "vr-" + teile.join("-");
  return id.slice(0, MAX_ID).replace(/-+$/, "");
}

function textOderNull(wert: unknown): string | null {
  if (leer(wert)) return null;
  return typeof wert === "string" ? wert.trim() : (wertText(wert) ?? null);
}

/** Liste von Texten: ein einzelner Text wird zur Liste, Nicht-Text wird ausgeschrieben. */
function textListe(wert: unknown): string[] {
  const liste = Array.isArray(wert) ? wert : [wert];
  const aus: string[] = [];
  for (const w of liste) {
    const t = typeof w === "string" ? w.trim() : wertText(w);
    if (t) aus.push(t);
  }
  return aus;
}

export interface LeseOptionen {
  /** Diese Kennung gilt statt der im Eingang (z. B. aus dem Pfad bei PUT). */
  id?: string;
}

/**
 * Bringt einen Regelsatz in die Form von `Verlegeregel`, ohne etwas zu verlieren:
 *  - `id`: aus dem Eingang, sonst aus Hersteller, Produkt und Anwendung abgeleitet.
 *  - `material_ids`, `zubehoer`, `hinweise`, `belege` sind danach immer Listen. Hat eines dieser
 *    Felder eine unerwartete Form (keine Liste), bleibt das Original unter `<feld>_unerwartet`
 *    erhalten. Listeneinträge, die kein Objekt sind, werden bei Zubehör zu { name: Text },
 *    bei Belegen zu { felder: [], url } bzw. { felder: [], titel }.
 *  - Alle übrigen Felder – bekannte wie unbekannte – werden unverändert übernommen.
 * Wirft einen Fehler mit verständlicher Meldung, wenn der Eintrag kein Objekt ist oder
 * `material_ids` weder Liste noch Text noch leer ist.
 */
export function leseVerlegeregel(eingang: unknown, opts?: LeseOptionen): Verlegeregel {
  if (!istObj(eingang)) throw new Error("Ein Regelsatz muss ein Objekt sein.");

  const rest: Obj = {};
  for (const [k, w] of Object.entries(eingang)) {
    if (GESPERRT.has(k) || w === undefined) continue;
    rest[k] = w;
  }

  const rohIds = eingang["material_ids"];
  let material_ids: string[];
  if (rohIds === undefined || rohIds === null) material_ids = [];
  else if (typeof rohIds === "string") material_ids = rohIds.trim() === "" ? [] : [rohIds.trim()];
  else if (Array.isArray(rohIds)) {
    material_ids = [];
    for (const m of rohIds) {
      if (typeof m !== "string" && typeof m !== "number") {
        throw new Error('Feld "material_ids" muss eine Liste von Kennungen sein.');
      }
      const id = String(m).trim();
      if (id !== "" && !material_ids.includes(id)) material_ids.push(id);
    }
  } else throw new Error('Feld "material_ids" muss eine Liste von Kennungen sein.');

  const liste = (feld: string): unknown[] => {
    const w = eingang[feld];
    if (w === undefined || w === null) return [];
    if (Array.isArray(w)) return w;
    rest[`${feld}_unerwartet`] = w;
    return [];
  };

  const zubehoer: VerlegeregelZubehoer[] = liste("zubehoer")
    .filter((z) => !leer(z))
    .map((z) => (istObj(z) ? z : { name: wertText(z) }));

  const rohHinweise = eingang["hinweise"];
  const hinweise = typeof rohHinweise === "string" ? textListe(rohHinweise) : textListe(liste("hinweise"));

  const belege: VerlegeregelBeleg[] = liste("belege")
    .filter((b) => !leer(b))
    .map((b) => {
      if (!istObj(b)) {
        const t = wertText(b) ?? "";
        return /^https?:\/\//i.test(t) ? { felder: [], url: t } : { felder: [], titel: t };
      }
      const f = b["felder"];
      const felder = leer(f) ? [] : textListe(typeof f === "string" ? f.split(/[,;]\s*|\s+/) : f);
      return { ...b, felder };
    });

  const anw = textOderNull(eingang["anwendung"]);
  const anwendung = anw !== null && (ANWENDUNGEN as readonly string[]).includes(anw.toLowerCase()) ? anw.toLowerCase() : anw;
  const produkt = textOderNull(eingang["produkt"]);
  const hersteller = textOderNull(eingang["hersteller"]);

  let id: string;
  if (opts?.id !== undefined) id = opts.id.trim();
  else if (typeof eingang["id"] === "string" && eingang["id"].trim() !== "") id = eingang["id"].trim();
  else if (typeof eingang["id"] === "number") id = String(eingang["id"]);
  else id = verlegeregelId({ hersteller, produkt, anwendung });
  if (id === "") throw new Error('Feld "id" ist leer.');
  if (id.length > MAX_ID) throw new Error(`Feld "id" ist zu lang (höchstens ${MAX_ID} Zeichen).`);

  return { ...rest, id, material_ids, produkt, hersteller, anwendung, zubehoer, hinweise, belege };
}

export interface LeseErgebnis {
  regeln: Verlegeregel[];
  /** Abgelehnte Einträge, jeweils mit Stelle und Grund. */
  fehler: string[];
  /** Auffälligkeiten, die nichts verhindern (z. B. doppelte Kennung, die eine Nummer bekam). */
  hinweise: string[];
}

/**
 * Liest den Inhalt einer Datei: eine Liste von Regelsätzen oder ein Objekt mit der Liste
 * unter "verlegeregeln". Wirft einen Fehler, wenn es keine Liste ist. Einzelne kaputte
 * Einträge werden übersprungen und stehen in `fehler`.
 * Ergeben zwei Einträge ohne eigene id dieselbe abgeleitete Kennung, bekommt der spätere
 * "-2", "-3" … angehängt (in der Reihenfolge der Datei). Zwei gleiche ausdrückliche ids
 * sind ein Fehler; der zweite Eintrag wird übersprungen.
 */
export function leseVerlegeregeln(json: unknown): LeseErgebnis {
  const roh = istObj(json) && Array.isArray(json["verlegeregeln"]) ? json["verlegeregeln"] : json;
  if (!Array.isArray(roh)) {
    throw new Error('Erwartet wird eine Liste von Regelsätzen (oder ein Objekt mit der Liste unter "verlegeregeln").');
  }
  const ergebnis: LeseErgebnis = { regeln: [], fehler: [], hinweise: [] };
  const gesehen = new Set<string>();
  roh.forEach((eintrag, i) => {
    const stelle = `Regelsatz ${i + 1}`;
    let regel: Verlegeregel;
    try {
      regel = leseVerlegeregel(eintrag);
    } catch (error) {
      ergebnis.fehler.push(`${stelle}: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    const name = ` ("${regelTitel(regel)}")`;
    if (gesehen.has(regel.id)) {
      const eigeneId = istObj(eintrag) && !leer(eintrag["id"]);
      if (eigeneId) {
        ergebnis.fehler.push(`${stelle}${name}: Die Kennung "${regel.id}" kommt mehrfach vor, übersprungen.`);
        return;
      }
      const basis = regel.id.slice(0, MAX_ID - 4);
      let n = 2;
      while (gesehen.has(`${basis}-${n}`)) n++;
      ergebnis.hinweise.push(
        `${stelle}${name}: Hersteller, Produkt und Anwendung kommen mehrfach vor; Kennung "${basis}-${n}" vergeben.`,
      );
      regel = { ...regel, id: `${basis}-${n}` };
    }
    gesehen.add(regel.id);
    ergebnis.regeln.push(regel);
  });
  return ergebnis;
}

// ---------------------------------------------------------------------------
// Bearbeiten (Oberfläche und Server)
// ---------------------------------------------------------------------------

const VERWALTUNG_FELDER: readonly (keyof VerlegeregelVerwaltung)[] = ["herkunft", "geaendert", "version", "geaendertVon", "geaendertAm"];

/** Regelsatz ohne Verwaltungsfelder; alle übrigen Felder – auch unbekannte – bleiben erhalten. */
export function verlegeregelOhneVerwaltung(record: Verlegeregel): Verlegeregel {
  const kopie: Obj = { ...record };
  for (const k of VERWALTUNG_FELDER) delete kopie[k];
  return kopie as Verlegeregel;
}

/**
 * Vorlage für ein Duplikat: tiefe Kopie ohne Kennung und ohne Verwaltungsfelder, das Produkt
 * bekommt den Zusatz " (Kopie)". Alle Werte, Zubehör, Hinweise, Belege und Zusatzfelder bleiben.
 */
export function verlegeregelKopie(regel: Verlegeregel): Omit<Verlegeregel, "id"> {
  const kopie = JSON.parse(JSON.stringify(verlegeregelOhneVerwaltung(regel))) as Obj;
  delete kopie["id"];
  const produkt = typeof kopie["produkt"] === "string" && kopie["produkt"].trim() !== "" ? `${kopie["produkt"].trim()} (Kopie)` : "Kopie";
  return { ...kopie, produkt } as Omit<Verlegeregel, "id">;
}

const ZUBEHOER_VERWEIS = /^(\s*zubehoer)\[(\d+)\]/;

/** Stelle des Zubehörs, die ein Feldname eines Belegs nennt ("zubehoer[1].verbrauch" → 1); sonst null. */
export function zubehoerIndexVon(feld: string): number | null {
  const m = ZUBEHOER_VERWEIS.exec(feld);
  return m ? Number(m[2]) : null;
}

/**
 * Führt die Verweise der Belege auf Zubehör mit, wenn sich die Zubehör-Liste ändert.
 * `neueStelle` nennt zu jeder alten Stelle die neue; null = dieses Zubehör gibt es nicht mehr –
 * der Verweis darauf wird aus dem Beleg genommen und steht in `entfernt`. Verweise auf Stellen,
 * die es schon vorher nicht gab (verwaist), und Feldnamen ohne Nummer bleiben unverändert.
 */
export function belegeNachZubehoerAenderung(
  belege: readonly VerlegeregelBeleg[],
  anzahlVorher: number,
  neueStelle: (alt: number) => number | null,
): { belege: VerlegeregelBeleg[]; entfernt: { beleg: number; feld: string }[] } {
  const entfernt: { beleg: number; feld: string }[] = [];
  const neu = belege.map((b, i) => {
    const felder: string[] = [];
    for (const feld of b.felder) {
      const alt = zubehoerIndexVon(feld);
      if (alt === null || alt >= anzahlVorher) {
        felder.push(feld);
        continue;
      }
      const ziel = neueStelle(alt);
      if (ziel === null) entfernt.push({ beleg: i, feld });
      else felder.push(feld.replace(ZUBEHOER_VERWEIS, `$1[${ziel}]`));
    }
    return { ...b, felder };
  });
  return { belege: neu, entfernt };
}

/** Verweise der Belege auf Zubehör, das es im Regelsatz nicht gibt ("zubehoer[5]…" bei nur drei Zubehörteilen). */
export function verwaisteBelegVerweise(regel: Pick<Verlegeregel, "belege" | "zubehoer">): { beleg: number; feld: string }[] {
  const aus: { beleg: number; feld: string }[] = [];
  regel.belege.forEach((b, beleg) => {
    for (const feld of b.felder) {
      const i = zubehoerIndexVon(feld);
      if (i !== null && i >= regel.zubehoer.length) aus.push({ beleg, feld });
    }
  });
  return aus;
}
