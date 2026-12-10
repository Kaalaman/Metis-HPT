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

// ---------------------------------------------------------------- Raum-Identität

/**
 * RAUM-IDENTITÄT
 * Ein Raum ist dauerhaft durch die id seines Raum-Elements (`raum`, RaumData) bestimmt – nicht
 * durch seine Wandmenge. Alles, was am Raum hängt (`raum_daten`, `flaeche`, Heizkreis), verweist
 * mit `raumKey` auf diese id. Der Schlüssel aus den Wand-ids (`ErkannterRaum.schluessel`) dient
 * nur noch der Zuordnung und der Übernahme alter Daten.
 *
 * Ein erkannter Raum ohne Raum-Element (noch nichts festgelegt) hat eine VORLÄUFIGE id:
 * `raumIdAusSchluessel(geschossId, schluessel)`. Sie ist bei allen Clients gleich. Sobald etwas
 * für den Raum gespeichert wird, entsteht das Raum-Element mit genau dieser id – die Kennung
 * ändert sich dabei nicht. Solange nichts gespeichert ist, hängt auch nichts an ihr.
 *
 * ZUORDNUNG erkannter Raum ↔ Raum-Element (`ordneRaeume`), jedes Element und jeder Raum einmal:
 *  1. Gleiche Wandmenge (Element.wandIds = Wände des Raums). Übersteht jedes Verschieben von
 *     Ecken und jede Maßänderung.
 *  2. Sonst nach Güte, beste zuerst: Güte = Überdeckung der Wandmengen (gemeinsame / alle Wände,
 *     0…1) + 0,5, wenn der Ankerpunkt des Elements im Raum liegt (nicht in einer Insel).
 *     Mindestgüte 0,5: Es genügt also der Anker im Raum ODER die halbe Wandmenge.
 *     Gleichstand: benanntes Element vor unbenanntem, dann kleinere Element-id, dann Schlüssel.
 * Elemente, die keinen Raum bekommen, sind VERWAIST: Sie und ihre Daten bleiben gespeichert und
 * greifen wieder, sobald ihr Raum wieder erkannt wird (z. B. nach dem Schließen des Wandzugs).
 *
 * Daraus folgt:
 *  - Wand geteilt / Punkt eingefügt / Wand ergänzt: Anker im Raum und große Überdeckung → derselbe Raum.
 *  - Raum durch neue Wand geteilt: Der Teil mit dem Anker behält das Element, der andere ist neu.
 *  - Zwei Räume verschmelzen: Das Element mit der größeren Überdeckung bleibt, das andere ist verwaist.
 *  - Raum verschwindet vorübergehend: Element verwaist, bis der Raum wieder da ist.
 * Damit die Regel auch nach mehreren Änderungen hintereinander trägt, werden `wandIds` und `anker`
 * des Elements nach jeder gelungenen Zuordnung nachgeführt (`pflegeRaumElement`, gespeichert von
 * shared/raum/identitaet.ts).
 */

const ID_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** 32-Bit-Streuwert (FNV-1a mit Startwert), als 5 Zeichen a–z/0–9. */
function streu(text: string, start: number): string {
  let h = (0x811c9dc5 ^ start) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Nachmischen, damit ähnliche Texte weit auseinander liegen.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  let aus = "";
  let n = h >>> 0;
  for (let i = 0; i < 5; i++) {
    aus += ID_ALPHABET[n % 36];
    n = Math.floor(n / 36);
  }
  return aus;
}

/**
 * Feste Kennung aus einem Text: 16 Zeichen a–z/0–9 wie `newId`, aber bei gleichem Text immer
 * gleich. Erstes Zeichen "r". Für Elemente, die mehrere Clients unabhängig voneinander anlegen
 * könnten (Raum-Element bei der Übernahme alter Daten, geerbte Wandfläche): Gleiche Kennung und
 * gleicher Inhalt → doppeltes Schreiben schadet nicht.
 */
export function festeId(text: string): string {
  return "r" + streu(text, 1) + streu(text, 2) + streu(text, 3);
}

