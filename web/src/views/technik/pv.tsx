import { HINWEIS_UEBERSCHLAG, PV_NICHT_ENTHALTEN } from "../../../../shared/auslegung/index.ts";
import { bestaetige, F, fmt, Klein, Knopf, Kv, P, Sel, ZahlFeld } from "../../ui/index.ts";
import { Fehlt, Grenzen, Leer, Tabelle, wert } from "./bausteine.tsx";
import { gewaehltePv, pv, pvAendern, pvGesamt, pvLoeschen, pvNeu } from "./daten.ts";

/** Teilbereich PV-Anlage: rechteckige Dachflächen mit Modulraster, Leistung und Jahresertrag. */

function Uebersicht() {
  const g = pvGesamt.value;
  return (
    <div class="card stats tk-k">
      <div>
        <span class="cap">Module</span>
        <b>{g.module}</b>
      </div>
      <div>
        <span class="cap">Leistung</span>
        <b>
          {fmt(g.leistung_kwp, 2)} <small>kWp</small>
        </b>
      </div>
      <div>
        <span class="cap">Jahresertrag</span>
        <b>
          {g.ertrag_kwh != null ? fmt(g.ertrag_kwh, 0) : "–"} <small>kWh</small>
        </b>
      </div>
    </div>
  );
}

