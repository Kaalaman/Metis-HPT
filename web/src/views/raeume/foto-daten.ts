import { computed, signal } from "@preact/signals";
import type { ElementOp } from "../../../../shared/element.ts";
import { FOTO, type FotoData } from "../../../../shared/fotos.ts";
import { newId } from "../../../../shared/id.ts";
import { raumElementOps, raumMitId, type FlaecheInfo } from "../../modell/raumdaten.ts";
import { ladeBilderHoch, waehleBilder } from "../../fotos.ts";
import * as sync from "../../sync.ts";
import { bestaetige, toast } from "../../ui/index.ts";
import { aufbauVon } from "../bibliothek/index.tsx";
import { flaeche } from "./daten.ts";
import { ebeneFuer, fotosDerFlaeche, neuesFoto, standardPasspunkte, type EbenenWahl, type FotoEl, type SchichtKurz } from "./foto-logik.ts";

/**
 * Fotos der gewählten Fläche: Auswahl, Ausrichten (Passpunkte setzen) und Speichern.
 * Fotos sind Elemente `foto` (shared/fotos.ts) und laufen über den Live-Abgleich; ihre Änderungen
 * stehen nicht im Verlauf der Flächenbearbeitung (Löschen fragt deshalb nach).
 */

/** Fotos der gewählten Fläche. */
export const fotos = computed<FotoEl[]>(() => {
  const f = flaeche.value;
  return f ? fotosDerFlaeche(sync.byType(FOTO).value, f) : [];
});

/** Schichten des Aufbaus einer Fläche; null, wenn kein Aufbau gewählt ist oder es ihn nicht mehr gibt. */
export function schichtenVon(f: Pick<FlaecheInfo, "aufbauId">): readonly SchichtKurz[] | null {
  return aufbauVon(f.aufbauId)?.schichten ?? null;
}

// Beides gilt nur auf diesem Gerät und nur für die genannte Fläche (bei einer anderen wieder Vorgabe).
const zeigeNur = signal<{ flaeche: string; wahl: EbenenWahl } | null>(null);
const neuAuf = signal<{ flaeche: string; schicht: number | null } | null>(null);

/** Welche Ebene der Fläche gezeigt wird (Vorgabe: alle). */
export function ebenenWahl(f: Pick<FlaecheInfo, "id">): EbenenWahl {
  const z = zeigeNur.value;
  return z && z.flaeche === f.id ? z.wahl : "alle";
}
export function setzeEbenenWahl(f: Pick<FlaecheInfo, "id">, w: EbenenWahl): void {
  zeigeNur.value = w === "alle" ? null : { flaeche: f.id, wahl: w };
}

/** Schicht, auf die neue Fotos dieser Fläche gelegt werden; null = fertige Oberfläche (Vorgabe). */
export function neueEbene(f: Pick<FlaecheInfo, "id">): number | null {
  const z = neuAuf.value;
  return z && z.flaeche === f.id ? z.schicht : null;
}
export function setzeNeueEbene(f: Pick<FlaecheInfo, "id">, schicht: number | null): void {
  neuAuf.value = schicht == null ? null : { flaeche: f.id, schicht };
}

const wahl = signal<string | null>(null);
/** Das rechts gezeigte Foto (das gewählte oder das erste der Fläche). */
export const fotoGewaehlt = computed<FotoEl | null>(() => fotos.value.find((f) => f.id === wahl.value) ?? fotos.value[0] ?? null);

/** Kennung des Fotos, das gerade ausgerichtet wird; dann zeigt die Mitte das Foto mit den Passpunkten. */
export const ausrichten = signal<string | null>(null);
/** Passpunkt, der rechts hervorgehoben ist (Index 0–3). */
export const passpunktAktiv = signal<number | null>(null);
/** true, solange Bilder hochgeladen werden. */
export const laedtHoch = signal(false);

export const fotoAusrichten = computed<FotoEl | null>(() => fotos.value.find((f) => f.id === ausrichten.value) ?? null);

