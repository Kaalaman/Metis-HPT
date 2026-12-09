import { computed, signal } from "@preact/signals";
import { newId } from "../../../../shared/id.ts";
import type { Aufbau, Material, Schicht } from "../../../../shared/library.ts";
import { FLAECHE, RAUM_DATEN, type AussparungData, type Deckenprofil } from "../../../../shared/raum/model.ts";
import { RAUM, type RaumData } from "../../../../shared/sketch/model.ts";
import {
  alleRaeume,
  leseVerlegeplan,
  rechneVerlegeplan,
  schichtArt,
  type FlaecheInfo,
  type RaumInfo,
  type VerlegeRechnung,
  type VerlegeplanGespeichert,
} from "../../modell/raumdaten.ts";
import { geschossId } from "../../state.ts";
import * as sync from "../../sync.ts";
import { aufbauVon, materialVon } from "../bibliothek/index.tsx";
import { flaecheDatenMit, neuerLattungPlan, neuerPlattenPlan, raumDatenMit, verlegeplaeneMit } from "./logik.ts";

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

/** Der gerechnete Verlegeplan der gewählten Schicht (null: keine Schicht gewählt oder noch kein Plan angelegt). */
export const rechnung = computed<VerlegeRechnung | null>(() => {
  const f = flaeche.value;
  const s = schicht.value;
  if (!f || !s?.plan) return null;
  return rechneVerlegeplan(f, s.plan, s.material);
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

/** Startpunkt des gewählten Verlegeplans setzen (Klick in die Fläche). */
export function setzeStart(p: { x: number; y: number }): void {
  aendereEinstellungen({ start: { x: p.x, y: p.y } });
  startpunktModus.value = false;
}
