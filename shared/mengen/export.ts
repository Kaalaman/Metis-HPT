/**
 * Materialliste exportieren: CSV für Excel (Semikolon, deutsches Dezimalkomma,
 * UTF-8 mit BOM, Zeilenende CRLF) und JSON.
 */
import { VERLEGEART_NAME } from "../library.ts";
import { EINHEIT_NAME } from "./einheiten.ts";
import type { KostenErgebnis, KostenZeile } from "./kosten.ts";
import { type Menge, type PlattenKauf, mengeIn } from "./mengen.ts";

export const CSV_BOM = "﻿";

export const CSV_SPALTEN = [
  "Material",
  "Verlegeart",
  "Räume",
  "Netto m²",
  "Verschnitt %",
  "Brutto m²",
  "Volumen m³",
  "Bedarf",
  "Einheit",
  "Herkunft der Menge",
  "Preis €",
  "Preiseinheit",
  "Kosten €",
  "Status",
  "Hinweise",
] as const;

const HERKUNFT_NAME: Record<Menge["herkunft"], string> = {
  flaeche: "aus Fläche",
  verlegeplan: "aus Verlegeplan",
  ueberschlaegig: "überschlägig",
  "teils-verlegeplan": "teils Verlegeplan, Rest überschlägig",
  ergiebigkeit: "aus Ergiebigkeit",
  rohdichte: "aus Rohdichte",
};

/** Zahl mit Dezimalkomma, ohne Tausenderpunkt; null → leer. */
export function zahlDe(x: number | null | undefined, stellen: number): string {
  if (x == null || !Number.isFinite(x)) return "";
  return x.toFixed(stellen).replace(".", ",");
}

function feld(s: string): string {
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Die Menge, die in der Liste als Bedarf steht: die der Preiseinheit, wenn damit gerechnet wurde, sonst die maßgebliche. */
export function bedarfDerZeile(z: KostenZeile): Menge | null {
  if (z.status === "ok" && z.einheit) return mengeIn(z.material, z.einheit);
  return mengeIn(z.material, z.material.massgeblich);
}

export function materiallisteCsv(k: KostenErgebnis): string {
  const zeilen: string[][] = [[...CSV_SPALTEN]];
  for (const z of k.zeilen) {
    const m = z.material;
    const bedarf = bedarfDerZeile(z);
    zeilen.push([
      m.name,
      m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : "",
      m.raeume.map((r) => `${r.raumName} ${zahlDe(r.netto_m2, 2)} m²`).join(", "),
      zahlDe(m.netto_m2, 2),
      zahlDe(m.verschnitt_prozent, 1),
      zahlDe(m.brutto_m2, 2),
      zahlDe(m.volumen_m3, 3),
      bedarf ? zahlDe(bedarf.wert, bedarf.einheit === "stueck" ? 0 : bedarf.einheit === "m3" ? 3 : 2) : "",
      bedarf ? EINHEIT_NAME[bedarf.einheit] : "",
      bedarf ? HERKUNFT_NAME[bedarf.herkunft] : "",
      zahlDe(z.preis, 2),
      z.preisEinheit ?? "",
      zahlDe(z.kosten, 2),
      z.statusText,
      [...(m.plattenKauf ? [m.plattenKauf.text] : []), ...m.hinweise, ...m.nichtBerechnet.map((n) => `${EINHEIT_NAME[n.einheit]}: ${n.grund}`)].join(" | "),
    ]);
  }
  const leer = (n: number): string[] => Array.from({ length: n }, () => "");
  zeilen.push(["Summe (nur Zeilen mit Kosten)", ...leer(11), zahlDe(k.summe, 2), "", ""]);
  zeilen.push(["Zeilen ohne Kosten", ...leer(11), String(k.ohneKosten), "", ""]);
  return CSV_BOM + zeilen.map((z) => z.map(feld).join(";")).join("\r\n") + "\r\n";
}

export interface MateriallisteExport {
  format: "metis-hpt";
  art: "materialliste";
  version: 1;
  exportiertAm: string;
  summe_eur: number;
  zeilenMitKosten: number;
  zeilenOhneKosten: number;
  zeilen: {
    materialId: string;
    name: string;
    verlegeart: string | null;
    netto_m2: number;
    verschnitt_prozent: number;
    verschnittQuelle: string;
    brutto_m2: number;
    volumen_m3: number;
    dicken_mm: number[];
    mengen: Menge[];
    nichtBerechnet: { einheit: string; grund: string }[];
    raeume: { raumName: string; netto_m2: number; volumen_m3: number }[];
    preis: number | null;
    preisEinheit: string | null;
    menge: number | null;
    mengenEinheit: string | null;
    kosten_eur: number | null;
    status: string;
    statusText: string;
    hinweise: string[];
    /** Nur Platten: Kauf nach Verlegeplan bzw. "ohne Verlegeplan" (siehe mengen.ts). */
    plattenKauf: PlattenKauf | null;
  }[];
}

/** Materialliste als JSON-Objekt. `exportiertAm` kommt vom Aufrufer (ISO-Zeit), damit die Funktion rein bleibt. */
export function materiallisteJson(k: KostenErgebnis, exportiertAm: string): MateriallisteExport {
  return {
    format: "metis-hpt",
    art: "materialliste",
    version: 1,
    exportiertAm,
    summe_eur: k.summe,
    zeilenMitKosten: k.mitKosten,
    zeilenOhneKosten: k.ohneKosten,
    zeilen: k.zeilen.map((z) => ({
      materialId: z.materialId,
      name: z.name,
      verlegeart: z.material.verlegeart,
      netto_m2: z.material.netto_m2,
      verschnitt_prozent: z.material.verschnitt_prozent,
      verschnittQuelle: z.material.verschnittQuelle,
      brutto_m2: z.material.brutto_m2,
      volumen_m3: z.material.volumen_m3,
      dicken_mm: z.material.dicken_mm,
      mengen: z.material.mengen,
      nichtBerechnet: z.material.nichtBerechnet,
      raeume: z.material.raeume,
      preis: z.preis,
      preisEinheit: z.preisEinheit,
      menge: z.menge,
      mengenEinheit: z.einheit,
      kosten_eur: z.kosten,
      status: z.status,
      statusText: z.statusText,
      hinweise: z.material.hinweise,
      plattenKauf: z.material.plattenKauf ?? null,
    })),
  };
}
