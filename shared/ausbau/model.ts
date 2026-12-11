/**
 * Element `ausbau`: Einrichtung und Bauteile im Grundriss-Modus „Ausbau“ – rein, ohne DOM
 * (Tests: model.test.ts).
 *
 * Eingefügt wird immer eine Vorlage der Bibliothek (shared/einrichtung.ts): Name, Maße, Höhen
 * und Form werden beim Setzen KOPIERT, `vorlageId` ist nur ein Merker. Spätere Änderungen an
 * der Vorlage ändern Gesetztes nicht.
 *
 * Lage wie Objekte des Grundrisses: Mitte (x, y) in Geschoss-Koordinaten (cm, y nach unten),
 * `winkel_grad` positiv im Uhrzeigersinn (Bildschirm), 0° = Breite waagrecht, Rückseite oben.
 * Höhe: `unterkante_cm` über dem Boden des Geschosses und `hoehe_cm` sind beim Setzen aus dem
 * Höhenbezug der Vorlage aufgelöst ("decke"/"voll" mit der Deckenhöhe am Punkt) und gespeichert;
 * `hoehenbezug` bleibt als Merker für „an Decke anpassen“.
 */
import { punktInPolygon, type Vec } from "../sketch/geometry.ts";
import { formTeile, leseForm, type Form } from "./form.ts";
import { ARTEN, HOEHENBEZUEGE, istArt, type Hoehenbezug, type Klasse } from "./katalog.ts";

export const AUSBAU = "ausbau";

export interface AusbauData {
  geschossId: string;
  /** Art aus shared/ausbau/katalog.ts; bestimmt die Klasse (Einrichtung/Bauteil). */
  art: string;
  name: string;
  x: number;
  y: number;
  winkel_grad: number;
  breite_cm: number;
  tiefe_cm: number;
  hoehe_cm: number;
  unterkante_cm: number;
  hoehenbezug: Hoehenbezug;
  form: Form | null;
  vorlageId?: string | null;
  notiz?: string;
}

export interface AusbauElement {
  id: string;
  type: typeof AUSBAU;
  data: AusbauData;
}

const istZahl = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Element lesen und fehlende Felder mit Vorgaben füllen; null, wenn es kein brauchbares `ausbau` ist. */
export function leseAusbau(el: { id: string; type: string; data: unknown }): AusbauElement | null {
  if (el.type !== AUSBAU || typeof el.data !== "object" || el.data === null) return null;
  const d = el.data as Record<string, unknown>;
  if (typeof d.geschossId !== "string" || !istZahl(d.x) || !istZahl(d.y) || !istZahl(d.breite_cm) || !istZahl(d.tiefe_cm) || d.breite_cm <= 0 || d.tiefe_cm <= 0) return null;
  let form: Form | null = null;
  try {
    form = leseForm(d.form);
  } catch {
    form = null;
  }
  const data: AusbauData = {
    geschossId: d.geschossId,
    art: istArt(d.art) ? d.art : "moebel",
    name: typeof d.name === "string" ? d.name : "",
    x: d.x,
    y: d.y,
    winkel_grad: istZahl(d.winkel_grad) ? d.winkel_grad : 0,
    breite_cm: d.breite_cm,
    tiefe_cm: d.tiefe_cm,
    hoehe_cm: istZahl(d.hoehe_cm) && d.hoehe_cm > 0 ? d.hoehe_cm : 1,
    unterkante_cm: istZahl(d.unterkante_cm) ? d.unterkante_cm : 0,
    hoehenbezug: (HOEHENBEZUEGE as readonly unknown[]).includes(d.hoehenbezug) ? (d.hoehenbezug as Hoehenbezug) : "boden",
    form,
  };
  if (typeof d.vorlageId === "string") data.vorlageId = d.vorlageId;
  if (typeof d.notiz === "string" && d.notiz) data.notiz = d.notiz;
  return { id: el.id, type: AUSBAU, data };
}

export function klasseVonArt(art: string): Klasse {
  return ARTEN[art]?.klasse ?? "einrichtung";
}

/** Vorlage, wie sie zum Einfügen gebraucht wird (Ausschnitt aus `Einrichtung`). */
export interface Vorlage {
  id: string;
  name: string;
  art: string;
  breite_cm: number;
  tiefe_cm: number;
  hoehe_cm: number | null;
  hoehenbezug: Hoehenbezug;
  unterkante_cm: number;
  form: Form | null;
}

/** Darstellungshöhe für Vorlagen ohne Höhe und ohne Decke (cm) – keine Angabe des Gegenstands. */
export const OHNE_HOEHE_CM = 75;

/**
 * Höhenlage aus dem Bezug auflösen. `decke_cm` = Deckenhöhe am Punkt (null = unbekannt):
 * "boden": ab Unterkante mit eigener Höhe; "decke": Oberkante an der Decke; "voll": vom Boden
 * bis zur Decke. Ohne Decke bleibt bei "decke"/"voll" die eigene Höhe ab Boden.
 */
