/**
 * Lattung und Profile im Raster: parallele Achsen im Achsabstand unter einem
 * Winkel, gegen die Fläche (mit Aussparungen) geschnitten.
 *
 * Die erste Achse läuft durch den Startpunkt (plus `versatz_mm` quer zur
 * Lattenrichtung). Eine Achse, die genau auf dem Rand der Fläche liegt,
 * zählt mit. Gerechnet wird mit Achslinien; der Lattenquerschnitt bleibt
 * unberücksichtigt.
 *
 * Lieferlängen (nur wenn `lieferlaenge_mm` angegeben ist), Verfahren
 * "längste zuerst, erste passende Stange":
 *  - Stoßen nicht erlaubt: Jedes Einzelstück muss aus einer Stange kommen.
 *    Stücke, die länger als die Lieferlänge sind, werden gemeldet; dann gibt
 *    es keine Stückzahl.
 *  - Stoßen erlaubt: Stücke über Lieferlänge werden in ganze Stangen und ein
 *    Endstück geteilt.
 *  Abschnitte einer Stange werden für kürzere Stücke weiterverwendet; je
 *  Schnitt geht der Sägeschnitt ab.
 */
import { type Flaeche, type Pt, ausRaster, flaecheMitRandabstand, inRaster, linieInFlaeche, rahmenVon } from "./poly.ts";

export interface LattungEinstellungen {
  achsabstand_mm: number;
  /** Richtung der Latten gegen die x-Achse der Fläche (von +x nach +y). */
  winkel_grad: number;
  /** Durch diesen Punkt (cm) läuft die erste Achse. Vorgabe (0,0). */
  start?: Pt;
  /** Verschiebung des Rasters quer zur Lattenrichtung. */
  versatz_mm?: number;
  /** Abstand der Lattenenden und der Randachsen vom Rand der Fläche. */
  randabstand_mm?: number;
  /** Lieferlänge einer Stange; null/fehlend = kein Bedarf in Stück. */
  lieferlaenge_mm?: number | null;
  /** Dürfen Latten in der Länge gestoßen werden? */
  stossen?: boolean;
  saegeschnitt_mm?: number;
}

export interface LattenStueck {
  /** Nummer der Achse im Raster (0 = durch den Startpunkt). */
  achse: number;
  /** Anfang und Ende in Flächenkoordinaten (cm), für SVG. */
  von: Pt;
  bis: Pt;
  laenge_mm: number;
}

export interface LieferBedarf {
  lieferlaenge_mm: number;
  /** Benötigte Stangen; null, wenn Stücke zu lang sind und nicht gestoßen werden darf. */
  stueck: number | null;
  /** Eingekaufte Länge minus verbaute Länge. */
  verschnitt_m: number | null;
  verschnitt_prozent: number | null;
  /** Längen der Stücke, die länger als die Lieferlänge sind (nur ohne Stoßen). */
  zuLang_mm: number[];
  /** Anzahl der Stöße (nur mit Stoßen). */
  stoesse: number;
}

export interface LattungErgebnis {
  status: "ok" | "achsabstand-fehlt" | "flaeche-leer";
  grund: string | null;
  stuecke: LattenStueck[];
  anzahl: number;
  gesamtlaenge_m: number;
  /** Bedarf an Lieferlängen; null, wenn keine Lieferlänge angegeben ist. */
  bedarf: LieferBedarf | null;
}

const rund = (x: number): number => Math.round(x * 1000) / 1000;

