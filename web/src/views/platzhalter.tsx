import { aktuellesGeschoss, geschossName } from "../geschosse.ts";
import { imProjekt, type AnsichtId } from "../state.ts";
import { GeschossWahl, Karte, Klein, P, Sec } from "../ui/index.ts";
import type { Ansicht } from "./typ.ts";

/**
 * Platzhalter für einen Bereich, den es noch nicht gibt: drei Spalten, links die
 * Geschosswahl (im Projekt), in der Mitte ein ehrlicher Hinweis.
 */
export function platzhalterAnsicht(id: AnsichtId, titel: string, hinweis: string, mitGeschoss = true): Ansicht {
  return {
    id,
    titel,
    Links() {
      return (
        <>
          {mitGeschoss && imProjekt.value ? <GeschossWahl /> : null}
          <Sec titel={titel}>
            <Klein>{hinweis}</Klein>
          </Sec>
        </>
      );
    },
    Mitte() {
      const pfad = mitGeschoss && imProjekt.value ? [titel, geschossName(aktuellesGeschoss.value)] : [titel];
      return (
        <Karte pfad={pfad}>
          <Sec>
            <p>{hinweis}</p>
            <Klein style="margin-top:4px">Hier gibt es noch nichts zu bedienen.</Klein>
          </Sec>
        </Karte>
      );
    },
    Rechts() {
      return (
        <P art="Auswahl" titel="Nichts ausgewählt">
          <Klein>In diesem Bereich gibt es noch nichts zum Auswählen.</Klein>
        </P>
      );
    },
  };
}