export function loeseHoehe(bezug: Hoehenbezug, hoehe: number | null, unterkante: number, decke_cm: number | null): { unterkante_cm: number; hoehe_cm: number } {
  const h = hoehe != null && hoehe > 0 ? hoehe : OHNE_HOEHE_CM;
  if (bezug === "voll" && decke_cm != null && decke_cm > 0) return { unterkante_cm: 0, hoehe_cm: decke_cm };
  if (bezug === "decke" && decke_cm != null && decke_cm > 0) return { unterkante_cm: Math.max(0, decke_cm - h), hoehe_cm: Math.min(h, decke_cm) };
  return { unterkante_cm: bezug === "boden" ? Math.max(0, unterkante) : 0, hoehe_cm: h };
}

const runde = (v: number): number => Math.round(v * 10) / 10;

/** Neues Element aus einer Vorlage an einem Punkt. */
export function ausVorlage(v: Vorlage, geschossId: string, ort: Vec, winkel_grad: number, decke_cm: number | null, name: string): AusbauData {
  const h = loeseHoehe(v.hoehenbezug, v.hoehe_cm, v.unterkante_cm, decke_cm);
  const d: AusbauData = {
    geschossId,
    art: v.art,
    name,
    x: runde(ort.x),
    y: runde(ort.y),
    winkel_grad,
    breite_cm: v.breite_cm,
    tiefe_cm: v.tiefe_cm,
    hoehe_cm: h.hoehe_cm,
    unterkante_cm: h.unterkante_cm,
    hoehenbezug: v.hoehenbezug,
    form: v.form,
    vorlageId: v.id,
  };
  return d;
}

/** Achsen-Bauteile (Balken, Träger, Rohr, Kanal) werden mit zwei Klicks entlang ihrer Breite gesetzt. */
export function istAchsenArt(art: string): boolean {
  return art === "balken" || art === "traeger" || art === "rohr" || art === "kanal";
}

/** Neues Achsen-Bauteil von a nach b: Länge = Breite, Querschnitt aus der Vorlage. null bei Länge < 1 cm. */
export function ausAchse(v: Vorlage, geschossId: string, a: Vec, b: Vec, decke_cm: number | null, name: string): AusbauData | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const laenge = Math.hypot(dx, dy);
  if (laenge < 1) return null;
  const winkel = runde((Math.atan2(dy, dx) * 180) / Math.PI);
  const d = ausVorlage(v, geschossId, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, winkel, decke_cm, name);
  d.breite_cm = runde(laenge);
  return d;
}

/** Ecken der Grundfläche (Planpunkte), Reihenfolge hinten links, hinten rechts, vorn rechts, vorn links. */
export function ecken(d: Pick<AusbauData, "x" | "y" | "winkel_grad" | "breite_cm" | "tiefe_cm">): Vec[] {
  const w = (d.winkel_grad * Math.PI) / 180;
  const c = Math.cos(w);
  const s = Math.sin(w);
  const b = d.breite_cm / 2;
  const t = d.tiefe_cm / 2;
  return (
    [
      [-b, -t],
      [b, -t],
      [b, t],
      [-b, t],
    ] as const
  ).map(([u, v]) => ({ x: d.x + u * c - v * s, y: d.y + u * s + v * c }));
}

/** Raum, wie ihn die Prüfung braucht: lichter Umriss und Deckenhöhe an einem Punkt (null = unbekannt). */
export interface PruefRaum {
  key: string;
  name: string;
  punkte: readonly Vec[];
  decke: (p: Vec) => number | null;
}

export type Befund = { art: "kein_raum" } | { art: "ragt_hinaus"; raum: string } | { art: "unter_boden" } | { art: "ueber_decke"; raum: string; decke_cm: number };

/** Toleranz der Prüfung (cm): Rundung beim Setzen und Fang auf die Wandkante sollen nicht anschlagen. */
export const PRUEF_TOLERANZ_CM = 0.5;

/** Prüfpunkte am Umriss: Ecken und Kantenmitten (fängt auch einspringende Raumecken grob ab). */
function pruefpunkte(d: AusbauData): Vec[] {
  const e = ecken(d);
  const aus = [...e];
  for (let i = 0; i < 4; i++) {
    const a = e[i]!;
    const b = e[(i + 1) % 4]!;
    aus.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }
  return aus;
}

/** Punkt um die Toleranz zur Mitte hin gezogen. */
function zurMitte(p: Vec, m: Vec): Vec {
  const dx = m.x - p.x;
  const dy = m.y - p.y;
  const l = Math.hypot(dx, dy);
  if (l <= PRUEF_TOLERANZ_CM) return m;
  return { x: p.x + (dx / l) * PRUEF_TOLERANZ_CM, y: p.y + (dy / l) * PRUEF_TOLERANZ_CM };
}

