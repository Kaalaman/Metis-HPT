import { BEREICH_NAME, HEIZUNG_NICHT_ENTHALTEN, HINWEIS_UEBERSCHLAG, type HeizkreisTechnik } from "../../../../shared/auslegung/index.ts";
import { fmt, Klein, Kv, P, Sec, ZahlFeld } from "../../ui/index.ts";
import { laengeText } from "../../ui/einheit.ts";
import { Fehlt, Grenzen, Leer, Tabelle, wert } from "./bausteine.tsx";
import { aendereProjekt, deckung, gewaehlterKreis, heizkreise, projekt, raumName, symbolName, verteiler } from "./daten.ts";
import { mitHeizkreis } from "./logik.ts";

/** Teilbereich Heizung: Heizkreise aus der Installation mit Leistung, Durchfluss, Druckverlust und Abgleich. */

function Uebersicht() {
  const k = heizkreise.value;
  const fertig = k.filter((x) => x.leistung_w != null);
  const leistung = fertig.reduce((s, x) => s + x.leistung_w!, 0);
  const fluss = k.every((x) => x.durchfluss_l_min != null) && k.length > 0 ? k.reduce((s, x) => s + x.durchfluss_l_min!, 0) : null;
  const druck = k.every((x) => x.druck_mbar != null) && k.length > 0 ? Math.max(...k.map((x) => x.druck_mbar!)) : null;
  return (
    <div class="card stats tk-k">
      <div>
        <span class="cap">Heizkreise</span>
        <b>
          {k.length} <small>{fertig.length} gerechnet</small>
        </b>
      </div>
      <div>
        <span class="cap">Leistung der gerechneten Kreise</span>
        <b>
          {fertig.length ? fmt(leistung, 0) : "–"} <small>W</small>
        </b>
      </div>
      <div>
        <span class="cap">Durchfluss gesamt</span>
        <b>
          {fluss != null ? fmt(fluss, 2) : "–"} <small>l/min</small>
        </b>
      </div>
      <div>
        <span class="cap">größter Druckverlust</span>
        <b>
          {druck != null ? fmt(druck, 1) : "–"} <small>mbar</small>
        </b>
      </div>
    </div>
  );
}

function Deckung() {
  const zeilen = deckung.value;
  if (zeilen.length === 0) return null;
  return (
    <Tabelle titel="Räume: Heizlast und Leistung der Heizkreise" unter="Heizlast aus dem Teilbereich Heizlast · nötige Fläche = Heizlast / Wärmeabgabe je m²">
      <thead>
        <tr>
          <th>Raum</th>
          <th class="r">Heizlast</th>
          <th class="r">Kreise</th>
          <th class="r">belegte Fläche</th>
          <th class="r">nötige Fläche</th>
          <th class="r">Leistung</th>
          <th class="r">Deckung</th>
        </tr>
      </thead>
      <tbody class="tk-ruhig">
        {zeilen.map((z) => (
          <tr key={z.raumKey}>
            <td class="tk-name">
              {z.raum.name || "Raum ohne Namen"}
              <div class="tk-grund">{z.raum.geschossName}</div>
            </td>
            <td class="r">{z.heizlast_w != null ? `${fmt(z.heizlast_w, 0)} W` : <span class="tk-fehlt">unvollständig</span>}</td>
            <td class="r">{z.kreise}</td>
            <td class="r">{z.kreise ? `${fmt(z.belegteFlaeche_m2, 1)} m²` : "–"}</td>
            <td class="r">{wert(z.noetigeFlaeche_m2, 1, "m²")}</td>
            <td class="r">{wert(z.leistung_w, 0, "W")}</td>
            <td class={"r" + (z.deckung_prozent != null && z.deckung_prozent < 100 ? " tk-fehlt" : "")}>{z.deckung_prozent != null ? `${z.deckung_prozent} %` : "–"}</td>
          </tr>
        ))}
      </tbody>
    </Tabelle>
  );
}

