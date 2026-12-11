import { signal, type Signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { KLASSE_NAME, KLASSEN } from "../../../../../shared/ausbau/katalog.ts";
import { filtereEinrichtung, gruppiereEinrichtung, klasseVon, type EinrichtungRecord } from "../../../../../shared/einrichtung.ts";
import { EinrichtungBild, neueVorlageInBibliothek, Suchfeld, zeigeEinrichtung } from "../../bibliothek/index.tsx";
import { einrichtungStand, einrichtungVon, ladeEinrichtung } from "../../../modell/einrichtung.ts";
import { Klein, Knopf, Reihe } from "../../../ui/index.ts";
import { laengeKurz } from "../../../ui/einheit.ts";

/**
 * Liste der Vorlagen aus der Bibliothek zum Einfügen (Ausbau: Einrichtung und Bauteile, Rohbau:
 * Störkonturen). Ein Klick wählt die Vorlage; frei gezeichnete Objekte ohne Vorlage gibt es nicht –
 * eine neue Form entsteht als neue Vorlage in der Bibliothek.
 */
const suchen = new Map<string, Signal<string>>();

export function VorlagenWahl(p: { kennung: string; eintraege: readonly EinrichtungRecord[]; gewaehlt: string | null; onWahl: (e: EinrichtungRecord | null) => void; platzhalter: string }) {
  useEffect(() => {
    void ladeEinrichtung();
  }, []);
  let suche = suchen.get(p.kennung);
  if (!suche) {
    suche = signal<string>("");
    suchen.set(p.kennung, suche);
  }
  const s = suche;
  const stand = einrichtungStand.value;
  const treffer = filtereEinrichtung([...p.eintraege], s.value);
  const vorlage = einrichtungVon(p.gewaehlt);
  return (
    <div class="gr-moebel">
      <Suchfeld wert={s.value} onInput={(t) => (s.value = t)} label="Vorlage suchen" placeholder={p.platzhalter} />
      <div class="gr-moebel-liste" role="listbox" aria-label="Vorlagen aus der Bibliothek">
        {KLASSEN.flatMap((k) =>
          gruppiereEinrichtung(treffer.filter((e) => klasseVon(e) === k)).map((g) => (
            <div key={`${k}|${g.kategorie}`} role="group" aria-label={g.kategorie}>
              <div class="gr-moebel-kat">{k === "einrichtung" ? g.kategorie : `${KLASSE_NAME[k]} · ${g.kategorie}`}</div>
              {g.eintraege.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="option"
                  aria-selected={e.id === p.gewaehlt}
                  class={"gr-moebel-li" + (e.id === p.gewaehlt ? " on" : "")}
                  title={e.richtwert ? "Maße sind Richtwerte, keine Herstellerangabe" : undefined}
                  onClick={(ev) => {
                    p.onWahl(e.id === p.gewaehlt ? null : e);
                    (ev.currentTarget as HTMLElement).blur();
                  }}
                >
                  <EinrichtungBild breite_cm={e.breite_cm} tiefe_cm={e.tiefe_cm} symbol={e.symbol} groesse={26} />
                  <span class="t">
                    {e.name}
                    <span class="n">
                      {laengeKurz(e.breite_cm)} × {laengeKurz(e.tiefe_cm)}
                      {e.hoehe_cm != null ? ` × ${laengeKurz(e.hoehe_cm)}` : ""}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )),
        )}
        {stand === "ja" && treffer.length === 0 ? <Klein>{p.eintraege.length === 0 ? "Die Bibliothek enthält dafür noch keine Vorlage." : "Nichts gefunden."}</Klein> : null}
        {stand === "laedt" || stand === "nein" ? <Klein>Wird geladen …</Klein> : stand === "fehler" ? <Klein>Die Bibliothek ist nicht geladen.</Klein> : null}
      </div>
      <Reihe>
        {vorlage ? (
          <Knopf klein onClick={() => zeigeEinrichtung(vorlage.id)} title="Die gewählte Vorlage in der Bibliothek ansehen oder ändern">
            In der Bibliothek
          </Knopf>
        ) : null}
        <Knopf
          klein
          title="Eine neue Vorlage in der Bibliothek anlegen (Maße und 3D-Form dort einstellen)"
          onClick={() => void neueVorlageInBibliothek()}
        >
          Neue Vorlage
        </Knopf>
      </Reihe>
      {vorlage?.richtwert ? <Klein>Maße der Vorlage sind Richtwerte, keine Herstellerangabe.</Klein> : null}
    </div>
  );
}
