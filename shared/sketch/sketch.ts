/**
 * Skizzen-Dokument eines Geschosses: unveränderlich behandelt.
 *
 * - `fromElements()` baut die Skizze aus der Elementliste des Speicherstands.
 * - Abfragen lesen nur.
 * - Änderungen sind reine Funktionen: Sie verändern die Skizze NICHT, sondern
 *   liefern eine Liste von `ElementOp` (put/del). Die Oberfläche schickt sie
 *   über den Live-Abgleich, legt sie in den Verlauf (history.ts) und bekommt
 *   den neuen Stand entweder vom Server oder sofort lokal über `applyOps()`.
 *
 * Neue ids kommen aus `newId()`; in Tests lässt sich über `opt.neueId` ein
 * eigener Zähler einsetzen.
 */
import type { ElementOp } from "../element.ts";
import { newId } from "../id.ts";
import {
  BEDINGUNG,
  LINIE,
  MASS,
  OBJEKT,
  OEFFNUNG,
  PUNKT,
  RAUM,
  referenzenVon,
  STANDARD_WAND,
} from "./model.ts";
import type {
  BedingungData,
  BedingungElement,
  LinieData,
  LinieElement,
  LinienArt,
  MassData,
  MassElement,
  ObjektData,
  ObjektElement,
  OeffnungData,
  OeffnungElement,
  PunktData,
  PunktElement,
  RaumData,
  RaumElement,
  SkizzenElement,
  WandData,
} from "./model.ts";
import {
  abstand,
  normWinkel,
  projektionAufGerade,
  rechteckPolygon,
  richtungGrad,
  sub,
} from "./geometry.ts";
import type { Polygon, Vec } from "./geometry.ts";

export interface Sketch {
  readonly geschossId: string;
  readonly punkte: ReadonlyMap<string, PunktElement>;
  readonly linien: ReadonlyMap<string, LinieElement>;
  readonly bedingungen: ReadonlyMap<string, BedingungElement>;
  readonly masse: ReadonlyMap<string, MassElement>;
  readonly oeffnungen: ReadonlyMap<string, OeffnungElement>;
  readonly objekte: ReadonlyMap<string, ObjektElement>;
  readonly raeume: ReadonlyMap<string, RaumElement>;
}

export interface OpOptionen {
  /** Erzeuger für neue ids (Standard: newId). */
  neueId?: () => string;
}

/** Punkt als vorhandene id oder als neue Koordinate. */
export type PunktRef = { id: string } | Vec;

const istObjekt = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Skizze eines Geschosses aus einer Elementliste aufbauen. Fremde Typen und andere Geschosse werden übergangen. */
export function fromElements(elements: Iterable<SkizzenElement>, geschossId: string): Sketch {
  const s = {
    geschossId,
    punkte: new Map<string, PunktElement>(),
    linien: new Map<string, LinieElement>(),
    bedingungen: new Map<string, BedingungElement>(),
    masse: new Map<string, MassElement>(),
    oeffnungen: new Map<string, OeffnungElement>(),
    objekte: new Map<string, ObjektElement>(),
    raeume: new Map<string, RaumElement>(),
  };
  for (const el of elements) {
    if (!istObjekt(el.data) || el.data.geschossId !== geschossId) continue;
    const e = { id: el.id, type: el.type, data: el.data };
    switch (el.type) {
      case PUNKT:
        s.punkte.set(el.id, e as unknown as PunktElement);
        break;
      case LINIE:
        s.linien.set(el.id, e as unknown as LinieElement);
        break;
      case BEDINGUNG:
        s.bedingungen.set(el.id, e as unknown as BedingungElement);
        break;
      case MASS:
        s.masse.set(el.id, e as unknown as MassElement);
        break;
      case OEFFNUNG:
        s.oeffnungen.set(el.id, e as unknown as OeffnungElement);
        break;
      case OBJEKT:
        s.objekte.set(el.id, e as unknown as ObjektElement);
        break;
      case RAUM:
        s.raeume.set(el.id, e as unknown as RaumElement);
        break;
      default:
        break;
    }
  }
  return s;
}

