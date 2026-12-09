/**
 * Zustandsautomat der Werkzeuge der Installationsansicht – ohne DOM und ohne Signale.
 *
 * Die Zeichenfläche übersetzt Zeiger und Tasten in `Ereignis`se (Punkte schon im
 * Modell, in cm; `punkt` = gefangener Punkt, `roh` = Cursor ohne Fang). `schritt()`
 * liefert den neuen Zustand und `Aktion`en; erst die Datenebene (daten.ts) macht
 * daraus gespeicherte Änderungen. So bleibt die Bedienlogik prüfbar.
 *
 * Werkzeuge:
 *   auswahl    Klick wählt, Umschalt nimmt hinzu/heraus, Ziehen verschiebt Symbole
 *              und Griffe ausgewählter Leitungen/Heizkreise, Entf löscht.
 *   punkt      Klick setzt ein Symbol; das Werkzeug bleibt für weitere.
 *   leitung    Klick-Kette; Doppelklick/Enter beendet, Esc bricht ab, Rücktaste
 *              nimmt den letzten Punkt weg.
 *   heizkreis  modus "raum": Klick in einen erkannten Raum übernimmt dessen Vieleck;
 *              modus "vieleck": Klick-Kette, Klick auf den ersten Punkt, Doppelklick
 *              oder Enter schließt.
 *   anschluss  Klick setzt den Anschlusspunkt eines Heizkreises.
 *   zuleitung  Klick-Kette für den gezeichneten Weg zum Verteiler.
 */
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { abstand, linienzugLaenge } from "../../../../shared/installation/geo.ts";
import type { StuetzTeil, Treffer } from "./logik.ts";

export type Werkzeug =
  | { art: "auswahl" }
  | { art: "punkt"; kennung: string }
  | { art: "leitung"; kennung: string }
  | { art: "heizkreis"; modus: "raum" | "vieleck" }
  | { art: "anschluss"; id: string }
  | { art: "zuleitung"; id: string };

export type Zug =
  | {
      art: "elemente";
      /** Elemente, die mitwandern (die Datenebene verschiebt davon nur Symbole). */
      ids: string[];
      /** Das angefasste Element. */
      id: string;
      /** Lage des angefassten Elements beim Drücken. */
      anker: Punkt;
      /** anker − Cursor beim Drücken: bleibt beim Ziehen erhalten. */
      versatz: Punkt;
      startRoh: Punkt;
      dx: number;
      dy: number;
      bewegt: boolean;
      /** Beim Loslassen ohne Bewegung die Auswahl auf das angefasste Element verkleinern. */
      verkleinern: boolean;
    }
  | {
      art: "stuetz";
      id: string;
      teil: StuetzTeil;
      index: number;
      anker: Punkt;
      versatz: Punkt;
      startRoh: Punkt;
      ziel: Punkt;
      bewegt: boolean;
    };

export interface WzZustand {
  werkzeug: Werkzeug;
  /** Gesetzte Punkte der Kette (Leitung, Vieleck, Zuleitung). */
  kette: Punkt[];
  /** Gefangener Cursor; null, wenn der Zeiger nicht über der Fläche ist. */
  cursor: Punkt | null;
  zug: Zug | null;
}

export const START: WzZustand = { werkzeug: { art: "auswahl" }, kette: [], cursor: null, zug: null };

export interface RaumTreffer {
  key: string;
  punkte: Punkt[];
}

export type Ereignis =
  | {
      art: "ab";
      roh: Punkt;
      punkt: Punkt;
      treffer: Treffer | null;
      /** Lage des getroffenen Symbols bzw. Griffs (für das Ziehen). */
      anker?: Punkt | null;
      umschalt: boolean;
      auswahl: readonly string[];
      /** Erkannter Raum unter dem Cursor (nur für den Heizkreis nötig). */
      raum?: RaumTreffer | null;
      /** Ab dieser Strecke (cm) gilt ein Druck als Ziehen; auch Fangweite für "Kette schließen". */
      schwelle_cm: number;
    }
  | { art: "bewegt"; roh: Punkt; punkt: Punkt; schwelle_cm: number }
  | { art: "auf" }
  | { art: "weg" }
  | { art: "doppelklick" }
  | { art: "enter" }
  | { art: "esc" }
  | { art: "zurueck" }
  | { art: "entf"; auswahl: readonly string[] }
  | { art: "werkzeug"; werkzeug: Werkzeug };

