/**
 * Raumerkennung: findet in den Bezugslinien der Wände alle geschlossenen
 * Flächen (minimale Zyklen des planaren Graphen).
 *
 * Verfahren
 * 1. Knoten: Endpunkte der Wände, innerhalb `toleranz_cm` zusammengelegt
 *    (deckungsgleiche Punkte mit verschiedenen ids zählen als ein Knoten),
 *    dazu Schnittpunkte sich kreuzender Wände.
 * 2. Jede Wand wird an allen Knoten geteilt, die auf ihr liegen. Dadurch
 *    funktioniert der T-Stoß auch ohne gemeinsamen Punkt.
 * 3. Lose Enden werden wiederholt entfernt (Knoten mit nur einer Kante).
 * 4. Flächen werden über Halbkanten umlaufen; die unbeschränkte Außenfläche
 *    jeder zusammenhängenden Gruppe fällt weg (negativer Umlaufsinn).
 * 5. Frei im Raum stehende Wandgruppen (Insel, z. B. ein Kern) werden als
 *    Loch vom umgebenden Raum abgezogen.
 *
 * Lichte Fläche (Innenmaß)
 * Je Kante wird die Bezugslinie auf die raumseitige Wandkante versetzt:
 * Liegt der Raum auf der Innenseite der Wand (gegenüber von `seite`), beträgt
 * der Versatz bei Bezug innen 0, achse dicke/2, aussen dicke. Liegt der Raum
 * auf der Außenseite der Wand (z. B. der Nachbarraum einer Trennwand mit
 * Bezug innen), ist es umgekehrt: innen dicke, achse dicke/2, aussen 0.
 * Näherung/Grenzen: Die Innenkontur entsteht aus den Schnittpunkten
 * benachbarter versetzter Kanten (geometry.versetzePolygonKanten). Stirnseiten
 * von Wänden, die frei in den Raum ragen, und Stufen zwischen fluchtenden
 * Wänden verschiedener Dicke werden nicht nachgebildet; Löcher (Inseln)
 * werden mit ihrer Bezugslinie abgezogen. Entartet die Innenkontur, gilt die
 * Bezugskontur.
 */
import type { RaumElement, WandData } from "./model.ts";
import { waende, linieEnden } from "./sketch.ts";
import type { Sketch } from "./sketch.ts";
import {
  abstand,
  flaeche,
  flaecheMitVorzeichen,
  labelPunkt,
  projektionAufStrecke,
  punktInPolygon,
  schnittStrecken,
  umfang,
  versetzePolygonKanten,
} from "./geometry.ts";
import type { Polygon, Vec } from "./geometry.ts";

export interface WandSegment {
  id: string;
  a: Vec;
  b: Vec;
  wand?: WandData;
}

export interface ErkannterRaum {
  /** Stabiler Schlüssel: sortierte Wand-ids, mit "|" verbunden. */
  schluessel: string;
  /** Begrenzende Wände, sortiert. */
  wandIds: string[];
  /** Kontur aus den Bezugslinien (Uhrzeigersinn auf dem Bildschirm). */
  polygon: Polygon;
  /** Lichte Kontur an den raumseitigen Wandkanten. */
  innenPolygon: Polygon;
  /** Inseln im Raum (Konturen aus Bezugslinien). */
  loecher: Polygon[];
  /** Lichte Fläche in m² (Innenkontur abzüglich Löcher). */
  flaeche_m2: number;
  /** Fläche der Bezugskontur in m² (abzüglich Löcher). */
  flaecheBezug_m2: number;
  /** Umfang der lichten Kontur in cm (ohne Löcher). */
  umfang_cm: number;
  /** Punkt für die Beschriftung, sicher im Raum. */
  labelPunkt: Vec;
}

export interface RaumOptionen {
  /** Fangweite zum Zusammenlegen von Knoten, Standard 0,05 cm. */
  toleranz_cm?: number;
  /** Flächen unter diesem Wert (cm²) gelten als Zeichenfehler, Standard 1. */
  minFlaeche_cm2?: number;
}

interface Kante {
  u: number;
  v: number;
  /** Wände auf dieser Kante; `gleich` = Wandrichtung a→b läuft von u nach v. */
  waende: { id: string; wand?: WandData; gleich: boolean }[];
}