function KreisZeile(p: { k: HeizkreisTechnik }) {
  const k = p.k;
  const an = gewaehlterKreis.value === k.id;
  return (
    <tr class={an ? "on" : ""} onClick={() => (gewaehlterKreis.value = an ? null : k.id)}>
      <td class="tk-name">
        {k.name}
        <div class="tk-grund">{raumName(k.raumKey)}</div>
      </td>
      <td class="r">{k.verlegeabstand_cm != null ? laengeText(k.verlegeabstand_cm) : "–"}</td>
      <td class="r">{wert(k.flaeche_m2, 1, "m²")}</td>
      <td class="r">{wert(k.rohr_m, 1, "m")}</td>
      <td class="r">{wert(k.q_w_m2, 1, "W/m²")}</td>
      <td class="r">{wert(k.leistung_w, 0, "W")}</td>
      <td class="r">{wert(k.durchfluss_l_min, 2, "l/min")}</td>
      <td class="r">
        {wert(k.v_ms, 2, "m/s")}
        {k.bereich ? (
          <div class="tk-grund">
            Re {k.reynolds} · {BEREICH_NAME[k.bereich]}
          </div>
        ) : null}
      </td>
      <td class="r tk-summe">{wert(k.druck_mbar, 1, "mbar")}</td>
      <td class="r">{k.drossel_mbar != null ? (k.unguenstigster ? <span class="cap">ungünstigster</span> : `${fmt(k.drossel_mbar, 1)} mbar`) : "–"}</td>
      <td>
        <Fehlt liste={k.fehlt} />
        {k.hinweise.map((h, i) => (
          <div key={i} class="tk-grund">
            {h}
          </div>
        ))}
      </td>
    </tr>
  );
}

function Kreise() {
  const alle = heizkreise.value;
  return (
    <>
      {verteiler.value.map((v) => {
        const kreise = alle.filter((k) => k.verteilerId === v.verteilerId);
        const name = v.verteilerId ? (symbolName(v.verteilerId) ?? "Heizkreisverteiler") : "ohne Verteiler";
        return (
          <Tabelle
            key={v.verteilerId ?? "ohne"}
            titel={`Heizkreise – ${name}`}
            unter={
              v.verteilerId
                ? `Summe ${wert(v.durchfluss_l_min, 2, "l/min")} · ${wert(v.leistung_w, 0, "W")} · nötiger Druck ${wert(v.druck_mbar, 1, "mbar")} · „drosseln“ = Unterschied zum ungünstigsten Kreis`
                : "Kein Verteiler zugeordnet – kein Abgleich. Im Reiter Installation einen Heizkreisverteiler setzen und den Anschluss des Kreises dorthin legen."
            }
          >
            <thead>
              <tr>
                <th>Heizkreis</th>
                <th class="r">Abstand</th>
                <th class="r">Fläche</th>
                <th class="r">Rohr</th>
                <th class="r">Wärmeabgabe</th>
                <th class="r">Leistung</th>
                <th class="r">Durchfluss</th>
                <th class="r">Geschw.</th>
                <th class="r">Druckverlust</th>
                <th class="r">drosseln</th>
                <th>fehlt / Hinweise</th>
              </tr>
            </thead>
            <tbody>
              {kreise.map((k) => (
                <KreisZeile key={k.id} k={k} />
              ))}
            </tbody>
          </Tabelle>
        );
      })}
    </>
  );
}

export function HeizungMitte() {
  return (
    <>
      <Uebersicht />
      <Grenzen hinweis={HINWEIS_UEBERSCHLAG} nichtEnthalten={HEIZUNG_NICHT_ENTHALTEN}>
        <p class="cap">
          Heizkreise, Flächen und Rohrlängen kommen aus dem Reiter „Installation“. Wärmeabgabe je m² = k · (mittlere Heizwassertemperatur − Raumtemperatur); Durchfluss aus Leistung und
          Spreizung; Druckverlust aus der Rohrreibung über die ganze Rohrlänge. k ist eine Angabe des Herstellers für System, Verlegeabstand und Bodenbelag.
        </p>
      </Grenzen>
      {heizkreise.value.length === 0 ? (
        <Leer>
          <h2>Noch keine Heizkreise</h2>
          <Klein>Heizkreise werden im Reiter „Installation“, Gewerk Fußbodenheizung, als Fläche gezeichnet. Hier erscheinen sie dann mit Leistung, Durchfluss und Druckverlust.</Klein>
        </Leer>
      ) : (
        <Kreise />
      )}
      <Deckung />
    </>
  );
}

