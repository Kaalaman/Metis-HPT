/**
 * Wandkörper als Polygone und Geometrie der Öffnungen.
 *
 * Lage des Körpers: siehe WandData in model.ts. Mit der Normalen n der
 * Linie a→b (auf dem Bildschirm rechts der Laufrichtung) liegt der Körper
 * zwischen den Versätzen `min` und `max` entlang n (wandVersaetze()).
 *
 * Ecken
 * - Treffen sich Wände in einem Punkt (gleiche Koordinaten), werden ihre
 *   Kanten auf Gehrung geschnitten: Die Wände werden um den Punkt nach
 *   Richtungswinkel sortiert, je zwei im Umlauf benachbarte Wände schneiden
 *   sich mit ihren einander zugewandten Kanten. Das gilt für jeden Winkel.
 * - Bei drei und mehr Wänden in einem Punkt (T- oder Kreuzstoß mit
 *   gemeinsamem Punkt) läuft jeder Körper zusätzlich über den gemeinsamen
 *   Punkt; die Körper überdecken den Knoten dann lückenlos. Die Stoßfugen
 *   laufen dabei schräg zum Punkt – beim Zeichnen am besten Füllung und
 *   Umriss getrennt behandeln.
 * - T-Stoß ohne gemeinsamen Punkt (ein freies Wandende liegt auf der Linie
 *   einer anderen Wand): Das Ende wird bis zur zugewandten Kante der
 *   durchlaufenden Wand verlängert bzw. gekürzt; die durchlaufende Wand
 *   bleibt unverändert.
 * Grenzen: Sehr spitze Winkel (Gehrung länger als das Vierfache der größeren
 * Wanddicke) und fluchtende Wände bekommen ein gerades Ende; unterschiedlich
 * dicke Wände in einer Ecke ergeben eine schiefe Gehrung; sich kreuzende
 * Wände ohne gemeinsamen Punkt überlappen einfach.
 */
import type { OeffnungData, WandData } from "./model.ts";
import { linieEnden, waende } from "./sketch.ts";
import type { Sketch } from "./sketch.ts";
import { abstand, add, cross, einheit, mul, normale, projektionAufStrecke, schnittGeraden, sub } from "./geometry.ts";
import type { Polygon, Vec } from "./geometry.ts";

/** Versätze der beiden Wandkanten entlang der Normalen n der Linie. */
export function wandVersaetze(wand: WandData): { min: number; max: number; innen: number; aussen: number } {
  const d = wand.dicke_cm;
  const von = wand.bezug === "innen" ? 0 : wand.bezug === "achse" ? -d / 2 : -d;
  // "+ 0" macht aus -0 eine 0.
  const innen = wand.seite * von + 0;
  const aussen = wand.seite * (von + d) + 0;
  return { min: Math.min(innen, aussen), max: Math.max(innen, aussen), innen, aussen };
}

/** Wandkörper ohne Eckbehandlung: Rechteck entlang der Linie. Reihenfolge: a/min, b/min, b/max, a/max. */
export function wandPolygonEinfach(a: Vec, b: Vec, wand: WandData): Polygon {
  const n = normale(sub(b, a));
  const { min, max } = wandVersaetze(wand);
  return [add(a, mul(n, min)), add(b, mul(n, min)), add(b, mul(n, max)), add(a, mul(n, max))];
}

export interface WandGeometrie {
  id: string;
  a: Vec;
  b: Vec;
  /** Körper mit bereinigten Ecken. */
  polygon: Polygon;
  /** Raumseitige Kante (ohne Eckbehandlung, von a nach b). */
  innenkante: [Vec, Vec];
  /** Außenkante (ohne Eckbehandlung, von a nach b). */
  aussenkante: [Vec, Vec];
}

interface Ende {
  wandId: string;
  /** Der Knotenpunkt. */
  p: Vec;
  /** Richtung vom Knoten weg in die Wand hinein. */
  u: Vec;
  /** Versatz der Kante auf der Seite der Normalen von u bzw. gegenüber. */
  plus: number;
  minus: number;
  dicke: number;
  /** Ergebnis: Eckpunkte der beiden Kanten und ob der Knotenpunkt mit ins Polygon gehört. */
  eckePlus: Vec;
  eckeMinus: Vec;
  mitKnoten: boolean;
}

