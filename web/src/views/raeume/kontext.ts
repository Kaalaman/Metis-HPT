/**
 * Kontextmenü der Räume (rechte Maustaste): Fläche ansehen, „Fläche bearbeiten“, Verlegeplan,
 * dazu die Einträge der Listen links. Reine Logik ohne DOM und Preact (geprüft in
 * `web/test/rechtsklick.test.ts`); ausgeführt wird in `kontextaktion.ts`.
 *
 *   Bearbeiten, Kette offen   Fertig · letzte Ecke zurück · Werkzeug beenden
 *   Bearbeiten                (Ecke löschen / Ecke einfügen / Maß löschen) · Löschen · Auswahl aufheben
 *                             · Werkzeug (Haken) · Verlauf · Bearbeiten beenden
 *   Fläche ansehen            Fläche bearbeiten · Aussparung / Hilfslinie zeichnen
 *   Verlegeplan               Startpunkt hier · Startpunkt in der Fläche klicken · Richtung an einer Linie
 *   immer                     Alles zeigen · zurück (zur Fläche, zur Raumübersicht, zur Raumliste)
 */
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";

export type RmAktion =
  | { art: "fertig" }
  | { art: "letzte_ecke" }
  | { art: "werkzeug"; werkzeug: string }
  | { art: "ecke_loeschen"; ecke: number }
  | { art: "ecke_einfuegen"; kante: number }
  | { art: "mass_loeschen" }
  | { art: "loeschen" }
  | { art: "auswahl_aufheben" }
  | { art: "rueckgaengig" }
  | { art: "wiederholen" }
  | { art: "bearbeiten"; an: boolean }
  | { art: "startpunkt_hier" }
  | { art: "startpunkt_modus"; an: boolean }
  | { art: "richtung_modus"; an: boolean }
  | { art: "alles_zeigen" }
  | { art: "zur_flaeche" }
  | { art: "zur_raumuebersicht" }
  | { art: "zur_raumliste" }
  | { art: "im_grundriss"; raumKey: string }
  | { art: "raum_oeffnen"; raumKey: string }
  | { art: "raum_geprueft"; raumKey: string }
  | { art: "flaeche_oeffnen"; raumKey: string; flaecheKey: string; bearbeiten: boolean }
  | { art: "flaeche_geprueft"; raumKey: string; flaecheKey: string }
  | { art: "schicht_oeffnen"; raumKey: string; flaecheKey: string; index: number };

export type RmEintrag = MenueEintrag<RmAktion>;

export interface RmKontextLage {
  ebene: "geschoss" | "raum" | "flaeche" | "schicht";
  /** Gewählter Raum (auf den Ebenen raum, flaeche, schicht). */
  raumKey: string | null;
  /** „Fläche bearbeiten“ ist an. */
  edit: boolean;
  werkzeug: string;
  werkzeuge: readonly { id: string; name: string; taste: string }[];
  /** Gesetzte Ecken der laufenden Zeichnung (0 = keine). */
  offen: number;
  /** Ab so vielen Ecken ergibt „Fertig“ etwas (Aussparung 3, Hilfslinie 2). */
  offenMin: number;
  /** Gewählte Formen: Anzahl und Name (bei einer); `umriss`: der Umriss (Aufmaß) ist gewählt. */
  auswahl: { anzahl: number; name: string | null; umriss: boolean };
  /** Getroffener Griff der gewählten Form (Rechtsklick auf der Fläche). */
  griff: { art: "ecke"; ecke: number } | { art: "kante"; kante: number } | { art: "mass" } | null;
  verlauf: { undo: string | null; redo: string | null };
  /** Verlegeplan: Startpunkt lässt sich klicken (nicht beim Verfahren „Reihen mit Versatz“). */
  startpunkt: { moeglich: boolean; modus: boolean; hier: boolean };
  /** Verlegeplan: Richtung an einer Linie ausrichten. */
  richtung: { moeglich: boolean; modus: boolean };
}