/** Alle Elemente der Skizze als flache Liste. */
export function toElements(s: Sketch): SkizzenElement[] {
  return [
    ...s.punkte.values(),
    ...s.linien.values(),
    ...s.bedingungen.values(),
    ...s.masse.values(),
    ...s.oeffnungen.values(),
    ...s.objekte.values(),
    ...s.raeume.values(),
  ];
}

/** Element beliebigen Typs nachschlagen. */
export function elementVon(s: Sketch, id: string): SkizzenElement | undefined {
  return (
    s.punkte.get(id) ??
    s.linien.get(id) ??
    s.bedingungen.get(id) ??
    s.masse.get(id) ??
    s.oeffnungen.get(id) ??
    s.objekte.get(id) ??
    s.raeume.get(id)
  );
}

/** Ops anwenden und eine NEUE Skizze liefern (die alte bleibt unverändert). */
export function applyOps(s: Sketch, ops: readonly ElementOp[]): Sketch {
  const alle = new Map<string, SkizzenElement>();
  for (const el of toElements(s)) alle.set(el.id, el);
  for (const op of ops) {
    if (op.op === "del") alle.delete(op.id);
    else alle.set(op.id, { id: op.id, type: op.type, data: op.data });
  }
  return fromElements(alle.values(), s.geschossId);
}

// ---------------------------------------------------------------- Abfragen

export function punktLage(s: Sketch, punktId: string): Vec | undefined {
  const p = s.punkte.get(punktId);
  return p ? { x: p.data.x, y: p.data.y } : undefined;
}

/** Anfangs- und Endpunkt einer Linie als Koordinaten. */
export function linieEnden(s: Sketch, linieId: string): { a: Vec; b: Vec } | undefined {
  const l = s.linien.get(linieId);
  if (!l) return undefined;
  const a = punktLage(s, l.data.a);
  const b = punktLage(s, l.data.b);
  return a && b ? { a, b } : undefined;
}

export function linieLaenge(s: Sketch, linieId: string): number | undefined {
  const e = linieEnden(s, linieId);
  return e ? abstand(e.a, e.b) : undefined;
}

/** Richtungswinkel a→b der Linie in Grad (0 = rechts, +90 = unten). */
export function linieWinkel(s: Sketch, linieId: string): number | undefined {
  const e = linieEnden(s, linieId);
  return e ? richtungGrad(sub(e.b, e.a)) : undefined;
}

/** Alle Linien, die an einem Punkt beginnen oder enden. */
export function linienAnPunkt(s: Sketch, punktId: string): LinieElement[] {
  const aus: LinieElement[] = [];
  for (const l of s.linien.values()) if (l.data.a === punktId || l.data.b === punktId) aus.push(l);
  return aus;
}

/** Nur die Wände an einem Punkt. */
export function waendeAnPunkt(s: Sketch, punktId: string): LinieElement[] {
  return linienAnPunkt(s, punktId).filter((l) => l.data.art === "wand");
}

export function waende(s: Sketch): LinieElement[] {
  return [...s.linien.values()].filter((l) => l.data.art === "wand");
}

export function hilfslinien(s: Sketch): LinieElement[] {
  return [...s.linien.values()].filter((l) => l.data.art === "hilfslinie");
}

export function oeffnungenVonWand(s: Sketch, wandId: string): OeffnungElement[] {
  return [...s.oeffnungen.values()].filter((o) => o.data.wandId === wandId);
}

/** Bedingungen und Maße, die auf eine der ids verweisen. */
export function bedingungenUndMasseZu(s: Sketch, ids: ReadonlySet<string>): (BedingungElement | MassElement)[] {
  const aus: (BedingungElement | MassElement)[] = [];
  for (const b of s.bedingungen.values()) if (b.data.refs.some((r) => ids.has(r))) aus.push(b);
  for (const m of s.masse.values()) if (m.data.refs.some((r) => ids.has(r))) aus.push(m);
  return aus;
}

