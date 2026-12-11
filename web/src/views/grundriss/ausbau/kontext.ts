/**
 * Kontextmenü des Ausbaus (rechte Maustaste): Werkzeug beenden, Drehen, Duplizieren, Löschen,
 * Auswahl aufheben, Verlauf, Alles zeigen, Umschalten nach Rohbau.
 */
import { auswahl, setzeAuswahl } from "../../../state.ts";
import { oeffneKontextmenue, type Handlung } from "../../../ui/kontextmenue.tsx";
import { aufraeumen, titel, trenner, type MenueEintrag } from "../../../ui/menue.ts";
import { ausbauAllesZeigen } from "./mitte.tsx";
import { ausbauVon, drehe, dupliziere, loesche, melde, rueckgaengig, setzeModus, verlaufInfo, wiederholen, wz } from "./daten.ts";

const punkt = (text: string, wert: Handlung, extra: { kurz?: string; aus?: boolean; gefahr?: boolean } = {}): MenueEintrag<Handlung> => ({ art: "punkt", text, wert, ...extra });

function eintraege(): MenueEintrag<Handlung>[] {
  const ids = auswahl.peek().filter((id) => ausbauVon(id));
  const w = wz.peek().werkzeug;
  const v = verlaufInfo();
  const aus: MenueEintrag<Handlung>[] = [];
  if (w.art !== "auswahl") {
    if (w.art === "setzen") aus.push(punkt("Vorschau drehen", () => melde({ art: "drehen" }), { kurz: "R" }));
    aus.push(punkt("Einfügen beenden", () => melde({ art: "werkzeug", werkzeug: { art: "auswahl" } }), { kurz: "Esc" }), trenner());
  }
  if (ids.length) {
    const erstes = ausbauVon(ids[0]!);
    aus.push(titel(ids.length === 1 ? (erstes?.data.name ?? "Element") : `${ids.length} Elemente`));
    aus.push(punkt("Um 90° drehen", () => drehe(ids), { kurz: "R" }));
    if (ids.length === 1 && erstes) aus.push(punkt("Duplizieren", () => dupliziere(erstes)));
    aus.push(punkt("Löschen", () => loesche(ids), { kurz: "Entf", gefahr: true }), punkt("Auswahl aufheben", () => setzeAuswahl([]), { kurz: "Esc" }), trenner());
  }
  aus.push(
    punkt(v.undo ? `Rückgängig: ${v.undo}` : "Rückgängig", rueckgaengig, { kurz: "Strg+Z", aus: v.undo === null }),
    punkt(v.redo ? `Wiederholen: ${v.redo}` : "Wiederholen", wiederholen, { kurz: "Strg+Y", aus: v.redo === null }),
    trenner(),
    punkt("Alles zeigen", () => ausbauAllesZeigen()),
    punkt("Zum Rohbau wechseln", () => setzeModus("rohbau")),
  );
  return aufraeumen(aus);
}

/** Rechte Maustaste auf der Zeichenfläche; ein nicht gewähltes Element unter dem Zeiger wird gewählt. */
export function oeffneAusbauMenue(x: number, y: number, treffer: string | null, tastatur: boolean): void {
  if (treffer && !auswahl.peek().includes(treffer)) setzeAuswahl([treffer]);
  oeffneKontextmenue(x, y, eintraege(), { tastatur });
}

/** Rechte Maustaste in den Spalten. */
export function ausbauBereichMenue(): MenueEintrag<Handlung>[] {
  return eintraege();
}
