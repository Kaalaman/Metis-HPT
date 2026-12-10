/**
 * Zusammenfassung der Installation für die Materialübersicht: Stückzahlen der
 * Symbole, Längen der Leitungen, Rohrlängen der Heizkreise – als schlichte Zeilen.
 *
 * Keine Preise, keine Materialzuordnung: ein am Element eingetragenes `materialId`
 * wird nur durchgereicht (und trennt Gruppen), damit später Kosten aus der
 * Bibliothek gerechnet werden können.
 *
 * Filter nach Räumen:
 * - Punkte: `raumKey` des Elements; fehlt er, die Lage gegen `raeume`.
 * - Leitungen: gezählt wird nur der Teil des Linienzugs innerhalb der gewählten
 *   Räume (dafür ist `raeume` nötig; ohne `raeume` entfallen Leitungen). Der
 *   senkrechte Anteil zählt mit, wenn der erste Punkt der Leitung in einem der
 *   gewählten Räume liegt. Ein Zuschlag wird auf die gezählte Länge gerechnet.
 * - Heizkreise: `raumKey`; fehlt er, der Flächenschwerpunkt gegen `raeume`.
 */

import { laengeInVielecken, linienzugLaenge, runde, schwerpunkt } from "./geo.ts";
import { ART_HEIZKREIS, artRang, artVon, GEWERKE } from "./katalog.ts";
import type { Gewerk, InstElement, RaumFlaeche } from "./model.ts";
import { INST_HEIZKREIS, INST_LEITUNG, INST_PUNKT } from "./model.ts";
import { heizkreisRechnen, heizkreisUeberschlagM, laengeZusammensetzen, raumKeyVonPunkt } from "./rechnen.ts";

export interface AuswertungsFilter {
  /** Nur dieses Geschoss; fehlt/null = alle. */
  geschossId?: string | null;
  /** Nur diese Gewerke; fehlt = alle. */
  gewerke?: readonly Gewerk[] | null;
  /** Nur diese Räume; fehlt/null = kein Raumfilter. */
  raumKeys?: readonly string[] | null;
  /** Raum-Vielecke für die Zuordnung nach Lage (nur mit `raumKeys` nötig). */
  raeume?: readonly RaumFlaeche[];
}

export interface AuswertungsZeile {
  gewerk: Gewerk;
  /** Anzeigename der Art, z. B. "Steckdose". */
  gruppe: string;
  /** Art mit unterscheidenden Angaben, z. B. "Steckdose, doppelt". */
  bezeichnung: string;
  /** Stück oder m (auf cm gerundet). null = nicht gerechnet, Grund steht in `details`. */
  menge: number | null;
  einheit: "Stück" | "m";
  /** Erläuterung in Klartext. */
  details: string;
  /** Kennung der Art aus dem Katalog. */
  art: string;
  /** Durchgereichter Verweis auf die Bibliothek; null = keiner. */
  materialId: string | null;
  /** Ids der Elemente, die in der Zeile stecken. */
  elementIds: string[];
  /** true = Summenzeile über andere Zeilen; beim Aufsummieren auslassen. */
  istSumme: boolean;
}

const zahl = (v: number, stellen = 2): string => v.toFixed(stellen).replace(".", ",");
const text = (v: string | number | null | undefined): string => (v == null ? "" : String(v).trim());

