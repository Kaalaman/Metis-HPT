/**
 * Kontextmenü des Grundrisses (rechte Maustaste): welche Einträge passen zur Lage?
 * Reine Logik ohne DOM und Preact (geprüft in `web/test/grundriss-kontext.test.ts`);
 * ausgeführt werden die Aktionen in `kontextaktion.ts`.
 *
 *   Wand/Hilfslinie wird gezeichnet   Kette beenden · letzte Linie zurück · Seite umkehren · Werkzeug beenden
 *   anderes Werkzeug                  Werkzeug beenden · Zeichnen · Verlauf · Alles zeigen
 *   Auswahl, Rechtsklick auf ein Teil Aktionen des Teils · Bedingungen · Maße · Löschen
 *   Auswahl, Rechtsklick ins Leere    Zeichnen · Verlauf · Alles zeigen (· Auswahl aufheben)
 *
 * Ein Rechtsklick auf ein Teil, das nicht ausgewählt ist, wählt es aus; einer auf die
 * Auswahl behält sie (auch eine Mehrfachauswahl). Ins Leere ändert er die Auswahl nicht.
 */
import type { Vec } from "../../../../shared/sketch/geometry.ts";
import type { BedingungArt, MassArt } from "../../../../shared/sketch/model.ts";
import type { Sketch } from "../../../../shared/sketch/sketch.ts";
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";
import { bedingungsAngebote, massAngebote } from "./angebote.ts";
import type { Treffer } from "./GrundrissEbene.tsx";
import { WERKZEUGE, type Werkzeug } from "./werkzeuge.ts";

export type GrAktion =
  | { art: "kette_beenden" }
  | { art: "letzte_linie" }
  | { art: "kette_seite" }
  | { art: "werkzeug"; werkzeug: Werkzeug }
  | { art: "mass_abbrechen" }
  | { art: "seite_umkehren"; ids: string[] }
  | { art: "linie_art"; id: string; zu: "wand" | "hilfslinie" }
  | { art: "oeffnung_hier"; oeffnung: "tuer" | "fenster"; wandId: string; punkt: Vec }
  | { art: "aufschlag_wechseln"; id: string }
  | { art: "oeffnung_art"; id: string; zu: "tuer" | "fenster" }
  | { art: "drehen"; id: string; grad: number }
  | { art: "mass_wert"; id: string }
  | { art: "mass_treibend"; id: string; treibend: boolean }
  | { art: "bedingung"; bedingung: BedingungArt; refs: string[] }
  | { art: "mass"; mass: MassArt; refs: string[] }
  | { art: "raum_oeffnen"; raumId: string }
  | { art: "loeschen" }
  | { art: "auswahl_aufheben" }
  | { art: "rueckgaengig" }
  | { art: "wiederholen" }
  | { art: "alles_zeigen" };

export type GrEintrag = MenueEintrag<GrAktion>;

export interface KontextLage {
  s: Sketch;
  werkzeug: Werkzeug;
  /** Eine Kette (Wand/Hilfslinie) wird gerade gezeichnet. */
  zeichnet: boolean;
  /** Linien der laufenden Kette (0: erst der Anfangspunkt steht). */
  kettenLinien: number;
  /** Im Maß-Werkzeug ist das erste Teil schon angeklickt. */
  massAnfang: boolean;
  /** Ausgewählte Element-ids, schon nach der Regel für den Rechtsklick (siehe `auswahlBeiRechtsklick`). */
  auswahl: readonly string[];
  /** Gewählter Raum (nur er, ohne weitere Teile). */
  raum: { raumId: string; anzeigeName: string } | null;
  /** Teil unter dem Zeiger (Drehgriff schon auf sein Objekt umgelegt). */
  treffer: Treffer | null;
  /** Mit der Tastatur geöffnet: Menü zur Auswahl auch ohne Treffer. */
  tastatur: boolean;
  /** Lage des Rechtsklicks im Modell (cm). */
  punkt: Vec;
  verlauf: { undo: string | null; redo: string | null };
  /** Länge für Texte (Einheit aus den Einstellungen). */
  laenge: (cm: number) => string;
}

