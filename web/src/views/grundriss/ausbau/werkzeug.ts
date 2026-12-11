/**
 * Zustandsautomat der Werkzeuge im Grundriss-Modus „Ausbau“ – ohne DOM und ohne Signale
 * (Tests: web/test/ausbau-werkzeug.test.ts). Muster: views/installation/werkzeug.ts.
 *
 *   auswahl  Klick wählt, Umschalt nimmt hinzu/heraus, Ziehen verschiebt, Entf löscht.
 *   setzen   Klick setzt die gewählte Vorlage ab (Mitte am Cursor); das Werkzeug bleibt für
 *            weitere. R dreht die Vorschau um 90°.
 *   achse    Zwei Klicks: Anfang und Ende eines Achsen-Bauteils (Balken, Träger, Rohr, Kanal).
 */
import type { Vec } from "../../../../../shared/sketch/geometry.ts";

export type Werkzeug = { art: "auswahl" } | { art: "setzen"; vorlageId: string } | { art: "achse"; vorlageId: string };

export interface Zug {
  ids: string[];
  id: string;
  anker: Vec;
  versatz: Vec;
  startRoh: Vec;
  dx: number;
  dy: number;
  bewegt: boolean;
  verkleinern: boolean;
}

export interface WzZustand {
  werkzeug: Werkzeug;
  /** Anfang der Achse (Werkzeug "achse"). */
  anfang: Vec | null;
  /** Drehung der Vorschau beim Setzen (Grad). */
  winkel_grad: number;
  cursor: Vec | null;
  zug: Zug | null;
}

export const START: WzZustand = { werkzeug: { art: "auswahl" }, anfang: null, winkel_grad: 0, cursor: null, zug: null };

export type Ereignis =
  | { art: "ab"; roh: Vec; punkt: Vec; treffer: string | null; anker: Vec | null; umschalt: boolean; auswahl: readonly string[] }
  | { art: "bewegt"; roh: Vec; punkt: Vec; schwelle_cm: number }
  | { art: "auf" }
  | { art: "weg" }
  | { art: "esc" }
  | { art: "drehen" }
  | { art: "entf"; auswahl: readonly string[] }
  | { art: "werkzeug"; werkzeug: Werkzeug };

export type Aktion =
  | { art: "auswahl"; ids: string[] }
  | { art: "setzen"; vorlageId: string; punkt: Vec; winkel_grad: number }
  | { art: "achse"; vorlageId: string; a: Vec; b: Vec }
  | { art: "verschieben"; ids: string[]; dx: number; dy: number }
  | { art: "drehen"; ids: string[] }
  | { art: "loeschen"; ids: string[] };

export interface Schritt {
  zustand: WzZustand;
  aktionen: Aktion[];
}

const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Punkt, den die Fläche beim Ziehen fangen soll: Cursor plus Versatz vom Anfassen. */
export function zugZiel(z: WzZustand, roh: Vec): Vec {
  return z.zug ? { x: roh.x + z.zug.versatz.x, y: roh.y + z.zug.versatz.y } : roh;
}

export function schritt(z: WzZustand, e: Ereignis): Schritt {
  const nichts: Schritt = { zustand: z, aktionen: [] };
  const w = z.werkzeug;
  switch (e.art) {
    case "werkzeug":
      return { zustand: { ...z, werkzeug: e.werkzeug, anfang: null, zug: null }, aktionen: [] };
    case "weg":
      return z.cursor === null ? nichts : { zustand: { ...z, cursor: null }, aktionen: [] };
    case "bewegt": {
      const zug = z.zug;
      if (!zug) return { zustand: { ...z, cursor: e.punkt }, aktionen: [] };
      const bewegt = zug.bewegt || dist(e.roh, zug.startRoh) > e.schwelle_cm;
      if (!bewegt) return { zustand: { ...z, cursor: e.punkt }, aktionen: [] };
      return { zustand: { ...z, cursor: e.punkt, zug: { ...zug, bewegt, dx: e.punkt.x - zug.anker.x, dy: e.punkt.y - zug.anker.y } }, aktionen: [] };
    }
    case "auf": {
      const zug = z.zug;
      if (!zug) return nichts;
      const zustand = { ...z, zug: null };
      if (zug.bewegt && (zug.dx !== 0 || zug.dy !== 0)) return { zustand, aktionen: [{ art: "verschieben", ids: zug.ids, dx: zug.dx, dy: zug.dy }] };
      if (!zug.bewegt && zug.verkleinern) return { zustand, aktionen: [{ art: "auswahl", ids: [zug.id] }] };
      return { zustand, aktionen: [] };
    }
    case "ab": {
      if (w.art === "setzen") return { zustand: z, aktionen: [{ art: "setzen", vorlageId: w.vorlageId, punkt: e.punkt, winkel_grad: z.winkel_grad }] };
      if (w.art === "achse") {
        if (!z.anfang) return { zustand: { ...z, anfang: e.punkt }, aktionen: [] };
        if (dist(z.anfang, e.punkt) < 1) return nichts;
        return { zustand: { ...z, anfang: null }, aktionen: [{ art: "achse", vorlageId: w.vorlageId, a: z.anfang, b: e.punkt }] };
      }
      const t = e.treffer;
      if (!t) return e.umschalt || e.auswahl.length === 0 ? nichts : { zustand: z, aktionen: [{ art: "auswahl", ids: [] }] };
      const gewaehlt = e.auswahl.includes(t);
      if (e.umschalt) return { zustand: z, aktionen: [{ art: "auswahl", ids: gewaehlt ? e.auswahl.filter((id) => id !== t) : [...e.auswahl, t] }] };
      const aktionen: Aktion[] = gewaehlt ? [] : [{ art: "auswahl", ids: [t] }];
      if (!e.anker) return { zustand: z, aktionen };
      const zug: Zug = {
        ids: gewaehlt ? [...e.auswahl] : [t],
        id: t,
        anker: e.anker,
        versatz: { x: e.anker.x - e.roh.x, y: e.anker.y - e.roh.y },
        startRoh: e.roh,
        dx: 0,
        dy: 0,
        bewegt: false,
        verkleinern: gewaehlt && e.auswahl.length > 1,
      };
      return { zustand: { ...z, zug }, aktionen };
    }
    case "drehen":
      if (w.art === "setzen") return { zustand: { ...z, winkel_grad: (z.winkel_grad + 90) % 360 }, aktionen: [] };
      return nichts;
    case "esc":
      if (z.zug) return { zustand: { ...z, zug: null }, aktionen: [] };
      if (z.anfang) return { zustand: { ...z, anfang: null }, aktionen: [] };
      if (w.art !== "auswahl") return { zustand: { ...z, werkzeug: { art: "auswahl" } }, aktionen: [] };
      return { zustand: z, aktionen: [{ art: "auswahl", ids: [] }] };
    case "entf":
      if (z.zug || e.auswahl.length === 0) return nichts;
      return { zustand: z, aktionen: [{ art: "loeschen", ids: [...e.auswahl] }] };
  }
}
