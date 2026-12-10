import { computed, signal } from "@preact/signals";
import { newId } from "../../../../shared/id.ts";
import type { Aufbau, Material, Schicht } from "../../../../shared/library.ts";
import { FLAECHE, RAUM_DATEN, type AussparungData, type Deckenprofil } from "../../../../shared/raum/model.ts";
import { RAUM, type RaumData } from "../../../../shared/sketch/model.ts";
import {
  alleRaeume,
  leseVerlegeplan,
  planRegelId,
  rechneVerlegeplan,
  schichtArt,
  type FlaecheInfo,
  type RaumInfo,
  type VerlegeRechnung,
  type VerlegeplanGespeichert,
} from "../../modell/raumdaten.ts";
import { verlegeregelFuer, verlegeregelnFuer } from "../../modell/verlegeregeln.ts";
import type { SystemParameter } from "../../../../shared/verlegeplan/system/parameter.ts";
import type { VerlegeregelRecord } from "../../../../shared/verlegeregeln.ts";
import { geschossId } from "../../state.ts";
import * as sync from "../../sync.ts";
import { aufbauVon, materialVon } from "../bibliothek/index.tsx";
import { toast } from "../../ui/index.ts";
import { flaecheDatenMit, neuerLattungPlan, neuerPlattenPlan, rasterHinweise, raumDatenMit, verlegeplaeneMit } from "./logik.ts";

/**
 * Zustand der Räume-Ansicht (Auswahl von Raum, Fläche und Schicht) und alles Speichern.
 * Gespeichert wird über `sync.put` als Elemente `raum` (Name), `raum_daten` (Höhe, Deckenprofil)
 * und `flaeche` (Aufbau, Aussparungen, Verlegepläne). Die Auswahl gilt nur auf diesem Gerät.
 */

const raumWahl = signal<string | null>(null);
const flaecheWahl = signal<string | null>(null);
const schichtWahl = signal<number | null>(null);
/** true = der nächste Klick in die Fläche setzt den Startpunkt des Verlegeplans. */
export const startpunktModus = signal(false);

/** Räume des aktuellen Geschosses. */
export const raeume = computed<RaumInfo[]>(() => alleRaeume().filter((r) => r.geschossId === geschossId.value));

/** Der gewählte Raum; ohne (gültige) Wahl der erste des Geschosses. */
export const raum = computed<RaumInfo | null>(() => raeume.value.find((r) => r.raumKey === raumWahl.value) ?? raeume.value[0] ?? null);

/**
 * true = es ist ausdrücklich ein Raum dieses Geschosses gewählt. Die 3D-Ansicht zeigt ohne
 * ausdrückliche Wahl alle Räume des Geschosses; die 2D-Ansicht nimmt dann den ersten Raum (`raum`).
 */
export const raumGewaehlt = computed<boolean>(() => raeume.value.some((r) => r.raumKey === raumWahl.value));

/** 3D: Deckenflächen weglassen, damit man in den Raum sieht (gilt nur auf diesem Gerät, Vorgabe an). */
export const deckeAusblenden = signal(true);

/** Die gewählte Fläche oder null (dann zeigt die Mitte die Raumübersicht). */
export const flaeche = computed<FlaecheInfo | null>(() => raum.value?.flaechen.find((f) => f.flaecheKey === flaecheWahl.value) ?? null);

export interface SchichtInfo {
  index: number;
  schicht: Schicht;
  material: Material | undefined;
  /** Art des Verlegeplans, den diese Schicht bekommen kann; null = keiner. */
  planArt: "platten" | "lattung" | null;
  /** Gespeicherter Plan, falls vorhanden und zum Material passend. */
  plan: VerlegeplanGespeichert | null;
}

/** Aufbau der gewählten Fläche aus der Bibliothek (undefined: keiner gewählt oder nicht mehr vorhanden). */
export const aufbau = computed<Aufbau | undefined>(() => aufbauVon(flaeche.value?.aufbauId) ?? undefined);

export const schichten = computed<SchichtInfo[]>(() => {
  const f = flaeche.value;
  const a = aufbau.value;
  if (!f || !a) return [];
  return a.schichten.map((schicht, index) => {
    const material = materialVon(schicht.materialId);
    const planArt = schichtArt(material?.verlegeart);
    const plan = planArt ? leseVerlegeplan(f.element?.data, index, schicht.materialId) : null;
    return { index, schicht, material, planArt, plan: plan && plan.art === planArt ? plan : null };
  });
});

