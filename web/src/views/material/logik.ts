/**
 * Materialübersicht – reine Logik ohne DOM und ohne Signale (mit node:test prüfbar):
 * Auswahl → Flächenliste, Installation zusammenführen, Export (CSV-Block, JSON, Dateiname).
 */
import {
  artRang,
  ART_HEIZKREIS,
  auswerten,
  GEWERK_REIHENFOLGE,
  gewerkName,
  type AuswertungsZeile,
  type Gewerk,
  type InstElement,
  type RaumFlaeche,
} from "../../../../shared/installation/index.ts";
import {
  bauphysikCsvBlock,
  bauphysikJson,
  EINHEIT_NAME,
  materiallisteCsv,
  materiallisteJson,
  mengeIn,
  zahlDe,
  zubehoerCsvBlock,
  ZUBEHOER_KOSTEN_HINWEIS,
  type BauphysikExport,
  type BauphysikZeile,
  type KostenErgebnis,
  type KostenZeile,
  type MateriallisteExport,
  type MaterialMenge,
  type Menge,
  type MengenHerkunft,
  type ZubehoerKostenErgebnis,
  type ZubehoerZeile,
} from "../../../../shared/mengen/index.ts";

// ---------- Was die Ansicht von Räumen und Flächen braucht (füllt quelle.ts) ----------

export interface MatFlaeche {
  id: string;
  geschossId: string;
  raumKey: string;
  raumName: string;
  name: string;
  /** boden, wand, decke */
  art: string;
  netto_m2: number;
  aufbauId: string | null;
}

export interface MatRaum {
  geschossId: string;
  geschossName: string;
  raumKey: string;
  name: string;
  flaeche_m2: number;
  flaechen: MatFlaeche[];
}

export interface MatGeschoss {
  id: string;
  name: string;
}

// ---------- Auswahl ----------

/**
 * Gemerkt wird, was ABGEWÄHLT ist. So zählt alles Neue (neuer Raum, neue Fläche)
 * von selbst mit, und eine leere Auswahl heißt "alles".
 */
export interface Auswahl {
  geschosseAus: readonly string[];
  /** Schlüssel aus `raumId`. */
  raeumeAus: readonly string[];
  /** Kennungen der Flächen. */
  flaechenAus: readonly string[];
  gewerkeAus: readonly Gewerk[];
  /** Eingestellter Verschnitt in % je Material-ID. */
  verschnitt: Readonly<Record<string, number>>;
}

export const ALLES: Auswahl = { geschosseAus: [], raeumeAus: [], flaechenAus: [], gewerkeAus: [], verschnitt: {} };

/** Eindeutiger Schlüssel eines Raums über alle Geschosse. */
export function raumId(r: { geschossId: string; raumKey: string }): string {
  return `${r.geschossId}|${r.raumKey}`;
}

function schalte<T>(liste: readonly T[], wert: T, aus: boolean): T[] {
  const ohne = liste.filter((x) => x !== wert);
  return aus ? [...ohne, wert] : ohne;
}

export const geschossAn = (a: Auswahl, geschossId: string): boolean => !a.geschosseAus.includes(geschossId);
/** Raum zählt: sein Geschoss ist an und er selbst nicht abgewählt. */
export const raumAn = (a: Auswahl, r: { geschossId: string; raumKey: string }): boolean =>
  geschossAn(a, r.geschossId) && !a.raeumeAus.includes(raumId(r));
/** Fläche zählt: ihr Raum zählt und sie selbst ist nicht abgewählt. */
export const flaecheAn = (a: Auswahl, f: MatFlaeche): boolean => raumAn(a, f) && !a.flaechenAus.includes(f.id);
export const gewerkAn = (a: Auswahl, g: Gewerk): boolean => !a.gewerkeAus.includes(g);

export function setzeGeschoss(a: Auswahl, geschossId: string, an: boolean): Auswahl {
  return { ...a, geschosseAus: schalte(a.geschosseAus, geschossId, !an) };
}

