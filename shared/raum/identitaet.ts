/**
 * Raum-Identität im Speicherstand: Übernahme alter Daten und Nachführen der Raum-Elemente.
 * Reine Funktionen: Elemente hinein, Änderungen (`ElementOp`) heraus. Wer sie speichert, entscheidet
 * der Aufrufer (web/src/modell/raumdaten.ts).
 *
 * MODELL (siehe auch shared/sketch/rooms.ts, Abschnitt Raum-Identität)
 *  - Jeder Raum, für den etwas gespeichert ist, hat ein Raum-Element (Typ `raum`): `name` (leer =
 *    unbenannt), `wandIds` (zuletzt bekannte Wände), `anker` (Punkt im Rauminneren).
 *  - `raumKey` in `raum_daten`, `flaeche`, `inst_punkt`, `inst_heizkreis` = id dieses Elements.
 *
 * ÜBERNAHME alter Daten (`raumUebernahmeOps`)
 * Früher war `raumKey` die sortierte Wandmenge ("w1|w2|w3|w4"), ein Raum-Element gab es nur für
 * benannte Räume. Je altem Schlüssel K eines Geschosses:
 *  1. Es gibt einen erkannten Raum mit diesem Schlüssel: Ziel ist sein Raum-Element; fehlt es, wird
 *     es angelegt (id `raumIdAusSchluessel(geschoss, K)`, Wände und Anker aus dem erkannten Raum).
 *  2. Sonst ein Raum-Element mit genau dieser Wandmenge: Ziel ist dieses Element.
 *  3. Sonst (der Raum ist derzeit nicht erkennbar): Für `raum_daten`/`flaeche` wird ein Raum-Element
 *     ohne Anker angelegt (id aus K, Wände aus K). Die Daten bleiben damit erhalten und greifen
 *     wieder, sobald ein Raum mit diesen Wänden erkannt wird. Installations-Elemente bleiben in
 *     diesem Fall unverändert (sie fallen wie bisher auf die Lage zurück).
 * Verweist `raum_daten`/`flaeche` auf eine id, deren Raum-Element fehlt (gelöscht), wird das
 * Element mit dieser id wieder angelegt – passend zum erkannten Raum, wenn es dessen vorläufige id
 * ist, sonst leer (verwaist).
 *
 * LIVE-ABGLEICH: Alle neu angelegten Raum-Elemente haben eine FESTE id aus Geschoss und altem
 * Schlüssel und einen Inhalt, der nur vom Stand abhängt. Zwei Clients, die denselben alten Stand
 * laden, erzeugen dieselben Änderungen; "letzte Änderung gewinnt" schreibt dann zweimal dasselbe.
 * Die Übernahme ist idempotent: Auf den überführten Stand angewendet liefert sie nichts mehr.
 *
 * NACHFÜHREN (`raumPflegeOps`): Wände und Anker zugeordneter Raum-Elemente aktuell halten
 * (`pflegeRaumElement`), damit die Zuordnung auch nach mehreren Änderungen hintereinander stimmt.
 * Verwaiste Elemente werden nie angefasst.
 */
import type { ElementOp } from "../element.ts";
import { INST_HEIZKREIS, INST_PUNKT } from "../installation/model.ts";
import { RAUM } from "../sketch/model.ts";
import type { RaumData, RaumElement, SkizzenElement } from "../sketch/model.ts";
import { ankerFuer, erkenneRaeume, ordneRaeume, pflegeRaumElement, raumIdAusSchluessel } from "../sketch/rooms.ts";
import type { RaumZuordnung } from "../sketch/rooms.ts";
import { fromElements } from "../sketch/sketch.ts";
import { FLAECHE, RAUM_DATEN } from "./model.ts";

export type ElementEingang = { id: string; type: string; data: unknown };