export function PvMitte() {
  const liste = pv.value;
  return (
    <>
      <Uebersicht />
      <Grenzen hinweis={HINWEIS_UEBERSCHLAG} nichtEnthalten={PV_NICHT_ENTHALTEN}>
        <p class="cap">
          Je Dachfläche ein Rechteck mit Modulraster: Anzahl je Richtung = (Maß − 2 · Rand + Fuge) / (Modulmaß + Fuge), abgerundet. Ertrag = Leistung · spezifischer Jahresertrag. Der
          spezifische Ertrag (kWh je kWp und Jahr) ist eine Eingabe für Standort, Ausrichtung und Neigung der Fläche.
        </p>
      </Grenzen>
      {liste.length === 0 ? (
        <Leer>
          <h2>Noch keine Dachfläche</h2>
          <Klein>Lege links eine Dachfläche an und trage ihre Maße, die Modulmaße und die Nennleistung ein.</Klein>
        </Leer>
      ) : (
        <Tabelle titel="Dachflächen">
          <thead>
            <tr>
              <th>Fläche</th>
              <th class="r">Raster</th>
              <th class="r">Module</th>
              <th class="r">Modulfläche</th>
              <th class="r">Leistung</th>
              <th class="r">Ertrag</th>
              <th>fehlt / Hinweise</th>
            </tr>
          </thead>
          <tbody>
            {liste.map(({ flaeche: f, ergebnis: e }) => {
              const an = gewaehltePv.value === f.id;
              return (
                <tr key={f.id} class={an ? "on" : ""} onClick={() => (gewaehltePv.value = an ? null : f.id)}>
                  <td class="tk-name">
                    {f.name || "Dachfläche ohne Namen"}
                    <div class="tk-grund">Module {f.lage === "hoch" ? "hochkant" : "quer"}</div>
                  </td>
                  <td class="r">{e.spalten != null && e.reihen != null ? `${e.spalten} × ${e.reihen}` : "–"}</td>
                  <td class="r">
                    {e.module ?? "–"}
                    {f.module != null && e.passen != null ? <div class="tk-grund">festgelegt, es passen {e.passen}</div> : null}
                  </td>
                  <td class="r">{wert(e.modulflaeche_m2, 1, "m²")}</td>
                  <td class="r">{wert(e.leistung_kwp, 2, "kWp")}</td>
                  <td class="r tk-summe">{wert(e.ertrag_kwh, 0, "kWh")}</td>
                  <td>
                    <Fehlt liste={e.fehlt} />
                    {e.hinweise.map((h, i) => (
                      <div key={i} class="tk-grund">
                        {h}
                      </div>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Tabelle>
      )}
    </>
  );
}

export function PvRechts() {
  const x = pv.value.find((y) => y.flaeche.id === gewaehltePv.value) ?? null;
  if (!x) {
    return (
      <P art="PV-Anlage" titel="Keine Dachfläche ausgewählt" aktionen={<Knopf voll onClick={pvNeu}>Dachfläche anlegen</Knopf>}>
        <Klein>Klicke auf eine Dachfläche oder lege eine neue an.</Klein>
      </P>
    );
  }
  const f = x.flaeche;
  const e = x.ergebnis;
  const setze = (a: Parameters<typeof pvAendern>[1]) => pvAendern(f.id, a);
  return (
    <P
      art="Dachfläche"
      titel={f.name || "Dachfläche ohne Namen"}
      aktionen={
        <Knopf
          voll
          onClick={async () => {
            if (await bestaetige({ titel: "Dachfläche löschen?", text: `„${f.name || "Dachfläche ohne Namen"}“ wird mit allen Eingaben entfernt.`, ok: "Löschen" })) pvLoeschen(f.id);
          }}
        >
          Dachfläche löschen
        </Knopf>
      }
    >
      <F label="Name" value={f.name} maxLength={60} onCommit={(t) => setze({ name: t.trim() })} />
      <ZahlFeld label="Breite" groesse="laenge" wert={f.breite_cm} leerErlaubt min={1} onCommit={(n) => setze({ breite_cm: n })} />
      <ZahlFeld label="Tiefe" groesse="laenge" wert={f.tiefe_cm} leerErlaubt min={1} onCommit={(n) => setze({ tiefe_cm: n })} />
      <Klein>Breite entlang der Traufe, Tiefe entlang der Dachneigung (schräge Länge).</Klein>
      <ZahlFeld label="Rand" groesse="laenge" wert={f.rand_cm} leerErlaubt min={0} onCommit={(n) => setze({ rand_cm: n })} />
      <ZahlFeld label="Modul lang" groesse="laenge" wert={f.modul_lang_cm} leerErlaubt min={1} onCommit={(n) => setze({ modul_lang_cm: n })} />
      <ZahlFeld label="Modul kurz" groesse="laenge" wert={f.modul_kurz_cm} leerErlaubt min={1} onCommit={(n) => setze({ modul_kurz_cm: n })} />
      <ZahlFeld label="Fuge" groesse="laenge" wert={f.fuge_cm} leerErlaubt min={0} onCommit={(n) => setze({ fuge_cm: n })} />
      <Sel
        label="Lage"
        optionen={[
          ["hoch", "hochkant"],
          ["quer", "quer"],
        ]}
        wert={f.lage}
        onChange={(lage) => setze({ lage })}
      />
      <ZahlFeld label="Modul" einheit="Wp" wert={f.modul_wp} leerErlaubt min={1} nachkomma={0} onCommit={(n) => setze({ modul_wp: n })} />
      <ZahlFeld label="Ertrag" einheit="kWh/kWp" wert={f.ertrag_kwh_kwp} leerErlaubt min={1} nachkomma={0} onCommit={(n) => setze({ ertrag_kwh_kwp: n })} />
      <ZahlFeld label="Module fest" wert={f.module ?? null} leerErlaubt min={0} nachkomma={0} onCommit={(n) => setze({ module: n == null ? null : Math.floor(n) })} />
      <Klein>„Module fest“ leer lassen, um mit der Zahl zu rechnen, die ins Raster passt{e.passen != null ? ` (${e.passen})` : ""}.</Klein>
      <Kv name="Leistung">{wert(e.leistung_kwp, 2, "kWp")}</Kv>
      <Kv name="Jahresertrag">{wert(e.ertrag_kwh, 0, "kWh")}</Kv>
      <Fehlt liste={e.fehlt} />
    </P>
  );
}