export function setzeRaum(a: Auswahl, r: { geschossId: string; raumKey: string }, an: boolean): Auswahl {
  return { ...a, raeumeAus: schalte(a.raeumeAus, raumId(r), !an) };
}

export function setzeFlaeche(a: Auswahl, flaecheId: string, an: boolean): Auswahl {
  return { ...a, flaechenAus: schalte(a.flaechenAus, flaecheId, !an) };
}

export function setzeGewerk(a: Auswahl, g: Gewerk, an: boolean): Auswahl {
  return { ...a, gewerkeAus: schalte(a.gewerkeAus, g, !an) };
}

/** Alle Flächen eines Raums an oder aus (der Raum selbst bleibt, wie er ist). */
export function setzeFlaechenDesRaums(a: Auswahl, r: MatRaum, an: boolean): Auswahl {
  const ids = new Set(r.flaechen.map((f) => f.id));
  const rest = a.flaechenAus.filter((id) => !ids.has(id));
  return { ...a, flaechenAus: an ? rest : [...rest, ...ids] };
}

/** Alles zählen: Geschosse, Räume und Flächen. Gewerke und Verschnitt bleiben. */
export function alleWaehlen(a: Auswahl): Auswahl {
  return { ...a, geschosseAus: [], raeumeAus: [], flaechenAus: [] };
}

/** Nichts zählen: alle Räume abwählen (Geschosse bleiben an, damit man einzeln wieder ankreuzen kann). */
export function keineWaehlen(a: Auswahl, raeume: readonly MatRaum[]): Auswahl {
  return { ...a, geschosseAus: [], raeumeAus: [...new Set(raeume.map(raumId))] };
}

/** Eingestellten Verschnitt setzen; null = zurück zum Wert des Materials. */
export function setzeVerschnitt(a: Auswahl, materialId: string, prozent: number | null): Auswahl {
  const v = { ...a.verschnitt };
  if (prozent == null || !Number.isFinite(prozent) || prozent < 0) delete v[materialId];
  else v[materialId] = prozent;
  return { ...a, verschnitt: v };
}

/** Die Flächen, die gezählt werden, in der Reihenfolge der Räume. */
export function gewaehlteFlaechen(raeume: readonly MatRaum[], a: Auswahl): MatFlaeche[] {
  return raeume.flatMap((r) => (raumAn(a, r) ? r.flaechen.filter((f) => !a.flaechenAus.includes(f.id)) : []));
}

export function gewaehlteRaeume(raeume: readonly MatRaum[], a: Auswahl): MatRaum[] {
  return raeume.filter((r) => raumAn(a, r));
}

/** Zustand des Kästchens "Flächen des Raums". */
export function flaechenZustand(r: MatRaum, a: Auswahl): "alle" | "teils" | "keine" {
  const an = r.flaechen.filter((f) => !a.flaechenAus.includes(f.id)).length;
  return an === r.flaechen.length ? "alle" : an === 0 ? "keine" : "teils";
}

/** Gemerkte Auswahl lesen; Unbrauchbares fällt weg (fremde oder alte Daten im Browser). */
export function leseAuswahl(roh: unknown): Auswahl {
  if (!roh || typeof roh !== "object") return ALLES;
  const o = roh as Record<string, unknown>;
  const texte = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const verschnitt: Record<string, number> = {};
  if (o["verschnitt"] && typeof o["verschnitt"] === "object") {
    for (const [k, v] of Object.entries(o["verschnitt"] as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) verschnitt[k] = v;
    }
  }
  return {
    geschosseAus: texte(o["geschosseAus"]),
    raeumeAus: texte(o["raeumeAus"]),
    flaechenAus: texte(o["flaechenAus"]),
    gewerkeAus: texte(o["gewerkeAus"]).filter((g): g is Gewerk => (GEWERK_REIHENFOLGE as readonly string[]).includes(g)),
    verschnitt,
  };
}

