/**
 * Platten einer Fläche berechnen – EINFACHES RASTER.
 *
 * Dieses Verfahren legt ein festes Raster (freier Winkel, Startpunkt, Fuge, fester Verband) und
 * schneidet jede Platte exakt an der Kontur. Es kennt keinen Mindestversatz, keine Optimierung
 * und keine Leisten. Das Standardverfahren für Platten ist die System-Verlegung in
 * `./system/` (übernommen aus dem früheren eigenen Planer planer.html). Das einfache Raster bleibt für Beläge
 * mit Fuge, schräge Verlegung und bestehende Pläne.
 *
 * Raster: Die u-Achse läuft entlang der Verlegerichtung (`winkel_grad` gegen
 * die x-Achse der Fläche), v quer dazu. Die Platte Reihe j, Spalte i liegt bei
 *   u = i · (l + Fuge) + Reihenversatz(j),  v = j · (b + Fuge)
 * gemessen ab dem Startpunkt, verschoben um versatz_x_mm (entlang u) und
 * versatz_y_mm (entlang v).
 * Reihenversatz: kreuz 0; halb (j mod 2)·½; drittel (j mod 3)·⅓ der Teilung;
 * frei j · reihenversatz_mm; wild: Die Reihe beginnt am linken Rand der
 * Fläche mit dem Reststück der vorigen Reihe (Plattenlänge − letzter
 * Zuschnitt − Sägeschnitt; ist es kürzer als minRest_mm, beginnt eine ganze
 * Platte). Bei "wild" gilt je Reihe die gesamte Ausdehnung der Fläche in
 * diesem Streifen (Näherung bei Aussparungen und mehrteiligen Reihen).
 *
 * Randabstand: Außenrand nach innen, Aussparungen nach außen versetzt (auf
 * Gehrung). Exakt für konvexe Flächen und solange der Abstand klein gegen
 * die Abmessungen ist, sonst Näherung mit Hinweis (siehe poly.ts).
 *
 * Schneiden: jede Platte gegen Fläche und Aussparungen, Verfahren siehe
 * poly.ts (`schneide`). Eine Platte kann in mehrere Teilstücke zerfallen.
 */
import type { VerlegeEinstellungen } from "./model.ts";
import {
  type Flaeche,
  type Pt,
  PUNKT_EPS,
  ausRaster,
  flaecheMitRandabstand,
  flaecheNetto_cm2,
  inRaster,
  punktInFlaeche,
  rahmenVon,
  schneide,
  streckeTrifftRahmen,
  stueckFlaeche,
} from "./poly.ts";

export interface PlattenStueck {
  /** Eindeutig innerhalb des Layouts: "r{reihe}s{spalte}t{teil}". */
  id: string;
  reihe: number;
  spalte: number;
  /** Laufende Nummer, falls eine Platte in mehrere Teilstücke zerfällt (sonst 0). */
  teil: number;
  /** Umriss in Flächenkoordinaten (cm), für SVG. */
  punkte: Pt[];
  /** Löcher im Teilstück (Aussparung mitten in der Platte). */
  loecher: Pt[][];
  /** true = ganze Platte, false = Zuschnitt. */
  ganz: boolean;
  /** Umschriebenes Rechteck im Plattenkoordinatensystem: entlang der Plattenlänge × entlang der Plattenbreite. */
  laenge_mm: number;
  breite_mm: number;
  flaeche_cm2: number;
  /** Zuschnitt, dessen Länge oder Breite unter minRest_mm liegt. */
  zuKlein: boolean;
}

export interface VerlegeKennzahlen {
  ganze: number;
  zuschnitte: number;
  /** Davon als zu klein markiert. */
  zuKlein: number;
  /** Anzahl berührter Rasterplatten (eine Platte mit zwei Teilstücken zählt einmal). */
  platten: number;
  /** Mit Platten belegte Fläche. */
  verlegt_m2: number;
  /** Nettofläche (Außenrand minus Aussparungen), ohne Randabstand. */
  flaeche_m2: number;
  /** Fläche innerhalb des Randabstands. */
  belegbar_m2: number;
  /** Anteil der Fugen an der belegbaren Fläche in %. */
  fugenanteil_prozent: number;
}

export type LayoutStatus = "ok" | "format-fehlt" | "flaeche-leer" | "zu-viele-platten";

export interface VerlegeLayout {
  status: LayoutStatus;
  /** Bei status ≠ "ok": Klartext. */
  grund: string | null;
  stuecke: PlattenStueck[];
  kennzahlen: VerlegeKennzahlen;
  /** Fläche nach Abzug des Randabstands (zum Einzeichnen). */
  belegbar: Flaeche;
  hinweise: string[];
}

