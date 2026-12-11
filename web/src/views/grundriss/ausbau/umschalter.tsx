import { Segment } from "../../../ui/index.ts";
import { modus, setzeModus, type Modus } from "./daten.ts";

const OPT = [
  ["rohbau", "Rohbau"],
  ["ausbau", "Ausbau"],
] as const;

/** Umschalter „Rohbau | Ausbau“ des Reiters Grundriss (Kopf der Mitte). */
export function ModusUmschalter() {
  return <Segment class="dimseg gr-modus" label="Planungsstufe" optionen={OPT} wert={modus.value} onChange={(m: Modus) => setzeModus(m)} />;
}
