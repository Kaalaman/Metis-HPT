/**
 * Bauphysik je Aufbau für den Export der Materialliste: U-Wert, R_T, Rsi/Rse, Wärmestromrichtung,
 * sd, flächenbezogene Masse und Wärmespeicherfähigkeit – einmal je verwendetem Aufbau, mit Angabe,
 * auf welchen Flächen er liegt.
 *
 * Gerechnet wird ausschließlich mit `berechneBauteil` (shared/bauphysik); hier wird nichts
 * nachgerechnet oder ergänzt. Fehlt ein Wert, steht kein Ergebnis da, sondern die Meldung der
 * Bauphysik (z. B. "Schicht 2 „…“: kein λ und kein eigener R-Wert hinterlegt – kein U-Wert.").
 * Der Pflichthinweis `HINWEIS_UEBERSCHLAG` steht im Wortlaut an jedem Abschnitt.
 */
import { berechneBauteil, HINWEIS_UEBERSCHLAG, WAERMESTROM_NAME } from "../bauphysik/index.ts";
import type { Aufbau, Material, Waermestromrichtung } from "../library.ts";

export const BAUPHYSIK_TITEL = "Bauphysik je Aufbau (U-Wert und Kennzahlen)";
export const BAUPHYSIK_HINWEIS = HINWEIS_UEBERSCHLAG;

const ART_NAME: Record<string, string> = { boden: "Boden", wand: "Wand", decke: "Decke" };

/** Ein Aufbau und die Flächen, auf denen er verwendet wird. */
export interface AufbauVerwendung {
  aufbau: Aufbau;
  flaechen: { raumName: string; name: string; art: string; netto_m2: number }[];
}

export interface BauphysikZeile {
  aufbauId: string;
  name: string;
  /** Flächenart des Aufbaus (boden, wand, decke) – mit ihr rechnet die Bauphysik. */
  flaechenart: string;
  /** "Raum · Fläche" je Verwendung. */
  verwendet: string[];
  /** Summe der Nettoflächen, auf denen der Aufbau liegt. */
  netto_m2: number;
  dicke_mm: number;
  waermestrom: Waermestromrichtung;
  /** true = Richtung aus der Flächenart vorbelegt, nicht am Aufbau festgelegt. */
  waermestromVorgabe: boolean;
  rsi_m2k_w: number;
  rse_m2k_w: number;
  /** true = am Aufbau überschrieben. */
  rsiEigen: boolean;
  rseEigen: boolean;
  /** Wärmedurchgangswiderstand; null = nicht berechenbar (Grund in `meldungen`). */
  rT_m2k_w: number | null;
  /** U-Wert; null = nicht berechenbar (Grund in `meldungen`). */
  u_w_m2k: number | null;
  /** true = Gefach, gerechnet mit oberem/unterem Grenzwert. */
  inhomogen: boolean;
  rTOben_m2k_w: number | null;
  rTUnten_m2k_w: number | null;
  /** sd untere/obere Grenze in m; null = keine Schicht hat einen Diffusionswert. */
  sd_min_m: number | null;
  sd_max_m: number | null;
  /** Schichten ohne Diffusionswert (nicht mitgerechnet). */
  sdOhneWert: number;
  /** Flächenbezogene Masse in kg/m²; null = keine Schicht hat eine Rohdichte. */
  masse_kg_m2: number | null;
  masseOhneWert: number;
  /** Wärmespeicherfähigkeit in kJ/(m²K); null = keine Schicht hat Rohdichte und c. */
  speicher_kj_m2k: number | null;
  speicherOhneWert: number;
  /** Meldungen der Bauphysik ("fehler" = verhindert den U-Wert) und Hinweise dieses Exports. */
  meldungen: { art: "fehler" | "hinweis"; text: string }[];
}

const schichtenText = (n: number): string => (n === 1 ? "1 Schicht" : `${n} Schichten`);

