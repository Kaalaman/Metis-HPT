/**
 * Rechtsklick-Menü der ganzen Oberfläche: Anteil des Rahmens und Regeln des Verteilers.
 * Reine Logik ohne DOM und Preact (geprüft in `web/test/rechtsklick.test.ts`);
 * der Verteiler selbst steht in `rechtsklick.ts`.
 *
 *   Kopfzeile   Wechseln zu (Reiter) · Startseite · Materialbibliothek · Einstellungen
 *   links       Spalte „Auswahl“ ein-/ausklappen
 *   rechts      Spalte „Eigenschaften“ ein-/ausklappen
 *   Mitte       beide Spalten zeigen (Haken) · Spaltenbreiten zurücksetzen
 *
 * Davor stehen die Einträge des angeklickten Elements und die der Ansicht (`Ansicht.kontext`).
 */
import { titel, trenner, type Bereich, type MenueEintrag } from "../ui/menue.ts";

export type RahmenAktion =
  | { art: "reiter"; id: string }
  | { art: "startseite" }
  | { art: "bibliothek" }
  | { art: "einstellungen" }
  | { art: "spalte"; seite: "l" | "r"; offen: boolean }
  | { art: "breiten_zuruecksetzen" };

export interface RahmenLage {
  bereich: Bereich;
  /** Ein Speicherstand ist geöffnet (Reiter sichtbar). */
  imProjekt: boolean;
  ansicht: string;
  reiter: readonly { id: string; titel: string }[];
  linksOffen: boolean;
  rechtsOffen: boolean;
}

export function rahmenMenue(l: RahmenLage): MenueEintrag<RahmenAktion>[] {
  const aus: MenueEintrag<RahmenAktion>[] = [];
  if (l.bereich === "kopf") {
    if (l.imProjekt) {
      aus.push(titel("Wechseln zu"));
      for (const r of l.reiter) aus.push({ art: "punkt", text: r.titel, haken: r.id === l.ansicht, aus: r.id === l.ansicht, wert: { art: "reiter", id: r.id } });
      aus.push(trenner());
    }
    if (l.ansicht !== "start") aus.push({ art: "punkt", text: "Zur Startseite", wert: { art: "startseite" } });
    if (!l.imProjekt && l.ansicht !== "bibliothek") aus.push({ art: "punkt", text: "Materialbibliothek", wert: { art: "bibliothek" } });
    if (l.ansicht !== "einstellungen") aus.push({ art: "punkt", text: "Einstellungen", wert: { art: "einstellungen" } });
    return aus;
  }
  if (l.bereich === "links") {
    aus.push({ art: "punkt", text: l.linksOffen ? "Spalte „Auswahl“ einklappen" : "Spalte „Auswahl“ ausklappen", wert: { art: "spalte", seite: "l", offen: !l.linksOffen } });
    return aus;
  }
  if (l.bereich === "rechts") {
    aus.push({ art: "punkt", text: l.rechtsOffen ? "Spalte „Eigenschaften“ einklappen" : "Spalte „Eigenschaften“ ausklappen", wert: { art: "spalte", seite: "r", offen: !l.rechtsOffen } });
    return aus;
  }
  aus.push(
    { art: "punkt", text: "Spalte „Auswahl“ zeigen", haken: l.linksOffen, wert: { art: "spalte", seite: "l", offen: !l.linksOffen } },
    { art: "punkt", text: "Spalte „Eigenschaften“ zeigen", haken: l.rechtsOffen, wert: { art: "spalte", seite: "r", offen: !l.rechtsOffen } },
    { art: "punkt", text: "Spalten zurücksetzen", wert: { art: "breiten_zuruecksetzen" } },
  );
  return aus;
}

/** Bereich aus den Kennungen der Vorfahren des angeklickten Elements (innen nach außen). */
export function bereichAusIds(ids: readonly string[]): Bereich | null {
  for (const id of ids) {
    if (id === "top") return "kopf";
    if (id === "left") return "links";
    if (id === "right") return "rechts";
    if (id === "center") return "mitte";
  }
  return null;
}

/**
 * Bleibt das Menü des Browsers? Ja in Eingabefeldern (Kopieren, Einfügen, Rechtschreibung),
 * über markiertem Text und mit gedrückter Umschalttaste (Untersuchen, Bild speichern …).
 */
export function browserMenueLassen(z: { tippfeld: boolean; textMarkiert: boolean; umschalt: boolean; maus: boolean }): boolean {
  return z.tippfeld || z.textMarkiert || (z.umschalt && z.maus);
}
