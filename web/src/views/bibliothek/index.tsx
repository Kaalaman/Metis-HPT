import type { Ansicht } from "../typ.ts";
import "./bibliothek.css";
import { Links } from "./links.tsx";
import { Mitte } from "./mitte.tsx";
import { Rechts } from "./rechts.tsx";
import { bibliothekBereichMenue } from "./kontextaktion.ts";

/**
 * Materialbibliothek: Materialien mit Kennwerten und Aufbauten aus Schichten.
 * Gilt gemeinsam für alle Projekte; erreichbar von der Startseite und als Reiter im Projekt.
 *
 * Für andere Ansichten:
 *   import { materialien, aufbauten, materialVon, aufbauVon, ladeBibliothek,
 *            zeigeMaterial, zeigeAufbau, MaterialAuswahl, AufbauAuswahl, BauphysikKurz } from "./bibliothek/index.tsx";
 */
export const bibliothekAnsicht: Ansicht = { id: "bibliothek", titel: "Bibliothek", Links, Mitte, Rechts, kontext: bibliothekBereichMenue };

export {
  aufbauten,
  aufbauVon,
  bibliothekStand,
  ladeBibliothek,
  materialien,
  materialVon,
  waehleAufbau,
  waehleMaterial,
  zeigeAufbau,
  zeigeMaterial,
} from "./daten.ts";
export { BauphysikKurz } from "./bauphysik.tsx";
export { EinrichtungBild, neueVorlageInBibliothek, waehleEinrichtung, zeigeEinrichtung } from "./einrichtung.tsx";
export { Suchfeld } from "./auswahl.tsx";
export { AufbauAuswahl, MaterialAuswahl, type AufbauAuswahlProps, type MaterialAuswahlProps } from "./auswahl.tsx";