export type Aktion =
  | { art: "auswahl"; ids: string[] }
  | { art: "punkt_setzen"; kennung: string; punkt: Punkt }
  | { art: "leitung_anlegen"; kennung: string; punkte: Punkt[] }
  | { art: "heizkreis_anlegen"; flaeche: Punkt[]; raumKey: string | null }
  | { art: "anschluss_setzen"; id: string; punkt: Punkt }
  | { art: "zuleitung_setzen"; id: string; punkte: Punkt[] }
  | { art: "verschieben"; ids: string[]; dx: number; dy: number }
  | { art: "stuetz_setzen"; id: string; teil: StuetzTeil; index: number; punkt: Punkt }
  | { art: "loeschen"; ids: string[] }
  | { art: "meldung"; text: string };

export interface Schritt {
  zustand: WzZustand;
  aktionen: Aktion[];
}

/** Zeichnet das Werkzeug eine Klick-Kette? */
export function istKettenWerkzeug(w: Werkzeug): boolean {
  return w.art === "leitung" || w.art === "zuleitung" || (w.art === "heizkreis" && w.modus === "vieleck");
}

/** Mindestzahl an Punkten, damit die Kette abgeschlossen werden kann. */
export function mindestPunkte(w: Werkzeug): number {
  return w.art === "heizkreis" ? 3 : 2;
}

/** Letzter gesetzter Punkt der Kette – Startpunkt für Winkelfang und Länge am Cursor. */
export function kettenStart(z: WzZustand): Punkt | null {
  return z.kette[z.kette.length - 1] ?? null;
}

/** Längen der laufenden Kette in cm: das Stück bis zum Cursor und alles zusammen. */
export function kettenLaenge(z: WzZustand): { stueck_cm: number; gesamt_cm: number } | null {
  const start = kettenStart(z);
  if (!start || !z.cursor) return null;
  const stueck = abstand(start, z.cursor);
  return { stueck_cm: stueck, gesamt_cm: linienzugLaenge(z.kette) + stueck };
}

/** Punkt, den die Fläche beim Ziehen fangen soll: Cursor plus der Versatz vom Anfassen. */
export function zugZiel(z: WzZustand, roh: Punkt): Punkt {
  return z.zug ? { x: roh.x + z.zug.versatz.x, y: roh.y + z.zug.versatz.y } : roh;
}

function ketteBeenden(z: WzZustand): Schritt {
  const w = z.werkzeug;
  const leer: WzZustand = { ...z, kette: [] };
  if (!istKettenWerkzeug(w)) return { zustand: z, aktionen: [] };
  if (z.kette.length < mindestPunkte(w)) {
    if (z.kette.length === 0) return { zustand: z, aktionen: [] };
    const text = w.art === "heizkreis" ? "Eine Fläche braucht mindestens 3 Punkte." : "Eine Leitung braucht mindestens 2 Punkte.";
    return { zustand: z, aktionen: [{ art: "meldung", text }] };
  }
  if (w.art === "leitung") return { zustand: leer, aktionen: [{ art: "leitung_anlegen", kennung: w.kennung, punkte: z.kette }] };
  if (w.art === "zuleitung") return { zustand: { ...leer, werkzeug: { art: "auswahl" } }, aktionen: [{ art: "zuleitung_setzen", id: w.id, punkte: z.kette }] };
  return { zustand: leer, aktionen: [{ art: "heizkreis_anlegen", flaeche: z.kette, raumKey: null }] };
}