const schluessel = (p: Vec): string => `${Math.round(p.x * 100)}:${Math.round(p.y * 100)}`;

/** Wandkörper für beliebige Wände berechnen (unabhängig vom Skizzen-Dokument). */
export function wandKoerperAus(eingabe: readonly { id: string; a: Vec; b: Vec; wand: WandData }[]): Map<string, WandGeometrie> {
  const liste = eingabe.filter((w) => abstand(w.a, w.b) > 1e-6);
  const enden = new Map<string, { a: Ende; b: Ende }>();
  const knoten = new Map<string, Ende[]>();
  for (const w of liste) {
    const d = einheit(sub(w.b, w.a));
    const { min, max } = wandVersaetze(w.wand);
    const mache = (p: Vec, u: Vec, plus: number, minus: number): Ende => {
      const n = normale(u);
      const e: Ende = {
        wandId: w.id,
        p,
        u,
        plus,
        minus,
        dicke: w.wand.dicke_cm,
        eckePlus: add(p, mul(n, plus)),
        eckeMinus: add(p, mul(n, minus)),
        mitKnoten: false,
      };
      const k = schluessel(p);
      const g = knoten.get(k);
      if (g) g.push(e);
      else knoten.set(k, [e]);
      return e;
    };
    // Am Ende b zeigt u gegen die Linienrichtung; die Normale kehrt sich um, also auch die Versätze.
    enden.set(w.id, { a: mache(w.a, d, max, min), b: mache(w.b, mul(d, -1), -min, -max) });
  }

  const kante = (e: Ende, versatz: number): [Vec, Vec] => {
    const q = add(e.p, mul(normale(e.u), versatz));
    return [q, add(q, e.u)];
  };

  for (const gruppe of knoten.values()) {
    if (gruppe.length === 1) {
      // Freies Ende: liegt es auf einer anderen Wand (T-Stoß ohne gemeinsamen Punkt)?
      const e = gruppe[0]!;
      for (const t of liste) {
        if (t.id === e.wandId) continue;
        const pr = projektionAufStrecke(e.p, t.a, t.b);
        if (pr.abstand > 0.05 || pr.t <= 1e-6 || pr.t >= 1 - 1e-6) continue;
        const nT = normale(sub(t.b, t.a));
        if (Math.abs(cross(e.u, sub(t.b, t.a))) < 1e-6 * abstand(t.a, t.b)) continue;
        const v = wandVersaetze(t.wand);
        const richtung = nT.x * e.u.x + nT.y * e.u.y;
        // Die Kante der durchlaufenden Wand, die dem Stiel zugewandt ist.
        const o = v.max * richtung >= v.min * richtung ? v.max : v.min;
        const q = add(t.a, mul(nT, o));
        const flucht: [Vec, Vec] = [q, add(q, sub(t.b, t.a))];
        const kp = kante(e, e.plus);
        const km = kante(e, e.minus);
        const sp = schnittGeraden(kp[0], kp[1], flucht[0], flucht[1]);
        const sm = schnittGeraden(km[0], km[1], flucht[0], flucht[1]);
        if (sp && sm) {
          e.eckePlus = sp.punkt;
          e.eckeMinus = sm.punkt;
        }
        break;
      }
      continue;
    }
    gruppe.sort((x, y) => Math.atan2(x.u.y, x.u.x) - Math.atan2(y.u.y, y.u.x));
    const viele = gruppe.length >= 3;
    for (let i = 0; i < gruppe.length; i++) {
      const e = gruppe[i]!;
      // Der im Uhrzeigersinn (Bildschirm) nächste Nachbar liegt auf der Seite der Normalen von u.
      const f = gruppe[(i + 1) % gruppe.length]!;
      if (viele) e.mitKnoten = true;
      if (Math.abs(cross(e.u, f.u)) < 1e-6) continue;
      const k1 = kante(e, e.plus);
      const k2 = kante(f, f.minus);
      const s = schnittGeraden(k1[0], k1[1], k2[0], k2[1]);
      if (!s || abstand(s.punkt, e.p) > 4 * Math.max(e.dicke, f.dicke) + 1e-6) continue;
      e.eckePlus = s.punkt;
      f.eckeMinus = s.punkt;
    }
  }

  const aus = new Map<string, WandGeometrie>();
  for (const w of liste) {
    const e = enden.get(w.id)!;
    const n = normale(sub(w.b, w.a));
    const v = wandVersaetze(w.wand);
    // Umlauf: a/min → b/min → (b) → b/max → a/max → (a). Am Ende b ist "min" die Plus-Kante von u.
    const polygon: Polygon = [e.a.eckeMinus, e.b.eckePlus];
    if (e.b.mitKnoten) polygon.push({ ...w.b });
    polygon.push(e.b.eckeMinus, e.a.eckePlus);
    if (e.a.mitKnoten) polygon.push({ ...w.a });
    aus.set(w.id, {
      id: w.id,
      a: w.a,
      b: w.b,
      polygon,
      innenkante: [add(w.a, mul(n, v.innen)), add(w.b, mul(n, v.innen))],
      aussenkante: [add(w.a, mul(n, v.aussen)), add(w.b, mul(n, v.aussen))],
    });
  }
  return aus;
}