/**
 * Einrichtung berührt nur die fertige Oberfläche: Sie muss ganz in einem Raum liegen (lichter
 * Umriss an der Wandkante des Rohbaus – Wandbekleidungen sind hier noch nicht abgezogen), darf
 * nicht unter den Boden und nicht über die Decke reichen. Bauteile werden nicht geprüft
 * (leere Liste). Liefert die Befunde; leer = passt.
 */
export function pruefeEinrichtung(d: AusbauData, raeume: readonly PruefRaum[]): Befund[] {
  if (klasseVonArt(d.art) !== "einrichtung") return [];
  const aus: Befund[] = [];
  if (d.unterkante_cm < -PRUEF_TOLERANZ_CM) aus.push({ art: "unter_boden" });
  const mitte = { x: d.x, y: d.y };
  const raum = raeume.find((r) => punktInPolygon(mitte, r.punkte as Vec[]));
  if (!raum) return [{ art: "kein_raum" }, ...aus];
  const punkte = pruefpunkte(d);
  if (!punkte.every((p) => punktInPolygon(zurMitte(p, mitte), raum.punkte as Vec[]))) aus.push({ art: "ragt_hinaus", raum: raum.name });
  const ok = d.unterkante_cm + d.hoehe_cm;
  let tiefste: number | null = null;
  for (const p of [mitte, ...ecken(d)]) {
    const h = raum.decke(p);
    if (h != null && h > 0 && (tiefste == null || h < tiefste)) tiefste = h;
  }
  if (tiefste != null && ok > tiefste + PRUEF_TOLERANZ_CM) aus.push({ art: "ueber_decke", raum: raum.name, decke_cm: tiefste });
  return aus;
}

export function befundText(b: Befund): string {
  switch (b.art) {
    case "kein_raum":
      return "steht in keinem erkannten Raum";
    case "ragt_hinaus":
      return `ragt über den Raum „${b.raum}“ hinaus (in die Wand)`;
    case "unter_boden":
      return "reicht unter den fertigen Boden";
    case "ueber_decke":
      return `reicht über die Decke von „${b.raum}“ (${Math.round(b.decke_cm)} cm)`;
  }
}

/** Höhe der Form zur Darstellung: Teile in der Hülle des Elements. */
export function ausbauTeile(d: AusbauData) {
  return formTeile(d.form, d.breite_cm, d.tiefe_cm, d.hoehe_cm);
}

/* ---------- Übernahme alter Möbel aus dem Rohbau ---------- */

/** Formvorlage zu einem Draufsicht-Symbol alter Grundriss-Möbel. */
const SYMBOL_VORLAGE: Record<string, string> = {
  bett: "bett",
  sofa: "sofa",
  sessel: "sofa",
  tisch: "tisch",
  tisch_rund: "tisch_rund",
  stuhl: "stuhl",
  schrank: "schrank",
  kuechenzeile: "kuechenzeile",
  herd: "kochfeld",
  spuele: "spuele",
  wc: "wc",
  waschtisch: "waschtisch",
  dusche: "wanne",
  badewanne: "wanne",
  waschmaschine: "geraet",
};

/** Altes Grundriss-Möbel (`objekt`, Art "moebel"), wie es die Übernahme braucht. */
export interface AltMoebel {
  geschossId: string;
  name: string;
  x: number;
  y: number;
  breite_cm: number;
  tiefe_cm: number;
  /** Absoluter Winkel (Wandbezug schon aufgelöst). */
  winkel_grad: number;
  vorlageId?: string;
  symbol?: string;
  hoehe_cm?: number | null;
}

/** Element `ausbau` aus einem alten Grundriss-Möbel; Höhe ohne Angabe: OHNE_HOEHE_CM. */
export function ausAltMoebel(o: AltMoebel, vorlage?: Pick<Vorlage, "art" | "form"> | null): AusbauData {
  const v = o.symbol ? SYMBOL_VORLAGE[o.symbol] : undefined;
  const form: Form | null = vorlage?.form ?? (v ? { vorlage: v } : null);
  const d: AusbauData = {
    geschossId: o.geschossId,
    art: vorlage?.art && klasseVonArt(vorlage.art) === "einrichtung" ? vorlage.art : "moebel",
    name: o.name || "Möbel",
    x: o.x,
    y: o.y,
    winkel_grad: o.winkel_grad,
    breite_cm: o.breite_cm,
    tiefe_cm: o.tiefe_cm,
    hoehe_cm: o.hoehe_cm != null && o.hoehe_cm > 0 ? o.hoehe_cm : OHNE_HOEHE_CM,
    unterkante_cm: 0,
    hoehenbezug: "boden",
    form,
  };
  if (o.vorlageId) d.vorlageId = o.vorlageId;
  return d;
}