/** Je Aufbau eine Zeile (Reihenfolge wie übergeben). */
export function bauphysikZeilen(verwendungen: readonly AufbauVerwendung[], material: (id: string) => Material | undefined): BauphysikZeile[] {
  return verwendungen.map(({ aufbau, flaechen }) => {
    const e = berechneBauteil(aufbau, material);
    const meldungen: BauphysikZeile["meldungen"] = e.meldungen.map((m) => ({ art: m.art, text: m.text }));
    // Hinweise dieses Exports: nur Tatsachen aus dem Ergebnis, keine eigene Rechnung.
    if (e.rsiEigen || e.rseEigen) {
      meldungen.push({ art: "hinweis", text: `${[e.rsiEigen ? "Rsi" : "", e.rseEigen ? "Rse" : ""].filter(Boolean).join(" und ")} am Aufbau überschrieben (eigener Wert statt der Vorgabe).` });
    }
    if (e.sd.fehlend > 0) meldungen.push({ art: "hinweis", text: `sd: ${schichtenText(e.sd.fehlend)} ohne Diffusionswert – nicht mitgerechnet.` });
    if (e.masse.fehlend > 0) meldungen.push({ art: "hinweis", text: `Masse: ${schichtenText(e.masse.fehlend)} ohne Rohdichte – nicht mitgerechnet.` });
    if (e.speicher.fehlend > 0) {
      meldungen.push({ art: "hinweis", text: `Wärmespeicherfähigkeit: ${schichtenText(e.speicher.fehlend)} ohne Rohdichte oder spezifische Wärmekapazität – nicht mitgerechnet.` });
    }
    const andere = [...new Set(flaechen.map((f) => f.art).filter((a) => a !== aufbau.flaechenart))];
    if (andere.length > 0) {
      meldungen.push({
        art: "hinweis",
        text: `Der Aufbau ist als ${ART_NAME[aufbau.flaechenart] ?? aufbau.flaechenart} angelegt, liegt aber auch auf ${andere.map((a) => ART_NAME[a] ?? a).join(", ")}; gerechnet ist die Flächenart des Aufbaus (Wärmestrom ${WAERMESTROM_NAME[e.richtung]}).`,
      });
    }
    return {
      aufbauId: aufbau.id,
      name: aufbau.name,
      flaechenart: aufbau.flaechenart,
      verwendet: flaechen.map((f) => [f.raumName, f.name].filter(Boolean).join(" · ")),
      netto_m2: flaechen.reduce((s, f) => s + f.netto_m2, 0),
      dicke_mm: e.dicke_mm,
      waermestrom: e.richtung,
      waermestromVorgabe: e.richtungVorgabe,
      rsi_m2k_w: e.rsi,
      rse_m2k_w: e.rse,
      rsiEigen: e.rsiEigen,
      rseEigen: e.rseEigen,
      rT_m2k_w: e.rT,
      u_w_m2k: e.u,
      inhomogen: e.inhomogen,
      rTOben_m2k_w: e.rTOben,
      rTUnten_m2k_w: e.rTUnten,
      sd_min_m: e.sd.min,
      sd_max_m: e.sd.max,
      sdOhneWert: e.sd.fehlend,
      masse_kg_m2: e.masse.wert,
      masseOhneWert: e.masse.fehlend,
      speicher_kj_m2k: e.speicher.wert,
      speicherOhneWert: e.speicher.fehlend,
      meldungen,
    };
  });
}

/** Wärmestromrichtung als Text, mit Kennzeichen der Vorbelegung. */
export function waermestromText(z: Pick<BauphysikZeile, "waermestrom" | "waermestromVorgabe">): string {
  return WAERMESTROM_NAME[z.waermestrom] + (z.waermestromVorgabe ? " (Vorbelegung aus der Flächenart)" : "");
}

export const BAUPHYSIK_CSV_SPALTEN = [
  "Aufbau",
  "Flächenart",
  "Verwendet auf",
  "Fläche netto m²",
  "Dicke mm",
  "Wärmestrom",
  "Rsi m²K/W",
  "Rse m²K/W",
  "R_T m²K/W",
  "U W/(m²K)",
  "sd von m",
  "sd bis m",
  "Masse kg/m²",
  "Wärmespeicherfähigkeit kJ/(m²K)",
  "Meldungen",
] as const;

function zahl(x: number | null, stellen: number): string {
  return x == null || !Number.isFinite(x) ? "" : x.toFixed(stellen).replace(".", ",");
}

function csvFeld(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Bauphysik als CSV-Block (ohne BOM), gleiche Schreibweise wie die Materialliste: Titelzeile,
 * Pflichthinweis im Wortlaut, Kopfzeile, je Aufbau eine Zeile. Ohne U-Wert steht "kein U-Wert" in
 * der Spalte und der Grund unter "Meldungen".
 */
export function bauphysikCsvBlock(zeilen: readonly BauphysikZeile[]): string {
  const tab: string[][] = [[BAUPHYSIK_TITEL], [BAUPHYSIK_HINWEIS], [...BAUPHYSIK_CSV_SPALTEN]];
  for (const z of zeilen) {
    tab.push([
      z.name,
      ART_NAME[z.flaechenart] ?? z.flaechenart,
      z.verwendet.join(", "),
      zahl(z.netto_m2, 2),
      zahl(z.dicke_mm, 1),
      waermestromText(z),
      zahl(z.rsi_m2k_w, 2),
      zahl(z.rse_m2k_w, 2),
      zahl(z.rT_m2k_w, 3),
      z.u_w_m2k == null ? "kein U-Wert" : zahl(z.u_w_m2k, 3),
      zahl(z.sd_min_m, 2),
      zahl(z.sd_max_m, 2),
      zahl(z.masse_kg_m2, 1),
      zahl(z.speicher_kj_m2k, 1),
      z.meldungen.map((m) => (m.art === "fehler" ? `Fehler: ${m.text}` : m.text)).join(" | "),
    ]);
  }
  return tab.map((r) => r.map(csvFeld).join(";")).join("\r\n") + "\r\n";
}

/** Abschnitt für den JSON-Export. */
export interface BauphysikExport {
  hinweis: string;
  aufbauten: BauphysikZeile[];
}

export function bauphysikJson(zeilen: readonly BauphysikZeile[]): BauphysikExport {
  return { hinweis: BAUPHYSIK_HINWEIS, aufbauten: [...zeilen] };
}
