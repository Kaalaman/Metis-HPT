/**
 * System-Verlegung: Plattenreihen mit Mindestversatz, Reststück-Weiterverwendung, Optimierung
 * und – je nach System – Leisten zwischen den Reihen. Rechenkern übernommen aus
 * `docs/referenz/planer.html` (Block "floor").
 *
 * Aufbau:
 *   parameter.ts        Parameter mit deutschen Namen und Zuordnung zum Original, Prüfgrenzen
 *   baender.ts          Vieleck versetzen, Querschnitte, freie Intervalle, Bänder
 *   reihen.ts           Stücke in Reihen legen (Phase je Reihe, Versatz, Mindestlänge)
 *   optimierung.ts      Stoßlage aller Reihen gemeinsam optimieren (fester Zufallsstartwert)
 *   leisten.ts          Leistenbänder (Wandabstand) und Leistenbedarf
 *   stueckliste.ts      Stückgut: Platten/Leisten teilen, stumpfe Platten packen, nummerieren
 *   kern.ts             berechneSystem / planeSystem / gemeinsamerBedarf (mm, Plankoordinaten)
 *   voreinstellungen.ts Voreinstellungen "aus planer.html"
 *   vorgaben.ts         Parameter aus Material, Voreinstellung und eigener Eingabe mit Herkunft
 *   index.ts            Anbindung an die Flächen der App (cm) mit gezeichneten Stücken
 */
import { schneide, type Flaeche, type Pt } from "../poly.ts";
import { EPS } from "./baender.ts";
import { planeSystem, type SystemErgebnis, type SystemOptionen } from "./kern.ts";
import type { Pruefgrenzen, SystemParameter } from "./parameter.ts";

export * from "./parameter.ts";
export * from "./baender.ts";
export * from "./reihen.ts";
export * from "./optimierung.ts";
export * from "./leisten.ts";
export * from "./stueckliste.ts";
export * from "./kern.ts";
export * from "./voreinstellungen.ts";
export * from "./vorgaben.ts";

/** Ein gezeichnetes Stück in Flächenkoordinaten (cm). */
export interface SystemStueckBild {
  /** Eindeutig im Plan: "p12" bzw. "l7" (laufende Nummer in Verlegereihenfolge). */
  id: string;
  art: "platte" | "leiste";
  /** Index der Platten- bzw. Leistenreihe. */
  reihe: number;
  /** Nummer des Stückguts (Platte "7", "7a"; Leiste "L3"). */
  nr: string;
  /** Herkunft: neue Platte/Leiste oder Reststück einer bereits angeschnittenen. */
  herkunft: "neu" | "rest";
  /** Unzugeschnitten (volle Länge und volle Breite). */
  ganz: boolean;
  /** Kürzer als die Mindestlänge. */
  zuKurz: boolean;
  /** Maß des Stücks: Länge entlang der Reihe × Breite der Reihe. */
  laenge_mm: number;
  breite_mm: number;
  /** Rechteck des Stücks (so wird es gerechnet). */
  rechteck: Pt[];
  /** Rechteck, an Fläche und Aussparungen (mit Randabstand) beschnitten – zum Zeichnen. */
  teile: { punkte: Pt[]; loecher: Pt[][] }[];
}

export interface SystemVerlegung {
  status: "ok" | "fehler";
  /** Bei "fehler": Klartext. */
  grund: string | null;
  /** Kennzahlen, Stücklisten, Hinweise (mm). null bei "fehler". */
  ergebnis: SystemErgebnis | null;
  platten: SystemStueckBild[];
  leisten: SystemStueckBild[];
  /** Fläche nach Abzug des Randabstands, Aussparungen vergrößert (cm). */
  belegbar: Flaeche;
  /** Hinweise und Verstöße, danach die Hinweise auf Vereinfachungen des Verfahrens. */
  hinweise: string[];
}

/**
 * System-Verlegung für eine Fläche der App rechnen.
 * `flaeche` in cm (Flächenkoordinaten, mit Aussparungen); gerechnet wird in mm.
 */