/** Räume der Skizze erkennen. */
export function erkenneRaeume(s: Sketch, opt?: RaumOptionen): ErkannterRaum[] {
  const segmente: WandSegment[] = [];
  for (const w of waende(s)) {
    const e = linieEnden(s, w.id);
    if (!e) continue;
    const seg: WandSegment = { id: w.id, a: e.a, b: e.b };
    if (w.data.wand) seg.wand = w.data.wand;
    segmente.push(seg);
  }
  return erkenneRaeumeAusSegmenten(segmente, opt);
}

/** Wie erkenneRaeume, aber unabhängig vom Skizzen-Dokument (auch für Raumflächen nutzbar). */
export function erkenneRaeumeAusSegmenten(segmente: readonly WandSegment[], opt?: RaumOptionen): ErkannterRaum[] {
  const tol = opt?.toleranz_cm ?? 0.05;
  const minFlaeche = opt?.minFlaeche_cm2 ?? 1;

  // 1. Knoten
  const knoten: Vec[] = [];
  const knotenVon = (p: Vec): number => {
    for (let i = 0; i < knoten.length; i++) if (abstand(knoten[i]!, p) <= tol) return i;
    knoten.push({ x: p.x, y: p.y });
    return knoten.length - 1;
  };
  const segs = segmente.filter((sg) => abstand(sg.a, sg.b) > tol);
  for (const sg of segs) {
    knotenVon(sg.a);
    knotenVon(sg.b);
  }
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const x = schnittStrecken(segs[i]!.a, segs[i]!.b, segs[j]!.a, segs[j]!.b, 1e-9);
      if (x) knotenVon(x.punkt);
    }
  }

  // 2. Wände an allen aufliegenden Knoten teilen
  const kanten = new Map<string, Kante>();
  for (const sg of segs) {
    const auf: { k: number; t: number }[] = [];
    for (let k = 0; k < knoten.length; k++) {
      const pr = projektionAufStrecke(knoten[k]!, sg.a, sg.b);
      if (pr.abstand <= tol) auf.push({ k, t: pr.t });
    }
    auf.sort((p, q) => p.t - q.t);
    for (let i = 0; i + 1 < auf.length; i++) {
      const u = auf[i]!.k;
      const v = auf[i + 1]!.k;
      if (u === v) continue;
      const lo = Math.min(u, v);
      const hi = Math.max(u, v);
      const key = `${lo}-${hi}`;
      let kante = kanten.get(key);
      if (!kante) {
        kante = { u: lo, v: hi, waende: [] };
        kanten.set(key, kante);
      }
      if (!kante.waende.some((w) => w.id === sg.id)) {
        const eintrag: Kante["waende"][number] = { id: sg.id, gleich: u === lo };
        if (sg.wand) eintrag.wand = sg.wand;
        kante.waende.push(eintrag);
      }
    }
  }

  // 3. Lose Enden entfernen
  const nachbarn = new Map<number, Set<number>>();
  const verbinde = (u: number, v: number): void => {
    let m = nachbarn.get(u);
    if (!m) nachbarn.set(u, (m = new Set()));
    m.add(v);
  };
  for (const k of kanten.values()) {
    verbinde(k.u, k.v);
    verbinde(k.v, k.u);
  }
  const lose: number[] = [];
  for (const [k, m] of nachbarn) if (m.size === 1) lose.push(k);
  while (lose.length > 0) {
    const k = lose.pop()!;
    const m = nachbarn.get(k);
    if (!m || m.size !== 1) continue;
    const [n] = m;
    nachbarn.delete(k);
    const mn = nachbarn.get(n!);
    if (mn) {
      mn.delete(k);
      if (mn.size === 1) lose.push(n!);
      if (mn.size === 0) nachbarn.delete(n!);
    }
  }
  if (nachbarn.size === 0) return [];

  // 4. Halbkanten: Nachbarn je Knoten nach Richtungswinkel sortieren
  const sortiert = new Map<number, number[]>();
  for (const [k, m] of nachbarn) {
    const p = knoten[k]!;
    const liste = [...m].sort((x, y) => {
      const px = knoten[x]!;
      const py = knoten[y]!;
      return Math.atan2(px.y - p.y, px.x - p.x) - Math.atan2(py.y - p.y, py.x - p.x);
    });
    sortiert.set(k, liste);
  }
  // Zusammenhang
  const gruppe = new Map<number, number>();
  let gruppen = 0;
  for (const start of nachbarn.keys()) {
    if (gruppe.has(start)) continue;
    const stapel = [start];
    gruppe.set(start, gruppen);
    while (stapel.length > 0) {
      const k = stapel.pop()!;
      for (const n of nachbarn.get(k)!) {
        if (!gruppe.has(n)) {
          gruppe.set(n, gruppen);
          stapel.push(n);
        }
      }
    }
    gruppen++;
  }

  interface Umlauf {
    folge: number[];
    flaeche: number;
    gruppe: number;
  }
  const besucht = new Set<string>();
  const innen: Umlauf[] = [];
  const aussen: Umlauf[] = [];
  for (const [u, liste] of sortiert) {
    for (const v of liste) {
      if (besucht.has(`${u}>${v}`)) continue;
      const folge: number[] = [];
      let a = u;
      let b = v;
      // Sicherung gegen Endlosschleifen bei fehlerhaften Daten
      for (let schritt = 0; schritt <= 2 * kanten.size + 2; schritt++) {
        besucht.add(`${a}>${b}`);
        folge.push(a);
        const lb = sortiert.get(b)!;
        const i = lb.indexOf(a);
        // Vorgänger in der Winkelreihenfolge: die Fläche liegt dann stets auf derselben Seite.
        const c = lb[(i - 1 + lb.length) % lb.length]!;
        a = b;
        b = c;
        if (a === u && b === v) break;
      }
      const fl = flaecheMitVorzeichen(folge.map((k) => knoten[k]!));
      const um: Umlauf = { folge, flaeche: fl, gruppe: gruppe.get(u)! };
      // Mit dieser Umlaufregel sind beschränkte Flächen positiv, die Außenfläche negativ.
      if (fl > minFlaeche) innen.push(um);
      else if (fl < 0) aussen.push(um);
    }
  }

  // 5. Räume aufbauen
  const kanteVon = (u: number, v: number): Kante | undefined => kanten.get(`${Math.min(u, v)}-${Math.max(u, v)}`);
  const raeume: (ErkannterRaum & { gruppe: number })[] = [];
  for (const um of innen) {
    const polygon = um.folge.map((k) => ({ ...knoten[k]! }));
    const ids = new Set<string>();
    const versatz: number[] = [];
    for (let i = 0; i < um.folge.length; i++) {
      const u = um.folge[i]!;
      const v = um.folge[(i + 1) % um.folge.length]!;
      const kante = kanteVon(u, v);
      let off = 0;
      if (kante) {
        for (const w of kante.waende) ids.add(w.id);
        const w = kante.waende[0];
        if (w?.wand) {
          // Lauf u→v im Umlauf; Wandrichtung a→b läuft gleich, wenn (gleich) === (u ist der kleinere Knoten).
          const wandLaeuftMit = w.gleich === (u === kante.u);
          // Positiver Umlauf: das Rauminnere liegt auf der Seite der Normalen der Laufrichtung.
          const raumSeite = wandLaeuftMit ? 1 : -1;
          const raumAussen = w.wand.seite === raumSeite;
          const d = w.wand.dicke_cm;
          if (w.wand.bezug === "achse") off = d / 2;
          else if (w.wand.bezug === "innen") off = raumAussen ? d : 0;
          else off = raumAussen ? 0 : d;
        }
      }
      versatz.push(off);
    }
    let innenPolygon: Polygon = polygon;
    if (versatz.some((o) => o !== 0)) {
      const kandidat = versetzePolygonKanten(polygon, versatz);
      const fk = flaecheMitVorzeichen(kandidat);
      if (Number.isFinite(fk) && fk > 0 && fk <= um.flaeche + 1e-6) innenPolygon = kandidat;
    }
    const wandIds = [...ids].sort();
    raeume.push({
      schluessel: wandIds.join("|"),
      wandIds,
      polygon,
      innenPolygon,
      loecher: [],
      flaeche_m2: flaeche(innenPolygon) / 10000,
      flaecheBezug_m2: um.flaeche / 10000,
      umfang_cm: umfang(innenPolygon),
      labelPunkt: { x: 0, y: 0 },
      gruppe: um.gruppe,
    });
  }
  // Inseln: Außenkontur einer Gruppe liegt in einem Raum einer anderen Gruppe.
  for (const au of aussen) {
    const kontur = au.folge.map((k) => ({ ...knoten[k]! }));
    const probe = kontur[0];
    if (!probe) continue;
    let wirt: (typeof raeume)[number] | undefined;
    for (const r of raeume) {
      if (r.gruppe === au.gruppe || !punktInPolygon(probe, r.polygon)) continue;
      if (!wirt || r.flaecheBezug_m2 < wirt.flaecheBezug_m2) wirt = r;
    }
    if (wirt) {
      wirt.loecher.push(kontur.reverse());
      const ab = Math.abs(au.flaeche) / 10000;
      wirt.flaeche_m2 = Math.max(0, wirt.flaeche_m2 - ab);
      wirt.flaecheBezug_m2 = Math.max(0, wirt.flaecheBezug_m2 - ab);
    }
  }
  return raeume.map(({ gruppe: _g, ...r }) => ({ ...r, labelPunkt: labelPunkt(r.innenPolygon, r.loecher) }));
}

