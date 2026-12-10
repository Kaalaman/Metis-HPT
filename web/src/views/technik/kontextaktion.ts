/** Kontextmenü des Reiters „Technik“: Einträge aus `kontext.ts` mit den Handlungen verbinden. */
import { geheZu, setzeAuswahl, setzeGeschoss } from "../../state.ts";
import { bestaetige } from "../../ui/dialog.tsx";
import type { Handlung } from "../../ui/kontextmenue.tsx";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import { raeume as grundrissRaeume } from "../grundriss/daten.ts";
import { waehleRaum as waehleGrundrissRaum } from "../grundriss/editor.ts";
import { setzeGewerk, setzeWerkzeug } from "../installation/daten.ts";
import { waehleRaum as oeffneRaumInRaeume } from "../raeume/daten.ts";
import { bereich, ortVonElement, gewaehltePv, gewaehlterKreis, gewaehlterRaum, pvLoeschen, pvNeu, setzeBereich } from "./daten.ts";
import { technikKontext, type TkAktion, type TkEintrag } from "./kontext.ts";
import { BEREICHE, type Bereich } from "./logik.ts";

function fuehreAus(a: TkAktion): void {
  switch (a.art) {
    case "bereich":
      setzeBereich(a.id as Bereich);
      return;
    case "pv_neu":
      pvNeu();
      return;
    case "waehlen":
      if (a.was === "raum") gewaehlterRaum.value = a.id;
      else if (a.was === "kreis") gewaehlterKreis.value = a.id;
      else gewaehltePv.value = a.id;
      return;
    case "raum_in_raeume":
      setzeGeschoss(a.geschossId);
      geheZu("raum");
      oeffneRaumInRaeume(a.raumKey);
      return;
    case "raum_im_grundriss": {
      setzeGeschoss(a.geschossId);
      geheZu("grundriss");
      const r = grundrissRaeume.peek().find((x) => x.raumId === a.raumKey);
      if (r) waehleGrundrissRaum(r.id);
      return;
    }
    case "kreis_in_installation": {
      const ort = ortVonElement(a.id);
      if (!ort) return;
      setzeGeschoss(ort.geschossId);
      geheZu("installation");
      setzeGewerk(ort.gewerk);
      setzeWerkzeug({ art: "auswahl" });
      setzeAuswahl([a.id]);
      return;
    }
    case "pv_loeschen":
      void bestaetige({ titel: "Dachfläche löschen?", text: `„${a.name}“ wird mit allen Eingaben entfernt.`, ok: "Löschen" }).then((ja) => {
        if (ja) pvLoeschen(a.id);
      });
      return;
  }
}

export const mitHandlung = (liste: readonly TkEintrag[]): MenueEintrag<Handlung>[] => mitWert(liste, (a): Handlung => () => fuehreAus(a));

export function technikBereichMenue(): MenueEintrag<Handlung>[] {
  return mitHandlung(technikKontext({ bereich: bereich.peek(), bereiche: BEREICHE }));
}

export { ortVonElement };
