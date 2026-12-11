import { ARTEN, HOEHENBEZUEGE, istArt, KLASSE_NAME, type Hoehenbezug, type Klasse } from "./ausbau/katalog.ts";
import { leseForm, type Form } from "./ausbau/form.ts";
import type { Verwaltung } from "./library.ts";

/**
 * Einrichtung: Möbel und Einrichtungsgegenstände (Bett, Sofa, Tisch, WC, Dusche …) als
 * Einträge der projektübergreifenden Bibliothek (Seed: server/seed/einrichtung.json).
 *
 * Ein Eintrag ist eine VORLAGE für alles, was sich einfügen lässt: Einrichtung (Möbel, Sanitär,
 * Geräte), Bauteile (Balken, Stütze, Rohr …) und Störkonturen (Ofen, Schacht, Treppe) – die
 * Klasse folgt aus der Art (shared/ausbau/katalog.ts). Beim Einfügen wird daraus ein Element mit
 * Name, Maßen, Höhe und Form als Kopie. Das gesetzte
 * Möbel merkt sich die Herkunft in `vorlageId`, hängt aber nicht weiter an der Bibliothek:
 * Ändert oder löscht jemand den Eintrag, bleiben gesetzte Möbel, wie sie sind.
 *
 * Maße in cm wie im Modell. Die mitgelieferten Maße sind TYPISCHE RICHTWERTE (gängige
 * Größen), keine Herstellerangaben – `richtwert: true` kennzeichnet das, die Oberfläche
 * zeigt es an. Wer echte Maße eines Produkts einträgt, nimmt den Haken heraus.
 *
 * 3D: `form` (shared/ausbau/form.ts) – Vorlage mit Parametern oder freie Teile in der Hülle
 * Breite × Tiefe × Höhe; ohne Form ein Block. Höhenlage: `hoehenbezug` "boden" (ab
 * `unterkante_cm`), "decke" (Oberkante an der Decke) oder "voll" (Boden bis Decke).
 *
 * Draufsicht: `symbolPfad` liefert die Linien des Symbols als SVG-Pfad in Objektkoordinaten
 * (Mitte = 0,0; Breite entlang x, Tiefe entlang y). Die Rückseite (an der Wand: Kopfende,
 * Rückenlehne, Spülkasten) liegt bei y = −Tiefe/2, also bei 0° oben – dort, wo im Grundriss
 * auch der Drehgriff sitzt. Der Umriss selbst ist nicht Teil des Pfads.
 */

export const EINRICHTUNG_SYMBOLE = [
  "rechteck",
  "bett",
  "sofa",
  "sessel",
  "tisch",
  "tisch_rund",
  "stuhl",
  "schrank",
  "kuechenzeile",
  "herd",
  "spuele",
  "wc",
  "waschtisch",
  "dusche",
  "badewanne",
  "waschmaschine",
] as const;
export type EinrichtungSymbol = (typeof EINRICHTUNG_SYMBOLE)[number];

export const SYMBOL_NAME: Record<EinrichtungSymbol, string> = {
  rechteck: "Rechteck (ohne Zeichen)",
  bett: "Bett",
  sofa: "Sofa",
  sessel: "Sessel",
  tisch: "Tisch",
  tisch_rund: "Tisch, rund",
  stuhl: "Stuhl",
  schrank: "Schrank",
  kuechenzeile: "Küchenzeile",
  herd: "Herd, Kochfeld",
  spuele: "Spüle",
  wc: "WC",
  waschtisch: "Waschtisch",
  dusche: "Dusche",
  badewanne: "Badewanne",
  waschmaschine: "Waschmaschine, Trockner",
};

/** Vorschlag für Kategorien; frei wählbar, ein anderer Text bleibt erhalten. */
export const EINRICHTUNG_KATEGORIEN = ["Wohnen", "Essen", "Schlafen", "Küche", "Bad", "Hauswirtschaft", "Büro", "Flur", "Kinder", "Tragwerk", "Leitungen und Kanäle", "Rohbau", "Sonstiges"] as const;

/** Grenzen für Maße in cm (wie die Felder im Grundriss). */
export const EINRICHTUNG_MAX_CM = 5000;