// ---------- Tabelle ----------

export const HERKUNFT_TEXT: Record<MengenHerkunft, string> = {
  flaeche: "aus Fläche und Schichtdicke",
  verlegeplan: "aus dem Verlegeplan",
  ueberschlaegig: "überschlägig",
  "teils-verlegeplan": "teils Verlegeplan, Rest überschlägig",
  ergiebigkeit: "aus der Ergiebigkeit",
  rohdichte: "aus der Rohdichte",
};

export const VERSCHNITT_QUELLE_TEXT: Record<MaterialMenge["verschnittQuelle"], string> = {
  eingestellt: "eingestellt",
  material: "Material",
  vorgabe: "Vorgabe",
  keine: "keiner",
};

/** Bedarf in der maßgeblichen Einheit; null, wenn genau diese nicht gerechnet werden konnte. */
export function bedarf(m: MaterialMenge): Menge | null {
  return mengeIn(m, m.massgeblich);
}

/** Alle gerechneten Mengen außer der maßgeblichen. */
export function weitereMengen(m: MaterialMenge): Menge[] {
  return m.mengen.filter((x) => x.einheit !== m.massgeblich);
}

/** "Stück: Format fehlt" – je nicht gerechneter Einheit. */
export function nichtGerechnetTexte(m: MaterialMenge): string[] {
  return m.nichtBerechnet.map((n) => `${EINHEIT_NAME[n.einheit]}: ${n.grund}`);
}

/**
 * Kennzeichen einer Plattenzeile: woraus Menge und Kosten gerechnet sind. null bei anderen
 * Verlegearten. `kurz` steht in der Tabelle, `lang` (Rechenweg mit Plattenmaß und Netto-m²) im Tooltip
 * und in der rechten Spalte.
 */
export function plattenKennzeichen(m: MaterialMenge): { kurz: string; lang: string; warn: boolean } | null {
  const k = m.plattenKauf;
  if (!k) return null;
  if (k.status === "ohne-plan") return { kurz: "ohne Verlegeplan", lang: `${k.text} – Kosten nach Netto-m² mit Verschnittzuschlag, nicht nach gekauften Platten.`, warn: true };
  const gekauft = k.planGekauft_m2 == null ? "gekaufte Fläche nicht gerechnet" : `${zahlDe(k.planGekauft_m2, 2)} m² gekauft`;
  const kurz = `${k.planStueck} Platten laut Verlegeplan · ${gekauft} · netto ${zahlDe(k.planNetto_m2, 2)} m²`;
  return k.status === "teils"
    ? { kurz: `${kurz} · teils ohne Verlegeplan (netto ${zahlDe(k.ohnePlanNetto_m2, 2)} m²)`, lang: k.text, warn: true }
    : { kurz, lang: k.text, warn: k.planGekauft_m2 == null };
}

/** Text der Kostenspalte, wenn es keine Kosten gibt – nie "0 €". */
export function ohneKostenText(z: KostenZeile): string {
  return z.statusText || "keine Kosten";
}

// ---------- Installation ----------

export interface InstAuswahl {
  /** Geschosse, die es gibt (Elemente anderer, z. B. gelöschter Geschosse zählen nicht). */
  geschosse: readonly MatGeschoss[];
  raeume: readonly MatRaum[];
  /** Raum-Vielecke für die Zuordnung nach Lage; leer = nicht verfügbar. */
  vielecke: readonly RaumFlaeche[];
}

export interface InstErgebnis {
  zeilen: AuswertungsZeile[];
  /** Hinweise in Klartext, z. B. dass Leitungen nicht raumweise geteilt werden konnten. */
  hinweise: string[];
}

