/**
 * Verteiler der rechten Maustaste für die ganze Oberfläche (Kopfzeile und alle drei Spalten).
 * Hört beim Fenster auf `contextmenu`: Hat ein Element das Menü schon selbst geöffnet
 * (`preventDefault`, z. B. die Zeichenfläche im Grundriss), passiert nichts. Sonst werden die
 * Beiträge der angeklickten Elemente (`kontextBeitrag`), die Einträge der Ansicht
 * (`Ansicht.kontext`) und die des Rahmens (`rahmenkontext.ts`) zu einem Menü verbunden.
 * Die Menütaste bzw. Umschalt+F10 löst dasselbe Ereignis am fokussierten Element aus.
 */
import { einstellungen, geheZu, geheZurStartseite, imProjekt, PROJEKT_REITER, route, seitenleistenZuruecksetzen, setzeEinstellungen, type AnsichtId } from "../state.ts";
import { beitraegeVon, oeffneKontextmenue, type Handlung } from "../ui/kontextmenue.tsx";
import { mitWert, verbinde, type MenueEintrag } from "../ui/menue.ts";
import { ANSICHTEN } from "../views/index.ts";
import { bereichAusIds, browserMenueLassen, rahmenMenue, type RahmenAktion } from "./rahmenkontext.ts";

function fuehreAus(a: RahmenAktion): void {
  switch (a.art) {
    case "reiter":
      geheZu(a.id as AnsichtId);
      return;
    case "startseite":
      geheZurStartseite();
      return;
    case "bibliothek":
      geheZu("bibliothek");
      return;
    case "einstellungen":
      geheZu("einstellungen");
      return;
    case "spalte":
      setzeEinstellungen(a.seite === "l" ? { linksOffen: a.offen } : { rechtsOffen: a.offen });
      return;
    case "breiten_zuruecksetzen":
      seitenleistenZuruecksetzen();
      return;
  }
}

const TIPPFELD = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]), textarea, select, [contenteditable=""], [contenteditable="true"]';

function idsVon(el: Element | null): string[] {
  const ids: string[] = [];
  for (let e = el; e; e = e.parentElement) if (e.id) ids.push(e.id);
  return ids;
}

function beimRechtsklick(ev: MouseEvent): void {
  if (ev.defaultPrevented) return;
  const ziel = ev.target instanceof Element ? ev.target : document.activeElement;
  // Mit der Maus kommt button 2; Menütaste/Umschalt+F10 melden button 0 am fokussierten Element.
  const maus = ev.button === 2;
  const auswahlText = getSelection()?.toString() ?? "";
  if (browserMenueLassen({ tippfeld: !!ziel?.closest(TIPPFELD), textMarkiert: auswahlText.trim() !== "", umschalt: ev.shiftKey, maus })) return;
  // Dialoge und das Menü selbst haben kein Rechtsklick-Menü.
  if (ziel?.closest(".kmenue, dialog, [role=dialog]")) return;
  const bereich = bereichAusIds(idsVon(ziel)) ?? "mitte";

  const r = route.peek();
  const ansicht = ANSICHTEN[r.ansicht];
  const e = einstellungen.peek();
  const beitrag = beitraegeVon(ev);
  const teile: MenueEintrag<Handlung>[][] = [...beitrag.teile];
  if (bereich !== "kopf" && ansicht.kontext && !beitrag.allein) {
    try {
      teile.push([...ansicht.kontext(bereich)]);
    } catch (fehler) {
      // Ein Fehler in den Einträgen der Ansicht soll das Menü des Rahmens nicht verhindern.
      console.error(fehler);
    }
  }
  teile.push(
    mitWert(
      rahmenMenue({
        bereich,
        imProjekt: imProjekt.peek(),
        ansicht: r.ansicht,
        reiter: PROJEKT_REITER.map((id) => ({ id, titel: ANSICHTEN[id].titel })),
        linksOffen: e.linksOffen,
        rechtsOffen: e.rechtsOffen,
      }),
      (a): Handlung => () => fuehreAus(a),
    ),
  );
  const eintraege = verbinde(teile);
  if (!eintraege.some((x) => x.art === "punkt")) return;
  ev.preventDefault();

  let x = ev.clientX;
  let y = ev.clientY;
  if (!maus || (x === 0 && y === 0)) {
    // Tastatur: unter dem fokussierten Element öffnen.
    const box = (ziel instanceof Element ? ziel : document.body).getBoundingClientRect();
    x = box.left + Math.min(16, box.width / 2);
    y = box.top + Math.min(box.height, 28);
  }
  oeffneKontextmenue(x, y, eintraege, { tastatur: !maus });
}

/** Einmal beim Start des Rahmens; gibt eine Funktion zum Abmelden zurück. */
export function installiereRechtsklick(): () => void {
  addEventListener("contextmenu", beimRechtsklick);
  return () => removeEventListener("contextmenu", beimRechtsklick);
}
