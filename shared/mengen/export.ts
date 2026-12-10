/**
 * Materialliste exportieren: CSV für Excel (Semikolon, deutsches Dezimalkomma,
 * UTF-8 mit BOM, Zeilenende CRLF) und JSON.
 */
import { VERLEGEART_NAME } from "../library.ts";
import { EINHEIT_NAME } from "./einheiten.ts";
import type { KostenErgebnis, KostenZeile } from "./kosten.ts";
import { type Menge, type PlattenKauf, mengeIn } from "./mengen.ts";
import { gesamtKosten, zubehoerKostenHinweise, ZUBEHOER_VERLEGEART_TEXT, type ZubehoerKostenErgebnis, type ZubehoerKostenZeile } from "./zubehoerkosten.ts";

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

/** Kopfzeile mit dem Zeichen der eingestellten Währung in den Preis- und Kostenspalten (nur Anzeige, keine Umrechnung). */
export function csvSpalten(waehrung = "€"): string[] {
  return CSV_SPALTEN.map((s) => (s === "Preis €" || s === "Kosten €" ? s.replace("€", waehrung) : s));
}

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

/**
 * Materialliste als CSV. Mit `zk` stehen die Zubehör-Positionen (Zubehör aus Verlegeregeln mit
 * zugeordnetem Material) als eigene Zeilen unter den Schicht-Positionen: Verlegeart "Zubehör",
 * Herkunft "Zubehör aus Verlegeregel …". Die Summe enthält dann beide; darunter steht die Aufteilung.
 */
export function materiallisteCsv(k: KostenErgebnis, zk?: ZubehoerKostenErgebnis, waehrung = "€"): string {
  const zeilen: string[][] = [csvSpalten(waehrung)];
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
  const mitZubehoer = !!zk && zk.zeilen.length > 0;
  if (mitZubehoer) {
    for (const x of zk.zeilen) {
      zeilen.push([
        x.name,
        ZUBEHOER_VERLEGEART_TEXT,
        x.flaechen.join(", "),
        ...leer(4),
        x.menge != null && x.einheit ? zahlDe(x.menge, x.einheit === "stueck" ? 0 : x.einheit === "m3" ? 3 : 2) : "",
        x.menge != null && x.einheit ? EINHEIT_NAME[x.einheit] : "",
        x.kennzeichnung,
        zahlDe(x.preis, 2),
        x.preisEinheit ?? "",
        zahlDe(x.kosten, 2),
        x.statusText,
        zubehoerKostenHinweise(x).join(" | "),
      ]);
    }
  }
  const g = gesamtKosten(k, zk);
  zeilen.push(["Summe (nur Zeilen mit Kosten)", ...leer(11), zahlDe(g.summe, 2), "", ""]);
  if (mitZubehoer) {
    zeilen.push(["davon Schichten der Aufbauten", ...leer(11), zahlDe(g.summeSchichten, 2), "", ""]);
    zeilen.push(["davon Zubehör aus Verlegeregeln", ...leer(11), zahlDe(g.summeZubehoer, 2), "", ""]);
  }
  zeilen.push(["Zeilen ohne Kosten", ...leer(11), String(g.ohneKosten), "", ""]);
  return CSV_BOM + zeilen.map((z) => z.map(feld).join(";")).join("\r\n") + "\r\n";
}

export interface MateriallisteExport {
  format: "metis-hpt";
  art: "materialliste";
  version: 1;
  exportiertAm: string;
  /** Summe über Schicht-Positionen UND Zubehör-Positionen (nur Zeilen mit Kosten). */
  /** Zeichen der Währung, in der die Preise der Bibliothek gemeint sind (Einstellung, keine Umrechnung). Die Feldnamen `*_eur` bleiben aus Verträglichkeit. */
  waehrung: string;
  summe_eur: number;
  summeSchichten_eur: number;
  summeZubehoer_eur: number;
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
  /**
   * Zubehör aus Verlegeregeln mit zugeordnetem Material: eigene Positionen neben `zeilen`
   * (nicht darin enthalten), in `summe_eur` mitgezählt, soweit sie Kosten haben.
   */
  zubehoerPositionen: (ZubehoerKostenZeile & { kosten_eur: number | null; hinweise: string[] })[];
}

/** Materialliste als JSON-Objekt. `exportiertAm` kommt vom Aufrufer (ISO-Zeit), damit die Funktion rein bleibt. */
export function materiallisteJson(k: KostenErgebnis, exportiertAm: string, zk?: ZubehoerKostenErgebnis, waehrung = "€"): MateriallisteExport {
  const g = gesamtKosten(k, zk);
  return {
    format: "metis-hpt",
    art: "materialliste",
    version: 1,
    exportiertAm,
    waehrung,
    summe_eur: g.summe,
    summeSchichten_eur: g.summeSchichten,
    summeZubehoer_eur: g.summeZubehoer,
    zeilenMitKosten: g.mitKosten,
    zeilenOhneKosten: g.ohneKosten,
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
    zubehoerPositionen: (zk?.zeilen ?? []).map((x) => ({ ...x, kosten_eur: x.kosten, hinweise: zubehoerKostenHinweise(x) })),
  };
}