/** Absoluter Drehwinkel eines Objekts in Grad (löst den Bezug auf eine Wand auf). */
export function objektWinkelAbsolut(s: Sketch, objekt: ObjektData): number {
  const basis = objekt.bezugWandId ? (linieWinkel(s, objekt.bezugWandId) ?? 0) : 0;
  return normWinkel(basis + objekt.winkel_grad);
}

/** Umriss eines Objekts als gedrehtes Rechteck. */
export function objektPolygon(s: Sketch, objekt: ObjektData): Polygon {
  return rechteckPolygon({ x: objekt.x, y: objekt.y }, objekt.breite_cm, objekt.tiefe_cm, objektWinkelAbsolut(s, objekt));
}

// ---------------------------------------------------------------- Änderungen

const put = (id: string, type: string, data: unknown): ElementOp => ({ op: "put", id, type, data });
const del = (id: string): ElementOp => ({ op: "del", id });
const idGen = (opt?: OpOptionen): (() => string) => opt?.neueId ?? newId;

export function punktAnlegen(s: Sketch, x: number, y: number, opt?: OpOptionen): { punktId: string; ops: ElementOp[] } {
  const punktId = idGen(opt)();
  const data: PunktData = { geschossId: s.geschossId, x, y };
  return { punktId, ops: [put(punktId, PUNKT, data)] };
}

function punktAufloesen(s: Sketch, ref: PunktRef, gen: () => string, ops: ElementOp[]): string {
  if ("id" in ref) return ref.id;
  const id = gen();
  const data: PunktData = { geschossId: s.geschossId, x: ref.x, y: ref.y };
  ops.push(put(id, PUNKT, data));
  return id;
}

export interface LinieEingabe {
  a: PunktRef;
  b: PunktRef;
  art: LinienArt;
  /** Bei art "wand"; fehlende Angaben kommen aus STANDARD_WAND. */
  wand?: Partial<WandData>;
}

/** Linie (Wand oder Hilfslinie) anlegen; Punkte werden bei Bedarf mit angelegt. */
export function linieAnlegen(
  s: Sketch,
  eingabe: LinieEingabe,
  opt?: OpOptionen,
): { linieId: string; aId: string; bId: string; ops: ElementOp[] } {
  const gen = idGen(opt);
  const ops: ElementOp[] = [];
  const aId = punktAufloesen(s, eingabe.a, gen, ops);
  const bId = punktAufloesen(s, eingabe.b, gen, ops);
  const linieId = gen();
  const data: LinieData = { geschossId: s.geschossId, a: aId, b: bId, art: eingabe.art };
  if (eingabe.art === "wand") data.wand = { ...STANDARD_WAND, ...eingabe.wand };
  ops.push(put(linieId, LINIE, data));
  return { linieId, aId, bId, ops };
}

/**
 * Wandkette: aufeinanderfolgende Wände teilen sich ihre Punkte.
 * `schliessen: true` verbindet den letzten Punkt wieder mit dem ersten.
 */
export function wandKetteAnlegen(
  s: Sketch,
  punkte: readonly PunktRef[],
  wand?: Partial<WandData>,
  opt?: OpOptionen & { schliessen?: boolean; art?: LinienArt },
): { linieIds: string[]; punktIds: string[]; ops: ElementOp[] } {
  const gen = idGen(opt);
  const ops: ElementOp[] = [];
  const punktIds = punkte.map((p) => punktAufloesen(s, p, gen, ops));
  const linieIds: string[] = [];
  const art = opt?.art ?? "wand";
  const n = punktIds.length;
  const anzahl = opt?.schliessen && n > 2 ? n : n - 1;
  for (let i = 0; i < anzahl; i++) {
    const id = gen();
    const data: LinieData = { geschossId: s.geschossId, a: punktIds[i]!, b: punktIds[(i + 1) % n]!, art };
    if (art === "wand") data.wand = { ...STANDARD_WAND, ...wand };
    ops.push(put(id, LINIE, data));
    linieIds.push(id);
  }
  return { linieIds, punktIds, ops };
}

