/**
 * Die EINE Stelle, an der die Materialübersicht auf fremde Daten zugreift:
 *  - Räume und Flächen aus `web/src/modell/raumdaten.ts`,
 *  - Materialien und Aufbauten aus der Bibliothek,
 *  - Installationselemente und Geschosse aus dem Abgleich.
 * Ändert sich dort ein Vertrag, wird nur diese Datei angepasst; die Ansicht selbst
 * kennt nur die schlanken Formen `MatRaum` / `MatFlaeche` aus logik.ts.
 */
import { instElemente, type InstElement, type RaumFlaeche } from "../../../../shared/installation/index.ts";
import { berechneZubehoer, type AufbauVerwendung, type MengenFlaeche, type ZubehoerPosten } from "../../../../shared/mengen/index.ts";
import { geschosse, geschossName } from "../../geschosse.ts";
import { alleFlaechen, alleRaeume, mengenFlaechen, zubehoerSchichten, type RegelVon } from "../../modell/raumdaten.ts";
import { verlegeregelFuer } from "../../modell/verlegeregeln.ts";
import * as sync from "../../sync.ts";
import { aufbauVon, materialVon } from "../bibliothek/index.tsx";
import type { MatGeschoss, MatRaum } from "./logik.ts";

export { aufbauVon, bibliothekStand, ladeBibliothek, materialVon, zeigeMaterial } from "../bibliothek/index.tsx";

/** Alle Räume mit ihren Flächen. Liest Signale: in `computed` oder Komponenten aufrufen. */
export function raeume(): MatRaum[] {
  return alleRaeume().map((r) => ({
    geschossId: r.geschossId,
    geschossName: r.geschossName,
    raumKey: r.raumKey,
    name: r.name,
    flaeche_m2: r.flaeche_m2,
    flaechen: r.flaechen.map((f) => ({
      id: f.id,
      geschossId: f.geschossId,
      raumKey: f.raumKey,
      raumName: f.raumName,
      name: f.name,
      art: f.art,
      netto_m2: f.netto_m2,
      aufbauId: f.aufbauId ?? null,
    })),
  }));
}

/**
 * Die Flächen mit diesen Kennungen als Eingabe für `berechneMengen` – mit Aufbau und
 * den Ergebnissen gespeicherter Verlegepläne (rechnet `raumdaten.mengenFlaechen`).
 */
export function mengenFlaechenFuer(ids: ReadonlySet<string>): MengenFlaeche[] {
  return mengenFlaechen(
    alleFlaechen().filter((f) => ids.has(f.id)),
    aufbauVon,
    materialVon,
    regelVon,
  );
}

/** Dieselbe Verlegeregel wie im Verlegeplan der Räume-Ansicht: die im Plan gewählte, sonst der erste Regelsatz für die Fläche. */
const regelVon: RegelVon = (materialId, flaechenart, regelId) => verlegeregelFuer(materialId, flaechenart, regelId);

/**
 * Zubehör aus den Verlegeregeln für die Flächen mit diesen Kennungen, je Schicht und Zubehör ein
 * Posten (rechnet shared/mengen/zubehoer.ts; derselbe Regelsatz wie im Verlegeplan). Die Ansicht
 * fasst die Posten je Zubehör zusammen und bildet daraus die Positionen mit Kosten.
 */
export function zubehoerPostenFuer(ids: ReadonlySet<string>): ZubehoerPosten[] {
  return berechneZubehoer(zubehoerSchichten(alleFlaechen().filter((f) => ids.has(f.id)), aufbauVon, materialVon, regelVon));
}

/**
 * Die Aufbauten der Flächen mit diesen Kennungen, jeder einmal, mit den Flächen, auf denen er
 * liegt (Reihenfolge des ersten Vorkommens). Aufbauten, die es in der Bibliothek nicht mehr
 * gibt, fehlen – diese Flächen stehen unter "Flächen ohne Aufbau".
 */
export function aufbauVerwendungFuer(ids: ReadonlySet<string>): AufbauVerwendung[] {
  const map = new Map<string, AufbauVerwendung>();
  for (const f of alleFlaechen()) {
    if (!ids.has(f.id) || !f.aufbauId) continue;
    let v = map.get(f.aufbauId);
    if (!v) {
      const aufbau = aufbauVon(f.aufbauId);
      if (!aufbau) continue;
      map.set(f.aufbauId, (v = { aufbau, flaechen: [] }));
    }
    v.flaechen.push({ raumName: f.raumName, name: f.name, art: f.art, netto_m2: f.netto_m2 });
  }
  return [...map.values()];
}

/**
 * Raum-Umrisse (lichte Kontur in Geschoss-Koordinaten) für die Zuordnung der
 * Installation nach Lage. `RaumInfo.polygon` ist eine Ergänzung des Vertrags.
 */
export function raumVielecke(): RaumFlaeche[] {
  return alleRaeume().map((r) => ({ key: r.raumKey, name: r.name, punkte: r.polygon, geschossId: r.geschossId }));
}

export function alleGeschosse(): MatGeschoss[] {
  return geschosse.value.map((g) => ({ id: g.id, name: geschossName(g) }));
}

export function installationsElemente(): InstElement[] {
  return instElemente([...sync.elements.value.values()]);
}