/** Obergrenze für Rasterplätze, damit ein Tippfehler (Platte 1 mm) den Browser nicht einfriert. */
export const MAX_RASTERPLAETZE = 250_000;
/** Teilstücke unter dieser Fläche (cm²) gelten als Rechenrest und entfallen. */
export const MIN_STUECK_CM2 = 0.01;

const mod = (a: number, n: number): number => ((a % n) + n) % n;
const rund = (x: number): number => Math.round(x * 1000) / 1000;

function leer(status: LayoutStatus, grund: string, flaeche_m2 = 0): VerlegeLayout {
  return {
    status,
    grund,
    stuecke: [],
    kennzahlen: {
      ganze: 0,
      zuschnitte: 0,
      zuKlein: 0,
      platten: 0,
      verlegt_m2: 0,
      flaeche_m2,
      belegbar_m2: 0,
      fugenanteil_prozent: 0,
    },
    belegbar: { punkte: [], aussparungen: [] },
    hinweise: [],
  };
}

export function berechneLayout(flaeche: Flaeche, e: VerlegeEinstellungen): VerlegeLayout {
  const l = e.l_mm / 10;
  const b = e.b_mm / 10;
  if (!(l > 0) || !(b > 0) || !Number.isFinite(l) || !Number.isFinite(b)) {
    return leer("format-fehlt", "Format fehlt – bitte Plattenlänge und -breite eingeben");
  }
  if (flaeche.punkte.length < 3) return leer("flaeche-leer", "Die Fläche hat keine Kontur");
  const fuge = Math.max(0, e.fuge_mm || 0) / 10;
  const pu = l + fuge;
  const pv = b + fuge;
  const hinweise: string[] = [];
  const flaeche_m2 = flaecheNetto_cm2(flaeche) / 1e4;

  const rand = flaecheMitRandabstand(flaeche, Math.max(0, e.randabstand_mm || 0) / 10);
  if (rand.leer) return leer("flaeche-leer", "Nach Abzug des Randabstands bleibt keine Fläche", flaeche_m2);
  if (!rand.exakt) hinweise.push("Randabstand ist an dieser Kontur nur genähert (Abstand groß gegen die Form)");
  const belegbar = rand.flaeche;

  // In Rasterkoordinaten umrechnen.
  const du = (e.versatz_x_mm || 0) / 10;
  const dv = (e.versatz_y_mm || 0) / 10;
  const w = e.winkel_grad || 0;
  const hin = (p: Pt): Pt => {
    const q = inRaster(p, e.start, w);
    return { x: q.x - du, y: q.y - dv };
  };
  const zurueck = (p: Pt): Pt => ausRaster({ x: p.x + du, y: p.y + dv }, e.start, w);
  const fr: Flaeche = { punkte: belegbar.punkte.map(hin), aussparungen: belegbar.aussparungen.map((a) => a.map(hin)) };
  const rahmen = rahmenVon(fr.punkte);

  const kanten: [Pt, Pt][] = [];
  for (const ring of [fr.punkte, ...fr.aussparungen]) {
    for (let i = 0; i < ring.length; i++) kanten.push([ring[i]!, ring[(i + 1) % ring.length]!]);
  }

  const jMin = Math.floor((rahmen.y0 - b) / pv);
  const jMax = Math.ceil(rahmen.y1 / pv);
  const spalten = Math.ceil((rahmen.x1 - rahmen.x0) / pu) + 2;
  if ((jMax - jMin + 1) * spalten > MAX_RASTERPLAETZE) {
    return leer("zu-viele-platten", "Zu viele Platten für diese Fläche – bitte das Format prüfen", flaeche_m2);
  }

  const stuecke: PlattenStueck[] = [];
  let ganze = 0;
  let zuschnitte = 0;
  let zuKlein = 0;
  let platten = 0;
  let verlegt = 0;
  const minRest = Math.max(0, e.minRest_mm || 0);
  const vollFlaeche = l * b;
  let wildRest = 0; // cm, Reststück für den Anfang der nächsten Reihe

  for (let j = jMin; j <= jMax; j++) {
    const v0 = j * pv;
    const v1 = v0 + b;
    if (v1 <= rahmen.y0 + PUNKT_EPS || v0 >= rahmen.y1 - PUNKT_EPS) continue;
    const band = { x0: rahmen.x0 - 1, y0: v0, x1: rahmen.x1 + 1, y1: v1 };
    const reihenKanten = kanten.filter(([p, q]) => streckeTrifftRahmen(p, q, band));

    let off: number;
    let uA = rahmen.x0;
    let uE = rahmen.x1;
    if (e.verband === "wild") {
      // Ausdehnung der Fläche in diesem Streifen.
      const teile = schneide(fr, [
        { x: band.x0, y: v0 },
        { x: band.x1, y: v0 },
        { x: band.x1, y: v1 },
        { x: band.x0, y: v1 },
      ]);
      if (teile.length === 0) continue;
      const r = rahmenVon(teile.flatMap((t) => t.punkte));
      uA = r.x0;
      uE = r.x1;
      off = wildRest > 0 ? uA + wildRest - l : uA;
      // Reststück dieser Reihe für die nächste bestimmen.
      const k = Math.max(0, Math.ceil((uE - PUNKT_EPS - off) / pu) - 1);
      const schnitt = uE - (off + k * pu);
      let rest = schnitt >= l - PUNKT_EPS ? 0 : l - schnitt - Math.max(0, e.saegeschnitt_mm || 0) / 10;
      if (rest * 10 < Math.max(minRest, 0.01)) rest = 0;
      wildRest = rest;
    } else if (e.verband === "halb") off = (mod(j, 2) * pu) / 2;
    else if (e.verband === "drittel") off = (mod(j, 3) * pu) / 3;
    else if (e.verband === "frei") off = mod((j * (e.reihenversatz_mm || 0)) / 10, pu);
    else off = 0;

    const iMin = Math.floor((uA - off - l) / pu);
    const iMax = Math.ceil((uE - off) / pu);
    for (let i = iMin; i <= iMax; i++) {
      const u0 = off + i * pu;
      const u1 = u0 + l;
      if (u1 <= uA + PUNKT_EPS || u0 >= uE - PUNKT_EPS) continue;
      const r = { x0: u0, y0: v0, x1: u1, y1: v1 };
      const rechteck: Pt[] = [
        { x: u0, y: v0 },
        { x: u1, y: v0 },
        { x: u1, y: v1 },
        { x: u0, y: v1 },
      ];
      let teile: { punkte: Pt[]; loecher: Pt[][]; flaeche: number }[];
      if (!reihenKanten.some(([p, q]) => streckeTrifftRahmen(p, q, r))) {
        // Keine Kante in der Nähe: ganz drin oder ganz draußen.
        if (!punktInFlaeche({ x: (u0 + u1) / 2, y: (v0 + v1) / 2 }, fr)) continue;
        teile = [{ punkte: rechteck, loecher: [], flaeche: vollFlaeche }];
      } else {
        teile = schneide(fr, rechteck)
          .map((s) => ({ punkte: s.punkte, loecher: s.loecher, flaeche: stueckFlaeche(s) }))
          .filter((s) => s.flaeche >= MIN_STUECK_CM2);
      }
      if (teile.length === 0) continue;
      platten++;
      teile.forEach((t, n) => {
        const istGanz = t.loecher.length === 0 && t.flaeche >= vollFlaeche - Math.max(1e-6 * vollFlaeche, 1e-6);
        const rb = rahmenVon(t.punkte);
        const laenge_mm = istGanz ? rund(e.l_mm) : rund((rb.x1 - rb.x0) * 10);
        const breite_mm = istGanz ? rund(e.b_mm) : rund((rb.y1 - rb.y0) * 10);
        const klein = !istGanz && minRest > 0 && (laenge_mm < minRest - 1e-6 || breite_mm < minRest - 1e-6);
        if (istGanz) ganze++;
        else zuschnitte++;
        if (klein) zuKlein++;
        verlegt += t.flaeche;
        stuecke.push({
          id: `r${j}s${i}t${n}`,
          reihe: j,
          spalte: i,
          teil: n,
          punkte: t.punkte.map(zurueck),
          loecher: t.loecher.map((x) => x.map(zurueck)),
          ganz: istGanz,
          laenge_mm,
          breite_mm,
          flaeche_cm2: t.flaeche,
          zuKlein: klein,
        });
      });
    }
  }

  const belegbar_cm2 = flaecheNetto_cm2(belegbar);
  return {
    status: "ok",
    grund: null,
    stuecke,
    kennzahlen: {
      ganze,
      zuschnitte,
      zuKlein,
      platten,
      verlegt_m2: verlegt / 1e4,
      flaeche_m2,
      belegbar_m2: belegbar_cm2 / 1e4,
      fugenanteil_prozent: belegbar_cm2 > 0 ? Math.max(0, ((belegbar_cm2 - verlegt) / belegbar_cm2) * 100) : 0,
    },
    belegbar,
    hinweise,
  };
}