/** Punkt verschieben (ohne Löser; angeschlossene Linien gehen mit, weil sie nur auf den Punkt verweisen). */
export function punktVerschieben(s: Sketch, punktId: string, x: number, y: number): ElementOp[] {
  const p = s.punkte.get(punktId);
  if (!p) return [];
  return [put(punktId, PUNKT, { ...p.data, x, y })];
}

/** Eigenschaften einer Linie ändern (z. B. Wanddicke, Bezug, Art). */
export function linieAendern(s: Sketch, linieId: string, aenderung: { art?: LinienArt; wand?: Partial<WandData> }): ElementOp[] {
  const l = s.linien.get(linieId);
  if (!l) return [];
  const art = aenderung.art ?? l.data.art;
  const data: LinieData = { geschossId: l.data.geschossId, a: l.data.a, b: l.data.b, art };
  if (art === "wand") data.wand = { ...STANDARD_WAND, ...l.data.wand, ...aenderung.wand };
  return [put(linieId, LINIE, data)];
}

/** Seite des Wandkörpers umkehren (Leertaste). */
export function wandSeiteUmkehren(s: Sketch, linieId: string): ElementOp[] {
  const l = s.linien.get(linieId);
  if (!l?.data.wand) return [];
  return linieAendern(s, linieId, { wand: { seite: l.data.wand.seite === 1 ? -1 : 1 } });
}

/**
 * Linie an der Stelle `t` (0…1 entlang a→b) oder am Fußpunkt von `bei` teilen.
 * Die vorhandene Linie behält ihre id und reicht danach von a bis zum neuen
 * Punkt; eine neue Linie reicht vom neuen Punkt bis b. So bleiben Verweise
 * (Raumschlüssel, Öffnungen am Anfang) möglichst erhalten.
 * - Öffnungen hinter der Teilung wandern mit angepasstem Abstand auf die neue Linie.
 * - waagrecht/senkrecht/parallel/rechtwinklig werden für die neue Linie kopiert
 *   (parallel zur alten Hälfte kommt dazu, damit die Wand gerade bleibt).
 * - Ein Längenmaß der alten Linie wird zum Abstandsmaß zwischen den alten Endpunkten.
 */
export function linieTeilen(
  s: Sketch,
  linieId: string,
  bei: number | Vec,
  opt?: OpOptionen,
): { punktId: string; neueLinieId: string; ops: ElementOp[] } | undefined {
  const l = s.linien.get(linieId);
  const enden = linieEnden(s, linieId);
  if (!l || !enden) return undefined;
  const t = typeof bei === "number" ? bei : projektionAufGerade(bei, enden.a, enden.b).t;
  if (!(t > 1e-6 && t < 1 - 1e-6)) return undefined;
  const gen = idGen(opt);
  const lang = abstand(enden.a, enden.b);
  const schnitt = lang * t;
  const punktId = gen();
  const neueLinieId = gen();
  const ops: ElementOp[] = [];
  const pd: PunktData = {
    geschossId: s.geschossId,
    x: enden.a.x + (enden.b.x - enden.a.x) * t,
    y: enden.a.y + (enden.b.y - enden.a.y) * t,
  };
  ops.push(put(punktId, PUNKT, pd));
  ops.push(put(linieId, LINIE, { ...l.data, b: punktId }));
  const neu: LinieData = { ...l.data, a: punktId, b: l.data.b };
  if (l.data.wand) neu.wand = { ...l.data.wand };
  ops.push(put(neueLinieId, LINIE, neu));

  for (const o of oeffnungenVonWand(s, linieId)) {
    const mitteO = o.data.abstand_cm + o.data.breite_cm / 2;
    if (mitteO > schnitt) {
      const rest = lang - schnitt;
      const ab = Math.min(Math.max(0, o.data.abstand_cm - schnitt), Math.max(0, rest - o.data.breite_cm));
      ops.push(put(o.id, OEFFNUNG, { ...o.data, wandId: neueLinieId, abstand_cm: ab }));
    } else if (o.data.abstand_cm + o.data.breite_cm > schnitt) {
      ops.push(put(o.id, OEFFNUNG, { ...o.data, abstand_cm: Math.max(0, schnitt - o.data.breite_cm) }));
    }
  }
  let richtungFest = false;
  for (const b of s.bedingungen.values()) {
    if (!b.data.refs.includes(linieId)) continue;
    if (b.data.art === "waagrecht" || b.data.art === "senkrecht" || b.data.art === "parallel" || b.data.art === "rechtwinklig") {
      if (b.data.art === "waagrecht" || b.data.art === "senkrecht") richtungFest = true;
      const kopie: BedingungData = { ...b.data, refs: b.data.refs.map((r) => (r === linieId ? neueLinieId : r)), auto: true };
      ops.push(put(gen(), BEDINGUNG, kopie));
    }
  }
  if (!richtungFest) {
    const gerade: BedingungData = { geschossId: s.geschossId, art: "parallel", refs: [linieId, neueLinieId], auto: true };
    ops.push(put(gen(), BEDINGUNG, gerade));
  }
  for (const m of s.masse.values()) {
    if (m.data.art === "laenge" && m.data.refs[0] === linieId) {
      ops.push(put(m.id, MASS, { ...m.data, art: "abstand", refs: [l.data.a, l.data.b] }));
    }
  }
  return { punktId, neueLinieId, ops };
}

