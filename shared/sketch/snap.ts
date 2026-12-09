/**
 * Fang: Aus der Cursorlage wird der Punkt, der gesetzt würde, plus die Art
 * des Fangs (für die Anzeige und für automatische Bedingungen).
 *
 * Rangfolge (der erste Treffer gewinnt):
 *   1. Endpunkt       vorhandener Punkt innerhalb des Fangradius
 *   2. Mittelpunkt    Mitte einer Linie
 *   3. Linie          Fußpunkt auf einer Linie ("Wandkante"); läuft die
 *                     gerasterte Winkelrichtung vom Startpunkt oder eine
 *                     Fluchtlinie nahe am Cursor über die Linie, wird deren
 *                     Schnittpunkt genommen
 *   4. Flucht         gleiche x- oder y-Lage wie ein vorhandener Punkt
 *                     (senkrecht/waagrecht dazu); beide Achsen unabhängig
 *   5. Winkel         Richtung vom Startpunkt rastet auf 15°-Schritte;
 *                     die Länge rastet dabei auf das Raster
 *   6. Raster         Standard 10 cm
 *   sonst "kein"      der Cursor selbst
 *
 * Der Fangradius ist in cm (Modell). Die Oberfläche rechnet ihn aus Pixeln
 * um, z. B. 10 px / Zoom. Mit `aktiv: false` (Alt-Taste) ist alles aus.
 * Winkel: 0° = rechts, +90° = unten (y zeigt nach unten).
 */
import { abstand, add, mul, normWinkel, projektionAufStrecke, richtung, richtungGrad, schnittGeraden, sub } from "./geometry.ts";
import type { Vec } from "./geometry.ts";
import type { Sketch } from "./sketch.ts";
import { linieEnden } from "./sketch.ts";

export type FangArt = "kein" | "raster" | "endpunkt" | "mittelpunkt" | "linie" | "flucht" | "winkel";

export interface FangOptionen {
  /** false = Fang ausgesetzt. Standard true. */
  aktiv?: boolean;
  /** Rasterweite in cm, Standard 10. */
  raster_cm?: number;
  /** Fangradius in cm, Standard 8. */
  radius_cm?: number;
  /** Winkelschritt in Grad, Standard 15. */
  winkelSchritt_grad?: number;
  /** Höchste Abweichung in Grad, bis zu der der Winkel rastet, Standard 4. */
  winkelToleranz_grad?: number;
  raster?: boolean;
  endpunkte?: boolean;
  mittelpunkte?: boolean;
  linien?: boolean;
  fluchten?: boolean;
  winkel?: boolean;
}

export interface FangKontext {
  punkte: readonly { id: string; x: number; y: number }[];
  linien: readonly { id: string; a: Vec; b: Vec }[];
  /** Startpunkt der Linie, die gerade gezeichnet wird (für Winkelfang und Fluchten). */
  start?: Vec;
}

export interface FangErgebnis {
  punkt: Vec;
  art: FangArt;
  /** Bei "endpunkt": der getroffene Punkt. */
  punktId?: string;
  /** Bei "linie" und "mittelpunkt": die getroffene Linie. */
  linieId?: string;
  /** Lage auf der Linie, 0 = a, 1 = b. */
  t?: number;
  /** Punkt, zu dem die x-Lage fluchtet (senkrecht darüber/darunter). */
  fluchtXPunktId?: string;
  /** Punkt, zu dem die y-Lage fluchtet (waagrecht daneben). */
  fluchtYPunktId?: string;
  /** Gerasteter Richtungswinkel vom Startpunkt in Grad. */
  winkel_grad?: number;
  /** Hilfslinien für die Anzeige (Fluchten, Winkelstrahl). */
  hilfslinien: [Vec, Vec][];
}

export const STANDARD_FANG: Required<FangOptionen> = {
  aktiv: true,
  raster_cm: 10,
  radius_cm: 8,
  winkelSchritt_grad: 15,
  winkelToleranz_grad: 4,
  raster: true,
  endpunkte: true,
  mittelpunkte: true,
  linien: true,
  fluchten: true,
  winkel: true,
};