export function berechneSystemVerlegung(flaeche: Flaeche, p: SystemParameter, grenzen: Pruefgrenzen | null = null, opt: SystemOptionen = {}): SystemVerlegung {
  const mm = (q: Pt): Pt => ({ x: q.x * 10, y: q.y * 10 });
  const r = planeSystem({ punkte: flaeche.punkte.map(mm), hindernisse: flaeche.aussparungen.filter((a) => a.length >= 3).map((a) => a.map(mm)) }, p, grenzen, opt);
  if (!r.ok) {
    return { status: "fehler", grund: r.grund, ergebnis: null, platten: [], leisten: [], belegbar: { punkte: [], aussparungen: [] }, hinweise: [] };
  }
  const cm = (q: Pt): Pt => {
    const z = r.zuPlan(q);
    return { x: z.x / 10, y: z.y / 10 };
  };
  const belegbar: Flaeche = { punkte: r.R.map(cm), aussparungen: r.O.filter((o) => o.length >= 3).map((o) => o.map(cm)) };
  const bild = (art: "platte" | "leiste", s: { u0: number; u1: number; v0: number; v1: number; len: number; h: number; reihe: number; nr: string; seq: number; ausRest: boolean; zuKurz: boolean }, ganz: boolean): SystemStueckBild => {
    const rechteck = [
      { x: s.u0, y: s.v0 },
      { x: s.u1, y: s.v0 },
      { x: s.u1, y: s.v1 },
      { x: s.u0, y: s.v1 },
    ].map(cm);
    let teile: { punkte: Pt[]; loecher: Pt[][] }[] = [];
    try {
      teile = schneide(belegbar, rechteck).map((t) => ({ punkte: t.punkte, loecher: t.loecher }));
    } catch {
      teile = [];
    }
    if (teile.length === 0) teile = [{ punkte: rechteck, loecher: [] }];
    return {
      id: (art === "platte" ? "p" : "l") + s.seq,
      art,
      reihe: s.reihe,
      nr: s.nr,
      herkunft: s.ausRest ? "rest" : "neu",
      ganz,
      zuKurz: s.zuKurz,
      laenge_mm: s.len,
      breite_mm: s.h,
      rechteck,
      teile,
    };
  };
  const W = p.plattenbreite_mm;
  return {
    status: "ok",
    grund: null,
    ergebnis: r,
    platten: r.platten.map((x) => bild("platte", x, x.type === "full" && !(x.h < W - EPS))),
    leisten: r.leisten.map((x) => bild("leiste", x, x.full)),
    belegbar,
    hinweise: [...r.hinweise, ...r.vereinfachungen],
  };
}

/** Zusammengefasste Stückliste: gleiche Maße (auf ganze mm) zählen zusammen. */
export interface SystemStuecklistenZeile {
  ganz: boolean;
  laenge_mm: number;
  breite_mm: number;
  anzahl: number;
  ausRest: number;
  zuKurz: number;
}

export function systemStueckliste(stuecke: readonly Pick<SystemStueckBild, "ganz" | "laenge_mm" | "breite_mm" | "herkunft" | "zuKurz">[]): SystemStuecklistenZeile[] {
  const map = new Map<string, SystemStuecklistenZeile>();
  for (const s of stuecke) {
    const l = Math.round(s.laenge_mm);
    const b = Math.round(s.breite_mm);
    const key = `${s.ganz ? 1 : 0}|${l}|${b}`;
    let z = map.get(key);
    if (!z) map.set(key, (z = { ganz: s.ganz, laenge_mm: l, breite_mm: b, anzahl: 0, ausRest: 0, zuKurz: 0 }));
    z.anzahl++;
    if (s.herkunft === "rest") z.ausRest++;
    if (s.zuKurz) z.zuKurz++;
  }
  return [...map.values()].sort((a, b) => Number(b.ganz) - Number(a.ganz) || b.laenge_mm * b.breite_mm - a.laenge_mm * a.breite_mm || b.laenge_mm - a.laenge_mm);
}
