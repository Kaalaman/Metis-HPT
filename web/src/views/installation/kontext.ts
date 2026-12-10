/**
 * Kontextmenü der Installation (rechte Maustaste auf der Zeichenfläche, in den Spalten, an einer Ebene).
 * Reine Logik ohne DOM und Preact (geprüft in `web/test/rechtsklick.test.ts`); ausgeführt wird in `kontextaktion.ts`.
 *
 *   Kette wird gezeichnet   Fertig · letzten Punkt zurück · abbrechen · Werkzeug beenden
 *   anderes Werkzeug        Werkzeug beenden
 *   Auswahl                 (Stützpunkt entfernen) · Duplizieren · Löschen · Auswahl aufheben
 *   immer                   Ebene bearbeiten (Haken) · alle Ebenen zeigen · Verlauf · Alles zeigen
 *
 * Ein Rechtsklick auf ein Element, das nicht ausgewählt ist, wählt es aus (nur mit dem Werkzeug
 * „Auswahl“); einer auf die Auswahl oder ins Leere ändert sie nicht.
 */
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";

import type { Gewerk } from "../../../../shared/installation/model.ts";

export type InstGewerk = Gewerk;

export type InstAktion =
  | { art: "fertig" }
  | { art: "zurueck" }
  | { art: "abbrechen" }
  | { art: "werkzeug_beenden" }
  | { art: "griff_entfernen"; id: string; teil: string; index: number }
  | { art: "duplizieren"; id: string }
  | { art: "loeschen"; ids: string[] }
  | { art: "auswahl_aufheben" }
  | { art: "gewerk"; gewerk: InstGewerk }
  | { art: "sichtbar"; gewerk: InstGewerk; an: boolean }
  | { art: "nur_ebene"; gewerk: InstGewerk }
  | { art: "alle_ebenen" }
  | { art: "rueckgaengig" }
  | { art: "wiederholen" }
  | { art: "alles_zeigen" };

export interface InstKontextLage {
  /** Werkzeug „Auswahl“ ist aktiv. */
  auswahlWerkzeug: boolean;
  /** Ein Werkzeug mit Klick-Kette (Leitung, Heizkreis als Vieleck, Zuleitung). */
  kettenWerkzeug: boolean;
  /** Gesetzte Punkte der laufenden Kette. */
  kette: number;
  /** Punkte, ab denen „Fertig“ ein Element ergibt (Leitung 2, Fläche 3). */
  ketteMin: number;
  /** Ausgewählte Elemente mit Namen (nach der Regel für den Rechtsklick). */
  auswahl: readonly { id: string; name: string }[];
  /** Getroffener Griff eines ausgewählten Elements, wenn er sich entfernen lässt. */
  griff: { id: string; teil: string; index: number } | null;
  gewerk: InstGewerk;
  gewerke: readonly { id: InstGewerk; name: string; sichtbar: boolean }[];
  verlauf: { undo: string | null; redo: string | null };
  /** 3D-Ansicht: nur ansehen und auswählen. */
  drei: boolean;
}

export function auswahlBeiRechtsklick(trefferId: string | null, gewaehlt: readonly string[]): "behalten" | "waehlen" {
  return trefferId == null || gewaehlt.includes(trefferId) ? "behalten" : "waehlen";
}

export function installationKontext(l: InstKontextLage): MenueEintrag<InstAktion>[] {
  const aus: MenueEintrag<InstAktion>[] = [];
  const p = (text: string, wert: InstAktion, mehr: { kurz?: string; aus?: boolean; haken?: boolean; gefahr?: boolean } = {}): void => {
    aus.push({ art: "punkt", text, wert, ...mehr });
  };

  if (!l.drei && l.kettenWerkzeug && l.kette > 0) {
    p("Fertig", { art: "fertig" }, { kurz: "Enter", aus: l.kette < l.ketteMin });
    p("Letzten Punkt zurück", { art: "zurueck" }, { kurz: "Rück" });
    p("Abbrechen", { art: "abbrechen" }, { kurz: "Esc" });
    p("Werkzeug beenden", { art: "werkzeug_beenden" });
    return aus;
  }
  if (!l.drei && !l.auswahlWerkzeug) {
    p("Werkzeug beenden", { art: "werkzeug_beenden" }, { kurz: "Esc" });
    aus.push(trenner());
  }

  if (l.auswahl.length > 0) {
    const eins = l.auswahl.length === 1 ? l.auswahl[0]! : null;
    aus.push(titel(eins ? eins.name : `${l.auswahl.length} Elemente`));
    if (l.griff && !l.drei) p("Stützpunkt entfernen", { art: "griff_entfernen", ...l.griff });
    if (eins && !l.drei) p("Duplizieren", { art: "duplizieren", id: eins.id });
    p("Löschen", { art: "loeschen", ids: l.auswahl.map((a) => a.id) }, { kurz: "Entf", gefahr: true });
    p("Auswahl aufheben", { art: "auswahl_aufheben" }, { kurz: "Esc" });
    aus.push(trenner());
  }

  aus.push(titel("Ebene bearbeiten"));
  for (const g of l.gewerke) p(g.name, { art: "gewerk", gewerk: g.id }, { haken: g.id === l.gewerk });
  if (l.gewerke.some((g) => !g.sichtbar)) p("Alle Ebenen zeigen", { art: "alle_ebenen" });
  aus.push(trenner());
  p(l.verlauf.undo != null ? `Rückgängig: ${l.verlauf.undo}` : "Rückgängig", { art: "rueckgaengig" }, { kurz: "Strg+Z", aus: l.verlauf.undo == null });
  p(l.verlauf.redo != null ? `Wiederholen: ${l.verlauf.redo}` : "Wiederholen", { art: "wiederholen" }, { kurz: "Strg+Y", aus: l.verlauf.redo == null });
  if (!l.drei) p("Alles zeigen", { art: "alles_zeigen" });
  return aus;
}

/** Menü an einer Ebene in der linken Spalte. */
export function ebenenKontext(g: { id: InstGewerk; name: string; sichtbar: boolean }, aktiv: InstGewerk, alle: readonly { sichtbar: boolean }[]): MenueEintrag<InstAktion>[] {
  const aus: MenueEintrag<InstAktion>[] = [titel(g.name)];
  if (g.id !== aktiv) aus.push({ art: "punkt", text: "Diese Ebene bearbeiten", wert: { art: "gewerk", gewerk: g.id } });
  aus.push({ art: "punkt", text: g.sichtbar ? "Ausblenden" : "Einblenden", wert: { art: "sichtbar", gewerk: g.id, an: !g.sichtbar } });
  aus.push({ art: "punkt", text: "Nur diese Ebene zeigen", wert: { art: "nur_ebene", gewerk: g.id }, aus: g.sichtbar && alle.filter((x) => x.sichtbar).length === 1 });
  if (alle.some((x) => !x.sichtbar)) aus.push({ art: "punkt", text: "Alle Ebenen zeigen", wert: { art: "alle_ebenen" } });
  return aus;
}
