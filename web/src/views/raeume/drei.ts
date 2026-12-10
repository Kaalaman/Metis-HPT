/**
 * Räume in 3D (Etappe 9): baut aus `RaumInfo` die Szene für den Renderer (web/src/drei/).
 * Reine Funktionen ohne DOM, mit node:test prüfbar. Nur Ansicht und Auswahl.
 *
 * Die Geometrie wird NICHT neu erfunden: Jede 3D-Fläche entsteht aus der 2D-Fläche
 * (`FlaecheInfo.detail` aus shared/raum), deren Flächenkoordinaten zurück in den Raum
 * gerechnet werden:
 *  - Boden: `flaecheZuPlan(abbildung)`, z = 0.
 *  - Aufmaß (gemessener Umriss): Boden und Wand zeigen ihn. Ein gemessener Boden ist der Umriss
 *    des Raums; Wände und Decke folgen ihm schon in shared/raum. Ein eigenes Aufmaß der Decke
 *    zeigt 3D nicht (ihre Ecken gehören zu `detail.grundriss`).
 *  - Decke: Umriss = `detail.grundriss`, z = Deckenhöhe am Punkt (`hoeheAnPunkt`, dieselbe
 *    Rechnung wie in shared/raum). Aussparungen: `flaecheZuPlan(abbildung)`, z aus der Ebene
 *    dieses Deckenstücks (damit ein Loch auch über einen Knick hinaus eben bleibt).
 *  - Wand: x läuft entlang der Raumkante (bei `xVonKantenEnde` vom Endpunkt), Höhe über dem
 *    Boden = `bodenY_cm` - y. Eine eigene Wandhöhe (`WandData.hoehe_cm`) steckt damit schon in
 *    der 2D-Fläche (Regel siehe modell/raumdaten.ts); hier wird keine Höhe neu bestimmt.
 *    Wandflächen, die es in `raum.flaechen` gibt, werden gezeigt – auch ohne Raumhöhe
 *    (dann sind es genau die Wände mit eigener Höhe).
 *
 * Koordinaten wie im Vertrag (drei/typen.ts): cm, x/y wie im Grundriss, z nach oben.
 *
 * FOTOS: Entzerrte Fotos einer Fläche (`RaumSzeneOpt.fotos`) liegen als Rechteck in
 * Flächenkoordinaten vor; dessen Ecken gehen mit derselben Abbildung in den Raum und spannen das
 * Bild (`Bild3`) auf, beschnitten auf den Umriss der Fläche ohne Löcher.
 *
 * KENNUNGEN
 *  - Raumszene: Flächen-id = `flaecheKey` ("boden", "decke:<n>", "wand:<wandId>") → `waehleFlaeche(id)`.
 *  - Geschossszene: alle Flächen eines Raums tragen dessen `raumKey` → `waehleRaum(id)`.
 *
 * Diese Datei importiert vom Renderer nur Typen (typen.ts), damit sie ohne Preact in Node läuft.
 */
import { flaecheZuPlan } from "../../../../shared/raum/flaechen.ts";
import { hoeheAnPunkt } from "../../../../shared/raum/profil.ts";
import type { Bild3, Flaeche3, Linie3, Marke3, Szene, V3 } from "../../drei/typen.ts";
import type { FlaecheInfo, RaumInfo } from "../../modell/raumdaten.ts";
import { lochStuecke } from "./zeichenlogik.ts";

type Pkt = { x: number; y: number };

// ---------------------------------------------------------------- Aussehen

/** Deckkraft der Wände: halb durchsichtig, damit man in den Raum sieht. */
export const DECKKRAFT_WAND = 0.5;
/** Deckkraft der Decke, wenn sie gezeigt wird. */
export const DECKKRAFT_DECKE = 0.35;
/** Deckkraft der gewählten Fläche. */
export const DECKKRAFT_GEWAEHLT = 0.85;

const FARBE_BODEN = "var(--faint)";
const FARBE_FLAECHE = "var(--surface)";
const FARBE_GEWAEHLT = "var(--accent-soft)";
const RAND = "var(--muted)";
const RAND_GEWAEHLT = "var(--accent-strong)";

// ---------------------------------------------------------------- Geometrie

/** true, wenn der Raum eine Höhe hat (sonst gibt es nur den Boden). */
export function hatHoehe(raum: RaumInfo): boolean {
  return raum.kennwerte.eckhoehen_cm != null;
}

/** Deckenhöhe an einem Punkt im Grundriss, gerechnet wie in shared/raum. */
function deckenhoehe(raum: RaumInfo, p: Pkt): number {
  return hoeheAnPunkt(raum.daten?.data.deckenprofil ?? null, raum.hoehe_cm ?? 0, p, raum.polygon);
}

