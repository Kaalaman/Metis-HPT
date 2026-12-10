/** Kontextmenü der Bibliothek: Einträge aus `kontext.ts` mit den Handlungen verbinden. */
import type { Handlung } from "../../ui/kontextmenue.tsx";
import { mitWert, type MenueEintrag } from "../../ui/menue.ts";
import {
  aufbauAnlegen,
  aufbauDuplizieren,
  aufbauLoeschen,
  bibliothekExportieren,
  gewaehlterAufbau,
  gewaehltesMaterial,
  materialAnlegen,
  materialDuplizieren,
  materialLoeschen,
  reiter,
  setzeReiter,
  waehleAufbau,
  waehleMaterial,
  type BibReiter,
} from "./daten.ts";
import { einrichtungNeuAnlegen } from "./einrichtung.tsx";
import { bibliothekKontext, eintragKontext, type BibAktion } from "./kontext.ts";
import { regelNeuAnlegen } from "./verlegung.tsx";

/** Bereiche der Bibliothek (Umschalter links und Kontextmenü). */
export const REITER: readonly (readonly [BibReiter, string])[] = [
  ["mat", "Materialien"],
  ["auf", "Aufbauten"],
  ["vr", "Verlegeregeln"],
  ["ein", "Einrichtung"],
];

function fuehreAus(a: BibAktion): void {
  switch (a.art) {
    case "reiter":
      setzeReiter(a.reiter as BibReiter);
      return;
    case "neu":
      if (a.reiter === "mat") void materialAnlegen();
      else if (a.reiter === "auf") void aufbauAnlegen();
      else if (a.reiter === "ein") void einrichtungNeuAnlegen();
      else void regelNeuAnlegen();
      return;
    case "exportieren":
      void bibliothekExportieren();
      return;
    case "oeffnen":
      if (a.was === "material") waehleMaterial(a.id);
      else waehleAufbau(a.id);
      return;
    case "duplizieren":
      void (a.was === "material" ? materialDuplizieren(a.id) : aufbauDuplizieren(a.id));
      return;
    case "loeschen":
      void (a.was === "material" ? materialLoeschen(a.id) : aufbauLoeschen(a.id));
      return;
  }
}

const mitHandlung = (liste: readonly MenueEintrag<BibAktion>[]): MenueEintrag<Handlung>[] => mitWert(liste, (a): Handlung => () => fuehreAus(a));

export function bibliothekBereichMenue(): MenueEintrag<Handlung>[] {
  return mitHandlung(bibliothekKontext({ reiter: reiter.peek(), alle: REITER }));
}

/** Rechte Maustaste auf ein Material oder einen Aufbau der linken Liste. */
export function eintragMenue(was: "material" | "aufbau", id: string, name: string): MenueEintrag<Handlung>[] {
  const offen = (was === "material" ? gewaehltesMaterial.peek() : gewaehlterAufbau.peek()) === id;
  return mitHandlung(eintragKontext({ was, id, name, offen }));
}
