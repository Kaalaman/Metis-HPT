/**
 * PV-Anlage: Modulbelegung rechteckiger Dachflächen, Leistung und Jahresertrag – als Überschlag.
 *
 * Belegung (Raster, alle Module gleich ausgerichtet):
 *   nutzbar = Maß − 2 · Rand
 *   Anzahl je Richtung = ⌊(nutzbar + Fuge) / (Modulmaß + Fuge)⌋
 *   Module = Spalten · Reihen (oder die vom Nutzer festgelegte Zahl)
 * Leistung:  P = Module · Nennleistung / 1000                    [kWp]
 * Ertrag:    E = P · spezifischer Jahresertrag                   [kWh/a]
 *
 * Der spezifische Jahresertrag (kWh je kWp und Jahr) hängt von Standort, Ausrichtung, Neigung und
 * Verschattung ab und ist eine Eingabe; das Programm kennt keine Einstrahlungsdaten.
 *
 * Grenzen: nur Rechtecke; Dachfenster, Kamine, Gauben, Verschattung, Brandschutz- und
 * Wartungsabstände, Statik, Stringplanung und Wechselrichter sind nicht enthalten.
 */

import type { AuslPvFlaeche } from "./model.ts";

export const PV_NICHT_ENTHALTEN: readonly string[] = [
  "Einstrahlung am Standort (spezifischer Ertrag ist eine Eingabe)",
  "Dachfenster, Kamine, Gauben und andere Hindernisse",
  "Verschattung",
  "vorgeschriebene Rand-, Brandschutz- und Wartungsabstände",
  "Statik und Befestigung",
  "Stringplanung, Wechselrichter, Speicher",
];

export interface PvErgebnis {
  id: string;
  name: string;
  spalten: number | null;
  reihen: number | null;
  /** So viele Module passen rechnerisch. */
  passen: number | null;
  /** Gerechnete Modulzahl (festgelegt oder `passen`). */
  module: number | null;
  /** Belegte Modulfläche in m². */
  modulflaeche_m2: number | null;
  leistung_kwp: number | null;
  ertrag_kwh: number | null;
  fehlt: string[];
  hinweise: string[];
}

/** Anzahl in einer Richtung. */
export function anzahlImRaster(mass_cm: number, rand_cm: number, modul_cm: number, fuge_cm: number): number {
  const nutzbar = mass_cm - 2 * rand_cm;
  if (!(nutzbar >= modul_cm)) return 0;
  return Math.floor((nutzbar + fuge_cm + 1e-9) / (modul_cm + fuge_cm));
}

export function pvFlaeche(f: AuslPvFlaeche): PvErgebnis {
  const fehlt: string[] = [];
  const hinweise: string[] = [];
  const aus: PvErgebnis = { id: f.id, name: f.name, spalten: null, reihen: null, passen: null, module: null, modulflaeche_m2: null, leistung_kwp: null, ertrag_kwh: null, fehlt, hinweise };
  if (f.breite_cm == null || f.tiefe_cm == null) fehlt.push("Maße der Dachfläche fehlen");
  if (f.modul_lang_cm == null || f.modul_kurz_cm == null) fehlt.push("Modulmaße fehlen");
  if (f.breite_cm != null && f.tiefe_cm != null && f.modul_lang_cm != null && f.modul_kurz_cm != null) {
    const lang = Math.max(f.modul_lang_cm, f.modul_kurz_cm);
    const kurz = Math.min(f.modul_lang_cm, f.modul_kurz_cm);
    const entlangTraufe = f.lage === "hoch" ? kurz : lang;
    const entlangNeigung = f.lage === "hoch" ? lang : kurz;
    const rand = f.rand_cm ?? 0;
    const fuge = f.fuge_cm ?? 0;
    aus.spalten = anzahlImRaster(f.breite_cm, rand, entlangTraufe, fuge);
    aus.reihen = anzahlImRaster(f.tiefe_cm, rand, entlangNeigung, fuge);
    aus.passen = aus.spalten * aus.reihen;
    aus.module = aus.passen;
    if (f.module != null) {
      if (f.module > aus.passen) hinweise.push(`Festgelegt sind ${f.module} Module, rechnerisch passen nur ${aus.passen}.`);
      aus.module = f.module;
    }
    aus.modulflaeche_m2 = Math.round(((aus.module * lang * kurz) / 1e4) * 100) / 100;
    if (f.rand_cm == null) hinweise.push("Ohne Rand gerechnet.");
  } else if (f.module != null) aus.module = f.module;

  if (f.modul_wp == null) fehlt.push("Nennleistung des Moduls fehlt");
  if (aus.module != null && f.modul_wp != null) aus.leistung_kwp = Math.round(aus.module * f.modul_wp) / 1000;
  if (f.ertrag_kwh_kwp == null) fehlt.push("spezifischer Jahresertrag fehlt");
  if (aus.leistung_kwp != null && f.ertrag_kwh_kwp != null) aus.ertrag_kwh = Math.round(aus.leistung_kwp * f.ertrag_kwh_kwp);
  return aus;
}

export interface PvSumme {
  module: number;
  leistung_kwp: number;
  /** null, solange bei einer Fläche mit Modulen der Ertrag fehlt. */
  ertrag_kwh: number | null;
}

export function pvSumme(e: readonly PvErgebnis[]): PvSumme {
  const mit = e.filter((x) => (x.module ?? 0) > 0);
  return {
    module: mit.reduce((s, x) => s + x.module!, 0),
    leistung_kwp: Math.round(mit.reduce((s, x) => s + (x.leistung_kwp ?? 0), 0) * 1000) / 1000,
    ertrag_kwh: mit.length > 0 && mit.every((x) => x.ertrag_kwh != null) ? mit.reduce((s, x) => s + x.ertrag_kwh!, 0) : null,
  };
}