/** Vorläufige (und bei der Übernahme alter Daten endgültige) Raum-id aus dem Wand-Schlüssel. */
export function raumIdAusSchluessel(geschossId: string, schluessel: string): string {
  return festeId(`raum|${geschossId}|${schluessel}`);
}

/** Wie ein Raum-Element zu seinem Raum gefunden wurde. */
export type ZuordnungsArt = "waende" | "anker" | "ueberdeckung";

export interface ZugeordneterRaum {
  raum: ErkannterRaum;
  /** Dauerhafte Raum-id: id des Raum-Elements, sonst die vorläufige aus dem Schlüssel. */
  raumId: string;
  element: RaumElement | null;
  /** null = kein Element (neuer Raum). */
  wie: ZuordnungsArt | null;
}

export interface RaumZuordnung {
  /** Je erkanntem Raum ein Eintrag, gleiche Reihenfolge wie `erkannt`. */
  raeume: ZugeordneterRaum[];
  /** Raum-Elemente ohne erkannten Raum (bleiben gespeichert). */
  verwaist: RaumElement[];
}

function wandIdsVon(el: RaumElement): string[] {
  const w = (el.data as { wandIds?: unknown }).wandIds;
  return Array.isArray(w) ? w.filter((x): x is string => typeof x === "string") : [];
}

function ankerVon(el: RaumElement): Vec | null {
  const a = (el.data as { anker?: unknown }).anker as { x?: unknown; y?: unknown } | null | undefined;
  return a && typeof a.x === "number" && typeof a.y === "number" && Number.isFinite(a.x) && Number.isFinite(a.y) ? { x: a.x, y: a.y } : null;
}

/** Liegt der Punkt im Raum (Bezugskontur, nicht in einer Insel)? */
export function punktImRaum(p: Vec, r: Pick<ErkannterRaum, "polygon" | "loecher">): boolean {
  return punktInPolygon(p, r.polygon) && !r.loecher.some((l) => punktInPolygon(p, l));
}

const benannt = (el: RaumElement): boolean => typeof el.data.name === "string" && el.data.name.trim() !== "";