export function waehleFoto(id: string | null): void {
  wahl.value = id;
  if (ausrichten.peek() && ausrichten.peek() !== id) ausrichten.value = null;
}

function raumOps(f: FlaecheInfo): ElementOp[] {
  const r = raumMitId(f.geschossId, f.raumKey);
  return r ? raumElementOps(r) : [];
}

/** Bilder wählen, hochladen und an die Fläche hängen. Ein einzelnes Foto geht danach gleich ins Ausrichten. */
export async function fuegeFotosHinzu(f: FlaecheInfo): Promise<void> {
  const dateien = await waehleBilder(true);
  if (dateien.length === 0) return;
  laedtHoch.value = true;
  try {
    const { fotos: hoch, fehler } = await ladeBilderHoch(dateien);
    if (fehler.length) toast(fehler.join(" "), 6000);
    if (hoch.length === 0) return;
    const ops: ElementOp[] = [...raumOps(f)];
    const ids: string[] = [];
    const ebene = ebeneFuer(neueEbene(f), schichtenVon(f));
    for (const d of hoch) {
      const id = newId();
      ids.push(id);
      ops.push({ op: "put", id, type: FOTO, data: neuesFoto(f, d, ebene) });
    }
    sync.send(ops);
    wahl.value = ids[0]!;
    if (ids.length === 1) starteAusrichten(ids[0]!, hoch[0]!.breite, hoch[0]!.hoehe, f);
    toast(hoch.length === 1 ? "Foto hinzugefügt – jetzt die vier Marken auf die Ecken ziehen." : `${hoch.length} Fotos hinzugefügt.`);
  } finally {
    laedtHoch.value = false;
  }
}

/** Foto mit geänderten Feldern speichern. */
export function setzeFoto(id: string, teil: Partial<FotoData>): void {
  const el = sync.get<FotoData>(id);
  if (!el) return;
  const data: FotoData = { ...el.data, ...teil };
  if (teil.notiz === "") delete data.notiz;
  sync.send([{ op: "put", id, type: FOTO, data }]);
}

/** Foto auf eine Schicht des Aufbaus legen; `schicht` null = fertige Oberfläche. */
export function setzeFotoEbene(id: string, schicht: number | null, f: FlaecheInfo): void {
  const el = sync.get<FotoData>(id);
  if (!el) return;
  const { ebene: _alt, ...rest } = el.data;
  const neu = ebeneFuer(schicht, schichtenVon(f));
  sync.send([{ op: "put", id, type: FOTO, data: neu ? { ...rest, ebene: neu } : rest }]);
}

/** Ausrichten beginnen; ohne Passpunkte werden die Vorgaben gesetzt. */
export function starteAusrichten(id: string, breite?: number, hoehe?: number, f: FlaecheInfo | null = flaeche.peek()): void {
  const el = sync.get<FotoData>(id);
  const b = breite ?? el?.data.breite;
  const h = hoehe ?? el?.data.hoehe;
  if (!f || !b || !h) return;
  if (el && !el.data.passpunkte) setzeFoto(id, { passpunkte: standardPasspunkte(f.polygon, b, h) });
  wahl.value = id;
  passpunktAktiv.value = null;
  ausrichten.value = id;
}

export function beendeAusrichten(): void {
  ausrichten.value = null;
  passpunktAktiv.value = null;
}

export async function loescheFoto(id: string): Promise<void> {
  const el = sync.get<FotoData>(id);
  if (!el) return;
  const ja = await bestaetige({
    titel: "Foto entfernen?",
    text: `„${el.data.titel || "Foto"}“ wird von dieser Fläche entfernt. Das lässt sich nicht rückgängig machen; die Bilddatei löscht der Server beim nächsten Start (nach einem Tag).`,
    ok: "Entfernen",
  });
  if (!ja) return;
  if (ausrichten.peek() === id) beendeAusrichten();
  sync.send([{ op: "del", id }]);
}
