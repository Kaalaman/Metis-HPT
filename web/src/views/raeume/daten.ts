import { computed, effect, signal } from "@preact/signals";
import type { ElementOp } from "../../../../shared/element.ts";
import type { Aufbau, Material, Schicht } from "../../../../shared/library.ts";
import { FLAECHE, RAUM_DATEN, type AufmassData, type AussparungData, type Deckenprofil, type FlaecheData, type HilfslinieData } from "../../../../shared/raum/model.ts";
import { Verlauf, type Zustand } from "../../../../shared/sketch/history.ts";
import { RAUM, type RaumData } from "../../../../shared/sketch/model.ts";
import {
  alleRaeume,
  flaecheElementId,
  raumDatenElementId,
  raumElementOps,
  raumMitId,
  verwaisteRaeume,
  gespeicherteErsteReihe,
  leseVerlegeplan,
  planRegelId,
  rechneVerlegeplan,
  schichtArt,
  type FlaecheInfo,
  type RaumInfo,
  type VerwaisterRaum,
  type VerlegeRechnung,
  type VerlegeplanGespeichert,
} from "../../modell/raumdaten.ts";
import { verlegeregelFuer, verlegeregelnFuer } from "../../modell/verlegeregeln.ts";
import type { SystemParameter } from "../../../../shared/verlegeplan/system/parameter.ts";
import type { VerlegeregelRecord } from "../../../../shared/verlegeregeln.ts";
import { geschosse } from "../../geschosse.ts";
import { geschossId, route, routeVomBrowser, setzeGeschoss, setzeUnterpfad, type Route } from "../../state.ts";
import * as sync from "../../sync.ts";
import { aufbauVon, materialVon } from "../bibliothek/index.tsx";
import { toast } from "../../ui/index.ts";
import { alteAdresse, geschossAbgleich, KEIN_ORT, ortAusTeilen, ortImGeschoss, teileAusOrt, type RaumOrt } from "./pfad.ts";
import { flaecheDatenOhnePruefmarke, flaecheDatenMit, gebundeneLinien, neuerLattungPlan, neuerPlattenPlan, hilfslinienAus, normiereAufmass, rasterHinweise, raumDatenMit, systemDrehung, verlegeplaeneMit, verschobeneLinien, verschobenePlanStarts } from "./logik.ts";

/**
 * Zustand der Räume-Ansicht (Auswahl von Raum, Fläche und Schicht) und alles Speichern.
 * Gespeichert wird über `sync.send` als Elemente `raum` (Name, Wände, Anker), `raum_daten` (Höhe,
 * Deckenprofil) und `flaeche` (Aufbau, Aussparungen, Verlegepläne). Die Auswahl gilt nur auf diesem Gerät.
 *
 * Raum-Identität: `raumKey` ist überall die Raum-id (id des `raum`-Elements). Jede erste Festlegung
 * für einen Raum legt im selben Schritt sein Raum-Element an (`raumElementOps`), damit die Daten
 * beim Teilen oder Ergänzen von Wänden am Raum bleiben. Neue `raum_daten`- und `flaeche`-Elemente
 * bekommen feste ids (zwei Clients legen dasselbe Element an statt zweier).
 *
 * Die Auswahl steht in der Adresse (Unterpfad der Route, siehe pfad.ts): Jeder Abstieg ist ein
 * Eintrag im Verlauf des Browsers, Zurück führt eine Ebene zurück, Neuladen behält die Ebene.
 * Gibt es ein Ziel nicht (mehr), fällt die Ansicht von selbst auf die nächsthöhere Ebene.
 */