/** Drehgriff zählt als sein Objekt. */
export function trefferFuerMenue(t: Treffer | null): Treffer | null {
  return t?.art === "drehgriff" ? { id: t.id, art: "objekt" } : t;
}

/**
 * Was ein Rechtsklick mit der Auswahl macht: `behalten` (ins Leere oder auf schon Ausgewähltes)
 * oder `waehlen` (das getroffene Teil allein auswählen).
 */
export function auswahlBeiRechtsklick(t: Treffer | null, gewaehlt: ReadonlySet<string>): "behalten" | "waehlen" {
  if (!t || gewaehlt.has(t.id)) return "behalten";
  return "waehlen";
}

const punkt = (text: string, wert: GrAktion, mehr: Partial<Omit<Extract<GrEintrag, { art: "punkt" }>, "art" | "text" | "wert">> = {}): GrEintrag => ({ art: "punkt", text, wert, ...mehr });

/** Werkzeuge im Menü (die übrigen Objekte über ihre Tasten bzw. links). */
const MENUE_WERKZEUGE: readonly Werkzeug[] = ["wand", "hilfslinie", "tuer", "fenster", "mass", "moebel"];

function zeichnenTeil(aktiv: Werkzeug): GrEintrag[] {
  const aus: GrEintrag[] = [titel("Zeichnen")];
  for (const id of MENUE_WERKZEUGE) {
    if (id === aktiv) continue;
    const w = WERKZEUGE.find((x) => x.id === id)!;
    aus.push(punkt(w.name, { art: "werkzeug", werkzeug: id }, { kurz: w.taste }));
  }
  return aus;
}

function allgemeinTeil(l: KontextLage): GrEintrag[] {
  return [
    trenner(),
    punkt(l.verlauf.undo ? `Rückgängig: ${l.verlauf.undo}` : "Rückgängig", { art: "rueckgaengig" }, { kurz: "Strg+Z", aus: l.verlauf.undo === null }),
    punkt(l.verlauf.redo ? `Wiederholen: ${l.verlauf.redo}` : "Wiederholen", { art: "wiederholen" }, { kurz: "Strg+Y", aus: l.verlauf.redo === null }),
    trenner(),
    punkt("Alles zeigen", { art: "alles_zeigen" }),
  ];
}

/** Einträge für die Teile einer Auswahl (ein Teil oder mehrere). */
function auswahlTeil(l: KontextLage, ids: readonly string[]): GrEintrag[] {
  const s = l.s;
  const aus: GrEintrag[] = [];
  if (ids.length === 1) {
    const id = ids[0]!;
    const lin = s.linien.get(id);
    const oe = s.oeffnungen.get(id);
    const ob = s.objekte.get(id);
    const ma = s.masse.get(id);
    if (lin && lin.data.art === "wand") {
      aus.push(punkt("Wandseite umkehren", { art: "seite_umkehren", ids: [id] }, { kurz: "Leertaste" }));
      aus.push(punkt("Zur Hilfslinie machen", { art: "linie_art", id, zu: "hilfslinie" }));
      if (l.treffer?.id === id) {
        aus.push(trenner());
        aus.push(punkt("Tür hier einsetzen", { art: "oeffnung_hier", oeffnung: "tuer", wandId: id, punkt: l.punkt }));
        aus.push(punkt("Fenster hier einsetzen", { art: "oeffnung_hier", oeffnung: "fenster", wandId: id, punkt: l.punkt }));
      }
    } else if (lin) {
      aus.push(punkt("Zur Wand machen", { art: "linie_art", id, zu: "wand" }));
    } else if (oe) {
      if (oe.data.art === "tuer" && oe.data.aufschlag !== 0) aus.push(punkt("Aufschlag zur anderen Seite", { art: "aufschlag_wechseln", id }));
      aus.push(oe.data.art === "tuer" ? punkt("Zum Fenster machen", { art: "oeffnung_art", id, zu: "fenster" }) : punkt("Zur Tür machen", { art: "oeffnung_art", id, zu: "tuer" }));
    } else if (ob) {
      aus.push(punkt("Um 90° drehen ↻", { art: "drehen", id, grad: 90 }));
      aus.push(punkt("Um 90° drehen ↺", { art: "drehen", id, grad: -90 }));
    } else if (ma) {
      if (ma.data.treibend) aus.push(punkt("Wert ändern …", { art: "mass_wert", id }));
      aus.push(punkt("Maß steuert die Geometrie", { art: "mass_treibend", id, treibend: !ma.data.treibend }, { haken: ma.data.treibend }));
    }
  } else {
    const waende = ids.filter((id) => s.linien.get(id)?.data.art === "wand");
    if (waende.length > 0) aus.push(punkt(waende.length === 1 ? "Wandseite umkehren" : `Wandseiten umkehren (${waende.length})`, { art: "seite_umkehren", ids: waende }, { kurz: "Leertaste" }));
  }

  const bed = bedingungsAngebote(s, ids);
  if (bed.length > 0) {
    aus.push(trenner(), titel("Bedingung"));
    for (const a of bed) aus.push(punkt(a.text, { art: "bedingung", bedingung: a.art, refs: a.refs }, a.vorhandenId !== undefined ? { haken: true, aus: true } : {}));
  }
  const mas = massAngebote(s, ids);
  if (mas.length > 0) {
    aus.push(trenner(), titel("Maß anlegen"));
    for (const a of mas) aus.push(punkt(`${a.text} ${a.art === "winkel" ? `${Math.round(a.wert * 10) / 10}°` : l.laenge(a.wert)}`, { art: "mass", mass: a.art, refs: a.refs }));
  }
  aus.push(trenner(), punkt(ids.length === 1 ? "Löschen" : `${ids.length} Teile löschen`, { art: "loeschen" }, { kurz: "Entf", gefahr: true }));
  return aus;
}