/** Höhe z der Ebene durch ein (ebenes) Vieleck an der Stelle (x, y); Normale nach Newell. */
function ebenenHoehe(punkte: readonly V3[]): (p: Pkt) => number {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < punkte.length; i++) {
    const a = punkte[i]!;
    const b = punkte[(i + 1) % punkte.length]!;
    nx += (a.y - b.y) * (a.z + b.z);
    ny += (a.z - b.z) * (a.x + b.x);
    nz += (a.x - b.x) * (a.y + b.y);
    mx += a.x;
    my += a.y;
    mz += a.z;
  }
  const n = Math.max(1, punkte.length);
  mx /= n;
  my /= n;
  mz /= n;
  if (Math.abs(nz) < 1e-9) return () => mz;
  return (p) => mz - (nx * (p.x - mx) + ny * (p.y - my)) / nz;
}

/**
 * Lage einer Fläche im Raum: Umriss und Löcher (Öffnungen, Aussparungen, Inseln) als 3D-Punkte.
 * Punkt i des Umrisses gehört zu Punkt i von `f.polygon`. null, wenn die Fläche nicht
 * dargestellt werden kann (Wand ohne Kante).
 */
export function flaecheImRaum(raum: RaumInfo, f: FlaecheInfo): { punkte: V3[]; loecher: V3[][]; zu: (p: Pkt) => V3 } | null {
  const d = f.detail;
  let zu: (p: Pkt) => V3;
  let punkte: V3[];
  if (d.art === "wand") {
    // Kante der Wandfläche im Grundriss-Koordinatensystem (bei gemessenem Boden dessen Kante).
    const k = { a: d.kanteVon, b: d.kanteBis };
    const l = Math.hypot(k.b.x - k.a.x, k.b.y - k.a.y);
    if (!(l > 1e-9)) return null;
    // Mit Aufmaß sind die Flächenkoordinaten um `versatz` verschoben (shared/raum/flaechen.ts).
    const vx = d.aufmass?.versatz.x ?? 0;
    zu = (p) => {
      const x = p.x - vx;
      const s = (d.xVonKantenEnde ? l - x : x) / l;
      return { x: k.a.x + (k.b.x - k.a.x) * s, y: k.a.y + (k.b.y - k.a.y) * s, z: d.bodenY_cm - p.y };
    };
    punkte = f.polygon.map(zu);
  } else if (d.art === "boden") {
    zu = (p) => ({ ...flaecheZuPlan(d.abbildung, p), z: 0 });
    punkte = f.polygon.map(zu);
  } else {
    punkte = d.grundriss.map((p) => ({ x: p.x, y: p.y, z: deckenhoehe(raum, p) }));
    const z = ebenenHoehe(punkte);
    zu = (p) => {
      const q = flaecheZuPlan(d.abbildung, p);
      return { x: q.x, y: q.y, z: z(q) };
    };
  }
  if (punkte.length < 3) return null;
  // Aussparungen dürfen über die Fläche hinausragen und sich überlappen: für das Bild auf die Fläche
  // beschneiden und entflechten (sonst unverändert), siehe `lochStuecke`.
  const loecher = lochStuecke(f.polygon, f.aussparungenInfo.map((a) => a.punkte)).map((l) => l.map(zu));
  return { punkte, loecher, zu };
}

/** Entzerrtes Foto einer Fläche: Bildadresse und Rechteck in Flächenkoordinaten (cm, y nach unten). */
export interface FotoTextur {
  url: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0…1 */
  deckkraft: number;
}

/** Entzerrte Fotos je `raumKey`, darin je `flaecheKey`. */
export type FotoTexturen = ReadonlyMap<string, ReadonlyMap<string, readonly FotoTextur[]>>;

/** Fotos einer Fläche als Bilder im Raum (Abbildung `zu` aus `flaecheImRaum`). */
export function fotoBilder(g: { punkte: V3[]; loecher: V3[][]; zu: (p: Pkt) => V3 }, fotos: readonly FotoTextur[]): Bild3[] {
  return fotos.map((t) => {
    const o = g.zu({ x: t.x0, y: t.y0 });
    const u = g.zu({ x: t.x1, y: t.y0 });
    const v = g.zu({ x: t.x0, y: t.y1 });
    const b: Bild3 = {
      url: t.url,
      punkte: g.punkte,
      ursprung: o,
      achseU: { x: u.x - o.x, y: u.y - o.y, z: u.z - o.z },
      achseV: { x: v.x - o.x, y: v.y - o.y, z: v.z - o.z },
      deckkraft: t.deckkraft,
    };
    if (g.loecher.length > 0) b.loecher = g.loecher;
    return b;
  });
}

function schwerpunkt(p: readonly Pkt[]): Pkt {
  let a = 0;
  let x = 0;
  let y = 0;
  for (let i = 0; i < p.length; i++) {
    const u = p[i]!;
    const v = p[(i + 1) % p.length]!;
    const k = u.x * v.y - v.x * u.y;
    a += k;
    x += (u.x + v.x) * k;
    y += (u.y + v.y) * k;
  }
  if (Math.abs(a) < 1e-9) {
    const n = Math.max(1, p.length);
    return { x: p.reduce((s, q) => s + q.x, 0) / n, y: p.reduce((s, q) => s + q.y, 0) / n };
  }
  return { x: x / (3 * a), y: y / (3 * a) };
}

// ---------------------------------------------------------------- Szenen