/** Der Ort aus der Adresse; gilt nur in der Räume-Ansicht und nur für das aktuelle Geschoss. */
const ort = computed<RaumOrt>(() => {
  const r = route.value;
  if (r.ansicht !== "raum" || !r.saveId) return KEIN_ORT;
  return ortImGeschoss(ortAusTeilen(r.unter), geschossId.value);
});
const raumWahl = computed<string | null>(() => ort.value.raumKey);
const flaecheWahl = computed<string | null>(() => ort.value.flaecheKey);
const schichtWahl = computed<number | null>(() => ort.value.schichtIndex);
/** true = ausdrücklich die Ebene des Geschosses gewählt (Raumliste), nicht nur "noch nichts gewählt". */
export const geschossEbene = computed<boolean>(() => ort.value.geschossId != null && ort.value.raumKey == null);
/** true = der nächste Klick in die Fläche setzt den Startpunkt des Verlegeplans. */
export const startpunktModus = signal(false);
/** true = der nächste Klick auf eine Linie (Umriss, Aussparung, Hilfslinie) legt die Verlegerichtung parallel dazu. */
export const richtungModus = signal(false);

/** Räume des aktuellen Geschosses. */
export const raeume = computed<RaumInfo[]>(() => alleRaeume().filter((r) => r.geschossId === geschossId.value));

/** Gespeicherte Räume des aktuellen Geschosses, die derzeit keinem erkannten Raum zugeordnet sind. */
export const verwaist = computed<VerwaisterRaum[]>(() => verwaisteRaeume().filter((v) => v.geschossId === geschossId.value));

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

// „Schmale Streifen vermeiden“ sucht die Breite der ersten Reihe über viele Probeläufe (in
// ungünstigen Flächen viele Sekunden). Die gefundene Breite wird mit ihrem Schlüssel im Plan
// gespeichert; beim nächsten Öffnen – auch in Mengen und Materialübersicht – entfällt die Suche.
effect(() => {
  const re = rechnung.value;
  if (re?.art !== "system") return;
  const e = re.verlegung.ergebnis;
  if (e?.autoErsteReihe_mm == null || !e.autoErsteReiheSchluessel) return;
  const f = flaeche.peek();
  const s = schicht.peek();
  if (!f || s?.plan?.art !== "platten") return;
  const alt = gespeicherteErsteReihe(s.plan);
  if (alt && alt.schluessel === e.autoErsteReiheSchluessel && alt.breite_mm === e.autoErsteReihe_mm) return;
  speicherePlan(f, s.index, { ...s.plan, ersteReihe_auto: { schluessel: e.autoErsteReiheSchluessel, breite_mm: e.autoErsteReihe_mm } });
});

// ---------- Auswahl ----------

/**
 * Zu einem Ort der Räume-Ansicht gehen (Pfadleiste, Listen, Klick in die Zeichnung). Schreibt die
 * Adresse; ohne `ersetzen` entsteht ein Eintrag im Verlauf (Zurück führt zur vorigen Stelle).
 */
export function geheZuOrt(o: RaumOrt, ersetzen = false): void {
  if (route.peek().ansicht !== "raum") return;
  startpunktModus.value = false;
  richtungModus.value = false;
  setzeUnterpfad(teileAusOrt(o), { ersetzen });
}

export function waehleRaum(key: string): void {
  geheZuOrt({ ...KEIN_ORT, geschossId: geschossId.peek(), raumKey: key });
}

/** Raumwahl aufheben: Ebene des Geschosses (3D: alle Räume als Körper, 2D: Raumliste). */
export function waehleKeinenRaum(): void {
  geheZuOrt({ ...KEIN_ORT, geschossId: geschossId.peek() });
}

export function waehleFlaeche(key: string | null): void {
  geheZuOrt({ ...KEIN_ORT, geschossId: geschossId.peek(), raumKey: raum.peek()?.raumKey ?? null, flaecheKey: key });
}

export function waehleSchicht(index: number | null): void {
  const f = flaeche.peek();
  if (!f) return;
  geheZuOrt({ geschossId: geschossId.peek(), raumKey: raum.peek()?.raumKey ?? null, flaecheKey: f.flaecheKey, schichtIndex: index });
}

