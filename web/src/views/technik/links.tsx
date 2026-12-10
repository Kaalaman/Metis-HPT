import { useEffect } from "preact/hooks";
import { fmt, Klein, Knopf, Li, Liste, Sec } from "../../ui/index.ts";
import { ladeBibliothek } from "../bibliothek/index.tsx";
import { bereich, gewaehltePv, gewaehlterKreis, gewaehlterRaum, heizkreise, heizlast, pv, pvNeu, raeume, setzeBereich } from "./daten.ts";
import { BEREICHE } from "./logik.ts";
import { kreisKontext, pvKontext, raumKontext } from "./kontext.ts";
import { mitHandlung, ortVonElement } from "./kontextaktion.ts";

/** Linke Spalte: Teilbereiche, darunter die Auswahl des Teilbereichs (Räume, Heizkreise, Dachflächen). */

function Raeume() {
  const alle = raeume.value;
  if (alle.length === 0) return null;
  const geschosse = [...new Map(alle.map((r) => [r.geschossId, r.geschossName])).entries()];
  return (
    <>
      {geschosse.map(([id, name]) => (
        <Sec key={id} titel={name}>
          <Liste>
            {alle
              .filter((r) => r.geschossId === id)
              .map((r) => {
                const e = heizlast.value.get(r.id);
                const n = !e?.beheizt ? "unbeheizt" : e.heizlast_w != null ? `${fmt(e.heizlast_w, 0)} W` : "offen";
                return (
                  <Li
                    key={r.id}
                    titel={r.name || "Raum ohne Namen"}
                    n={n}
                    an={gewaehlterRaum.value === r.id}
                    onClick={() => (gewaehlterRaum.value = gewaehlterRaum.value === r.id ? null : r.id)}
                    kontext={() =>
                      mitHandlung(raumKontext({ id: r.id, name: r.name || "Raum ohne Namen", geschossId: r.geschossId, raumKey: r.raumKey, gewaehlt: gewaehlterRaum.peek() === r.id }))
                    }
                  />
                );
              })}
          </Liste>
        </Sec>
      ))}
    </>
  );
}

function Kreise() {
  const alle = heizkreise.value;
  if (alle.length === 0) return null;
  return (
    <Sec titel="Heizkreise">
      <Liste>
        {alle.map((k) => (
          <Li
            key={k.id}
            titel={k.name}
            n={k.leistung_w != null ? `${fmt(k.leistung_w, 0)} W` : "offen"}
            an={gewaehlterKreis.value === k.id}
            onClick={() => (gewaehlterKreis.value = gewaehlterKreis.value === k.id ? null : k.id)}
            kontext={() => mitHandlung(kreisKontext({ id: k.id, name: k.name, gewaehlt: gewaehlterKreis.peek() === k.id, inInstallation: ortVonElement(k.id) != null }))}
          />
        ))}
      </Liste>
    </Sec>
  );
}

function Dachflaechen() {
  return (
    <Sec titel="Dachflächen">
      <Liste>
        {pv.value.map(({ flaeche: f, ergebnis: e }) => (
          <Li
            key={f.id}
            titel={f.name || "Dachfläche ohne Namen"}
            n={e.leistung_kwp != null ? `${fmt(e.leistung_kwp, 2)} kWp` : "offen"}
            an={gewaehltePv.value === f.id}
            onClick={() => (gewaehltePv.value = gewaehltePv.value === f.id ? null : f.id)}
            kontext={() => mitHandlung(pvKontext({ id: f.id, name: f.name || "Dachfläche ohne Namen", gewaehlt: gewaehltePv.peek() === f.id }))}
          />
        ))}
      </Liste>
      <div class="tk-knopf">
        <Knopf voll onClick={pvNeu}>
          Dachfläche anlegen
        </Knopf>
      </div>
    </Sec>
  );
}

export function Links() {
  // U-Werte kommen aus den Aufbauten der Bibliothek.
  useEffect(() => {
    void ladeBibliothek();
  }, []);
  const b = bereich.value;
  return (
    <div class="tk-links">
      <Sec titel="Teilbereiche">
        <Liste>
          {BEREICHE.map((x) => (
            <Li key={x.id} an={b === x.id} onClick={() => setzeBereich(x.id)}>
              <span class="t">
                {x.titel}
                <span class="tk-kurz">{x.kurz}</span>
              </span>
            </Li>
          ))}
        </Liste>
        <Klein>Überschlag zur Planung – kein Nachweis. Ergebnisse vor Bestellung oder Ausführung fachlich prüfen lassen.</Klein>
      </Sec>
      {b === "heizlast" ? <Raeume /> : b === "heizung" ? <Kreise /> : b === "pv" ? <Dachflaechen /> : null}
    </div>
  );
}