/**
 * Gespeicherte Raum-Elemente (Name usw.) den erkannten Räumen zuordnen.
 * Reihenfolge: 1. gleicher Schlüssel, 2. größte Überdeckung der Wandmengen
 * (mindestens die Hälfte, Jaccard-Maß), 3. Ankerpunkt liegt im Raum.
 * Jedes Element wird höchstens einmal vergeben.
 * Ergebnis: Schlüssel des erkannten Raums → Raum-Element.
 */
export function ordneRaeumeZu(erkannt: readonly ErkannterRaum[], gespeichert: readonly RaumElement[]): Map<string, RaumElement> {
  const aus = new Map<string, RaumElement>();
  const frei = new Set(gespeichert);
  for (const r of erkannt) {
    for (const el of frei) {
      if ([...el.data.wandIds].sort().join("|") === r.schluessel) {
        aus.set(r.schluessel, el);
        frei.delete(el);
        break;
      }
    }
  }
  const paare: { r: ErkannterRaum; el: RaumElement; guete: number }[] = [];
  for (const r of erkannt) {
    if (aus.has(r.schluessel)) continue;
    const menge = new Set(r.wandIds);
    for (const el of frei) {
      const gemeinsam = el.data.wandIds.filter((id) => menge.has(id)).length;
      const vereinigt = new Set([...r.wandIds, ...el.data.wandIds]).size;
      const guete = vereinigt === 0 ? 0 : gemeinsam / vereinigt;
      if (guete >= 0.5) paare.push({ r, el, guete });
    }
  }
  paare.sort((p, q) => q.guete - p.guete);
  for (const p of paare) {
    if (aus.has(p.r.schluessel) || !frei.has(p.el)) continue;
    aus.set(p.r.schluessel, p.el);
    frei.delete(p.el);
  }
  for (const r of erkannt) {
    if (aus.has(r.schluessel)) continue;
    for (const el of frei) {
      const an = el.data.anker;
      if (an && punktInPolygon(an, r.polygon) && !r.loecher.some((l) => punktInPolygon(an, l))) {
        aus.set(r.schluessel, el);
        frei.delete(el);
        break;
      }
    }
  }
  return aus;
}

/**
 * Seite für die Wände eines Raums, dessen Ecken in der Reihenfolge `ecken`
 * gezeichnet werden, sodass der Wandkörper AUSSERHALB liegt (Linie =
 * Innenkante bei Bezug innen). Im Uhrzeigersinn gezeichnet: -1, sonst 1.
 */
export function seiteFuerInnenraum(ecken: readonly Vec[]): 1 | -1 {
  return flaecheMitVorzeichen(ecken) >= 0 ? -1 : 1;
}