// Zurück/Vor im Browser ändert den Ort ohne die Funktionen oben: Startpunkt-Modus auch dann beenden.
effect(() => {
  ort.value;
  startpunktModus.value = false;
  richtungModus.value = false;
});

// Geschoss in der Adresse und aktuelles Geschoss zusammenhalten (siehe `geschossAbgleich`).
let abgeglichen: Route | null = null;
effect(() => {
  const r = route.value;
  const g = geschossId.value;
  if (r.ansicht !== "raum" || !r.saveId || !sync.geladen.value || g == null) return;
  // Eine Adresse vom Browser bestimmt das Geschoss nur einmal; danach gilt wieder die Geschosswahl.
  const frisch = routeVomBrowser() && abgeglichen !== r;
  abgeglichen = r;
  const tat = geschossAbgleich(ortAusTeilen(r.unter).geschossId, g, geschosse.peek().map((x) => x.id), frisch);
  if (tat.art === "setze") setzeGeschoss(tat.id);
  else if (tat.art === "leeren") setzeUnterpfad([], { ersetzen: true });
});

// Alte Adresse mit Wandmengen-Schlüssel ("w1|w2|w3|w4"): auf die Raum-id umschreiben, wenn es den
// Raum mit genau diesen Wänden gibt; sonst auf die Raumliste des Geschosses (siehe `alteAdresse`).
effect(() => {
  const r = route.value;
  if (r.ansicht !== "raum" || !r.saveId || !sync.geladen.value) return;
  const o = ort.value;
  if (o.raumKey == null) return;
  const neu = alteAdresse(o, raeume.value);
  if (neu) setzeUnterpfad(teileAusOrt(neu), { ersetzen: true });
});

// ---------- Speichern ----------

/** Raum-Element anlegen, falls der Raum noch keines hat (gehört in denselben Schritt wie die Festlegung). */
function raumOps(geschoss: string, raumKey: string): ElementOp[] {
  const r = raumMitId(geschoss, raumKey);
  return r ? raumElementOps(r) : [];
}

function speichereFlaeche(f: FlaecheInfo, teil: Parameters<typeof flaecheDatenMit>[1]): void {
  sync.send([
    ...raumOps(f.geschossId, f.raumKey),
    { op: "put", id: f.element?.id ?? flaecheElementId(f.geschossId, f.raumKey, f.flaecheKey), type: FLAECHE, data: flaecheDatenMit(f, teil) },
  ]);
}

export function setzeRaumName(r: RaumInfo, name: string): void {
  const n = name.trim();
  if (!n) return;
  const alt = r.raumElementId ? sync.get<RaumData>(r.raumElementId)?.data : undefined;
  const data: RaumData = { ...alt, geschossId: r.geschossId, name: n, wandIds: [...r.wandIds].sort(), anker: alt?.anker ?? { ...r.anker } };
  sync.put(r.raumElementId ?? r.raumKey, RAUM, data);
}

function speichereRaumDaten(r: RaumInfo, teil: Parameters<typeof raumDatenMit>[1]): void {
  sync.send([...raumElementOps(r), { op: "put", id: r.daten?.id ?? raumDatenElementId(r.geschossId, r.raumKey), type: RAUM_DATEN, data: raumDatenMit(r, teil) }]);
}

export function setzeRaumHoehe(r: RaumInfo, hoehe_cm: number | null): void {
  speichereRaumDaten(r, { hoehe_cm });
}

export function setzeDeckenprofil(r: RaumInfo, deckenprofil: Deckenprofil | null): void {
  speichereRaumDaten(r, { deckenprofil });
}

/** Marke "neu, bitte prüfen" einer Fläche zurücknehmen (das Feld `neuPruefen` entfällt). */
export function setzeGeprueft(f: FlaecheInfo): void {
  if (!f.element || !f.neuPruefen) return;
  sync.put(f.element.id, FLAECHE, flaecheDatenOhnePruefmarke(f.element.data));
}