export interface Einrichtung {
  /** Dauerhafte Kennung. */
  id: string;
  name: string;
  kategorie: string;
  /** Ausdehnung entlang der Vorderseite, cm. */
  breite_cm: number;
  /** Von der Rückseite zur Vorderseite, cm. */
  tiefe_cm: number;
  /** Höhe, cm; null = nicht angegeben (3D nimmt dann eine Darstellungshöhe). */
  hoehe_cm: number | null;
  symbol: EinrichtungSymbol;
  /** true = typischer Richtwert, keine Herstellerangabe. */
  richtwert: boolean;
  hinweis: string | null;
  /** Art (shared/ausbau/katalog.ts); bestimmt die Klasse. Fehlt sie: "moebel". */
  art: string;
  /** 3D-Form; null = Block über die ganze Hülle. */
  form: Form | null;
  /** Höhenlage, siehe Kopf der Datei. */
  hoehenbezug: Hoehenbezug;
  /** Unterkante über dem fertigen Boden (cm), nur bei hoehenbezug "boden". */
  unterkante_cm: number;
}

export type EinrichtungRecord = Einrichtung & Verwaltung;

/** Klasse eines Eintrags (aus seiner Art). */
export function klasseVon(e: Pick<Einrichtung, "art">): Klasse {
  return ARTEN[e.art]?.klasse ?? "einrichtung";
}

export const istSymbol = (v: unknown): v is EinrichtungSymbol => typeof v === "string" && (EINRICHTUNG_SYMBOLE as readonly string[]).includes(v);

