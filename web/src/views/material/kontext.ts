/**
 * Kontextmenü des Reiters „Material“ (rechte Maustaste): was gezählt wird und Export.
 * Reine Logik ohne DOM und Preact (geprüft in `web/test/rechtsklick.test.ts`).
 */
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";

export type MatAktion = { art: "alle" } | { art: "keine" } | { art: "nur_raum"; geschossId: string; raumKey: string } | { art: "export"; format: "csv" | "json" };

export function materialKontext(l: { exportMoeglich: boolean; raum: { geschossId: string; raumKey: string; name: string } | null }): MenueEintrag<MatAktion>[] {
  const aus: MenueEintrag<MatAktion>[] = [];
  if (l.raum) {
    aus.push(titel(l.raum.name), { art: "punkt", text: "Nur diesen Raum zählen", wert: { art: "nur_raum", geschossId: l.raum.geschossId, raumKey: l.raum.raumKey } }, trenner());
  }
  aus.push(
    titel("In der Summe"),
    { art: "punkt", text: "Alle Räume und Flächen", wert: { art: "alle" } },
    { art: "punkt", text: "Keine", wert: { art: "keine" } },
    trenner(),
    { art: "punkt", text: "Als CSV exportieren", aus: !l.exportMoeglich, wert: { art: "export", format: "csv" } },
    { art: "punkt", text: "Als JSON exportieren", aus: !l.exportMoeglich, wert: { art: "export", format: "json" } },
  );
  return aus;
}