/** Alle Marken "neu, bitte prüfen" eines Raums zurücknehmen. */
export function setzeRaumGeprueft(r: RaumInfo): void {
  const ops: ElementOp[] = [];
  for (const f of r.flaechen) if (f.element && f.neuPruefen) ops.push({ op: "put", id: f.element.id, type: FLAECHE, data: flaecheDatenOhnePruefmarke(f.element.data) });
  if (ops.length > 0) sync.send(ops);
}

/** Gespeicherte Daten eines verwaisten Raums endgültig löschen (Raum-Element, Höhe/Profil, Flächen). */
export function verwerfeVerwaist(v: VerwaisterRaum): void {
  sync.del(...v.elementIds);
}

export function setzeAufbau(f: FlaecheInfo, aufbauId: string | null): void {
  speichereFlaeche(f, { aufbauId });
  // Der Schichtindex gehört zum alten Aufbau: zurück auf die Fläche, ohne neuen Eintrag im Verlauf.
  if (schichtWahl.peek() != null) geheZuOrt({ ...ort.peek(), schichtIndex: null }, true);
}

// Aussparungen: eigener Verlauf (Rückgängig/Wiederholen in der Flächenansicht), je Speicherstand.
// Derselbe Verlauf wie im Grundriss (shared/sketch/history.ts), hier nur für `flaeche`-Elemente.
const aussparungVerlaeufe = new Map<string, Verlauf>();
/** Zählt bei jeder Änderung am Verlauf hoch, damit die Knöpfe neu zeichnen. */
export const aussparungVerlaufStand = signal(0);

function aussparungVerlauf(): Verlauf | null {
  const save = sync.saveId.peek();
  if (!save) return null;
  let v = aussparungVerlaeufe.get(save);
  if (!v) aussparungVerlaeufe.set(save, (v = new Verlauf()));
  return v;
}

const elementStand: Zustand = (id) => {
  const el = sync.elements.peek().get(id);
  return el ? { type: el.type, data: el.data } : undefined;
};

/**
 * Umkehren betrifft NUR die Form der Fläche (Aussparungen und Aufmaß): Aufbau, Verlegepläne und Prüfmarke der Fläche bleiben,
 * wie sie jetzt sind (auch wenn sie nach dem Schritt geändert wurden). Ein dabei angelegtes
 * Raum-Element wird nie gelöscht oder überschrieben; eine Fläche wird nicht gelöscht, sondern
 * verliert nur ihre Aussparungen.
 */
function nurAussparungen(ops: readonly ElementOp[]): ElementOp[] {
  const aus: ElementOp[] = [];
  for (const op of ops) {
    const jetzt = sync.elements.peek().get(op.id);
    if (!jetzt) {
      if (op.op === "put") aus.push(op);
      continue;
    }
    if (jetzt.type !== FLAECHE) continue;
    const ziel = op.op === "put" ? (op.data as FlaecheData).aussparungen : [];
    const aufmass = op.op === "put" ? ((op.data as FlaecheData).aufmass ?? null) : null;
    const hilfslinien = op.op === "put" ? ((op.data as FlaecheData).hilfslinien ?? []) : [];
    aus.push({ op: "put", id: op.id, type: FLAECHE, data: { ...(jetzt.data as FlaecheData), aussparungen: Array.isArray(ziel) ? ziel : [], aufmass, hilfslinien } });
  }
  return aus;
}

/** Gespeicherte Aussparungen des Nutzers an einer Fläche (ohne Öffnungen und Inseln). */
export function nutzerAussparungen(f: FlaecheInfo): AussparungData[] {
  const liste = f.element?.data.aussparungen;
  return Array.isArray(liste) ? liste : [];
}

/** Alle Aussparungen einer Fläche neu setzen; ein Schritt im Verlauf der Aussparungen. */
export function setzeAussparungen(f: FlaecheInfo, aussparungen: AussparungData[], name: string): void {
  setzeFlaechenform(f, { aussparungen }, name);
}