/** Die Schicht, deren Verlegeplan gerade gezeigt wird; null = keine. */
export const schicht = computed<SchichtInfo | null>(() => {
  const s = schichten.value.find((x) => x.index === schichtWahl.value);
  return s && s.planArt ? s : null;
});

/**
 * Verlegeregel (recherchierte Herstellerregel) zu einem Material auf einer Fläche: der im Plan
 * gewählte Regelsatz (`regelId`), sonst der erste für diese Anwendung, sonst ein allgemeiner;
 * null, wenn keiner zugeordnet ist. Liest das Signal der Verlegeregeln.
 */
export function regelVon(materialId: string, flaechenart: "boden" | "wand" | "decke", regelId?: string | null): VerlegeregelRecord | null {
  return verlegeregelFuer(materialId, flaechenart, regelId);
}

/** Alle Regelsätze, die zur gewählten Schicht passen (Material + Anwendung der Fläche), Vorgabe zuerst. */
export const regelKandidaten = computed<VerlegeregelRecord[]>(() => {
  const f = flaeche.value;
  const s = schicht.value;
  return f && s?.material ? verlegeregelnFuer(s.material.id, f.art) : [];
});

/** Die Verlegeregel zur gewählten Schicht (null: keine Schicht oder kein Regelsatz). */
export const regel = computed<VerlegeregelRecord | null>(() => {
  const f = flaeche.value;
  const s = schicht.value;
  return f && s?.material ? regelVon(s.material.id, f.art, planRegelId(s.plan)) : null;
});

/** Der gerechnete Verlegeplan der gewählten Schicht (null: keine Schicht gewählt oder noch kein Plan angelegt). */
export const rechnung = computed<VerlegeRechnung | null>(() => {
  const f = flaeche.value;
  const s = schicht.value;
  if (!f || !s?.plan) return null;
  return rechneVerlegeplan(f, s.plan, s.material, { regel: regel.value, dicke_mm: s.schicht.dicke_mm });
});

// ---------- Auswahl ----------

export function waehleRaum(key: string): void {
  raumWahl.value = key;
  flaecheWahl.value = null;
  schichtWahl.value = null;
  startpunktModus.value = false;
}

/** Raumwahl aufheben: Die 3D-Ansicht zeigt dann wieder alle Räume des Geschosses. */
export function waehleKeinenRaum(): void {
  raumWahl.value = null;
  flaecheWahl.value = null;
  schichtWahl.value = null;
  startpunktModus.value = false;
}

export function waehleFlaeche(key: string | null): void {
  if (raum.peek()) raumWahl.value = raum.peek()!.raumKey;
  flaecheWahl.value = key;
  schichtWahl.value = null;
  startpunktModus.value = false;
}

export function waehleSchicht(index: number | null): void {
  schichtWahl.value = index;
  startpunktModus.value = false;
}

// ---------- Speichern ----------

function speichereFlaeche(f: FlaecheInfo, teil: Parameters<typeof flaecheDatenMit>[1]): void {
  sync.put(f.element?.id ?? newId(), FLAECHE, flaecheDatenMit(f, teil));
}

export function setzeRaumName(r: RaumInfo, name: string): void {
  const n = name.trim();
  if (!n) return;
  const alt = r.raumElementId ? sync.get<RaumData>(r.raumElementId)?.data : undefined;
  const data: RaumData = { ...alt, geschossId: r.geschossId, name: n, wandIds: [...r.wandIds].sort() };
  sync.put(r.raumElementId ?? newId(), RAUM, data);
}

export function setzeRaumHoehe(r: RaumInfo, hoehe_cm: number | null): void {
  sync.put(r.daten?.id ?? newId(), RAUM_DATEN, raumDatenMit(r, { hoehe_cm }));
}

export function setzeDeckenprofil(r: RaumInfo, deckenprofil: Deckenprofil | null): void {
  sync.put(r.daten?.id ?? newId(), RAUM_DATEN, raumDatenMit(r, { deckenprofil }));
}

export function setzeAufbau(f: FlaecheInfo, aufbauId: string | null): void {
  speichereFlaeche(f, { aufbauId });
  schichtWahl.value = null;
}

export function aussparungAnlegen(f: FlaecheInfo, a: AussparungData): void {
  speichereFlaeche(f, { aussparungen: [...(f.element?.data.aussparungen ?? []), a] });
}

export function aussparungLoeschen(f: FlaecheInfo, id: string): void {
  speichereFlaeche(f, { aussparungen: (f.element?.data.aussparungen ?? []).filter((a) => a.id !== id) });
}

