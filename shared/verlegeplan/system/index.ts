/**
 * System-Verlegung: Plattenreihen mit Mindestversatz, Reststück-Weiterverwendung, Optimierung
 * und – je nach System – Leisten zwischen den Reihen. Rechenkern übernommen aus
 * `planer.html` (früherer eigener Planer, bis Commit efb16e3 unter docs/referenz/) (Block "floor").
 *
 * Aufbau:
 *   parameter.ts        Parameter mit deutschen Namen und Zuordnung zum Original, Prüfgrenzen
 *   baender.ts          Vieleck versetzen, Querschnitte, freie Intervalle, Bänder
 *   ../streifen.ts      echte Fläche eines Bandes, Schneiden an Rasterlinien (schräge Kanten, Ausklinkungen)
 *   reihen.ts           Stücke in Reihen legen (Phase je Reihe, Versatz, Mindestlänge)
 *   form.ts             Form eines Stücks für die Schnittliste (gerade, Schrägschnitt, Ausklinkung)
 *   optimierung.ts      Stoßlage aller Reihen gemeinsam optimieren (fester Zufallsstartwert)
 *   leisten.ts          Leistenbänder (Wandabstand) und Leistenbedarf
 *   stueckliste.ts      Stückgut: Platten/Leisten teilen, stumpfe Platten packen, nummerieren
 *   kern.ts             berechneSystem / planeSystem / gemeinsamerBedarf (mm, Plankoordinaten)
 *   voreinstellungen.ts eigene Voreinstellungen (Werte des früheren Planers)
 *   vorgaben.ts         Parameter aus Material, Voreinstellung und eigener Eingabe mit Herkunft
 *   index.ts            Anbindung an die Flächen der App (cm) mit gezeichneten Stücken
 */
import type { Flaeche, Pt } from "../poly.ts";
import { EPS } from "./baender.ts";
import type { StueckForm } from "./form.ts";
import { planeSystem, type SystemErgebnis, type SystemOptionen } from "./kern.ts";
import type { Pruefgrenzen, SystemParameter } from "./parameter.ts";

export * from "./parameter.ts";
export * from "./baender.ts";
export * from "./reihen.ts";
export * from "./form.ts";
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
  /** Unzugeschnitten (volle Länge, volle Breite, kein Schrägschnitt, keine Ausklinkung). */
  ganz: boolean;
  /** Kürzer als die Mindestlänge. */
  zuKurz: boolean;
  /** Materialrechteck des Stücks: Länge entlang der Reihe × Breite quer dazu. */
  laenge_mm: number;
  breite_mm: number;
  /** Wirklich belegte Fläche in m². */
  flaeche_m2: number;
  /** Form: gerade, Schrägschnitt (beide Längen, Winkel), Ausklinkung (Maße, Lage). */
  form: StueckForm;
  /** Materialrechteck (kleinstes Rechteck in Plattenrichtung um das Stück). */
  rechteck: Pt[];
  /** Wirkliche Kontur des Stücks (ein zusammenhängendes Teil mit Löchern) – zum Zeichnen. */
  teile: { punkte: Pt[]; loecher: Pt[][] }[];
  /** Punkt im Stück für die Beschriftung. */
  mitte: Pt;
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
  /** Hinweise und Verstöße der Rechnung. */
  hinweise: string[];
}

/**
 * Punkt um den Ursprung drehen (Grad, von +x nach +y). Vielfache von 90° rechnen exakt,
 * damit achsparallele Flächen ohne Rundungsrauschen bleiben.
 */
export function dreheUmUrsprung(q: Pt, grad: number): Pt {
  const w = ((grad % 360) + 360) % 360;
  if (w === 0) return { x: q.x, y: q.y };
  if (w === 90) return { x: -q.y, y: q.x };
  if (w === 180) return { x: -q.x, y: -q.y };
  if (w === 270) return { x: q.y, y: -q.x };
  const r = (w * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: q.x * c - q.y * s, y: q.x * s + q.y * c };
}

/** Zusätzliche Angabe der App: Drehung der ganzen Verlegung gegen die Fläche. */
export interface SystemVerlegungOptionen extends SystemOptionen {
  /**
   * Drehung der Reihen in Grad (von +x nach +y) zusätzlich zur `reihenrichtung`:
   * Reihen „x“ mit 30° laufen unter 30° gegen die x-Achse der Fläche. Gerechnet wird in der
   * gedrehten Lage, die Stücke werden zurückgedreht. 0 oder fehlend = wie bisher.
   */
  drehung_grad?: number;
}

/**
 * System-Verlegung für eine Fläche der App rechnen.
 * `flaeche` in cm (Flächenkoordinaten, mit Aussparungen); gerechnet wird in mm.
 */
