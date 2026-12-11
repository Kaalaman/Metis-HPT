/**
 * Klassen und Arten einfügbarer Gegenstände (Bibliothek „Einrichtung“, Grundriss-Modus „Ausbau“).
 *
 *  - EINRICHTUNG (Möbel, Einbaumöbel, Sanitär, Geräte, Ausstattung): verursacht NIE Aussparungen
 *    und berührt nur die oberste Ebene – die fertige Oberfläche (steht auf dem fertigen Boden,
 *    ragt nicht in Wand- oder Deckenaufbau).
 *  - BAUTEIL (Balken, Träger, Pfosten, Stütze, Rohr, Kanal, Nische …): darf in Aufbauten reichen
 *    und spart dort aus, wo es Flächen schneidet (Rechnung folgt in Stufe 2).
 *  - STÖRKONTUR (gemauerter Ofen/Kamin, Schacht, Treppe): große, fest eingebaute Teile, die im
 *    Rohbau des Grundrisses gesetzt werden.
 */

export const KLASSEN = ["einrichtung", "bauteil", "stoerkontur"] as const;
export type Klasse = (typeof KLASSEN)[number];

export const KLASSE_NAME: Record<Klasse, string> = {
  einrichtung: "Einrichtung",
  bauteil: "Bauteile",
  stoerkontur: "Störkonturen",
};

/** Bezug der Höhe: ab Boden (Unterkante), unter der Decke (Oberkante = Decke) oder vom Boden bis zur Decke. */
export const HOEHENBEZUEGE = ["boden", "decke", "voll"] as const;
export type Hoehenbezug = (typeof HOEHENBEZUEGE)[number];

export const HOEHENBEZUG_NAME: Record<Hoehenbezug, string> = {
  boden: "ab Boden",
  decke: "unter der Decke",
  voll: "Boden bis Decke",
};

export interface ArtDef {
  klasse: Klasse;
  name: string;
  /** Spart Flächen aus, wo es sie schneidet (nur Bauteile). */
  spartAus: boolean;
  /** Negativ-Körper (Nische): zeigt sich als Aussparung, nicht als Klotz. */
  negativ?: boolean;
}

export const ARTEN: Record<string, ArtDef> = {
  moebel: { klasse: "einrichtung", name: "Möbel", spartAus: false },
  einbaumoebel: { klasse: "einrichtung", name: "Einbaumöbel", spartAus: false },
  sanitaer: { klasse: "einrichtung", name: "Sanitärgegenstand", spartAus: false },
  geraet: { klasse: "einrichtung", name: "Gerät", spartAus: false },
  ausstattung: { klasse: "einrichtung", name: "Ausstattung", spartAus: false },
  balken: { klasse: "bauteil", name: "Balken", spartAus: true },
  traeger: { klasse: "bauteil", name: "Träger", spartAus: true },
  pfosten: { klasse: "bauteil", name: "Pfosten", spartAus: true },
  stuetze: { klasse: "bauteil", name: "Stütze", spartAus: true },
  rohr: { klasse: "bauteil", name: "Rohr", spartAus: true },
  kanal: { klasse: "bauteil", name: "Kanal", spartAus: true },
  nische: { klasse: "bauteil", name: "Nische", spartAus: true, negativ: true },
  bauteil_sonstiges: { klasse: "bauteil", name: "Sonstiges Bauteil", spartAus: true },
  ofen: { klasse: "stoerkontur", name: "Ofen / Kamin (fest eingebaut)", spartAus: false },
  schacht: { klasse: "stoerkontur", name: "Schacht", spartAus: false },
  treppe: { klasse: "stoerkontur", name: "Treppe", spartAus: false },
};

export const istArt = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(ARTEN, v);

/** Arten einer Klasse in fester Reihenfolge. */
export function artenDerKlasse(k: Klasse): string[] {
  return Object.entries(ARTEN)
    .filter(([, d]) => d.klasse === k)
    .map(([id]) => id);
}

/** Vorgabe-Art je Klasse (für Einträge ohne Art). */
export const VORGABE_ART: Record<Klasse, string> = { einrichtung: "moebel", bauteil: "bauteil_sonstiges", stoerkontur: "schacht" };