function zeilenSchluessel(z: AuswertungsZeile): string {
  // Einzelne Heizkreise bleiben getrennt, auch wenn zwei gleich heißen.
  const einzeln = z.art === ART_HEIZKREIS && !z.istSumme ? z.elementIds.join(",") : "";
  return JSON.stringify([z.gewerk, z.art, z.bezeichnung, z.einheit, z.materialId, z.istSumme, einzeln]);
}

/**
 * Zeilen aus mehreren Auswertungen zusammenführen: gleiche Zeilen werden addiert
 * (eine nicht gerechnete Menge bleibt außen vor, der Grund bleibt in den Details stehen).
 * Reihenfolge: Gewerk, Art im Katalog, Summenzeile zuletzt, Bezeichnung.
 */
export function fuehreZusammen(gruppen: readonly (readonly AuswertungsZeile[])[]): AuswertungsZeile[] {
  const map = new Map<string, AuswertungsZeile>();
  for (const zeilen of gruppen) {
    for (const z of zeilen) {
      const k = zeilenSchluessel(z);
      const da = map.get(k);
      if (!da) {
        map.set(k, { ...z, elementIds: [...z.elementIds] });
        continue;
      }
      if (z.menge != null) da.menge = Math.round(((da.menge ?? 0) + z.menge) * 100) / 100;
      da.details = [da.details, z.details].filter(Boolean).join("; ");
      da.elementIds.push(...z.elementIds);
    }
  }
  const rangGewerk = (g: Gewerk): number => GEWERK_REIHENFOLGE.indexOf(g);
  return [...map.values()].sort(
    (a, b) =>
      rangGewerk(a.gewerk) - rangGewerk(b.gewerk) ||
      artRang(a.gewerk, a.art) - artRang(b.gewerk, b.art) ||
      Number(a.istSumme) - Number(b.istSumme) ||
      a.bezeichnung.localeCompare(b.bezeichnung, "de"),
  );
}

/**
 * Installation für die Auswahl auswerten.
 *  - Geschoss abgewählt: nichts daraus.
 *  - Alle Räume des Geschosses gewählt (oder es hat keine Räume): alles aus dem Geschoss,
 *    auch was außerhalb der Räume liegt.
 *  - Nur ein Teil der Räume gewählt: nur was in diesen Räumen liegt (über `raumKey` bzw.
 *    die Lage; Leitungen brauchen dafür die Raum-Vielecke).
 */
export function installationFuerAuswahl(elemente: readonly InstElement[], a: Auswahl, q: InstAuswahl): InstErgebnis {
  const gewerke = GEWERK_REIHENFOLGE.filter((g) => gewerkAn(a, g));
  const hinweise: string[] = [];
  if (gewerke.length === 0) return { zeilen: [], hinweise };
  const gruppen: AuswertungsZeile[][] = [];
  let ohneVielecke = false;
  for (const g of q.geschosse) {
    if (!geschossAn(a, g.id)) continue;
    const eigene = elemente.filter((e) => e.data.geschossId === g.id);
    if (eigene.length === 0) continue;
    const raeume = q.raeume.filter((r) => r.geschossId === g.id);
    const an = raeume.filter((r) => raumAn(a, r));
    if (an.length === raeume.length) {
      gruppen.push(auswerten(eigene, { gewerke }));
      continue;
    }
    if (an.length === 0) continue;
    const vielecke = q.vielecke.filter((v) => v.geschossId === undefined || v.geschossId === g.id);
    if (vielecke.length === 0) ohneVielecke = true;
    gruppen.push(auswerten(eigene, { gewerke, raumKeys: an.map((r) => r.raumKey), raeume: vielecke }));
  }
  if (ohneVielecke) {
    hinweise.push(
      "Für die Teilauswahl von Räumen fehlen die Raumumrisse: Leitungen und Elemente ohne festen Raum sind dort nicht mitgezählt.",
    );
  }
  return { zeilen: fuehreZusammen(gruppen), hinweise };
}

