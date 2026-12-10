import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { filtereEinrichtung, gruppiereEinrichtung, type EinrichtungRecord } from "../../../../shared/einrichtung.ts";
import { einrichtung, einrichtungStand, einrichtungVon, ladeEinrichtung } from "../../modell/einrichtung.ts";
import { Klein } from "../../ui/index.ts";
import { laengeKurz } from "../../ui/einheit.ts";
import { EinrichtungBild, Suchfeld, zeigeEinrichtung } from "../bibliothek/index.tsx";
import { setzeVorgaben, vorgaben } from "./editor.ts";

/**
 * Auswahl eines Möbels aus der Bibliothek („Einrichtung“) beim Werkzeug „Möbel“. Ein Klick
 * übernimmt Name, Maße, Symbol und Höhe als Vorgabe für das nächste gesetzte Möbel; die
 * Felder darunter ändern die Vorgabe danach noch.
 */

const suche = signal("");

function waehle(e: EinrichtungRecord | null): void {
  const v = vorgaben.peek();
  setzeVorgaben({
    objekt: {
      ...v.objekt,
      moebel: e
        ? { name: e.name, breite_cm: e.breite_cm, tiefe_cm: e.tiefe_cm, vorlageId: e.id, symbol: e.symbol, hoehe_cm: e.hoehe_cm }
        : { name: "Möbel", breite_cm: v.objekt.moebel.breite_cm, tiefe_cm: v.objekt.moebel.tiefe_cm, vorlageId: null, symbol: null, hoehe_cm: null },
    },
  });
}

export function MoebelWahl() {
  useEffect(() => {
    void ladeEinrichtung();
  }, []);
  const stand = einrichtungStand.value;
  const v = vorgaben.value.objekt.moebel;
  const gewaehlt = v.vorlageId ?? null;
  const vorlage = einrichtungVon(gewaehlt);
  const gruppen = gruppiereEinrichtung(filtereEinrichtung(einrichtung.value, suche.value));
  return (
    <div class="gr-moebel">
      <Suchfeld wert={suche.value} onInput={(s) => (suche.value = s)} label="Möbel suchen" placeholder="Bett, Sofa, WC …" />
      <div class="gr-moebel-liste" role="listbox" aria-label="Möbel aus der Bibliothek">
        <button type="button" role="option" aria-selected={!gewaehlt} class={"gr-moebel-li" + (!gewaehlt ? " on" : "")} onClick={() => waehle(null)}>
          <span class="gr-moebel-bild gr-moebel-leer" aria-hidden="true" />
          <span class="t">Eigenes Rechteck</span>
        </button>
        {gruppen.map((g) => (
          <div key={g.kategorie} role="group" aria-label={g.kategorie}>
            <div class="gr-moebel-kat">{g.kategorie}</div>
            {g.eintraege.map((e) => (
              <button
                key={e.id}
                type="button"
                role="option"
                aria-selected={e.id === gewaehlt}
                class={"gr-moebel-li" + (e.id === gewaehlt ? " on" : "")}
                title={e.richtwert ? "Maße sind typische Richtwerte, keine Herstellerangabe" : undefined}
                onClick={() => waehle(e)}
              >
                <EinrichtungBild breite_cm={e.breite_cm} tiefe_cm={e.tiefe_cm} symbol={e.symbol} groesse={26} />
                <span class="t">
                  {e.name}
                  <span class="n">
                    {laengeKurz(e.breite_cm)} × {laengeKurz(e.tiefe_cm)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        ))}
        {stand === "ja" && gruppen.length === 0 ? <Klein>{einrichtung.value.length === 0 ? "Die Bibliothek enthält noch keine Einrichtung." : "Nichts gefunden."}</Klein> : null}
        {stand === "laedt" || stand === "nein" ? <Klein>Wird geladen …</Klein> : stand === "fehler" ? <Klein>Die Einrichtung ist nicht geladen.</Klein> : null}
      </div>
      {vorlage ? (
        <Klein>
          {vorlage.richtwert ? "Maße sind typische Richtwerte, keine Herstellerangabe. " : ""}
          <button type="button" class="bib-link" onClick={() => zeigeEinrichtung(vorlage.id)}>
            In der Bibliothek ansehen
          </button>
        </Klein>
      ) : null}
    </div>
  );
}