export function berechneSystemVerlegung(flaeche: Flaeche, p: SystemParameter, grenzen: Pruefgrenzen | null = null, optionen: SystemVerlegungOptionen = {}): SystemVerlegung {
  const { drehung_grad, ...opt } = optionen;
  const dreh = Number.isFinite(drehung_grad) ? (drehung_grad as number) : 0;
  const mm = (q: Pt): Pt => dreheUmUrsprung({ x: q.x * 10, y: q.y * 10 }, -dreh);
  const r = planeSystem({ punkte: flaeche.punkte.map(mm), hindernisse: flaeche.aussparungen.filter((a) => a.length >= 3).map((a) => a.map(mm)) }, p, grenzen, opt);
  if (!r.ok) {
    return { status: "fehler", grund: r.grund, ergebnis: null, platten: [], leisten: [], belegbar: { punkte: [], aussparungen: [] }, hinweise: [] };
  }
  const cm = (q: Pt): Pt => {
    const z = dreheUmUrsprung(r.zuPlan(q), dreh);
    return { x: z.x / 10, y: z.y / 10 };
  };
  const belegbar: Flaeche = { punkte: r.R.map(cm), aussparungen: r.O.filter((o) => o.length >= 3).map((o) => o.map(cm)) };
  type Roh = { u0: number; u1: number; v0: number; v1: number; len: number; h: number; reihe: number; nr: string; seq: number; ausRest: boolean; zuKurz: boolean; kontur: Pt[]; loecher: Pt[][]; flaeche_mm2: number; form: StueckForm };
  const bild = (art: "platte" | "leiste", s: Roh, ganz: boolean): SystemStueckBild => {
    const rechteck = [
      { x: s.u0, y: s.v0 },
      { x: s.u1, y: s.v0 },
      { x: s.u1, y: s.v1 },
      { x: s.u0, y: s.v1 },
    ].map(cm);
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
      flaeche_m2: s.flaeche_mm2 / 1e6,
      form: s.form,
      rechteck,
      teile: [{ punkte: s.kontur.map(cm), loecher: s.loecher.map((l) => l.map(cm)) }],
      mitte: cm(beschriftungspunkt(s.kontur, s.loecher, s.u0, s.u1, s.v0, s.v1)),
    };
  };
  const W = p.plattenbreite_mm;
  return {
    status: "ok",
    grund: null,
    ergebnis: r,
    platten: r.platten.map((x) => bild("platte", x, x.type === "full" && !(x.h < W - EPS) && x.form.art === "gerade")),
    leisten: r.leisten.map((x) => bild("leiste", x, x.full)),
    belegbar,
    hinweise: [...r.hinweise],
  };
}

/**
 * Punkt im Stück für die Nummer: Mitte des längsten waagrechten Schnitts auf halber Höhe –
 * liegt auch bei Dreiecken, Ausklinkungen und Löchern im Material.
 */
function beschriftungspunkt(kontur: readonly Pt[], loecher: readonly (readonly Pt[])[], u0: number, u1: number, v0: number, v1: number): Pt {
  let best: { x: number; y: number; l: number } | null = null;
  for (const f of [0.5, 0.35, 0.65]) {
    const y = v0 + (v1 - v0) * f;
    const xs: number[] = [];
    for (const ring of [kontur, ...loecher])
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
      }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const l = xs[i + 1]! - xs[i]!;
      if (!best || l > best.l * 1.05) best = { x: (xs[i]! + xs[i + 1]!) / 2, y, l };
    }
  }
  return best ? { x: best.x, y: best.y } : { x: (u0 + u1) / 2, y: (v0 + v1) / 2 };
}

/** Zusammengefasste Stückliste: gleiche Maße (auf ganze mm) und gleiche Form zählen zusammen. */
export interface SystemStuecklistenZeile {
  ganz: boolean;
  /** "gerade", "Schrägschnitt", "Ausklinkung", "Ausschnitt", "Schrägschnitt + Ausklinkung". */
  form: string;
  /** Beschreibung der Form mit Maßen (bei "gerade" leer). */
  formText: string;
  laenge_mm: number;
  breite_mm: number;
  anzahl: number;
  ausRest: number;
  zuKurz: number;
}

export function systemStueckliste(stuecke: readonly (Pick<SystemStueckBild, "ganz" | "laenge_mm" | "breite_mm" | "herkunft" | "zuKurz"> & { form?: Pick<StueckForm, "kurz" | "text"> })[]): SystemStuecklistenZeile[] {
  const map = new Map<string, SystemStuecklistenZeile>();
  for (const s of stuecke) {
    const l = Math.round(s.laenge_mm);
    const b = Math.round(s.breite_mm);
    const form = s.form?.kurz ?? "gerade";
    const formText = form === "gerade" ? "" : (s.form?.text ?? "");
    const key = `${s.ganz ? 1 : 0}|${l}|${b}|${formText}`;
    let z = map.get(key);
    if (!z) map.set(key, (z = { ganz: s.ganz, form, formText, laenge_mm: l, breite_mm: b, anzahl: 0, ausRest: 0, zuKurz: 0 }));
    z.anzahl++;
    if (s.herkunft === "rest") z.ausRest++;
    if (s.zuKurz) z.zuKurz++;
  }
  return [...map.values()].sort((a, b) => Number(b.ganz) - Number(a.ganz) || b.laenge_mm * b.breite_mm - a.laenge_mm * a.breite_mm || b.laenge_mm - a.laenge_mm);
}
