import { useState } from "preact/hooks";
import {
  aktuellesGeschoss,
  elementeImGeschoss,
  geschossAendern,
  geschossAnlegen,
  geschossDaten,
  geschossLoeschen,
  geschossName,
  geschossVerschieben,
  geschosse,
} from "../geschosse.ts";
import { setzeGeschoss } from "../state.ts";
import { Klein, Sec, Segment } from "./bausteine.tsx";
import { bestaetige } from "./dialog.tsx";
import { F, ZahlFeld } from "./feld.tsx";
import { Knopf, Reihe } from "./knopf.tsx";
import { toast } from "./toast.tsx";
import { anzahl } from "./zahl.ts";

/**
 * Geschosswahl für die linke Spalte: Umschalter über alle Geschosse (von unten nach oben),
 * dazu Anlegen, Umbenennen, Verschieben und Löschen. Das gewählte Geschoss gilt in allen Ansichten
 * (state.geschossId). Nur im geöffneten Speicherstand verwenden.
 */
export function GeschossWahl(p: { /** false = nur umschalten, nicht verwalten. */ verwalten?: boolean }) {
  const alle = geschosse.value;
  const aktuell = aktuellesGeschoss.value;
  const [bearbeiten, setBearbeiten] = useState(false);
  const verwalten = p.verwalten !== false;

  if (alle.length === 0) {
    return (
      <Sec titel="Geschoss">
        <Klein>In diesem Speicherstand gibt es noch kein Geschoss.</Klein>
        {verwalten ? (
          <Reihe style="margin-top:8px">
            <Knopf
              art="pri"
              onClick={() => {
                geschossAnlegen();
                toast("Geschoss angelegt");
              }}
            >
              Erdgeschoss anlegen
            </Knopf>
          </Reihe>
        ) : null}
      </Sec>
    );
  }

  const d = aktuell ? geschossDaten(aktuell) : null;
  const index = aktuell ? alle.findIndex((g) => g.id === aktuell.id) : -1;

  const loeschen = async () => {
    if (!aktuell) return;
    const n = elementeImGeschoss(aktuell.id).length;
    const ja = await bestaetige({
      titel: `Geschoss „${geschossName(aktuell)}“ löschen?`,
      text: n
        ? `Dabei ${n === 1 ? "wird 1 Bauteil" : `werden ${n} Bauteile`} dieses Geschosses mit gelöscht. Das lässt sich nicht rückgängig machen.`
        : "Das Geschoss ist leer. Das Löschen lässt sich nicht rückgängig machen.",
      ok: "Löschen",
    });
    if (!ja) return;
    geschossLoeschen(aktuell.id);
    setBearbeiten(false);
    toast("Geschoss gelöscht");
  };

  return (
    <Sec titel="Geschoss">
      <Segment
        label="Geschoss"
        umbruch={alle.length > 4}
        optionen={alle.map((g) => [g.id, geschossDaten(g).kuerzel || geschossName(g)] as const)}
        wert={aktuell?.id ?? null}
        onChange={setzeGeschoss}
      />
      {verwalten ? (
        <Reihe>
          <Knopf klein onClick={() => setBearbeiten(!bearbeiten)} disabled={!aktuell} title="Name, Kürzel und Raumhöhe des gewählten Geschosses">
            {bearbeiten ? "Fertig" : "Bearbeiten"}
          </Knopf>
          <Knopf
            klein
            onClick={() => {
              geschossAnlegen();
              setBearbeiten(true);
              toast("Geschoss angelegt");
            }}
          >
            Neues Geschoss
          </Knopf>
        </Reihe>
      ) : null}
      {verwalten && bearbeiten && aktuell && d ? (
        <div class="pb">
          <F label="Name" value={d.name} maxLength={60} onCommit={(t) => geschossAendern(aktuell.id, { name: t.trim() })} />
          <F label="Kürzel" value={d.kuerzel} maxLength={6} onCommit={(t) => geschossAendern(aktuell.id, { kuerzel: t.trim() })} />
          <ZahlFeld
            label="Raumhöhe"
            wert={d.hoehe_cm}
            groesse="laenge"
            min={1}
            max={2000}
            onCommit={(n) => n != null && geschossAendern(aktuell.id, { hoehe_cm: n })}
          />
          <Klein>
            Lage: {index + 1}. von {anzahl(alle.length, "Geschoss", "Geschossen")}, von unten gezählt.
          </Klein>
          <Reihe>
            <Knopf klein disabled={index >= alle.length - 1} onClick={() => geschossVerschieben(aktuell.id, 1)}>
              Nach oben
            </Knopf>
            <Knopf klein disabled={index <= 0} onClick={() => geschossVerschieben(aktuell.id, -1)}>
              Nach unten
            </Knopf>
            <Knopf klein onClick={loeschen}>
              Löschen
            </Knopf>
          </Reihe>
        </div>
      ) : null}
    </Sec>
  );
}
