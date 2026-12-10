import { computed, effect, signal } from "@preact/signals";
import {
  AUSL_PROJEKT,
  AUSL_PROJEKT_ID,
  AUSL_RAUM,
  auslRaumId,
  heizkreiseRechnen,
  heizlastRaum,
  heizlastSumme,
  kanaeleRechnen,
  leerePvFlaeche,
  leseProjekt,
  leseRaum,
  luftmengen,
  pvFlaeche,
  pvSumme,
  raumDeckung,
  verteilerSummen,
  type AuslProjektData,
  type AuslPvFlaeche,
  type AuslRaumData,
  type HeizlastRaumErgebnis,
} from "../../../../shared/auslegung/index.ts";
import { berechneBauteil } from "../../../../shared/bauphysik/index.ts";
import type { ElementOp } from "../../../../shared/element.ts";
import { newId } from "../../../../shared/id.ts";
import { instElemente, type Gewerk, type RaumFlaeche } from "../../../../shared/installation/model.ts";
import { alleRaeume, raumElementOps, type RaumInfo } from "../../modell/raumdaten.ts";
import { route, saveId, setzeUnterpfad } from "../../state.ts";
import * as sync from "../../sync.ts";
import { aufbauVon, materialVon } from "../bibliothek/index.tsx";
import { heizkreisEingaenge, heizlastEingang, leseBereich, lueftungEingaenge, type Bereich, type TechnikRaum, type UVonAufbau } from "./logik.ts";

/**
 * Zustand des Reiters „Technik“: gewählter Teilbereich (aus der Adresse), Auswahl und die
 * Ergebnisse der Rechenkerne. Eingaben liegen als Elemente im Speicherstand (`ausl_projekt`,
 * `ausl_raum`); Leitungen, Heizkreise, Ventile und Kanäle kommen aus der Installation.
 */

export const bereich = computed<Bereich>(() => leseBereich(route.value.unter));

export function setzeBereich(b: Bereich): void {
  setzeUnterpfad([b]);
}

/** Gewählter Raum (`geschossId|raumKey`), Heizkreis, PV-Fläche. */
export const gewaehlterRaum = signal<string | null>(null);
export const gewaehlterKreis = signal<string | null>(null);
export const gewaehltePv = signal<string | null>(null);

let auswahlFuer: string | null = null;
effect(() => {
  const s = saveId.value;
  if (s === auswahlFuer) return;
  auswahlFuer = s;
  gewaehlterRaum.value = null;
  gewaehlterKreis.value = null;
  gewaehltePv.value = null;
});

// ---------------------------------------------------------------- Räume

const rohRaeume = computed<RaumInfo[]>(() => alleRaeume());

export const raeume = computed<TechnikRaum[]>(() =>
  rohRaeume.value.map((r) => ({
    id: `${r.geschossId}|${r.raumKey}`,
    geschossId: r.geschossId,
    geschossName: r.geschossName,
    raumKey: r.raumKey,
    name: r.name,
    flaeche_m2: r.flaeche_m2,
    volumen_m3: r.volumen_m3,
    flaechen: r.flaechen.map((f) => ({
      key: f.flaecheKey,
      name: f.name,
      art: f.art,
      brutto_m2: f.brutto_m2,
      aufbauId: f.aufbauId,
      oeffnungen: f.detail.aussparungen
        .filter((a) => a.quelle === "oeffnung")
        .map((a) => ({ id: a.id, name: a.name || (a.oeffnungArt === "fenster" ? "Fenster" : "Tür"), art: a.oeffnungArt === "fenster" ? ("fenster" as const) : ("tuer" as const), flaeche_m2: a.flaeche_m2 })),
    })),
  })),
);

export function raumVon(id: string | null): TechnikRaum | null {
  return id ? (raeume.value.find((r) => r.id === id) ?? null) : null;
}

/** Name eines Raums zur Anzeige. */
export function raumName(id: string | null): string {
  const r = raumVon(id);
  return r ? r.name || "Raum ohne Namen" : "kein Raum";
}

// ---------------------------------------------------------------- Eingaben

export const projekt = computed<AuslProjektData>(() => leseProjekt(sync.get(AUSL_PROJEKT_ID)?.data));

export function aendereProjekt(f: (p: AuslProjektData) => AuslProjektData): void {
  sync.put(AUSL_PROJEKT_ID, AUSL_PROJEKT, f(projekt.peek()));
}

export function raumEingabe(r: Pick<TechnikRaum, "geschossId" | "raumKey">): AuslRaumData {
  return leseRaum(sync.get(auslRaumId(r.geschossId, r.raumKey))?.data, r.geschossId, r.raumKey);
}

function raumOps(r: Pick<TechnikRaum, "geschossId" | "raumKey">, daten: AuslRaumData): ElementOp[] {
  const roh = rohRaeume.peek().find((x) => x.geschossId === r.geschossId && x.raumKey === r.raumKey);
  // Das Raum-Element gehört in dieselbe Nachricht, damit nie Daten an einer Raum-id ohne Raum hängen.
  return [...(roh ? raumElementOps(roh) : []), { op: "put", id: auslRaumId(r.geschossId, r.raumKey), type: AUSL_RAUM, data: daten }];
}

export function aendereRaum(r: Pick<TechnikRaum, "geschossId" | "raumKey">, f: (d: AuslRaumData) => AuslRaumData): void {
  sync.send(raumOps(r, f(raumEingabe(r))));
}