/** Alle Einträge für die Lage (Trenner und leere Titel räumt das Menü selbst auf). */
export function grundrissKontext(l: KontextLage): GrEintrag[] {
  const w = l.werkzeug;
  if (w !== "auswahl") {
    const aus: GrEintrag[] = [];
    if (l.zeichnet && (w === "wand" || w === "hilfslinie")) {
      aus.push(punkt(w === "wand" ? "Wand beenden" : "Hilfslinie beenden", { art: "kette_beenden" }, { kurz: "Enter" }));
      aus.push(punkt("Letzte Linie zurücknehmen", { art: "letzte_linie" }, { kurz: "Rücktaste", aus: l.kettenLinien === 0 }));
      if (w === "wand") aus.push(punkt("Wandseite umkehren", { art: "kette_seite" }, { kurz: "Leertaste" }));
      aus.push(trenner(), punkt("Werkzeug beenden", { art: "werkzeug", werkzeug: "auswahl" }, { kurz: "Esc" }));
      return aus;
    }
    if (w === "mass" && l.massAnfang) aus.push(punkt("Maß abbrechen", { art: "mass_abbrechen" }, { kurz: "Esc" }));
    aus.push(punkt("Werkzeug beenden", { art: "werkzeug", werkzeug: "auswahl" }, { kurz: "Esc" }));
    aus.push(trenner(), ...zeichnenTeil(w), ...allgemeinTeil(l));
    return aus;
  }

  const ids = l.auswahl.filter((id) => !l.s.raeume.has(id));
  const zurAuswahl = l.treffer !== null || l.tastatur;
  if (zurAuswahl && ids.length > 0) return [...auswahlTeil(l, ids), trenner(), punkt("Auswahl aufheben", { art: "auswahl_aufheben" }, { kurz: "Esc" })];
  if (zurAuswahl && l.raum) {
    return [titel(l.raum.anzeigeName), punkt("In „Räume“ öffnen", { art: "raum_oeffnen", raumId: l.raum.raumId }), trenner(), punkt("Auswahl aufheben", { art: "auswahl_aufheben" }, { kurz: "Esc" })];
  }
  const aus: GrEintrag[] = [...zeichnenTeil(w), ...allgemeinTeil(l)];
  if (ids.length > 0 || l.raum) aus.push(punkt("Auswahl aufheben", { art: "auswahl_aufheben" }, { kurz: "Esc" }));
  return aus;
}