/** Typen, deren Daten am Raum hängen und ohne ihn verloren wären. */
const DATEN_TYPEN: readonly string[] = [RAUM_DATEN, FLAECHE];
/** Alle Typen mit `raumKey`. */
export const RAUMBEZUG_TYPEN: readonly string[] = [RAUM_DATEN, FLAECHE, INST_PUNKT, INST_HEIZKREIS];

const istObjekt = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** true = Wert im alten Format (Wandmenge). Eine id enthält nie "|". */
export function istAlterSchluessel(raumKey: string): boolean {
  return raumKey.includes("|");
}

interface Bezug {
  el: ElementEingang;
  geschossId: string;
  raumKey: string;
}

function bezuege(elemente: readonly ElementEingang[]): { offen: Bezug[]; raumIds: Set<string> } {
  const raumIds = new Set<string>();
  const alle: Bezug[] = [];
  for (const el of elemente) {
    if (!istObjekt(el.data)) continue;
    const g = el.data.geschossId;
    if (typeof g !== "string") continue;
    if (el.type === RAUM) raumIds.add(`${g}|${el.id}`);
    else if (RAUMBEZUG_TYPEN.includes(el.type) && typeof el.data.raumKey === "string" && el.data.raumKey !== "") {
      alle.push({ el, geschossId: g, raumKey: el.data.raumKey });
    }
  }
  return { offen: alle.filter((b) => !raumIds.has(`${b.geschossId}|${b.raumKey}`)), raumIds };
}

/** Schnelle Prüfung: Gibt es Verweise, die (noch) auf kein Raum-Element zeigen? */
export function brauchtRaumUebernahme(elemente: readonly ElementEingang[]): boolean {
  return bezuege(elemente).offen.length > 0;
}