/** Fasst Installationselemente zu Zeilen zusammen. Reihenfolge: Gewerk, Art im Katalog, Bezeichnung. */
export function auswerten(elemente: readonly InstElement[], filter: AuswertungsFilter = {}): AuswertungsZeile[] {
  const raeume = filter.raeume ?? [];
  const keys = filter.raumKeys ? new Set(filter.raumKeys) : null;
  const gewaehlt = (geschossId: string): RaumFlaeche[] =>
    raeume.filter((r) => keys!.has(r.key) && (r.geschossId === undefined || r.geschossId === geschossId));

  interface Gruppe {
    zeile: AuswertungsZeile;
    rang: number;
    anzahl: number;
    waagrecht: number;
    senkrecht: number;
    zuschlag: number;
  }
  const gruppen = new Map<string, Gruppe>();
  const gruppe = (gewerk: Gewerk, art: string, bezeichnung: string, einheit: "Stück" | "m", materialId: string | null): Gruppe => {
    const k = JSON.stringify([gewerk, art, bezeichnung, einheit, materialId]);
    let g = gruppen.get(k);
    if (!g) {
      g = {
        zeile: { gewerk, gruppe: artVon(art)?.name ?? art, bezeichnung, menge: 0, einheit, details: "", art, materialId, elementIds: [], istSumme: false },
        rang: artRang(gewerk, art),
        anzahl: 0,
        waagrecht: 0,
        senkrecht: 0,
        zuschlag: 0,
      };
      gruppen.set(k, g);
    }
    return g;
  };

  const kreise: AuswertungsZeile[] = [];

  for (const el of elemente) {
    const d = el.data;
    if (filter.geschossId != null && d.geschossId !== filter.geschossId) continue;
    if (filter.gewerke && !filter.gewerke.includes(d.gewerk)) continue;
    const materialId = text(d.materialId) || null;

    if (el.type === INST_PUNKT) {
      if (keys) {
        const key = text(el.data.raumKey) || raumKeyVonPunkt(el.data, raeume, el.data.geschossId);
        if (!key || !keys.has(key)) continue;
      }
      const art = artVon(el.data.art);
      const name = art?.name ?? el.data.art;
      const zusatz = (art?.unterscheidend ?? []).map((key) => {
        const v = text(el.data.eigenschaften[key]);
        return v || `ohne ${art?.felder.find((f) => f.key === key)?.name ?? key}`;
      });
      const g = gruppe(el.data.gewerk, el.data.art, [name, ...zusatz].join(", "), "Stück", materialId);
      g.anzahl++;
      g.zeile.elementIds.push(el.id);
    } else if (el.type === INST_LEITUNG) {
      let waagrecht = linienzugLaenge(el.data.punkte);
      let senkrecht = el.data.senkrecht_cm ?? 0;
      if (keys) {
        const rs = gewaehlt(el.data.geschossId);
        waagrecht = laengeInVielecken(
          el.data.punkte,
          rs.map((r) => r.punkte),
        );
        const erster = el.data.punkte[0];
        const key = erster ? raumKeyVonPunkt(erster, rs) : null;
        if (!key) senkrecht = 0;
        if (waagrecht < 1e-6 && !key) continue;
      }
      const l = laengeZusammensetzen(waagrecht, senkrecht, el.data.zuschlag_prozent);
      const name = artVon(el.data.art)?.name ?? el.data.art;
      const g = gruppe(el.data.gewerk, el.data.art, `${name}, ${text(el.data.dimension) || "ohne Dimension"}`, "m", materialId);
      g.anzahl++;
      g.waagrecht += l.waagrecht_m;
      g.senkrecht += l.senkrecht_m;
      g.zuschlag += l.zuschlag_m;
      g.zeile.elementIds.push(el.id);
    } else if (el.type === INST_HEIZKREIS) {
      if (keys) {
        const key = text(el.data.raumKey) || (el.data.flaeche.length ? raumKeyVonPunkt(schwerpunkt(el.data.flaeche), raeume, el.data.geschossId) : null);
        if (!key || !keys.has(key)) continue;
      }
      const e = heizkreisRechnen(el.data);
      const basis = { gewerk: el.data.gewerk, gruppe: artVon(ART_HEIZKREIS)?.name ?? "Heizkreis", bezeichnung: el.data.name, einheit: "m" as const, art: ART_HEIZKREIS, materialId, elementIds: [el.id], istSumme: false };
      if (e.ok) {
        kreise.push({
          ...basis,
          menge: runde(e.gesamt_m, 2),
          details: `Rohr im Feld ${zahl(e.rohr_m)} m, Zuleitung ${zahl(e.zuleitung_m)} m, Fläche ${zahl(e.flaeche_m2)} m², ${e.muster === "schnecke" ? `Schnecke mit ${e.bahnen} Umläufen` : `${e.bahnen} Bahnen`}, Verlegeabstand ${zahl(el.data.verlegeabstand_cm ?? 0, 1)} cm; Überschlag Fläche/Abstand ${zahl(e.ueberschlag_m)} m`,
        });
      } else {
        const u = heizkreisUeberschlagM(el.data.flaeche, el.data.verlegeabstand_cm);
        kreise.push({ ...basis, menge: null, details: e.meldung + (u == null ? "" : ` Überschlag Fläche/Abstand ${zahl(u)} m.`) });
      }
    }
  }

  const zeilen = [...gruppen.values()]
    .sort((a, b) => a.rang - b.rang || a.zeile.bezeichnung.localeCompare(b.zeile.bezeichnung, "de"))
    .map((g) => {
      const z = g.zeile;
      if (z.einheit === "Stück") {
        z.menge = g.anzahl;
        z.details = "";
      } else {
        z.menge = runde(g.waagrecht + g.senkrecht + g.zuschlag, 2);
        const teile = [`${g.anzahl} ${g.anzahl === 1 ? "Leitung" : "Leitungen"}`, `im Plan ${zahl(g.waagrecht)} m`];
        if (g.senkrecht > 0) teile.push(`senkrecht ${zahl(g.senkrecht)} m`);
        if (g.zuschlag !== 0) teile.push(`Zuschlag ${zahl(g.zuschlag)} m`);
        z.details = teile.join(", ");
      }
      return z;
    });

  if (kreise.length) {
    const gerechnet = kreise.filter((k) => k.menge != null);
    const offen = kreise.length - gerechnet.length;
    const summe: AuswertungsZeile = {
      gewerk: "fb",
      gruppe: kreise[0]!.gruppe,
      bezeichnung: "Summe Heizkreise",
      menge: runde(
        gerechnet.reduce((s, k) => s + (k.menge ?? 0), 0),
        2,
      ),
      einheit: "m",
      details: `${gerechnet.length} ${gerechnet.length === 1 ? "Heizkreis" : "Heizkreise"} gerechnet` + (offen ? `, ${offen} nicht gerechnet` : ""),
      art: ART_HEIZKREIS,
      materialId: null,
      elementIds: kreise.flatMap((k) => k.elementIds),
      istSumme: true,
    };
    const rang = artRang("fb", ART_HEIZKREIS);
    let stelle = zeilen.findIndex((z) => artRang(z.gewerk, z.art) > rang);
    if (stelle < 0) stelle = zeilen.length;
    zeilen.splice(stelle, 0, ...kreise, summe);
  }
  return zeilen;
}

/** Anzeigename eines Gewerks (für Überschriften der Materialübersicht). */
export function gewerkName(gewerk: Gewerk): string {
  return GEWERKE[gewerk].name;
}