/**
 * Elemente samt Abhängigen löschen.
 * - Linie: ihre Bedingungen, Maße und Öffnungen; Punkte, die danach an keiner
 *   Linie mehr hängen (verwaist), samt deren Bedingungen und Maßen.
 * - Punkt: alle Linien an diesem Punkt (mit deren Abhängigen).
 * - Objekte mit Bezug auf eine gelöschte Wand bleiben stehen: Ihr Winkel wird
 *   auf den absoluten Wert umgerechnet und der Bezug entfernt.
 * - Gespeicherte Räume bleiben; ihre Zuordnung regelt rooms.ts.
 */
export function loeschen(s: Sketch, ids: readonly string[]): ElementOp[] {
  const weg = new Set<string>();
  const linienWeg = new Set<string>();
  const punkteWeg = new Set<string>();
  for (const id of ids) {
    if (s.punkte.has(id)) punkteWeg.add(id);
    else if (s.linien.has(id)) linienWeg.add(id);
    else if (elementVon(s, id)) weg.add(id);
  }
  for (const l of s.linien.values()) if (punkteWeg.has(l.data.a) || punkteWeg.has(l.data.b)) linienWeg.add(l.id);
  // Verwaiste Punkte: gehörten zu einer gelöschten Linie und hängen an keiner verbleibenden.
  const kandidaten = new Set<string>();
  for (const id of linienWeg) {
    const l = s.linien.get(id)!;
    kandidaten.add(l.data.a);
    kandidaten.add(l.data.b);
  }
  for (const l of s.linien.values()) {
    if (linienWeg.has(l.id)) continue;
    kandidaten.delete(l.data.a);
    kandidaten.delete(l.data.b);
  }
  for (const p of kandidaten) punkteWeg.add(p);
  const geometrieWeg = new Set<string>([...linienWeg, ...punkteWeg]);
  for (const el of bedingungenUndMasseZu(s, geometrieWeg)) weg.add(el.id);
  for (const o of s.oeffnungen.values()) if (linienWeg.has(o.data.wandId)) weg.add(o.id);
  for (const id of geometrieWeg) weg.add(id);

  const ops: ElementOp[] = [];
  for (const o of s.objekte.values()) {
    if (weg.has(o.id) || !o.data.bezugWandId || !linienWeg.has(o.data.bezugWandId)) continue;
    const { bezugWandId: _entfaellt, ...rest } = o.data;
    ops.push(put(o.id, OBJEKT, { ...rest, winkel_grad: objektWinkelAbsolut(s, o.data) }));
  }
  for (const id of weg) ops.push(del(id));
  return ops;
}