/** Änderungen, die alte Raumbezüge in das Modell mit Raum-id überführen (siehe Dateikopf). */
export function raumUebernahmeOps(elemente: readonly ElementEingang[]): ElementOp[] {
  const { offen } = bezuege(elemente);
  if (offen.length === 0) return [];
  const jeGeschoss = new Map<string, Bezug[]>();
  for (const b of offen) {
    const l = jeGeschoss.get(b.geschossId);
    if (l) l.push(b);
    else jeGeschoss.set(b.geschossId, [b]);
  }
  const ops: ElementOp[] = [];
  for (const [g, liste] of [...jeGeschoss].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const skizze = fromElements(elemente as readonly SkizzenElement[], g);
    const zu = ordneRaeume(erkenneRaeume(skizze), [...skizze.raeume.values()], g);
    const vorhanden = [...skizze.raeume.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    const neu = new Map<string, RaumData>();
    const ziele = new Map<string, string | null>();

    const zielVon = (k: string, mitDaten: boolean): string | null => {
      const merk = `${mitDaten ? 1 : 0}|${k}`;
      // Was für die Daten des Raums schon entschieden ist, gilt auch für die Installation.
      const schon = ziele.get(merk) ?? ziele.get(`1|${k}`);
      if (schon !== undefined) return schon;
      let ziel: string | null = null;
      const anlegen = (id: string, data: RaumData): string => {
        if (!neu.has(id)) neu.set(id, data);
        return id;
      };
      const ausRaum = (z: RaumZuordnung["raeume"][number]): string =>
        z.element ? z.element.id : anlegen(z.raumId, { geschossId: g, name: "", wandIds: [...z.raum.wandIds], anker: ankerFuer(z.raum) });
      if (istAlterSchluessel(k)) {
        const z = zu.raeume.find((x) => x.raum.schluessel === k);
        const gleich = vorhanden.find((el) => Array.isArray(el.data.wandIds) && [...el.data.wandIds].sort().join("|") === k);
        if (z) ziel = ausRaum(z);
        else if (gleich) ziel = gleich.id;
        else if (mitDaten) ziel = anlegen(raumIdAusSchluessel(g, k), { geschossId: g, name: "", wandIds: k.split("|").filter((x) => x !== "") });
      } else if (mitDaten) {
        // Verweis auf ein Raum-Element, das es nicht (mehr) gibt.
        const z = zu.raeume.find((x) => !x.element && x.raumId === k);
        ziel = z ? ausRaum(z) : anlegen(k, { geschossId: g, name: "", wandIds: [] });
      }
      ziele.set(merk, ziel);
      return ziel;
    };

    const umgeschrieben: ElementOp[] = [];
    const rang = (b: Bezug): number => (DATEN_TYPEN.includes(b.el.type) ? 0 : 1);
    for (const b of [...liste].sort((x, y) => rang(x) - rang(y) || (x.el.id < y.el.id ? -1 : 1))) {
      const ziel = zielVon(b.raumKey, DATEN_TYPEN.includes(b.el.type));
      if (ziel == null || ziel === b.raumKey) continue;
      umgeschrieben.push({ op: "put", id: b.el.id, type: b.el.type, data: { ...(b.el.data as Record<string, unknown>), raumKey: ziel } });
    }
    for (const [id, data] of [...neu].sort((a, b) => (a[0] < b[0] ? -1 : 1))) ops.push({ op: "put", id, type: RAUM, data });
    ops.push(...umgeschrieben);
  }
  return ops;
}

/** Änderungen auf eine Elementliste anwenden (neue Liste; Reihenfolge bleibt, Neues kommt ans Ende). */
export function wendeOpsAn<T extends ElementEingang>(elemente: readonly T[], ops: readonly ElementOp[]): ElementEingang[] {
  if (ops.length === 0) return [...elemente];
  const map = new Map<string, ElementEingang>();
  for (const el of elemente) map.set(el.id, el);
  for (const op of ops) {
    if (op.op === "del") map.delete(op.id);
    else map.set(op.id, { id: op.id, type: op.type, data: op.data });
  }
  return [...map.values()];
}

/** Elemente mit überführten Raumbezügen (nur im Speicher; für Auswertungen eines alten Stands). */
export function mitRaumUebernahme<T extends ElementEingang>(elemente: readonly T[]): readonly ElementEingang[] {
  if (!brauchtRaumUebernahme(elemente)) return elemente;
  return wendeOpsAn(elemente, raumUebernahmeOps(elemente));
}

/** Änderungen, die Wände und Anker der zugeordneten Raum-Elemente nachführen. */
export function raumPflegeOps(elemente: readonly ElementEingang[]): ElementOp[] {
  const geschosse = new Set<string>();
  for (const el of elemente) {
    if (el.type === RAUM && istObjekt(el.data) && typeof el.data.geschossId === "string") geschosse.add(el.data.geschossId);
  }
  const ops: ElementOp[] = [];
  for (const g of [...geschosse].sort()) {
    const skizze = fromElements(elemente as readonly SkizzenElement[], g);
    const zu = ordneRaeume(erkenneRaeume(skizze), [...skizze.raeume.values()], g);
    for (const z of zu.raeume) {
      if (!z.element) continue;
      const data = pflegeRaumElement(z.element as RaumElement, z.raum);
      if (data) ops.push({ op: "put", id: z.element.id, type: RAUM, data });
    }
  }
  return ops;
}

/**
 * Übernahme und Nachführen in einem Schritt: alles, was ein Client nach dem Laden bzw. nach einer
 * Änderung am Grundriss speichern soll. Idempotent.
 */
export function raumIdentitaetOps(elemente: readonly ElementEingang[]): ElementOp[] {
  const uebernahme = raumUebernahmeOps(elemente);
  const pflege = raumPflegeOps(wendeOpsAn(elemente, uebernahme));
  // Je Element nur die letzte Änderung.
  const letzte = new Map<string, ElementOp>();
  for (const op of [...uebernahme, ...pflege]) {
    letzte.delete(op.id);
    letzte.set(op.id, op);
  }
  return [...letzte.values()];
}