export function schritt(z: WzZustand, e: Ereignis): Schritt {
  const nichts: Schritt = { zustand: z, aktionen: [] };
  const w = z.werkzeug;

  switch (e.art) {
    case "werkzeug":
      return { zustand: { werkzeug: e.werkzeug, kette: [], cursor: z.cursor, zug: null }, aktionen: [] };

    case "weg":
      return z.cursor === null ? nichts : { zustand: { ...z, cursor: null }, aktionen: [] };

    case "bewegt": {
      const zug = z.zug;
      if (!zug) return { zustand: { ...z, cursor: e.punkt }, aktionen: [] };
      const bewegt = zug.bewegt || abstand(e.roh, zug.startRoh) > e.schwelle_cm;
      if (!bewegt) return { zustand: { ...z, cursor: e.punkt }, aktionen: [] };
      if (zug.art === "elemente") {
        return { zustand: { ...z, cursor: e.punkt, zug: { ...zug, bewegt, dx: e.punkt.x - zug.anker.x, dy: e.punkt.y - zug.anker.y } }, aktionen: [] };
      }
      return { zustand: { ...z, cursor: e.punkt, zug: { ...zug, bewegt, ziel: e.punkt } }, aktionen: [] };
    }

    case "auf": {
      const zug = z.zug;
      if (!zug) return nichts;
      const zustand: WzZustand = { ...z, zug: null };
      if (zug.art === "elemente") {
        if (zug.bewegt && (zug.dx !== 0 || zug.dy !== 0)) return { zustand, aktionen: [{ art: "verschieben", ids: zug.ids, dx: zug.dx, dy: zug.dy }] };
        if (!zug.bewegt && zug.verkleinern) return { zustand, aktionen: [{ art: "auswahl", ids: [zug.id] }] };
        return { zustand, aktionen: [] };
      }
      if (zug.bewegt && abstand(zug.ziel, zug.anker) > 0) {
        return { zustand, aktionen: [{ art: "stuetz_setzen", id: zug.id, teil: zug.teil, index: zug.index, punkt: zug.ziel }] };
      }
      return { zustand, aktionen: [] };
    }

    case "ab": {
      if (w.art === "auswahl") {
        const t = e.treffer;
        if (!t) return e.umschalt || e.auswahl.length === 0 ? nichts : { zustand: z, aktionen: [{ art: "auswahl", ids: [] }] };
        const gewaehlt = e.auswahl.includes(t.id);
        if (e.umschalt) {
          const ids = gewaehlt ? e.auswahl.filter((id) => id !== t.id) : [...e.auswahl, t.id];
          return { zustand: z, aktionen: [{ art: "auswahl", ids }] };
        }
        const aktionen: Aktion[] = gewaehlt ? [] : [{ art: "auswahl", ids: [t.id] }];
        const anker = e.anker ?? null;
        if (!anker) return { zustand: z, aktionen };
        const versatz = { x: anker.x - e.roh.x, y: anker.y - e.roh.y };
        if (t.stuetz) {
          return {
            zustand: { ...z, zug: { art: "stuetz", id: t.id, teil: t.stuetz.teil, index: t.stuetz.index, anker, versatz, startRoh: e.roh, ziel: anker, bewegt: false } },
            aktionen,
          };
        }
        if (t.art !== "punkt") return { zustand: z, aktionen };
        return {
          zustand: {
            ...z,
            zug: { art: "elemente", ids: gewaehlt ? [...e.auswahl] : [t.id], id: t.id, anker, versatz, startRoh: e.roh, dx: 0, dy: 0, bewegt: false, verkleinern: gewaehlt && e.auswahl.length > 1 },
          },
          aktionen,
        };
      }

      if (w.art === "punkt") return { zustand: z, aktionen: [{ art: "punkt_setzen", kennung: w.kennung, punkt: e.punkt }] };

      if (w.art === "anschluss") {
        return { zustand: { ...z, werkzeug: { art: "auswahl" }, kette: [] }, aktionen: [{ art: "anschluss_setzen", id: w.id, punkt: e.punkt }] };
      }

      if (w.art === "heizkreis" && w.modus === "raum") {
        if (e.raum && e.raum.punkte.length >= 3) return { zustand: z, aktionen: [{ art: "heizkreis_anlegen", flaeche: e.raum.punkte, raumKey: e.raum.key }] };
        return { zustand: z, aktionen: [{ art: "meldung", text: "Hier ist kein Raum erkannt. Klicke in einen geschlossenen Raum oder zeichne die Fläche als Vieleck." }] };
      }

      // Klick-Kette
      const letzter = kettenStart(z);
      if (letzter && abstand(letzter, e.punkt) <= e.schwelle_cm) return nichts; // zweiter Druck des Doppelklicks (auch ohne Fang)
      const erster = z.kette[0];
      if (w.art === "heizkreis" && erster && z.kette.length >= 3 && abstand(erster, e.punkt) <= e.schwelle_cm) return ketteBeenden(z);
      return { zustand: { ...z, kette: [...z.kette, e.punkt], cursor: e.punkt }, aktionen: [] };
    }

    case "doppelklick":
    case "enter":
      return ketteBeenden(z);

    case "zurueck":
      return z.kette.length ? { zustand: { ...z, kette: z.kette.slice(0, -1) }, aktionen: [] } : nichts;

    case "esc":
      if (z.zug) return { zustand: { ...z, zug: null }, aktionen: [] };
      if (z.kette.length) return { zustand: { ...z, kette: [] }, aktionen: [] };
      if (w.art !== "auswahl") return { zustand: { ...z, werkzeug: { art: "auswahl" } }, aktionen: [] };
      return { zustand: z, aktionen: [{ art: "auswahl", ids: [] }] };

    case "entf":
      if (z.kette.length || z.zug || e.auswahl.length === 0) return nichts;
      return { zustand: z, aktionen: [{ art: "loeschen", ids: [...e.auswahl] }] };
  }
}
