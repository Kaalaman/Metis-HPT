/**
 * Brücke Speicherstand → Prüfliste: bereitet die Flächen eines Speicherstands so auf, wie
 * `sammleProjektPunkte` (shared/pruefliste.ts) sie braucht. Reine Funktionen ohne Signale.
 *
 * Erwartetes Merkmal "neu, bitte prüfen": `FlaecheData.neuPruefen === true` am gespeicherten
 * `flaeche`-Element. Das Feld entsteht in einem anderen Strang (Raum-Identität beim Teilen von
 * Wänden); solange es fehlt, entsteht daraus kein Punkt.
 */
import type { ElementExport } from "../../../shared/element.ts";
import type { Aufbau, Material } from "../../../shared/library.ts";
import type { PrueflisteFlaeche } from "../../../shared/pruefliste.ts";
import { berechneRaeume, leseVerlegeplan, planRegelId, rechneVerlegeplan, schichtArt, type FlaecheInfo, type RaumInfo, type RegelVon } from "./raumdaten.ts";

/** Name des optionalen Felds am `flaeche`-Element. */
export const FELD_NEU_PRUEFEN = "neuPruefen";

export function istNeuPruefen(f: Pick<FlaecheInfo, "element">): boolean {
  const daten = f.element?.data as Record<string, unknown> | undefined;
  return daten?.[FELD_NEU_PRUEFEN] === true;
}

/**
 * Flächen aller Räume für die Prüfliste. Verlegepläne werden gerechnet wie in der Materialliste
 * (gleicher Regelsatz, `schnell` = Optimierung nicht neu rechnen); ein Plan, dessen Rechnung
 * einen Fehler wirft, wird mit diesem Fehler als Grund gemeldet.
 */
export function flaechenFuerPruefliste(
  raeume: readonly RaumInfo[],
  aufbauVon: (id: string) => Aufbau | undefined,
  materialVon: (id: string) => Material | undefined,
  regelVon?: RegelVon,
): PrueflisteFlaeche[] {
  const flaechen: PrueflisteFlaeche[] = [];
  for (const r of raeume) {
    for (const f of r.flaechen) {
      const aufbau = f.aufbauId ? aufbauVon(f.aufbauId) : undefined;
      const plaene: PrueflisteFlaeche["plaene"] = [];
      aufbau?.schichten.forEach((s, i) => {
        const plan = leseVerlegeplan(f.element?.data, i, s.materialId);
        if (!plan) return;
        const material = materialVon(s.materialId);
        if (!material || schichtArt(material.verlegeart) !== plan.art) return;
        try {
          const e = rechneVerlegeplan(f, plan, material, { regel: regelVon?.(s.materialId, f.art, planRegelId(plan)) ?? null, dicke_mm: s.dicke_mm, schnell: true });
          plaene.push({ schichtIndex: i, materialName: material.name, grund: e.grund, hinweise: [...e.hinweise] });
        } catch (fehler) {
          plaene.push({ schichtIndex: i, materialName: material.name, grund: `Rechnung abgebrochen: ${fehler instanceof Error ? fehler.message : String(fehler)}`, hinweise: [] });
        }
      });
      const zeile: PrueflisteFlaeche = {
        id: f.id,
        geschossId: f.geschossId,
        geschossName: f.geschossName,
        raumKey: f.raumKey,
        raumName: f.raumName,
        flaecheKey: f.flaecheKey,
        name: f.name,
        hatAufbau: aufbau !== undefined,
        plaene,
      };
      if (istNeuPruefen(f)) zeile.neuPruefen = true;
      if (f.detail.aufmass?.veraltet) zeile.aufmassVeraltet = true;
      flaechen.push(zeile);
    }
  }
  return flaechen;
}

/** Wie oben, direkt aus den Elementen eines exportierten Speicherstands. */
export function flaechenAusElementen(
  elemente: readonly ElementExport[],
  aufbauVon: (id: string) => Aufbau | undefined,
  materialVon: (id: string) => Material | undefined,
  regelVon?: RegelVon,
): PrueflisteFlaeche[] {
  return flaechenFuerPruefliste(berechneRaeume(elemente), aufbauVon, materialVon, regelVon);
}