export interface GewerkBlock {
  gewerk: Gewerk;
  name: string;
  zeilen: AuswertungsZeile[];
  /** Summen ohne Summenzeilen und ohne nicht gerechnete Zeilen. */
  stueck: number;
  meter: number;
  /** Zeilen ohne Menge (nicht gerechnet). */
  offen: number;
}

/** Zeilen je Gewerk mit Summen. `istSumme`-Zeilen werden angezeigt, aber nicht mitsummiert. */
export function jeGewerk(zeilen: readonly AuswertungsZeile[]): GewerkBlock[] {
  const out: GewerkBlock[] = [];
  for (const gewerk of GEWERK_REIHENFOLGE) {
    const eigene = zeilen.filter((z) => z.gewerk === gewerk);
    if (eigene.length === 0) continue;
    const b: GewerkBlock = { gewerk, name: gewerkName(gewerk), zeilen: eigene, stueck: 0, meter: 0, offen: 0 };
    for (const z of eigene) {
      if (z.istSumme) continue;
      if (z.menge == null) b.offen++;
      else if (z.einheit === "Stück") b.stueck += z.menge;
      else b.meter += z.menge;
    }
    b.meter = Math.round(b.meter * 100) / 100;
    out.push(b);
  }
  return out;
}

/** Menge einer Installationszeile als Text; nicht gerechnet → "nicht gerechnet". */
export function instMengeText(z: AuswertungsZeile): string {
  if (z.menge == null) return "nicht gerechnet";
  return z.einheit === "Stück" ? String(z.menge) : zahlDe(z.menge, 2);
}

// ---------- Export ----------

export const INST_CSV_SPALTEN = ["Gewerk", "Gruppe", "Bezeichnung", "Menge", "Einheit", "Art der Zeile", "Details"] as const;