function Allgemein() {
  const p = projekt.value;
  return (
    <Sec titel="Für alle Heizkreise">
      <div class="pb">
        <ZahlFeld label="Vorlauf" einheit="°C" wert={p.vorlauf_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, vorlauf_c: n }))} />
        <ZahlFeld label="Rücklauf" einheit="°C" wert={p.ruecklauf_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, ruecklauf_c: n }))} />
        <ZahlFeld label="Rohr innen" einheit="mm" wert={p.rohr_innen_mm} leerErlaubt min={1} nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, rohr_innen_mm: n }))} />
        <ZahlFeld label="k" einheit="W/(m²K)" wert={p.k_w_m2k} leerErlaubt min={0.01} nachkomma={2} onCommit={(n) => aendereProjekt((x) => ({ ...x, k_w_m2k: n }))} />
        <Klein>
          k = Wärmeabgabe der Fläche je m² und Kelvin zwischen mittlerer Heizwassertemperatur und Raum. Wert aus den Unterlagen des Herstellers; unterscheidet er sich je Kreis
          (Verlegeabstand, Belag), am Kreis einen eigenen Wert eintragen.
        </Klein>
        <Klein>Stoffwerte Wasser bei etwa 30 °C: 996 kg/m³, 4180 J/(kgK), 0,0008 Pa·s – gerundete Literaturwerte, nicht belegt.</Klein>
      </div>
    </Sec>
  );
}

export function HeizungRechts() {
  const k = heizkreise.value.find((x) => x.id === gewaehlterKreis.value) ?? null;
  if (!k) {
    return (
      <>
        <P art="Heizung" titel="Kein Heizkreis ausgewählt">
          <Klein>Klicke auf einen Heizkreis, um ihm eigene Werte zu geben. Verlegeabstand, Fläche und Zuleitung werden im Reiter „Installation“ geändert.</Klein>
        </P>
        <Allgemein />
      </>
    );
  }
  const p = projekt.value;
  const eigen = p.heizkreise[k.id] ?? {};
  return (
    <>
      <P art="Heizkreis" titel={k.name}>
        <Kv name="Raum">{raumName(k.raumKey)}</Kv>
        <Kv name="Verteiler">{symbolName(k.verteilerId) ?? "keiner"}</Kv>
        <Kv name="Rohrlänge">{wert(k.rohr_m, 1, "m")}</Kv>
        <ZahlFeld
          label="Rohr innen"
          einheit="mm"
          wert={eigen.innen_mm ?? null}
          leerErlaubt
          min={1}
          nachkomma={1}
          onCommit={(n) => aendereProjekt((x) => mitHeizkreis(x, k.id, { innen_mm: n }))}
        />
        <ZahlFeld
          label="k"
          einheit="W/(m²K)"
          wert={eigen.k_w_m2k ?? null}
          leerErlaubt
          min={0.01}
          nachkomma={2}
          onCommit={(n) => aendereProjekt((x) => mitHeizkreis(x, k.id, { k_w_m2k: n }))}
        />
        <ZahlFeld
          label="Zusatz"
          einheit="mbar"
          wert={eigen.zusatz_mbar ?? null}
          leerErlaubt
          min={0}
          nachkomma={1}
          onCommit={(n) => aendereProjekt((x) => mitHeizkreis(x, k.id, { zusatz_mbar: n }))}
        />
        <Klein>Leere Felder: es gilt der Wert für alle Heizkreise. Zusatz = Druckverlust von Verteiler, Ventil und Anschlüssen nach Herstellerangabe.</Klein>
        <Kv name="Rohrreibung">{wert(k.reibung_mbar, 1, "mbar")}</Kv>
        <Kv name="Druckverlust">{wert(k.druck_mbar, 1, "mbar")}</Kv>
        <Fehlt liste={k.fehlt} />
      </P>
      <Allgemein />
    </>
  );
}