const runde = (w: number, schritt: number): number => (schritt > 0 ? Math.round(w / schritt) * schritt : w);

/** Auf das Raster runden. */
export function fangeRaster(p: Vec, raster_cm = 10): Vec {
  return { x: runde(p.x, raster_cm), y: runde(p.y, raster_cm) };
}

/**
 * Winkelfang relativ zum Startpunkt: Richtung auf den Winkelschritt, Länge
 * auf das Raster. Liefert null, wenn die Richtung weiter als die Toleranz
 * vom nächsten Schritt abweicht.
 */
export function fangeWinkel(cursor: Vec, start: Vec, opt?: FangOptionen): { punkt: Vec; winkel_grad: number } | null {
  const o = { ...STANDARD_FANG, ...opt };
  const d = sub(cursor, start);
  const lang = Math.hypot(d.x, d.y);
  if (lang < 1e-9) return null;
  const w = richtungGrad(d);
  const gerastet = runde(w, o.winkelSchritt_grad);
  if (Math.abs(normWinkel(w - gerastet)) > o.winkelToleranz_grad) return null;
  const e = richtung(gerastet);
  // Länge = Projektion des Cursors auf den Strahl, auf das Raster gerundet.
  let l = d.x * e.x + d.y * e.y;
  if (o.raster) l = runde(l, o.raster_cm);
  return { punkt: add(start, mul(e, l)), winkel_grad: normWinkel(gerastet) };
}