export interface RaumSzeneOpt {
  /** `flaecheKey` der gewählten Fläche; sie wird hervorgehoben und immer gezeigt. */
  gewaehlteFlaeche?: string | null;
  /** true = Deckenflächen weglassen (nur ihr Umriss bleibt als Linie). Vorgabe false. */
  deckeAusblenden?: boolean;
  /** Entzerrte Fotos je `flaecheKey`; sie liegen auf ihrer Fläche (nicht auf ausgeblendeten Decken). */
  fotos?: ReadonlyMap<string, readonly FotoTextur[]>;
}

/**
 * Ein Raum als Körper: Boden, Wände, Decke(n); Öffnungen und Aussparungen als Löcher.
 * Fehlt die Raumhöhe, kommen nur der Boden und Wände mit eigener Wandhöhe (nichts wird angenommen).
 */
export function baueRaumSzene(raum: RaumInfo, opt: RaumSzeneOpt = {}): Szene {
  const flaechen: Flaeche3[] = [];
  const linien: Linie3[] = [];
  const bilder: Bild3[] = [];
  const mitHoehe = hatHoehe(raum);
  for (const f of raum.flaechen) {
    if (f.art === "decke" && !mitHoehe) continue;
    const g = flaecheImRaum(raum, f);
    if (!g) continue;
    const gewaehlt = f.flaecheKey === opt.gewaehlteFlaeche;
    if (f.art === "decke" && opt.deckeAusblenden && !gewaehlt) {
      // Nur der Umriss: so bleiben First und Knicke sichtbar, ohne den Blick in den Raum zu versperren.
      linien.push({ punkte: [...g.punkte, g.punkte[0]!], farbe: RAND, breite_px: 1, gestrichelt: true, stumm: true });
      continue;
    }
    const fl: Flaeche3 = {
      id: f.flaecheKey,
      punkte: g.punkte,
      fuellung: gewaehlt ? FARBE_GEWAEHLT : f.art === "boden" ? FARBE_BODEN : FARBE_FLAECHE,
      rand: gewaehlt ? RAND_GEWAEHLT : RAND,
      deckkraft: gewaehlt ? DECKKRAFT_GEWAEHLT : f.art === "boden" ? 1 : f.art === "wand" ? DECKKRAFT_WAND : DECKKRAFT_DECKE,
    };
    if (g.loecher.length > 0) fl.loecher = g.loecher;
    flaechen.push(fl);
    const fotos = opt.fotos?.get(f.flaecheKey);
    if (fotos?.length) bilder.push(...fotoBilder(g, fotos));
  }
  return bilder.length > 0 ? { flaechen, linien, marken: [], bilder } : { flaechen, linien, marken: [] };
}

/**
 * Alle Räume (eines Geschosses) als oben offene Körper: Boden und Wände, ohne Decke.
 * Jede Fläche trägt den `raumKey` ihres Raums; je Raum eine Marke mit dem Namen.
 * Räume ohne Höhe erscheinen als Boden, dazu nur Wände mit eigener Wandhöhe.
 */
export function baueGeschossSzene(raeume: readonly RaumInfo[], fotos?: FotoTexturen): Szene {
  const flaechen: Flaeche3[] = [];
  const marken: Marke3[] = [];
  const bilder: Bild3[] = [];
  for (const raum of raeume) {
    for (const f of raum.flaechen) {
      if (f.art === "decke") continue;
      const g = flaecheImRaum(raum, f);
      if (!g) continue;
      const fl: Flaeche3 = {
        id: raum.raumKey,
        punkte: g.punkte,
        fuellung: f.art === "boden" ? FARBE_BODEN : FARBE_FLAECHE,
        rand: RAND,
        deckkraft: f.art === "boden" ? 1 : DECKKRAFT_WAND,
      };
      if (g.loecher.length > 0) fl.loecher = g.loecher;
      flaechen.push(fl);
      const t = fotos?.get(raum.raumKey)?.get(f.flaecheKey);
      if (t?.length) bilder.push(...fotoBilder(g, t));
    }
    if (raum.polygon.length >= 3) {
      const s = schwerpunkt(raum.polygon);
      marken.push({ id: raum.raumKey, ort: { x: s.x, y: s.y, z: 0 }, farbe: "var(--ink)", radius_px: 0, text: raum.name });
    }
  }
  return bilder.length > 0 ? { flaechen, linien: [], marken, bilder } : { flaechen, linien: [], marken };
}

/**
 * Nur die Fotos der Räume, ohne Flächen (Unterlage z. B. in der Installation). Wie in der
 * Geschossansicht ohne Decken: von oben würden sie den Blick auf Leitungen verdecken.
 */
export function fotoSzene(raeume: readonly RaumInfo[], fotos: FotoTexturen): Szene {
  const bilder: Bild3[] = [];
  for (const raum of raeume) {
    const je = fotos.get(raum.raumKey);
    if (!je) continue;
    for (const f of raum.flaechen) {
      if (f.art === "decke") continue;
      const t = je.get(f.flaecheKey);
      if (!t?.length) continue;
      const g = flaecheImRaum(raum, f);
      if (g) bilder.push(...fotoBilder(g, t));
    }
  }
  return { flaechen: [], linien: [], marken: [], bilder };
}