/** Erkannte Räume und gespeicherte Raum-Elemente eines Geschosses zuordnen (Regel siehe oben). */
export function ordneRaeume(erkannt: readonly ErkannterRaum[], gespeichert: readonly RaumElement[], geschossId: string): RaumZuordnung {
  const elemente = [...gespeichert].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const frei = new Set(elemente);
  const treffer = new Map<number, { el: RaumElement; wie: ZuordnungsArt }>();
  const schluesselVon = new Map<RaumElement, string>();
  const ankerVonEl = new Map<RaumElement, Vec | null>();
  for (const el of elemente) {
    schluesselVon.set(el, wandIdsVon(el).sort().join("|"));
    ankerVonEl.set(el, ankerVon(el));
  }
  const vorrang = (a: RaumElement, b: RaumElement): number => Number(benannt(b)) - Number(benannt(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // 1. Gleiche Wandmenge. Mehrere Elemente mit derselben Wandmenge: Anker im Raum, dann Name, dann id.
  erkannt.forEach((r, i) => {
    const kandidaten = [...frei].filter((el) => schluesselVon.get(el) === r.schluessel && r.schluessel !== "");
    if (kandidaten.length === 0) return;
    const imRaum = (el: RaumElement): boolean => {
      const an = ankerVonEl.get(el);
      return !!an && punktImRaum(an, r);
    };
    kandidaten.sort((a, b) => Number(imRaum(b)) - Number(imRaum(a)) || vorrang(a, b));
    const el = kandidaten[0]!;
    treffer.set(i, { el, wie: "waende" });
    frei.delete(el);
  });

  // 2. Güte aus Überdeckung der Wandmengen und Anker.
  const paare: { i: number; el: RaumElement; guete: number; anker: boolean }[] = [];
  erkannt.forEach((r, i) => {
    if (treffer.has(i)) return;
    const menge = new Set(r.wandIds);
    for (const el of frei) {
      const eigene = new Set(wandIdsVon(el));
      let gemeinsam = 0;
      for (const id of eigene) if (menge.has(id)) gemeinsam++;
      const vereinigt = menge.size + eigene.size - gemeinsam;
      const an = ankerVonEl.get(el);
      const anker = !!an && punktImRaum(an, r);
      const guete = (vereinigt === 0 ? 0 : gemeinsam / vereinigt) + (anker ? 0.5 : 0);
      if (guete >= 0.5) paare.push({ i, el, guete, anker });
    }
  });
  paare.sort(
    (p, q) =>
      q.guete - p.guete ||
      vorrang(p.el, q.el) ||
      (erkannt[p.i]!.schluessel < erkannt[q.i]!.schluessel ? -1 : erkannt[p.i]!.schluessel > erkannt[q.i]!.schluessel ? 1 : p.i - q.i),
  );
  for (const p of paare) {
    if (treffer.has(p.i) || !frei.has(p.el)) continue;
    treffer.set(p.i, { el: p.el, wie: p.anker ? "anker" : "ueberdeckung" });
    frei.delete(p.el);
  }

  const raeume = erkannt.map((raum, i): ZugeordneterRaum => {
    const t = treffer.get(i);
    return t
      ? { raum, raumId: t.el.id, element: t.el, wie: t.wie }
      : { raum, raumId: raumIdAusSchluessel(geschossId, raum.schluessel), element: null, wie: null };
  });
  return { raeume, verwaist: elemente.filter((el) => frei.has(el)) };
}

/**
 * Wie `ordneRaeume`, als Abbildung Schlüssel des erkannten Raums → Raum-Element
 * (für Aufrufer, die nur den Namen brauchen).
 */
export function ordneRaeumeZu(erkannt: readonly ErkannterRaum[], gespeichert: readonly RaumElement[]): Map<string, RaumElement> {
  const aus = new Map<string, RaumElement>();
  for (const z of ordneRaeume(erkannt, gespeichert, "").raeume) if (z.element && !aus.has(z.raum.schluessel)) aus.set(z.raum.schluessel, z.element);
  return aus;
}

/** Ankerpunkt für ein Raum-Element: der Beschriftungspunkt, auf 0,01 cm gerundet. */
export function ankerFuer(r: Pick<ErkannterRaum, "labelPunkt">): Vec {
  return { x: Math.round(r.labelPunkt.x * 100) / 100, y: Math.round(r.labelPunkt.y * 100) / 100 };
}

/**
 * Nachführen eines zugeordneten Raum-Elements: `wandIds` = aktuelle Wände des Raums; `anker` neu,
 * wenn er fehlt oder nicht mehr im Raum liegt (sonst bleibt er, damit nicht jede Maßänderung
 * schreibt). Liefert die neuen Daten oder null, wenn nichts zu ändern ist.
 */
export function pflegeRaumElement(el: RaumElement, r: ErkannterRaum): RaumElement["data"] | null {
  const anker = ankerVon(el);
  const ankerGut = !!anker && punktImRaum(anker, r);
  const wandGleich = wandIdsVon(el).sort().join("|") === r.schluessel && Array.isArray(el.data.wandIds) && el.data.wandIds.join("|") === r.schluessel;
  if (ankerGut && wandGleich) return null;
  return { ...el.data, name: typeof el.data.name === "string" ? el.data.name : "", wandIds: [...r.wandIds], anker: ankerGut ? anker : ankerFuer(r) };
}

/**
 * Seite für die Wände eines Raums, dessen Ecken in der Reihenfolge `ecken`
 * gezeichnet werden, sodass der Wandkörper AUSSERHALB liegt (Linie =
 * Innenkante bei Bezug innen). Im Uhrzeigersinn gezeichnet: -1, sonst 1.
 */
export function seiteFuerInnenraum(ecken: readonly Vec[]): 1 | -1 {
  return flaecheMitVorzeichen(ecken) >= 0 ? -1 : 1;
}