export function raeumeKontext(l: RmKontextLage): RmEintrag[] {
  const aus: RmEintrag[] = [];
  const p = (text: string, wert: RmAktion, mehr: { kurz?: string; aus?: boolean; haken?: boolean; gefahr?: boolean } = {}): void => {
    aus.push({ art: "punkt", text, wert, ...mehr });
  };

  if (l.ebene === "flaeche" && l.edit) {
    if (l.offen > 0) {
      p("Fertig", { art: "fertig" }, { kurz: "Enter", aus: l.offen < l.offenMin });
      p("Letzte Ecke zurück", { art: "letzte_ecke" }, { kurz: "Rück" });
      p("Werkzeug beenden", { art: "werkzeug", werkzeug: "auswahl" }, { kurz: "Esc" });
      return aus;
    }
    if (l.auswahl.anzahl > 0) {
      aus.push(titel(l.auswahl.anzahl === 1 ? (l.auswahl.name ?? "Auswahl") : `${l.auswahl.anzahl} Formen`));
      if (l.griff?.art === "ecke") p("Ecke löschen", { art: "ecke_loeschen", ecke: l.griff.ecke });
      if (l.griff?.art === "kante") p("Ecke hier einfügen", { art: "ecke_einfuegen", kante: l.griff.kante });
      if (l.griff?.art === "mass") p("Maß löschen", { art: "mass_loeschen" });
      p(l.auswahl.umriss && l.auswahl.anzahl === 1 ? "Aufmaß verwerfen" : "Löschen", { art: "loeschen" }, { kurz: "Entf", gefahr: true });
      p("Auswahl aufheben", { art: "auswahl_aufheben" }, { kurz: "Esc" });
      aus.push(trenner());
    }
    aus.push(titel("Werkzeug"));
    for (const w of l.werkzeuge) p(w.name, { art: "werkzeug", werkzeug: w.id }, { kurz: w.taste, haken: w.id === l.werkzeug });
    aus.push(trenner());
    p(l.verlauf.undo != null ? `Rückgängig: ${l.verlauf.undo}` : "Rückgängig", { art: "rueckgaengig" }, { kurz: "Strg+Z", aus: l.verlauf.undo == null });
    p(l.verlauf.redo != null ? `Wiederholen: ${l.verlauf.redo}` : "Wiederholen", { art: "wiederholen" }, { kurz: "Strg+Y", aus: l.verlauf.redo == null });
    aus.push(trenner());
    p("Bearbeiten beenden", { art: "bearbeiten", an: false });
  } else if (l.ebene === "flaeche") {
    p("Fläche bearbeiten", { art: "bearbeiten", an: true });
    for (const w of l.werkzeuge) if (w.id === "aussparung" || w.id === "hilfslinie") p(`${w.name} zeichnen`, { art: "werkzeug", werkzeug: w.id }, { kurz: w.taste });
  } else if (l.ebene === "schicht") {
    if (l.startpunkt.moeglich) {
      if (l.startpunkt.hier) p("Startpunkt hier setzen", { art: "startpunkt_hier" });
      p("Startpunkt in der Fläche klicken", { art: "startpunkt_modus", an: !l.startpunkt.modus }, { haken: l.startpunkt.modus });
    }
    if (l.richtung.moeglich) p("Verlegerichtung an einer Linie ausrichten", { art: "richtung_modus", an: !l.richtung.modus }, { haken: l.richtung.modus });
  } else if (l.ebene === "raum" && l.raumKey) {
    p("Im Grundriss zeigen", { art: "im_grundriss", raumKey: l.raumKey });
  }

  aus.push(trenner());
  if (l.ebene === "flaeche" || l.ebene === "schicht") p("Alles zeigen", { art: "alles_zeigen" });
  if (l.ebene === "schicht") p("Zur Fläche", { art: "zur_flaeche" });
  if (l.ebene === "flaeche") p("Zur Raumübersicht", { art: "zur_raumuebersicht" });
  if (l.ebene === "raum") p("Zur Raumliste des Geschosses", { art: "zur_raumliste" });
  return aus;
}

/** Menü an einem Raum in der linken Spalte (wählt ihn nicht schon beim Rechtsklick). */
export function raumEintragKontext(r: { raumKey: string; name: string; offen: boolean; zuPruefen: number }): RmEintrag[] {
  const aus: RmEintrag[] = [titel(r.name)];
  if (!r.offen) aus.push({ art: "punkt", text: "Öffnen", wert: { art: "raum_oeffnen", raumKey: r.raumKey } });
  aus.push({ art: "punkt", text: "Im Grundriss zeigen", wert: { art: "im_grundriss", raumKey: r.raumKey } });
  if (r.zuPruefen > 0) aus.push({ art: "punkt", text: r.zuPruefen === 1 ? "Neue Fläche als geprüft markieren" : `${r.zuPruefen} neue Flächen als geprüft markieren`, wert: { art: "raum_geprueft", raumKey: r.raumKey } });
  return aus;
}

/** Menü an einer Fläche in der linken Spalte. */
export function flaecheEintragKontext(f: { raumKey: string; flaecheKey: string; name: string; offen: boolean; neuPruefen: boolean }): RmEintrag[] {
  const aus: RmEintrag[] = [titel(f.name)];
  if (!f.offen) aus.push({ art: "punkt", text: "Öffnen", wert: { art: "flaeche_oeffnen", raumKey: f.raumKey, flaecheKey: f.flaecheKey, bearbeiten: false } });
  aus.push({ art: "punkt", text: "Fläche bearbeiten", wert: { art: "flaeche_oeffnen", raumKey: f.raumKey, flaecheKey: f.flaecheKey, bearbeiten: true } });
  if (f.neuPruefen) aus.push({ art: "punkt", text: "Als geprüft markieren", wert: { art: "flaeche_geprueft", raumKey: f.raumKey, flaecheKey: f.flaecheKey } });
  return aus;
}