export function bedingungAnlegen(s: Sketch, data: Omit<BedingungData, "geschossId">, opt?: OpOptionen): { id: string; ops: ElementOp[] } {
  const id = idGen(opt)();
  const d: BedingungData = { ...data, geschossId: s.geschossId };
  return { id, ops: [put(id, BEDINGUNG, d)] };
}

export function massAnlegen(s: Sketch, data: Omit<MassData, "geschossId">, opt?: OpOptionen): { id: string; ops: ElementOp[] } {
  const id = idGen(opt)();
  const d: MassData = { ...data, geschossId: s.geschossId };
  return { id, ops: [put(id, MASS, d)] };
}

/** Wert und/oder Art (treibend/Anzeige) eines Maßes ändern. Danach den Löser laufen lassen. */
export function massAendern(s: Sketch, massId: string, aenderung: { wert?: number; treibend?: boolean; versatz?: number }): ElementOp[] {
  const m = s.masse.get(massId);
  if (!m) return [];
  return [put(massId, MASS, { ...m.data, ...aenderung })];
}

/**
 * Abstand so begrenzen, dass die Öffnung ganz auf der Wand liegt.
 * Ist die Öffnung breiter als die Wand, beginnt sie am Wandanfang.
 */
export function oeffnungEinpassen(abstandCm: number, breiteCm: number, wandLaengeCm: number): number {
  return Math.max(0, Math.min(abstandCm, wandLaengeCm - breiteCm));
}

export interface OeffnungEingabe {
  wandId: string;
  art: OeffnungData["art"];
  /** Entweder der Abstand vom Wandanfang zur Öffnungskante … */
  abstand_cm?: number;
  /** … oder eine Stelle (Cursor); die Öffnung wird dort mittig gesetzt. */
  bei?: Vec;
  breite_cm: number;
  hoehe_cm?: number | null;
  bruestung_cm?: number | null;
  aufschlag?: -1 | 0 | 1;
  name?: string;
}

/** Tür oder Fenster auf eine Wand setzen. Liefert undefined, wenn die Wand fehlt oder keine Wand ist. */
export function oeffnungSetzen(s: Sketch, e: OeffnungEingabe, opt?: OpOptionen): { id: string; ops: ElementOp[] } | undefined {
  const l = s.linien.get(e.wandId);
  const enden = linieEnden(s, e.wandId);
  if (!l || l.data.art !== "wand" || !enden) return undefined;
  const lang = abstand(enden.a, enden.b);
  const roh = e.bei ? projektionAufGerade(e.bei, enden.a, enden.b).t * lang - e.breite_cm / 2 : (e.abstand_cm ?? 0);
  const id = idGen(opt)();
  const data: OeffnungData = {
    geschossId: s.geschossId,
    wandId: e.wandId,
    art: e.art,
    abstand_cm: oeffnungEinpassen(roh, e.breite_cm, lang),
    breite_cm: e.breite_cm,
    hoehe_cm: e.hoehe_cm ?? null,
    bruestung_cm: e.bruestung_cm ?? null,
    aufschlag: e.aufschlag ?? (e.art === "tuer" ? 1 : 0),
  };
  if (e.name !== undefined) data.name = e.name;
  return { id, ops: [put(id, OEFFNUNG, data)] };
}

/**
 * Öffnung entlang ihrer Wand verschieben (bleibt auf der Wand) oder auf eine
 * andere Wand ziehen. `ziel.bei` ist die Cursorlage (Öffnung mittig darunter),
 * `ziel.abstand_cm` der eingetippte Abstand zur Ecke.
 */