/** Fang ausführen. */
export function fange(cursor: Vec, kontext: FangKontext, opt?: FangOptionen): FangErgebnis {
  const o = { ...STANDARD_FANG, ...opt };
  if (!o.aktiv) return { punkt: { ...cursor }, art: "kein", hilfslinien: [] };
  const r = o.radius_cm;

  if (o.endpunkte) {
    let best: { id: string; x: number; y: number } | undefined;
    let bestD = r;
    for (const p of kontext.punkte) {
      const d = abstand(cursor, p);
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) return { punkt: { x: best.x, y: best.y }, art: "endpunkt", punktId: best.id, hilfslinien: [] };
  }

  if (o.mittelpunkte) {
    let best: { id: string; m: Vec } | undefined;
    let bestD = r;
    for (const l of kontext.linien) {
      const m = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
      const d = abstand(cursor, m);
      if (d <= bestD) {
        bestD = d;
        best = { id: l.id, m };
      }
    }
    if (best) return { punkt: best.m, art: "mittelpunkt", linieId: best.id, t: 0.5, hilfslinien: [] };
  }

  const winkel = o.winkel && kontext.start ? fangeWinkel(cursor, kontext.start, o) : null;

  // Fluchten: nächste x- und y-Lage vorhandener Punkte (und des Startpunkts).
  let fx: { id?: string; wert: number; von: Vec } | undefined;
  let fy: { id?: string; wert: number; von: Vec } | undefined;
  if (o.fluchten) {
    let dx = r;
    let dy = r;
    const kandidaten: { id?: string; x: number; y: number }[] = [...kontext.punkte];
    if (kontext.start) kandidaten.push({ x: kontext.start.x, y: kontext.start.y });
    for (const p of kandidaten) {
      const ax = Math.abs(cursor.x - p.x);
      const ay = Math.abs(cursor.y - p.y);
      if (ax <= dx) {
        dx = ax;
        fx = { wert: p.x, von: { x: p.x, y: p.y } };
        if (p.id !== undefined) fx.id = p.id;
      }
      if (ay <= dy) {
        dy = ay;
        fy = { wert: p.y, von: { x: p.x, y: p.y } };
        if (p.id !== undefined) fy.id = p.id;
      }
    }
  }

  if (o.linien) {
    let best: { id: string; a: Vec; b: Vec; punkt: Vec; t: number } | undefined;
    let bestD = r;
    for (const l of kontext.linien) {
      const pr = projektionAufStrecke(cursor, l.a, l.b);
      if (pr.abstand <= bestD) {
        bestD = pr.abstand;
        best = { id: l.id, a: l.a, b: l.b, punkt: pr.punkt, t: pr.t };
      }
    }
    if (best) {
      const aus: FangErgebnis = { punkt: best.punkt, art: "linie", linieId: best.id, t: best.t, hilfslinien: [] };
      // Verfeinern: Schnitt der Linie mit dem Winkelstrahl oder einer Fluchtlinie, wenn er nahe am Cursor liegt.
      const versuche: { von: Vec; bis: Vec; setze: () => void }[] = [];
      if (winkel && kontext.start) {
        versuche.push({ von: kontext.start, bis: winkel.punkt, setze: () => (aus.winkel_grad = winkel.winkel_grad) });
      }
      if (fx) {
        const f = fx;
        versuche.push({ von: f.von, bis: { x: f.wert, y: f.von.y + 1 }, setze: () => f.id !== undefined && (aus.fluchtXPunktId = f.id) });
      }
      if (fy) {
        const f = fy;
        versuche.push({ von: f.von, bis: { x: f.von.x + 1, y: f.wert }, setze: () => f.id !== undefined && (aus.fluchtYPunktId = f.id) });
      }
      for (const v of versuche) {
        const s = schnittGeraden(best.a, best.b, v.von, v.bis);
        if (s && s.t >= 0 && s.t <= 1 && abstand(s.punkt, cursor) <= r) {
          aus.punkt = s.punkt;
          aus.t = s.t;
          aus.hilfslinien.push([v.von, s.punkt]);
          v.setze();
          break;
        }
      }
      return aus;
    }
  }

  if (fx || fy) {
    const punkt = { x: fx ? fx.wert : cursor.x, y: fy ? fy.wert : cursor.y };
    if (o.raster) {
      if (!fx) punkt.x = runde(punkt.x, o.raster_cm);
      if (!fy) punkt.y = runde(punkt.y, o.raster_cm);
    }
    const aus: FangErgebnis = { punkt, art: "flucht", hilfslinien: [] };
    if (fx) {
      if (fx.id !== undefined) aus.fluchtXPunktId = fx.id;
      aus.hilfslinien.push([fx.von, punkt]);
    }
    if (fy) {
      if (fy.id !== undefined) aus.fluchtYPunktId = fy.id;
      aus.hilfslinien.push([fy.von, punkt]);
    }
    if (kontext.start) aus.winkel_grad = richtungGrad(sub(punkt, kontext.start));
    return aus;
  }

  if (winkel && kontext.start) {
    return { punkt: winkel.punkt, art: "winkel", winkel_grad: winkel.winkel_grad, hilfslinien: [[kontext.start, winkel.punkt]] };
  }

  if (o.raster) return { punkt: fangeRaster(cursor, o.raster_cm), art: "raster", hilfslinien: [] };
  return { punkt: { ...cursor }, art: "kein", hilfslinien: [] };
}

/**
 * Fangkontext aus der Skizze. `ohne` nimmt Punkte und Linien aus (z. B. den
 * Punkt, der gerade gezogen wird, und die Linien daran).
 */
export function fangKontext(s: Sketch, start?: Vec, ohne?: ReadonlySet<string>): FangKontext {
  const punkte: { id: string; x: number; y: number }[] = [];
  for (const p of s.punkte.values()) if (!ohne?.has(p.id)) punkte.push({ id: p.id, x: p.data.x, y: p.data.y });
  const linien: { id: string; a: Vec; b: Vec }[] = [];
  for (const l of s.linien.values()) {
    if (ohne?.has(l.id) || ohne?.has(l.data.a) || ohne?.has(l.data.b)) continue;
    const e = linieEnden(s, l.id);
    if (e) linien.push({ id: l.id, a: e.a, b: e.b });
  }
  const k: FangKontext = { punkte, linien };
  if (start) k.start = start;
  return k;
}
