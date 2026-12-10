/**
 * Kontextmenü der Installation: Lage aus den Signalen lesen, Einträge aus `kontext.ts` holen
 * und mit den Handlungen verbinden (Zeichenfläche, Spalten, Ebenen in der linken Spalte).
 */
import { GEWERKE } from "../../../../shared/installation/katalog.ts";
import { GEWERK_REIHENFOLGE } from "../../../../shared/installation/model.ts";
import { ist3D } from "../../drei/index.ts";
import { auswahl, setzeAuswahl } from "../../state.ts";
import { oeffneKontextmenue, type Handlung } from "../../ui/kontextmenue.tsx";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import { dupliziere, elementVon, entferneGriff, gewerk, loesche, melde, rueckgaengig, setzeGewerk, setzeSichtbar, setzeWerkzeug, sichtbar, verlaufInfo, wiederholen, wz } from "./daten.ts";
import { ebenenKontext, installationKontext, type InstAktion, type InstGewerk } from "./kontext.ts";
import { elementName, entferneStuetzpunkt, type StuetzTeil, type Treffer } from "./logik.ts";
import { alleZeigen, MERK_3D } from "./mitte.tsx";
import { istKettenWerkzeug, mindestPunkte } from "./werkzeug.ts";

function fuehreAus(a: InstAktion): void {
  switch (a.art) {
    case "fertig":
      melde({ art: "enter" });
      return;
    case "zurueck":
      melde({ art: "zurueck" });
      return;
    case "abbrechen":
      melde({ art: "esc" });
      return;
    case "werkzeug_beenden":
      setzeWerkzeug({ art: "auswahl" });
      return;
    case "griff_entfernen": {
      const el = elementVon(a.id);
      if (el) entferneGriff(el, a.teil as StuetzTeil, a.index);
      return;
    }
    case "duplizieren": {
      const el = elementVon(a.id);
      if (el) dupliziere(el);
      return;
    }
    case "loeschen":
      loesche(a.ids);
      return;
    case "auswahl_aufheben":
      setzeAuswahl([]);
      return;
    case "gewerk":
      setzeGewerk(a.gewerk);
      return;
    case "sichtbar":
      setzeSichtbar(a.gewerk, a.an);
      return;
    case "nur_ebene":
      for (const g of GEWERK_REIHENFOLGE) setzeSichtbar(g, g === a.gewerk);
      if (gewerk.peek() !== a.gewerk) setzeGewerk(a.gewerk);
      return;
    case "alle_ebenen":
      for (const g of GEWERK_REIHENFOLGE) setzeSichtbar(g, true);
      return;
    case "rueckgaengig":
      rueckgaengig();
      return;
    case "wiederholen":
      wiederholen();
      return;
    case "alles_zeigen":
      alleZeigen();
      return;
  }
}

const mitHandlung = (liste: readonly MenueEintrag<InstAktion>[]): MenueEintrag<Handlung>[] => mitWert(liste, (a): Handlung => () => fuehreAus(a));

function gewerke(): { id: InstGewerk; name: string; sichtbar: boolean }[] {
  const s = sichtbar.peek();
  return GEWERK_REIHENFOLGE.map((g) => ({ id: g, name: GEWERKE[g].name, sichtbar: s[g] }));
}

function eintraege(treffer: Treffer | null): MenueEintrag<InstAktion>[] {
  const st = wz.peek();
  const w = st.werkzeug;
  const ids = auswahl.peek();
  const griff = treffer?.stuetz && ids.includes(treffer.id) ? treffer.stuetz : null;
  const el = griff && treffer ? elementVon(treffer.id) : undefined;
  return installationKontext({
    auswahlWerkzeug: w.art === "auswahl",
    kettenWerkzeug: istKettenWerkzeug(w),
    kette: st.kette.length,
    ketteMin: mindestPunkte(w),
    auswahl: ids.flatMap((id) => {
      const e = elementVon(id);
      return e ? [{ id, name: elementName(e) }] : [];
    }),
    griff: el && griff && entferneStuetzpunkt(el, griff.teil, griff.index) ? { id: el.id, teil: griff.teil, index: griff.index } : null,
    gewerk: gewerk.peek(),
    gewerke: gewerke(),
    verlauf: verlaufInfo(),
    drei: ist3D(MERK_3D),
  });
}

/** Rechte Maustaste bzw. Menütaste auf der Zeichenfläche. `treffer` nur mit dem Werkzeug „Auswahl“. */
export function oeffneInstallationsMenue(x: number, y: number, treffer: Treffer | null, tastatur: boolean): void {
  if (treffer && !auswahl.peek().includes(treffer.id)) setzeAuswahl([treffer.id]);
  oeffneKontextmenue(x, y, mitHandlung(eintraege(treffer)), { tastatur });
}

/** Rechte Maustaste in den Spalten, im Kopf der Karte oder in der 3D-Ansicht. */
export function installationBereichMenue(): MenueEintrag<Handlung>[] {
  return mitHandlung(eintraege(null));
}

/** Rechte Maustaste auf eine Ebene in der linken Spalte. */
export function ebenenMenue(g: InstGewerk): MenueEintrag<Handlung>[] {
  const alle = gewerke();
  const diese = alle.find((x) => x.id === g);
  return diese ? mitHandlung(ebenenKontext(diese, gewerk.peek(), alle)) : [];
}