export function oeffnungVerschieben(
  s: Sketch,
  oeffnungId: string,
  ziel: { bei?: Vec; abstand_cm?: number; wandId?: string; breite_cm?: number },
): ElementOp[] {
  const o = s.oeffnungen.get(oeffnungId);
  if (!o) return [];
  const wandId = ziel.wandId ?? o.data.wandId;
  const enden = linieEnden(s, wandId);
  if (!enden || s.linien.get(wandId)?.data.art !== "wand") return [];
  const lang = abstand(enden.a, enden.b);
  const breite = ziel.breite_cm ?? o.data.breite_cm;
  const roh = ziel.bei
    ? projektionAufGerade(ziel.bei, enden.a, enden.b).t * lang - breite / 2
    : (ziel.abstand_cm ?? o.data.abstand_cm);
  return [put(oeffnungId, OEFFNUNG, { ...o.data, wandId, breite_cm: breite, abstand_cm: oeffnungEinpassen(roh, breite, lang) })];
}

export function objektSetzen(s: Sketch, data: Omit<ObjektData, "geschossId">, opt?: OpOptionen): { id: string; ops: ElementOp[] } {
  const id = idGen(opt)();
  const d: ObjektData = { ...data, geschossId: s.geschossId };
  return { id, ops: [put(id, OBJEKT, d)] };
}

export function objektVerschieben(s: Sketch, objektId: string, x: number, y: number): ElementOp[] {
  const o = s.objekte.get(objektId);
  return o ? [put(objektId, OBJEKT, { ...o.data, x, y })] : [];
}

/**
 * Objekt drehen. `winkel_grad` ist der gespeicherte Winkel (relativ zur
 * Bezugswand, falls gesetzt). `schritt_grad` rastet, z. B. 15.
 */
export function objektDrehen(s: Sketch, objektId: string, winkel_grad: number, schritt_grad?: number): ElementOp[] {
  const o = s.objekte.get(objektId);
  if (!o) return [];
  const w = schritt_grad && schritt_grad > 0 ? Math.round(winkel_grad / schritt_grad) * schritt_grad : winkel_grad;
  return [put(objektId, OBJEKT, { ...o.data, winkel_grad: normWinkel(w) })];
}

/**
 * Bezugswand eines Objekts setzen oder entfernen (`wandId` undefined).
 * Die Lage auf dem Bildschirm bleibt dabei gleich; nur der gespeicherte
 * Winkel wird umgerechnet.
 */
export function objektBezugSetzen(s: Sketch, objektId: string, wandId: string | undefined): ElementOp[] {
  const o = s.objekte.get(objektId);
  if (!o) return [];
  const absolut = objektWinkelAbsolut(s, o.data);
  const { bezugWandId: _alt, ...rest } = o.data;
  if (wandId === undefined) return [put(objektId, OBJEKT, { ...rest, winkel_grad: absolut })];
  const basis = linieWinkel(s, wandId);
  if (basis === undefined) return [];
  return [put(objektId, OBJEKT, { ...rest, winkel_grad: normWinkel(absolut - basis), bezugWandId: wandId })];
}

/** Raum benennen: legt das Raum-Element an oder ändert den Namen eines vorhandenen. */
export function raumBenennen(
  s: Sketch,
  ziel: { raumElementId?: string; wandIds: readonly string[]; anker?: Vec },
  name: string,
  opt?: OpOptionen,
): { id: string; ops: ElementOp[] } {
  const id = ziel.raumElementId ?? idGen(opt)();
  const alt = ziel.raumElementId ? s.raeume.get(ziel.raumElementId)?.data : undefined;
  const data: RaumData = { ...alt, geschossId: s.geschossId, name, wandIds: [...ziel.wandIds].sort() };
  if (ziel.anker) data.anker = { x: ziel.anker.x, y: ziel.anker.y };
  return { id, ops: [put(id, RAUM, data)] };
}

/** Verweise eines Elements, die in der Skizze fehlen (leer = alles vorhanden). */
export function fehlendeReferenzen(s: Sketch, type: string, data: unknown): string[] {
  return referenzenVon(type, data).filter((r) => !elementVon(s, r));
}
