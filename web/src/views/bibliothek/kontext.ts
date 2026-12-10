/**
 * Kontextmenü der Bibliothek (rechte Maustaste). Reine Logik ohne DOM und Preact
 * (geprüft in `web/test/rechtsklick.test.ts`); ausgeführt wird in `kontextaktion.ts`.
 *
 *   überall              Bereich wechseln (Haken) · Neu im Bereich · Bibliothek exportieren
 *   Material, Aufbau     Öffnen · Duplizieren · Löschen …
 */
import { titel, trenner, type MenueEintrag } from "../../ui/menue.ts";

export type BibAktion =
  | { art: "reiter"; reiter: string }
  | { art: "neu"; reiter: string }
  | { art: "exportieren" }
  | { art: "oeffnen"; was: "material" | "aufbau"; id: string }
  | { art: "duplizieren"; was: "material" | "aufbau"; id: string }
  | { art: "loeschen"; was: "material" | "aufbau"; id: string };

const NEU: Record<string, string> = { mat: "Neues Material", auf: "Neuer Aufbau", ein: "Neuer Einrichtungsgegenstand", vr: "Neue Verlegeregel" };

export function bibliothekKontext(l: { reiter: string; alle: readonly (readonly [string, string])[] }): MenueEintrag<BibAktion>[] {
  const aus: MenueEintrag<BibAktion>[] = [titel("Bereich")];
  for (const [id, name] of l.alle) aus.push({ art: "punkt", text: name, haken: id === l.reiter, aus: id === l.reiter, wert: { art: "reiter", reiter: id } });
  aus.push(trenner());
  const neu = NEU[l.reiter];
  if (neu) aus.push({ art: "punkt", text: neu, wert: { art: "neu", reiter: l.reiter } });
  aus.push({ art: "punkt", text: "Bibliothek exportieren", wert: { art: "exportieren" } });
  return aus;
}

export function eintragKontext(e: { was: "material" | "aufbau"; id: string; name: string; offen: boolean }): MenueEintrag<BibAktion>[] {
  const aus: MenueEintrag<BibAktion>[] = [titel(e.name)];
  if (!e.offen) aus.push({ art: "punkt", text: "Öffnen", wert: { art: "oeffnen", was: e.was, id: e.id } });
  aus.push(
    { art: "punkt", text: "Duplizieren", wert: { art: "duplizieren", was: e.was, id: e.id } },
    { art: "punkt", text: "Löschen …", gefahr: true, wert: { art: "loeschen", was: e.was, id: e.id } },
  );
  return aus;
}
