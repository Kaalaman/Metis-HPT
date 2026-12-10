import type { BibArt } from "../../../../shared/protocol.ts";
import { bearbeitetVon, ebenGeaendertVon } from "../../modell/bib-sync.ts";
import { Chip } from "../../ui/index.ts";

/**
 * Wer bearbeitet gerade? Die Bibliothek gilt für alle; hat jemand anderes denselben Datensatz
 * ausgewählt, steht sein Name in der Liste links und am Datensatz – mit denselben Chips wie
 * die Anwesenden in der Kopfzeile eines Projekts.
 */

/** Für die Liste links: je Person ein kleiner Chip mit ihrer Farbe. */
export function Bearbeiter(p: { art: BibArt; id: string }) {
  const andere = bearbeitetVon(p.art, p.id);
  if (andere.length === 0) return null;
  return (
    <>
      {andere.map((x) => (
        <Chip key={x.clientId} class="peer bib-peer" farbe={x.color} title={`${x.name} hat diesen Eintrag gerade geöffnet`}>
          {x.name}
        </Chip>
      ))}
    </>
  );
}

/**
 * Am Datensatz (Mitte und rechte Spalte): wer ihn gerade geöffnet hat und, für kurze Zeit,
 * wer ihn eben geändert hat. Zeigt nichts, wenn beides nicht zutrifft.
 */
export function AmDatensatz(p: { art: BibArt; id: string; rand?: boolean }) {
  const andere = bearbeitetVon(p.art, p.id);
  const geaendert = ebenGeaendertVon(p.art, p.id);
  if (andere.length === 0 && !geaendert) return null;
  return (
    <div class={"bib-anwesend" + (p.rand ? " bib-anwesend-rand" : "")} role="status">
      {andere.map((x) => (
        <Chip key={x.clientId} class="peer" farbe={x.color} title={`${x.name} hat diesen Eintrag gerade geöffnet. Die letzte gespeicherte Änderung gewinnt.`}>
          {x.name} bearbeitet gerade
        </Chip>
      ))}
      {geaendert ? <span class="bib-geaendert">Eben von {geaendert} geändert</span> : null}
    </div>
  );
}