export function berechneLattung(flaeche: Flaeche, e: LattungEinstellungen): LattungErgebnis {
  const leer = (status: LattungErgebnis["status"], grund: string): LattungErgebnis => ({
    status,
    grund,
    stuecke: [],
    anzahl: 0,
    gesamtlaenge_m: 0,
    bedarf: null,
  });
  const a = e.achsabstand_mm / 10;
  if (!(a > 0) || !Number.isFinite(a)) return leer("achsabstand-fehlt", "Achsabstand fehlt");
  const rand = flaecheMitRandabstand(flaeche, Math.max(0, e.randabstand_mm ?? 0) / 10);
  if (rand.leer || rand.flaeche.punkte.length < 3) return leer("flaeche-leer", "Keine Fläche");
  const start = e.start ?? { x: 0, y: 0 };
  const w = e.winkel_grad || 0;
  const dv = (e.versatz_mm ?? 0) / 10;
  const hin = (p: Pt): Pt => {
    const q = inRaster(p, start, w);
    return { x: q.x, y: q.y - dv };
  };
  const fr: Flaeche = {
    punkte: rand.flaeche.punkte.map(hin),
    aussparungen: rand.flaeche.aussparungen.map((r) => r.map(hin)),
  };
  const r = rahmenVon(fr.punkte);
  const stuecke: LattenStueck[] = [];
  let summe_mm = 0;
  const kMin = Math.ceil((r.y0 - 1e-6) / a);
  const kMax = Math.floor((r.y1 + 1e-6) / a);
  for (let k = kMin; k <= kMax; k++) {
    const c = k * a;
    for (const [x0, x1] of linieInFlaeche(fr, c)) {
      const laenge_mm = rund((x1 - x0) * 10);
      if (laenge_mm <= 0.01) continue;
      summe_mm += laenge_mm;
      stuecke.push({
        achse: k,
        von: ausRaster({ x: x0, y: c + dv }, start, w),
        bis: ausRaster({ x: x1, y: c + dv }, start, w),
        laenge_mm,
      });
    }
  }
  const bedarf =
    e.lieferlaenge_mm != null && e.lieferlaenge_mm > 0
      ? lieferBedarf(
          stuecke.map((s) => s.laenge_mm),
          e.lieferlaenge_mm,
          e.stossen ?? false,
          Math.max(0, e.saegeschnitt_mm ?? 0),
        )
      : null;
  return { status: "ok", grund: null, stuecke, anzahl: stuecke.length, gesamtlaenge_m: summe_mm / 1000, bedarf };
}

/** Bedarf an Stangen einer Lieferlänge für eine Liste von Einzellängen (mm). Verfahren siehe Kopf der Datei. */
export function lieferBedarf(
  laengen_mm: readonly number[],
  lieferlaenge_mm: number,
  stossen: boolean,
  saegeschnitt_mm = 0,
): LieferBedarf {
  const L = lieferlaenge_mm;
  const TOL = 1e-6;
  const gesamt = laengen_mm.reduce((s, x) => s + x, 0);
  const zuLang = laengen_mm.filter((x) => x > L + TOL);
  if (!stossen && zuLang.length > 0) {
    return { lieferlaenge_mm: L, stueck: null, verschnitt_m: null, verschnitt_prozent: null, zuLang_mm: zuLang, stoesse: 0 };
  }
  let stangen = 0;
  let stoesse = 0;
  const teile: number[] = [];
  for (const x of laengen_mm) {
    if (x > L + TOL) {
      const voll = Math.floor((x + TOL) / L);
      const rest = x - voll * L;
      stangen += voll;
      if (rest > TOL) {
        teile.push(rest);
        stoesse += voll;
      } else stoesse += voll - 1;
    } else teile.push(x);
  }
  teile.sort((p, q) => q - p);
  const offen: number[] = []; // Restlängen angefangener Stangen
  for (const t of teile) {
    const i = offen.findIndex((r) => t <= r + TOL);
    if (i >= 0) offen[i] = offen[i]! - t - saegeschnitt_mm;
    else {
      stangen++;
      offen.push(L - t - saegeschnitt_mm);
    }
  }
  const verschnitt_mm = stangen * L - gesamt;
  return {
    lieferlaenge_mm: L,
    stueck: stangen,
    verschnitt_m: verschnitt_mm / 1000,
    verschnitt_prozent: gesamt > 0 ? (verschnitt_mm / gesamt) * 100 : 0,
    zuLang_mm: [],
    stoesse,
  };
}