function csvFeld(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Installationszeilen als CSV-Block (ohne BOM), gleiche Schreibweise wie die Materialliste:
 * Semikolon, Dezimalkomma, CRLF. Summenzeilen sind in "Art der Zeile" gekennzeichnet.
 */
export function installationCsvBlock(zeilen: readonly AuswertungsZeile[]): string {
  const tab: string[][] = [["Installation (ohne Preise)"], [...INST_CSV_SPALTEN]];
  for (const z of zeilen) {
    tab.push([
      gewerkName(z.gewerk),
      z.gruppe,
      z.bezeichnung,
      z.menge == null ? "" : z.einheit === "Stück" ? String(z.menge) : zahlDe(z.menge, 2),
      z.einheit,
      z.istSumme ? "Summe (nicht zusätzlich zählen)" : z.menge == null ? "nicht gerechnet" : "",
      z.details,
    ]);
  }
  return tab.map((z) => z.map(csvFeld).join(";")).join("\r\n") + "\r\n";
}

/** Was der Export über Materialliste, Zubehör-Block und Installation hinaus enthält. */
export interface ListeZusatz {
  /** Zubehör mit zugeordnetem Material: eigene Zeilen in der Materialliste, in der Summe enthalten. */
  zubehoerKosten?: ZubehoerKostenErgebnis;
  /** Bauphysik je verwendetem Aufbau (eigener Abschnitt). */
  bauphysik?: readonly BauphysikZeile[];
  /** Zeichen der eingestellten Währung für Preis- und Kostenspalten; Standard "€". */
  waehrung?: string;
}

/**
 * Die ganze Liste als EINE CSV-Datei, Blöcke durch eine Leerzeile getrennt, jeder mit eigener
 * Kopfzeile: Materialliste (mit den Zubehör-Positionen, die ein Material haben), Zubehör aus
 * Verlegeregeln (alle, mit Rechenweg), Installation, Bauphysik je Aufbau. Leere Blöcke entfallen.
 */
export function listeCsv(k: KostenErgebnis, installation: readonly AuswertungsZeile[], zubehoer: readonly ZubehoerZeile[] = [], zusatz: ListeZusatz = {}): string {
  let csv = materiallisteCsv(k, zusatz.zubehoerKosten, zusatz.waehrung);
  // Zubehör aus Verlegeregeln als eigener Block: Rechenweg und Herkunft; Kosten stehen oben, wenn ein Material zugeordnet ist.
  if (zubehoer.length > 0) csv += "\r\n" + zubehoerCsvBlock(zubehoer, new Set((zusatz.zubehoerKosten?.zeilen ?? []).map((x) => x.schluessel)));
  if (installation.length > 0) csv += "\r\n" + installationCsvBlock(installation);
  if (zusatz.bauphysik && zusatz.bauphysik.length > 0) csv += "\r\n" + bauphysikCsvBlock(zusatz.bauphysik);
  return csv;
}

export interface ListeExport extends MateriallisteExport {
  projekt: string | null;
  speicherstand: string | null;
  /** Kosten sind nur Materialpreise, keine Lohnkosten. */
  kostenHinweis: string;
  flaechenOhneAufbau: { id: string; raumName: string; name: string }[];
  installation: {
    gewerk: Gewerk;
    gruppe: string;
    bezeichnung: string;
    menge: number | null;
    einheit: string;
    details: string;
    art: string;
    materialId: string | null;
    istSumme: boolean;
  }[];
  /** Zubehör aus Verlegeregeln, je Zubehör über die gewählten Flächen summiert (Rechenweg, Herkunft); Kosten siehe `zubehoerPositionen`. */
  zubehoer: ZubehoerZeile[];
  zubehoerHinweis: string;
  /** Bauphysik je verwendetem Aufbau mit Pflichthinweis; `aufbauten` leer, wenn kein Aufbau verwendet ist. */
  bauphysik: BauphysikExport;
}

export const KOSTEN_HINWEIS = "Nur Materialpreise, keine Lohnkosten. Zeilen ohne Preis sind in der Summe nicht enthalten.";

export function listeJson(
  k: KostenErgebnis,
  installation: readonly AuswertungsZeile[],
  kopf: {
    exportiertAm: string;
    projekt: string | null;
    speicherstand: string | null;
    ohneAufbau: readonly { id: string; raumName: string; name: string }[];
    zubehoer?: readonly ZubehoerZeile[];
    zubehoerKosten?: ZubehoerKostenErgebnis;
    bauphysik?: readonly BauphysikZeile[];
    waehrung?: string;
  },
): ListeExport {
  return {
    ...materiallisteJson(k, kopf.exportiertAm, kopf.zubehoerKosten, kopf.waehrung),
    projekt: kopf.projekt,
    speicherstand: kopf.speicherstand,
    kostenHinweis: KOSTEN_HINWEIS,
    flaechenOhneAufbau: [...kopf.ohneAufbau],
    installation: installation.map((z) => ({
      gewerk: z.gewerk,
      gruppe: z.gruppe,
      bezeichnung: z.bezeichnung,
      menge: z.menge,
      einheit: z.einheit,
      details: z.details,
      art: z.art,
      materialId: z.materialId,
      istSumme: z.istSumme,
    })),
    zubehoer: [...(kopf.zubehoer ?? [])],
    zubehoerHinweis: ZUBEHOER_KOSTEN_HINWEIS,
    bauphysik: bauphysikJson(kopf.bauphysik ?? []),
  };
}

function sauber(name: string | null | undefined): string {
  return (name ?? "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
}

/** Datum als JJJJ-MM-TT in Ortszeit. */
export function datumFuerDatei(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "Materialliste <Projekt> – <Speicherstand> 2026-12-09.csv"; fehlende Namen fallen weg. */
export function exportName(projekt: string | null | undefined, speicherstand: string | null | undefined, datum: Date, endung: "csv" | "json"): string {
  const teile = [sauber(projekt), sauber(speicherstand)].filter(Boolean).join(" – ");
  return `Materialliste${teile ? " " + teile : ""} ${datumFuerDatei(datum)}.${endung}`;
}