/** Gespeichertes Aufmaß einer Fläche; null = keins. */
export function aufmassVon(f: FlaecheInfo): AufmassData | null {
  const a = f.element?.data.aufmass;
  return a && Array.isArray(a.punkte) ? a : null;
}

/**
 * Aufmaß setzen (null = verwerfen, wieder Umriss aus dem Grundriss). Rückt eine Ecke über den
 * linken oder oberen Rand, wird die Fläche verschoben (`normiereAufmass`); ein Schritt im Verlauf.
 */
export function setzeAufmass(
  f: FlaecheInfo,
  aufmass: AufmassData | null,
  name: string,
  weitere: readonly { f: FlaecheInfo; aufmass: AufmassData }[] = [],
  /** Hilfslinien dieser Fläche mit angepassten Bezügen (Ecke eingefügt/gelöscht); fehlt = unverändert. */
  linien?: HilfslinieData[],
): void {
  if (aufmass && weitere.length > 0) {
    // Mehrere Flächen (Mitziehen): ein Schritt im Verlauf.
    const ops: ElementOp[] = [...raumOps(f.geschossId, f.raumKey)];
    for (const x of [{ f, aufmass, linien }, ...weitere]) ops.push(flaecheOp(x.f, aufmassTeil(x.f, x.aufmass, "linien" in x ? x.linien : undefined)));
    aussparungVerlauf()?.ausfuehren(elementStand, ops, name);
    sync.send(ops);
    aussparungVerlaufStand.value++;
    return;
  }
  if (!aufmass) {
    // Verwerfen: Aussparungen gehen in die Koordinaten des abgeleiteten Umrisses zurück.
    const v = aufmassVon(f)?.versatz;
    const zurueck = v && (v.x !== 0 || v.y !== 0) ? nutzerAussparungen(f).map((a) => ({ ...a, punkte: a.punkte.map((p) => ({ x: p.x - v.x, y: p.y - v.y })) })) : undefined;
    setzeFlaechenform(
      f,
      zurueck && v
        ? { aufmass: null, aussparungen: zurueck, verlegeplaene: verschobenePlanStarts(f.element?.data.verlegeplaene, -v.x, -v.y), hilfslinien: verschobeneLinien(hilfslinienVon(f), -v.x, -v.y) }
        : { aufmass: null },
      name,
    );
    return;
  }
  setzeFlaechenform(f, aufmassTeil(f, aufmass, linien), name);
}

type FormTeil = { aussparungen?: AussparungData[]; aufmass?: AufmassData | null; verlegeplaene?: Record<string, unknown> | undefined; hilfslinien?: HilfslinieData[] };

/** Hilfslinien einer Fläche. */
export function hilfslinienVon(f: FlaecheInfo): HilfslinieData[] {
  // Gebundene Enden stehen auf der jetzigen Lage ihrer Ecke (Umriss, Aussparung, andere Hilfslinie).
  return gebundeneLinien(hilfslinienAus(f.element?.data), f.polygon, f.aussparungenInfo);
}

/** Alle Hilfslinien einer Fläche neu setzen; ein Schritt im Verlauf. */
export function setzeHilfslinien(f: FlaecheInfo, hilfslinien: HilfslinieData[], name: string): void {
  setzeFlaechenform(f, { hilfslinien }, name);
}

/** Aufmaß mit Normierung (`normiereAufmass`): Aussparungen und Planstarts rücken mit. */
function aufmassTeil(f: FlaecheInfo, aufmass: AufmassData, linien?: HilfslinieData[]): FormTeil {
  const n = normiereAufmass(aufmass, nutzerAussparungen(f));
  if (n.aufmass === aufmass) return linien ? { aufmass, hilfslinien: linien } : { aufmass };
  const alt = aufmass.versatz ?? { x: 0, y: 0 };
  const neu = n.aufmass.versatz ?? { x: 0, y: 0 };
  return {
    aufmass: n.aufmass,
    aussparungen: n.aussparungen,
    verlegeplaene: verschobenePlanStarts(f.element?.data.verlegeplaene, neu.x - alt.x, neu.y - alt.y),
    hilfslinien: verschobeneLinien(linien ?? hilfslinienVon(f), neu.x - alt.x, neu.y - alt.y),
  };
}