/** Innentemperatur und Luftwechsel eines Raums in alle Räume schreiben, in denen der Wert noch fehlt. */
export function uebertrageAufLeere(von: Pick<AuslRaumData, "innen_c" | "luftwechsel_1h">): number {
  const ops: ElementOp[] = [];
  let n = 0;
  for (const r of raeume.peek()) {
    const d = raumEingabe(r);
    const neu = { ...d, innen_c: d.innen_c ?? von.innen_c, luftwechsel_1h: d.luftwechsel_1h ?? von.luftwechsel_1h };
    if (neu.innen_c === d.innen_c && neu.luftwechsel_1h === d.luftwechsel_1h) continue;
    ops.push(...raumOps(r, neu));
    n++;
  }
  if (ops.length) sync.send(ops);
  return n;
}

// ---------------------------------------------------------------- Heizlast

const uVonAufbau: UVonAufbau = (id) => {
  const aufbau = aufbauVon(id);
  if (!aufbau) return { u: null, grund: "Aufbau fehlt in der Bibliothek" };
  const e = berechneBauteil(aufbau, materialVon);
  return e.u != null ? { u: e.u } : { u: null, grund: "Aufbau ohne U-Wert – Wärmewerte der Schichten fehlen" };
};

/** Heizlast je Raum, Schlüssel `geschossId|raumKey`. */
export const heizlast = computed<Map<string, HeizlastRaumErgebnis>>(() => {
  const p = projekt.value;
  const aus = new Map<string, HeizlastRaumErgebnis>();
  for (const r of raeume.value) aus.set(r.id, heizlastRaum(heizlastEingang(r, raumEingabe(r), p, uVonAufbau), p));
  return aus;
});

export const heizlastGesamt = computed(() => heizlastSumme([...heizlast.value.values()]));

// ---------------------------------------------------------------- Installation

const installation = computed(() => instElemente([...sync.elements.value.values()]));

/** Geschoss und Ebene eines Elements der Installation (z. B. eines Heizkreises); null, wenn es fehlt. */
export function ortVonElement(id: string): { geschossId: string; gewerk: Gewerk } | null {
  const e = installation.peek().find((x) => x.id === id);
  return e ? { geschossId: e.data.geschossId, gewerk: e.data.gewerk } : null;
}
const vielecke = computed<RaumFlaeche[]>(() => rohRaeume.value.map((r) => ({ key: r.raumKey, name: r.name, punkte: r.polygon, geschossId: r.geschossId })));

/** Name eines Symbols der Installation (z. B. des Verteilers). */
export function symbolName(id: string | null): string | null {
  if (!id) return null;
  const e = installation.value.find((x) => x.id === id);
  return e ? e.data.name || "Heizkreisverteiler" : null;
}

// ---------------------------------------------------------------- Heizung

export const heizkreise = computed(() => {
  const p = projekt.value;
  const innen = new Map(raeume.value.map((r) => [r.id, raumEingabe(r).innen_c]));
  return heizkreiseRechnen(
    heizkreisEingaenge(installation.value, vielecke.value, p, (id) => innen.get(id) ?? null),
    p,
  );
});

export const verteiler = computed(() => verteilerSummen(heizkreise.value));

/** Je beheiztem Raum: Leistung der Heizkreise gegen die Heizlast. */
export const deckung = computed(() =>
  raeume.value
    .filter((r) => heizlast.value.get(r.id)?.beheizt)
    .map((r) => ({ raum: r, ...raumDeckung(r.id, heizlast.value.get(r.id)?.heizlast_w ?? null, heizkreise.value) })),
);

// ---------------------------------------------------------------- Lüftung

const lueftungRoh = computed(() => lueftungEingaenge(installation.value, vielecke.value));

export const ventile = computed(() => lueftungRoh.value.ventile);

export const luft = computed(() => luftmengen(lueftungRoh.value.ventile, (id) => raumVon(id)?.volumen_m3 ?? null));

export const kanaele = computed(() => {
  const p = projekt.value;
  return kanaeleRechnen(
    lueftungRoh.value.kanaele,
    lueftungRoh.value.ventile,
    { rund_mm: p.kanal_rund_mm, flach_b_mm: p.kanal_flach_b_mm, flach_h_mm: p.kanal_flach_h_mm, grenze_ms: p.kanal_grenze_ms },
    luft.value.bilanz,
  );
});

// ---------------------------------------------------------------- PV

export const pv = computed(() => projekt.value.pv.map((f) => ({ flaeche: f, ergebnis: pvFlaeche(f) })));
export const pvGesamt = computed(() => pvSumme(pv.value.map((x) => x.ergebnis)));

export function pvNeu(): void {
  const id = newId();
  aendereProjekt((p) => ({ ...p, pv: [...p.pv, leerePvFlaeche(id, `Dachfläche ${p.pv.length + 1}`)] }));
  gewaehltePv.value = id;
}

export function pvAendern(id: string, aenderung: Partial<AuslPvFlaeche>): void {
  aendereProjekt((p) => ({ ...p, pv: p.pv.map((f) => (f.id === id ? { ...f, ...aenderung } : f)) }));
}

export function pvLoeschen(id: string): void {
  aendereProjekt((p) => ({ ...p, pv: p.pv.filter((f) => f.id !== id) }));
  if (gewaehltePv.peek() === id) gewaehltePv.value = null;
}