/** Wandkörper aller Wände der Skizze, Schlüssel = Linien-id. */
export function wandKoerper(s: Sketch): Map<string, WandGeometrie> {
  const eingabe: { id: string; a: Vec; b: Vec; wand: WandData }[] = [];
  for (const w of waende(s)) {
    const e = linieEnden(s, w.id);
    if (e && w.data.wand) eingabe.push({ id: w.id, a: e.a, b: e.b, wand: w.data.wand });
  }
  return wandKoerperAus(eingabe);
}

export interface OeffnungGeometrie {
  /** Öffnungskanten auf der Bezugslinie (start liegt näher am Wandanfang a). */
  start: Vec;
  ende: Vec;
  mitte: Vec;
  /** Ausschnitt durch die ganze Wanddicke: start/min, ende/min, ende/max, start/max. */
  polygon: Polygon;
  /** Tatsächlicher Abstand vom Wandanfang (auf die Wandlänge begrenzt). */
  abstand_cm: number;
  /** false, wenn die Öffnung breiter ist als die Wand. */
  passt: boolean;
  /**
   * Türaufschlag (null bei aufschlag 0): Der Flügel hängt bei `scharnier`
   * (an der Kante `start`, auf der Wandfläche der Aufschlagseite), liegt
   * geschlossen bis `zu` und steht offen bis `offen`; Radius = Breite.
   */
  aufschlag: { scharnier: Vec; zu: Vec; offen: Vec; radius: number } | null;
}

/** Geometrie einer Öffnung in ihrer Wand. */
export function oeffnungGeometrie(a: Vec, b: Vec, wand: WandData, o: OeffnungData): OeffnungGeometrie {
  const lang = abstand(a, b);
  const e = einheit(sub(b, a));
  const n = normale(e);
  const breite = Math.min(o.breite_cm, lang);
  const ab = Math.max(0, Math.min(o.abstand_cm, lang - breite));
  const start = add(a, mul(e, ab));
  const ende = add(a, mul(e, ab + breite));
  const { min, max } = wandVersaetze(wand);
  let aufschlag: OeffnungGeometrie["aufschlag"] = null;
  if (o.aufschlag !== 0) {
    const off = o.aufschlag > 0 ? max : min;
    const scharnier = add(start, mul(n, off));
    aufschlag = {
      scharnier,
      zu: add(ende, mul(n, off)),
      offen: add(scharnier, mul(n, o.aufschlag * breite)),
      radius: breite,
    };
  }
  return {
    start,
    ende,
    mitte: add(a, mul(e, ab + breite / 2)),
    polygon: [add(start, mul(n, min)), add(ende, mul(n, min)), add(ende, mul(n, max)), add(start, mul(n, max))],
    abstand_cm: ab,
    passt: o.breite_cm <= lang + 1e-9,
    aufschlag,
  };
}

/** Geometrie aller Öffnungen der Skizze, Schlüssel = Öffnungs-id. Öffnungen ohne Wand fehlen im Ergebnis. */
export function oeffnungenGeometrie(s: Sketch): Map<string, OeffnungGeometrie> {
  const aus = new Map<string, OeffnungGeometrie>();
  for (const o of s.oeffnungen.values()) {
    const l = s.linien.get(o.data.wandId);
    const e = linieEnden(s, o.data.wandId);
    if (l?.data.wand && e) aus.set(o.id, oeffnungGeometrie(e.a, e.b, l.data.wand, o.data));
  }
  return aus;
}
