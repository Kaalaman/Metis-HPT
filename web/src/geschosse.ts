import { computed } from "@preact/signals";
import type { ElementOp, ElementRecord } from "../../shared/element.ts";
import { newId } from "../../shared/id.ts";
import { GESCHOSS, STANDARD_GESCHOSSE, type GeschossData } from "../../shared/model.ts";
import { geschossId, setzeGeschoss } from "./state.ts";
import * as sync from "./sync.ts";

/**
 * Geschosse des geöffneten Speicherstands (Elemente vom Typ "geschoss").
 *
 * Annahme für alle Ansichten: Ein Element gehört zu einem Geschoss, wenn in seinen
 * Daten `geschossId` mit der Kennung des Geschosses steht. Beim Löschen eines
 * Geschosses werden diese Elemente mit gelöscht.
 */

export type Geschoss = ElementRecord<GeschossData>;

function zahl(v: unknown, ersatz: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : ersatz;
}

/** Daten eines Geschosses, auch wenn Felder fehlen (fremde oder alte Daten). */
export function geschossDaten(g: ElementRecord<unknown>): GeschossData {
  const d = (g.data ?? {}) as Partial<GeschossData>;
  return {
    name: typeof d.name === "string" ? d.name : "",
    kuerzel: typeof d.kuerzel === "string" ? d.kuerzel : "",
    reihenfolge: zahl(d.reihenfolge, 0),
    hoehe_cm: zahl(d.hoehe_cm, STANDARD_GESCHOSSE[0]?.hoehe_cm ?? 250),
  };
}

/** Alle Geschosse, von unten nach oben (nach `reihenfolge`). */
export const geschosse = computed<Geschoss[]>(() =>
  [...sync.byType<GeschossData>(GESCHOSS).value].sort(
    (a, b) => geschossDaten(a).reihenfolge - geschossDaten(b).reihenfolge || (a.id < b.id ? -1 : 1),
  ),
);

/** Das aktuell gewählte Geschoss oder null. */
export const aktuellesGeschoss = computed<Geschoss | null>(
  () => geschosse.value.find((g) => g.id === geschossId.value) ?? null,
);

/** Anzeigename mit Ersatz, falls leer. */
export function geschossName(g: Geschoss | null): string {
  if (!g) return "kein Geschoss";
  const d = geschossDaten(g);
  return d.name || d.kuerzel || "Geschoss ohne Namen";
}

/** Neues Geschoss oben anlegen und auswählen. Das erste bekommt die Standardwerte (Erdgeschoss). */
export function geschossAnlegen(): string {
  const alle = geschosse.peek();
  const oben = alle[alle.length - 1];
  const id = newId();
  let daten: GeschossData;
  const standard = STANDARD_GESCHOSSE[0];
  if (!oben && standard) daten = { ...standard };
  else {
    const o = oben ? geschossDaten(oben) : null;
    daten = {
      name: "Neues Geschoss",
      kuerzel: "G" + (alle.length + 1),
      reihenfolge: (o?.reihenfolge ?? -1) + 1,
      hoehe_cm: o?.hoehe_cm ?? 250,
    };
  }
  sync.put(id, GESCHOSS, daten);
  setzeGeschoss(id);
  return id;
}

export function geschossAendern(id: string, teil: Partial<GeschossData>): void {
  const g = sync.get<GeschossData>(id);
  if (!g || g.type !== GESCHOSS) return;
  sync.put(id, GESCHOSS, { ...(g.data as object), ...geschossDaten(g), ...teil });
}

/** Mit dem Nachbarn tauschen: +1 = eine Stufe nach oben, -1 = nach unten. */
export function geschossVerschieben(id: string, richtung: 1 | -1): void {
  const alle = geschosse.peek();
  const i = alle.findIndex((g) => g.id === id);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= alle.length) return;
  // Reihenfolge neu durchzählen, damit auch gleiche Werte sauber getauscht werden.
  const neu = [...alle];
  [neu[i], neu[j]] = [neu[j]!, neu[i]!];
  const ops: ElementOp[] = [];
  neu.forEach((g, k) => {
    if (geschossDaten(g).reihenfolge !== k) {
      ops.push({ op: "put", id: g.id, type: GESCHOSS, data: { ...(g.data as object), ...geschossDaten(g), reihenfolge: k } });
    }
  });
  sync.send(ops);
}

/** Kennungen aller Elemente, die zu diesem Geschoss gehören (`data.geschossId`). */
export function elementeImGeschoss(id: string): string[] {
  const out: string[] = [];
  for (const el of sync.elements.peek().values()) {
    const d = el.data as { geschossId?: unknown } | null;
    if (d && typeof d === "object" && d.geschossId === id) out.push(el.id);
  }
  return out;
}

/** Geschoss samt seinen Elementen löschen (eine Nachricht: alles oder nichts). */
export function geschossLoeschen(id: string): void {
  sync.send([...elementeImGeschoss(id), id].map((x) => ({ op: "del", id: x }) as const));
}