function istObjekt(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function mass(wert: unknown, feld: string, leerErlaubt: boolean): number | null {
  if (wert === undefined || wert === null) {
    if (leerErlaubt) return null;
    throw new Error(`"${feld}" fehlt.`);
  }
  if (typeof wert !== "number" || !Number.isFinite(wert)) throw new Error(`"${feld}" muss eine Zahl sein.`);
  if (wert <= 0 || wert > EINRICHTUNG_MAX_CM) throw new Error(`"${feld}" muss größer 0 und höchstens ${EINRICHTUNG_MAX_CM} cm sein.`);
  return wert;
}

function text(wert: unknown, feld: string): string | null {
  if (wert === undefined || wert === null) return null;
  if (typeof wert !== "string") throw new Error(`"${feld}" muss ein Text sein.`);
  return wert;
}

/**
 * Prüft einen Eintrag (aus Datei oder Anfrage) und gibt ihn in fester Form zurück.
 * Wirft bei Fehlern mit verständlicher Meldung. Pflicht: `id` (oder `opts.id`), `name`,
 * `breite_cm`, `tiefe_cm`. Leere Kategorie → "Sonstiges", fehlendes Symbol → "rechteck",
 * fehlendes `richtwert` → false. Verwaltungsfelder und unbekannte Felder fallen weg.
 */
export function leseEinrichtung(input: unknown, opts?: { id?: string }): Einrichtung {
  if (!istObjekt(input)) throw new Error("Der Eintrag ist kein Objekt.");
  const id = opts?.id ?? input["id"];
  if (typeof id !== "string" || id.trim() === "") throw new Error('"id" fehlt.');
  const name = text(input["name"], "name")?.trim() ?? "";
  if (name === "") throw new Error('"name" fehlt.');
  const kategorie = text(input["kategorie"], "kategorie")?.trim() || "Sonstiges";
  const symbolRoh = input["symbol"];
  if (symbolRoh !== undefined && symbolRoh !== null && !istSymbol(symbolRoh)) {
    throw new Error(`Unbekanntes Symbol ${JSON.stringify(symbolRoh)}. Erlaubt: ${EINRICHTUNG_SYMBOLE.join(", ")}.`);
  }
  const richtwert = input["richtwert"];
  if (richtwert !== undefined && richtwert !== null && typeof richtwert !== "boolean") throw new Error('"richtwert" muss true oder false sein.');
  const art = input["art"];
  if (art !== undefined && art !== null && !istArt(art)) throw new Error(`Unbekannte Art ${JSON.stringify(art)}. Erlaubt: ${Object.keys(ARTEN).join(", ")}.`);
  const bezug = input["hoehenbezug"];
  if (bezug !== undefined && bezug !== null && !(HOEHENBEZUEGE as readonly unknown[]).includes(bezug)) throw new Error(`"hoehenbezug" muss eines von ${HOEHENBEZUEGE.join(", ")} sein.`);
  const uk = input["unterkante_cm"];
  if (uk !== undefined && uk !== null && (typeof uk !== "number" || !Number.isFinite(uk) || uk < 0 || uk > EINRICHTUNG_MAX_CM)) throw new Error(`"unterkante_cm" muss zwischen 0 und ${EINRICHTUNG_MAX_CM} cm liegen.`);
  return {
    id,
    name,
    kategorie,
    breite_cm: mass(input["breite_cm"], "breite_cm", false)!,
    tiefe_cm: mass(input["tiefe_cm"], "tiefe_cm", false)!,
    hoehe_cm: mass(input["hoehe_cm"], "hoehe_cm", true),
    symbol: istSymbol(symbolRoh) ? symbolRoh : "rechteck",
    richtwert: richtwert === true,
    hinweis: text(input["hinweis"], "hinweis")?.trim() || null,
    art: istArt(art) ? art : "moebel",
    form: leseForm(input["form"]),
    hoehenbezug: (bezug as Hoehenbezug | undefined | null) ?? "boden",
    unterkante_cm: typeof uk === "number" ? uk : 0,
  };
}

/** Liest eine Seed-Datei (Liste von Einträgen). Kaputte Einträge stehen in `fehler`, der Rest wird gelesen. */
export function leseEinrichtungen(input: unknown): { eintraege: Einrichtung[]; fehler: string[] } {
  if (!Array.isArray(input)) throw new Error("Die Datei muss eine Liste von Einträgen sein.");
  const eintraege: Einrichtung[] = [];
  const fehler: string[] = [];
  const gesehen = new Set<string>();
  input.forEach((roh, i) => {
    try {
      const e = leseEinrichtung(roh);
      if (gesehen.has(e.id)) {
        fehler.push(`Eintrag ${i + 1}: Die Kennung "${e.id}" kommt mehrfach vor; es gilt der erste.`);
        return;
      }
      gesehen.add(e.id);
      eintraege.push(e);
    } catch (error) {
      const name = istObjekt(roh) && typeof roh["name"] === "string" ? ` ("${roh["name"]}")` : "";
      fehler.push(`Eintrag ${i + 1}${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  return { eintraege, fehler };
}

/** Eintrag ohne Verwaltungsfelder (für PUT und Export). */
export function einrichtungOhneVerwaltung(r: Einrichtung | EinrichtungRecord): Einrichtung {
  return {
    id: r.id,
    name: r.name,
    kategorie: r.kategorie,
    breite_cm: r.breite_cm,
    tiefe_cm: r.tiefe_cm,
    hoehe_cm: r.hoehe_cm,
    symbol: r.symbol,
    richtwert: r.richtwert,
    hinweis: r.hinweis,
    art: r.art ?? "moebel",
    form: r.form ?? null,
    hoehenbezug: r.hoehenbezug ?? "boden",
    unterkante_cm: r.unterkante_cm ?? 0,
  };
}

/** Vorlage für eine Kopie: gleicher Inhalt, Name mit " (Kopie)", ohne Kennung. */
export function einrichtungKopie(r: Einrichtung | EinrichtungRecord): Omit<Einrichtung, "id"> {
  const { id: _id, ...rest } = einrichtungOhneVerwaltung(r);
  return { ...rest, name: `${r.name} (Kopie)` };
}

const vergleich = (a: string, b: string): number => a.localeCompare(b, "de", { sensitivity: "base" });

/** Reihenfolge der Liste: Kategorie, Name, Kennung. */
export function einrichtungReihenfolge(a: Einrichtung, b: Einrichtung): number {
  return vergleich(a.kategorie, b.kategorie) || vergleich(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Nach Kategorie gruppiert (Reihenfolge wie `einrichtungReihenfolge`). */
export function gruppiereEinrichtung<T extends Einrichtung>(liste: readonly T[]): { kategorie: string; eintraege: T[] }[] {
  const gruppen = new Map<string, T[]>();
  for (const e of [...liste].sort(einrichtungReihenfolge)) {
    const g = gruppen.get(e.kategorie);
    if (g) g.push(e);
    else gruppen.set(e.kategorie, [e]);
  }
  return [...gruppen].map(([kategorie, eintraege]) => ({ kategorie, eintraege }));
}

/** Suche in Name und Kategorie (Groß-/Kleinschreibung egal). */
export function filtereEinrichtung<T extends Einrichtung>(liste: readonly T[], suche: string): T[] {
  const s = suche.trim().toLocaleLowerCase("de");
  if (!s) return [...liste];
  return liste.filter((e) => `${e.name} ${e.kategorie} ${SYMBOL_NAME[e.symbol]} ${ARTEN[e.art]?.name ?? ""} ${KLASSE_NAME[klasseVon(e)]}`.toLocaleLowerCase("de").includes(s));
}

// ---------------------------------------------------------------- Draufsicht

const z = (n: number): string => String(Math.round(n * 100) / 100);

/** Rechteck als geschlossener Pfad, optional mit gerundeten Ecken. */
function rechteck(x0: number, y0: number, b: number, t: number, r = 0): string {
  if (b <= 0 || t <= 0) return "";
  const rr = Math.max(0, Math.min(r, b / 2, t / 2));
  if (rr === 0) return `M${z(x0)} ${z(y0)}h${z(b)}v${z(t)}h${z(-b)}Z`;
  return (
    `M${z(x0 + rr)} ${z(y0)}h${z(b - 2 * rr)}a${z(rr)} ${z(rr)} 0 0 1 ${z(rr)} ${z(rr)}` +
    `v${z(t - 2 * rr)}a${z(rr)} ${z(rr)} 0 0 1 ${z(-rr)} ${z(rr)}` +
    `h${z(-(b - 2 * rr))}a${z(rr)} ${z(rr)} 0 0 1 ${z(-rr)} ${z(-rr)}` +
    `v${z(-(t - 2 * rr))}a${z(rr)} ${z(rr)} 0 0 1 ${z(rr)} ${z(-rr)}Z`
  );
}

/** Ellipse um (cx, cy) als Pfad aus zwei Bögen. */
function ellipse(cx: number, cy: number, rx: number, ry: number): string {
  if (rx <= 0 || ry <= 0) return "";
  return `M${z(cx - rx)} ${z(cy)}a${z(rx)} ${z(ry)} 0 1 0 ${z(2 * rx)} 0a${z(rx)} ${z(ry)} 0 1 0 ${z(-2 * rx)} 0`;
}

const linie = (x1: number, y1: number, x2: number, y2: number): string => `M${z(x1)} ${z(y1)}L${z(x2)} ${z(y2)}`;

/**
 * Linien des Symbols in Objektkoordinaten (siehe Kopf der Datei). Leer für "rechteck" und
 * für Maße, bei denen das Zeichen nicht mehr hineinpasst. Reine Darstellung: Die Teile
 * (Kissen, Lehnen, Becken …) sind nach Anteilen der Maße gezeichnet, nicht nach einem Produkt.
 */
export function symbolPfad(symbol: EinrichtungSymbol | string | null | undefined, b: number, t: number): string {
  if (!(b > 0 && t > 0)) return "";
  const x0 = -b / 2;
  const y0 = -t / 2;
  const k = Math.min(b, t);
  const teile: string[] = [];
  switch (symbol) {
    case "bett": {
      // Kopfende hinten, ein Kissen je angefangene 100 cm Breite (höchstens zwei), Decke ab einem Viertel.
      const n = b >= 120 ? 2 : 1;
      const rand = Math.min(8, b * 0.06);
      const kb = (b - rand * (n + 1)) / n;
      const kt = Math.min(45, t * 0.18);
      for (let i = 0; i < n; i++) teile.push(rechteck(x0 + rand + i * (kb + rand), y0 + rand, kb, kt, Math.min(6, kt / 3)));
      const decke = y0 + rand * 2 + kt;
      teile.push(linie(x0, decke, -x0, decke));
      teile.push(linie(-x0 - Math.min(40, b * 0.3), decke, -x0, decke + Math.min(40, b * 0.3)));
      break;
    }
    case "sofa":
    case "sessel": {
      const lehne = Math.min(25, t * 0.25);
      const arm = Math.min(20, b * 0.15);
      teile.push(linie(x0, y0 + lehne, -x0, y0 + lehne));
      teile.push(linie(x0 + arm, y0 + lehne, x0 + arm, -y0));
      teile.push(linie(-x0 - arm, y0 + lehne, -x0 - arm, -y0));
      if (symbol === "sofa") {
        const sitz = b - 2 * arm;
        const n = Math.max(1, Math.min(4, Math.round(sitz / 70)));
        for (let i = 1; i < n; i++) {
          const x = x0 + arm + (i * sitz) / n;
          teile.push(linie(x, y0 + lehne, x, -y0));
        }
      }
      break;
    }
    case "tisch":
      teile.push(rechteck(x0 + k * 0.08, y0 + k * 0.08, b - k * 0.16, t - k * 0.16));
      break;
    case "tisch_rund":
      teile.push(ellipse(0, 0, b / 2, t / 2));
      break;
    case "stuhl":
      teile.push(linie(x0, y0 + t * 0.2, -x0, y0 + t * 0.2));
      break;
    case "schrank": {
      // Vorderkante (Türen) und eine Diagonale als übliches Schrankzeichen.
      const v = -y0 - Math.min(4, t * 0.08);
      teile.push(linie(x0, v, -x0, v));
      teile.push(linie(x0, y0, -x0, v));
      break;
    }
    case "kuechenzeile": {
      // Arbeitsplatte vorn, Teilung in Schränke zu etwa 60 cm.
      const v = -y0 - Math.min(4, t * 0.08);
      teile.push(linie(x0, v, -x0, v));
      const n = Math.max(1, Math.round(b / 60));
      for (let i = 1; i < n; i++) {
        const x = x0 + (i * b) / n;
        teile.push(linie(x, y0, x, v));
      }
      break;
    }
    case "herd": {
      const r = Math.min(b, t) * 0.17;
      for (const fx of [-0.25, 0.25]) for (const fy of [-0.25, 0.25]) teile.push(ellipse(fx * b, fy * t, r, r));
      break;
    }
    case "spuele": {
      const rand = k * 0.12;
      teile.push(rechteck(x0 + rand, y0 + rand, b - 2 * rand, t - 2 * rand, k * 0.1));
      teile.push(ellipse(0, 0, k * 0.05, k * 0.05));
      break;
    }
    case "wc": {
      // Spülkasten hinten, Becken als Ellipse davor.
      const kasten = t * 0.28;
      teile.push(rechteck(x0 + b * 0.05, y0, b * 0.9, kasten, 2));
      const rest = t - kasten;
      teile.push(ellipse(0, y0 + kasten + rest / 2, b * 0.4, rest * 0.45));
      break;
    }
    case "waschtisch": {
      teile.push(ellipse(0, t * 0.08, b * 0.32, t * 0.3));
      teile.push(ellipse(0, y0 + t * 0.12, k * 0.04, k * 0.04));
      break;
    }
    case "dusche":
      teile.push(linie(x0, y0, -x0, -y0));
      teile.push(linie(-x0, y0, x0, -y0));
      teile.push(ellipse(0, 0, k * 0.05, k * 0.05));
      break;
    case "badewanne": {
      const rand = k * 0.1;
      teile.push(rechteck(x0 + rand, y0 + rand, b - 2 * rand, t - 2 * rand, k * 0.3));
      teile.push(ellipse(x0 + rand + k * 0.15, 0, k * 0.04, k * 0.04));
      break;
    }
    case "waschmaschine":
      teile.push(ellipse(0, t * 0.05, k * 0.35, k * 0.35));
      break;
    default:
      break;
  }
  return teile.filter(Boolean).join("");
}