function flaecheOp(f: FlaecheInfo, teil: FormTeil): ElementOp {
  if ("verlegeplaene" in teil && teil.verlegeplaene === undefined) delete teil.verlegeplaene;
  return { op: "put", id: f.element?.id ?? flaecheElementId(f.geschossId, f.raumKey, f.flaecheKey), type: FLAECHE, data: flaecheDatenMit(f, teil) };
}

/** Aussparungen und/oder Aufmaß einer Fläche setzen; ein Schritt im Verlauf der Flächenform. */
export function setzeFlaechenform(f: FlaecheInfo, teil: FormTeil, name: string): void {
  const ops: ElementOp[] = [...raumOps(f.geschossId, f.raumKey), flaecheOp(f, teil)];
  aussparungVerlauf()?.ausfuehren(elementStand, ops, name);
  sync.send(ops);
  aussparungVerlaufStand.value++;
}

export function aussparungVerlaufInfo(): { undo: string | null; redo: string | null } {
  void aussparungVerlaufStand.value;
  const v = aussparungVerlauf();
  return { undo: v?.kannUndo ? (v.undoName ?? "") : null, redo: v?.kannRedo ? (v.redoName ?? "") : null };
}

/** Letzte eigene Änderung an Aussparungen umkehren. Liefert den Namen des Schritts oder null. */
export function aussparungRueckgaengig(): string | null {
  const v = aussparungVerlauf();
  if (!v?.kannUndo) return null;
  const name = v.undoName ?? "";
  const ops = nurAussparungen(v.undo(elementStand));
  if (ops.length > 0) sync.send(ops);
  aussparungVerlaufStand.value++;
  return name;
}

export function aussparungWiederholen(): string | null {
  const v = aussparungVerlauf();
  if (!v?.kannRedo) return null;
  const name = v.redoName ?? "";
  const ops = nurAussparungen(v.redo(elementStand));
  if (ops.length > 0) sync.send(ops);
  aussparungVerlaufStand.value++;
  return name;
}

export function aussparungAnlegen(f: FlaecheInfo, a: AussparungData): void {
  setzeAussparungen(f, [...nutzerAussparungen(f), a], "Aussparung anlegen");
}

export function aussparungLoeschen(f: FlaecheInfo, id: string): void {
  setzeAussparungen(f, nutzerAussparungen(f).filter((a) => a.id !== id), "Aussparung löschen");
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
  richtungModus.value = false;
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
  richtungModus.value = false;
}

/** Drehung der Reihen bei „Reihen mit Versatz“ setzen (Grad, zusätzlich zur Reihenrichtung; 0 = keine). */
export function setzeDrehung(grad: number): void {
  const f = flaeche.peek();
  const s = schicht.peek();
  if (!f || !s?.plan || s.plan.art !== "platten") return;
  const { drehung_grad: _alt, ...rest } = s.plan;
  const d = Math.round(grad * 100) / 100;
  speicherePlan(f, s.index, d === 0 ? rest : { ...rest, drehung_grad: d });
}

/**
 * Verlegerichtung parallel zu einer Linie mit der Richtung `winkel` (Grad, aus `kantenWinkel`):
 * Raster und Lattung bekommen den Winkel, „Reihen mit Versatz“ die passende Drehung zur Reihenrichtung.
 */
export function setzeRichtungAusLinie(winkel: number): void {
  const re = rechnung.peek();
  richtungModus.value = false;
  if (!re) return;
  if (re.art === "system") setzeDrehung(systemDrehung(winkel, re.vorgaben.parameter.reihenrichtung));
  else aendereEinstellungen({ winkel_grad: winkel });
}