export function speicherePlan(f: FlaecheInfo, schichtIndex: number, plan: VerlegeplanGespeichert | null): void {
  speichereFlaeche(f, { verlegeplaene: verlegeplaeneMit(f, schichtIndex, plan) });
}

/** Verlegeplan für eine Schicht aus den Vorschlagswerten des Materials anlegen. Rückgabe: Hinweise dazu. */
export function planAnlegen(f: FlaecheInfo, s: SchichtInfo): string[] {
  if (!s.material || !s.planArt) return [];
  const neu = s.planArt === "platten" ? neuerPlattenPlan(s.material) : neuerLattungPlan(s.material);
  speicherePlan(f, s.index, neu.plan);
  return neu.hinweise;
}

/** Einstellungen des gewählten Verlegeplans ändern (und damit speichern). */
export function aendereEinstellungen(teil: Record<string, unknown>, mehr: Record<string, unknown> = {}): void {
  const f = flaeche.peek();
  const s = schicht.peek();
  if (!f || !s?.plan) return;
  const plan = { ...s.plan, ...mehr, einstellungen: { ...s.plan.einstellungen, ...teil } } as VerlegeplanGespeichert;
  speicherePlan(f, s.index, plan);
}

// ---------- System-Verlegung (Reihen mit Versatz, Leisten) ----------

function aendereSystemPlan(aendern: (wahl: { voreinstellung: string | null; eigene: Partial<SystemParameter> }) => { voreinstellung: string | null; eigene: Partial<SystemParameter> }, verfahren: "raster" | "system" = "system"): void {
  const f = flaeche.peek();
  const s = schicht.peek();
  if (!f || !s?.plan || s.plan.art !== "platten") return;
  const alt = { voreinstellung: s.plan.system?.voreinstellung ?? null, eigene: { ...(s.plan.system?.eigene ?? {}) } };
  speicherePlan(f, s.index, { ...s.plan, verfahren, system: aendern(alt) });
}

/** Verfahren des Plattenplans umschalten; die Einstellungen des anderen Verfahrens bleiben gespeichert. */
export function setzeVerfahren(verfahren: "raster" | "system"): void {
  const s = schicht.peek();
  const vorher = s?.plan?.art === "platten" ? s.plan : null;
  aendereSystemPlan((w) => w, verfahren);
  startpunktModus.value = false;
  // Erst jetzt benutzt der Plan das einfache Raster: seine neutral vorbelegten Werte melden.
  if (vorher && verfahren === "raster" && vorher.verfahren === "system") {
    const h = rasterHinweise({ ...vorher, verfahren }, s?.material);
    if (h.length > 0) toast(h.join(" · "), 5000);
  }
}

/**
 * Regelsatz für den gewählten Plattenplan wählen (gespeichert als Regel-id im Plan). Die Wahl
 * der Vorgabe (erster passender Satz) wird als "keine Kennung" gespeichert, damit der Plan
 * weiter der Vorgabe folgt.
 */
export function setzeRegel(id: string | null): void {
  const f = flaeche.peek();
  const s = schicht.peek();
  if (!f || !s?.plan || s.plan.art !== "platten") return;
  const vorgabe = regelKandidaten.peek()[0]?.id ?? null;
  const { regelId: _alt, ...rest } = s.plan;
  speicherePlan(f, s.index, id && id !== vorgabe ? { ...rest, regelId: id } : rest);
}

/** Voreinstellung wählen (null = keine). Eigene Eingaben bleiben bestehen und gehen weiter vor. */
export function setzeVoreinstellung(id: string | null): void {
  aendereSystemPlan((w) => ({ ...w, voreinstellung: id }));
}

/** Einen Wert selbst eingeben; `null` nimmt die eigene Eingabe zurück (der Wert folgt wieder Voreinstellung bzw. Regel). */
export function setzeEigenenWert<K extends keyof SystemParameter>(k: K, wert: SystemParameter[K] | null): void {
  aendereSystemPlan((w) => {
    const eigene = { ...w.eigene };
    if (wert === null) delete eigene[k];
    else eigene[k] = wert;
    return { ...w, eigene };
  });
}

/** Alle eigenen Eingaben zurücknehmen. */
export function verwerfeEigeneWerte(): void {
  aendereSystemPlan((w) => ({ ...w, eigene: {} }));
}

/** Startpunkt des gewählten Verlegeplans setzen (Klick in die Fläche). */
export function setzeStart(p: { x: number; y: number }): void {
  aendereEinstellungen({ start: { x: p.x, y: p.y } });
  startpunktModus.value = false;
}
