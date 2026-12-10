/** Kontextmenü des Reiters „Material“: Einträge aus `kontext.ts` mit den Handlungen verbinden. */
import type { Handlung } from "../../ui/kontextmenue.tsx";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import { aendereAuswahl, exportiere, exportMoeglich, raeume } from "./daten.ts";
import { materialKontext, type MatAktion } from "./kontext.ts";
import { alleWaehlen, keineWaehlen, setzeRaum } from "./logik.ts";

function fuehreAus(a: MatAktion): void {
  switch (a.art) {
    case "alle":
      aendereAuswahl(alleWaehlen);
      return;
    case "keine":
      aendereAuswahl((x) => keineWaehlen(x, raeume.peek()));
      return;
    case "nur_raum":
      aendereAuswahl((x) => setzeRaum(keineWaehlen(x, raeume.peek()), a, true));
      return;
    case "export":
      exportiere(a.format);
      return;
  }
}

/** Menü in den Spalten; mit `raum` zusätzlich die Einträge eines Raums der linken Liste. */
export function materialMenue(raum: { geschossId: string; raumKey: string; name: string } | null = null): MenueEintrag<Handlung>[] {
  return mitWert(materialKontext({ exportMoeglich: exportMoeglich.peek(), raum }), (a): Handlung => () => fuehreAus(a));
}
