import { GRENZT_NAME, GRENZT_REIHENFOLGE, HINWEIS_UEBERSCHLAG, NICHT_ENTHALTEN, type Grenzt, type HeizlastRaumErgebnis } from "../../../../shared/auslegung/index.ts";
import { Auswahl, fmt, Klein, Knopf, Kv, P, Sec, Sel, toast, ZahlEingabe, ZahlFeld, type Option } from "../../ui/index.ts";
import { Fehlt, Grenzen, Leer, Tabelle, wert } from "./bausteine.tsx";
import { aendereProjekt, aendereRaum, gewaehlterRaum, heizlast, heizlastGesamt, projekt, raeume, raumEingabe, raumVon, uebertrageAufLeere } from "./daten.ts";
import { mitFlaeche, mitGrenztFuerOffene, mitOeffnungU, type TechnikRaum } from "./logik.ts";

/** Teilbereich Heizlast: Räume mit Transmission und Lüftung, je Raum die Flächen mit „grenzt an“ und U-Wert. */

const ART_NAME: Record<string, string> = { boden: "Boden", wand: "Wand", decke: "Decke", tuer: "Tür", fenster: "Fenster" };
const GRENZT_OPTIONEN: readonly Option<Grenzt | "">[] = [["", "– wählen –"], ...GRENZT_REIHENFOLGE.map((g) => [g, GRENZT_NAME[g]] as const)];

function Uebersicht() {
  const g = heizlastGesamt.value;
  return (
    <div class="card stats tk-k">
      <div>
        <span class="cap">Heizlast {g.komplett ? "Gebäude" : "der gerechneten Räume"}</span>
        <b>
          {g.vollstaendig > 0 ? fmt(g.summe_w, 0) : "–"} <small>W</small>
        </b>
        {g.komplett ? null : <p class="cap">unvollständig – es fehlen Räume</p>}
      </div>
      <div>
        <span class="cap">je m² Bodenfläche</span>
        <b>
          {g.jeM2_w != null ? fmt(g.jeM2_w, 1) : "–"} <small>W/m²</small>
        </b>
      </div>
      <div>
        <span class="cap">Räume gerechnet</span>
        <b>
          {g.vollstaendig} <small>von {g.raeume} beheizten</small>
        </b>
      </div>
    </div>
  );
}

function RaumZeile(p: { r: TechnikRaum; e: HeizlastRaumErgebnis }) {
  const { r, e } = p;
  const d = raumEingabe(r);
  const an = gewaehlterRaum.value === r.id;
  return (
    <tr class={an ? "on" : ""} onClick={() => (gewaehlterRaum.value = an ? null : r.id)}>
      <td class="tk-name">
        {r.name || "Raum ohne Namen"}
        <div class="tk-grund">{r.geschossName}</div>
      </td>
      {e.beheizt ? (
        <>
          <td class="r">{wert(d.innen_c, 1, "°C")}</td>
          <td class="r">{wert(d.luftwechsel_1h, 2, "1/h")}</td>
          <td class="r">{fmt(r.flaeche_m2, 1)} m²</td>
          <td class="r">{wert(r.volumen_m3, 1, "m³")}</td>
          <td class="r">
            {fmt(e.transmissionTeil_w, 0)} W{e.zeilen.some((z) => z.phi_w == null) ? <div class="tk-grund">nur ein Teil</div> : null}
          </td>
          <td class="r">{wert(e.lueftung_w, 0, "W")}</td>
          <td class="r tk-summe">{wert(e.heizlast_w, 0, "W")}</td>
          <td class="r">{wert(e.jeM2_w, 1, "W/m²")}</td>
          <td>{e.fehlt.length ? <span class="tk-fehlt">{e.fehlt.length === 1 ? "1 Angabe fehlt" : `${e.fehlt.length} Angaben fehlen`}</span> : <span class="cap">vollständig</span>}</td>
        </>
      ) : (
        <td colSpan={9}>
          <span class="cap">unbeheizt – nicht gerechnet</span>
        </td>
      )}
    </tr>
  );
}

function RaumTabelle() {
  return (
    <Tabelle titel="Räume" unter="Raum anklicken: Flächen, „grenzt an“ und U-Werte festlegen · Flächen, Volumen und Aufbauten kommen aus dem Reiter „Räume“">
      <thead>
        <tr>
          <th>Raum</th>
          <th class="r">innen</th>
          <th class="r">Luftwechsel</th>
          <th class="r">Boden</th>
          <th class="r">Volumen</th>
          <th class="r">Transmission</th>
          <th class="r">Lüftung</th>
          <th class="r">Heizlast</th>
          <th class="r">je m²</th>
          <th>Stand</th>
        </tr>
      </thead>
      <tbody>
        {raeume.value.map((r) => {
          const e = heizlast.value.get(r.id);
          return e ? <RaumZeile key={r.id} r={r} e={e} /> : null;
        })}
      </tbody>
    </Tabelle>
  );
}

function FlaechenTabelle(p: { r: TechnikRaum; e: HeizlastRaumErgebnis }) {
  const { r, e } = p;
  const d = raumEingabe(r);
  const pr = projekt.value;
  return (
    <Tabelle
      titel={`Flächen – ${r.name || "Raum ohne Namen"}`}
      unter="Φ = U · A · (innen − andere Seite) · Wände ohne ihre Türen und Fenster · „beheizter Raum“ ohne eigene Temperatur: kein Wärmestrom"
      class="tk-fl"
    >
      <thead>
        <tr>
          <th>Fläche</th>
          <th>grenzt an</th>
          <th class="r">andere Seite °C</th>
          <th class="r">A</th>
          <th class="r">U W/(m²K)</th>
          <th class="r">Δθ</th>
          <th class="r">Φ</th>
          <th>fehlt</th>
        </tr>
      </thead>
      <tbody>
        {e.zeilen.map((z) => {
          const eigen = d.flaechen[z.flaecheKey];
          const oeffnung = z.oeffnungId;
          return (
            <tr key={z.id} class={oeffnung ? "tk-unter" : ""}>
              <td class="tk-name">
                {z.name}
                <div class="tk-grund">{ART_NAME[z.art]}</div>
              </td>
              <td>
                {oeffnung ? (
                  <span class="cap">{z.grenzt ? GRENZT_NAME[z.grenzt] : "wie die Wand"}</span>
                ) : (
                  <Auswahl
                    label={`${z.name} grenzt an`}
                    optionen={GRENZT_OPTIONEN}
                    wert={eigen?.grenzt ?? ""}
                    onChange={(g) => aendereRaum(r, (x) => mitFlaeche(x, z.flaecheKey, { grenzt: g === "" ? null : g }))}
                  />
                )}
              </td>
              <td class="r">
                {oeffnung ? (
                  wert(z.gegen_c, 1)
                ) : (
                  <div class="tk-zahl">
                    <ZahlEingabe
                      label={`${z.name}: eigene Temperatur der anderen Seite`}
                      wert={eigen?.gegen_c ?? null}
                      leerErlaubt
                      nachkomma={1}
                      onCommit={(n) => aendereRaum(r, (x) => mitFlaeche(x, z.flaecheKey, { gegen_c: n }))}
                    />
                    {eigen?.gegen_c == null && z.gegen_c != null ? <div class="tk-grund">{fmt(z.gegen_c, 1)} aus Randbedingung</div> : null}
                  </div>
                )}
              </td>
              <td class="r">{fmt(z.flaeche_m2, 2)} m²</td>
              <td class="r">
                <div class="tk-zahl">
                  {oeffnung ? (
                    <ZahlEingabe
                      label={`${z.name}: eigener U-Wert`}
                      wert={pr.oeffnungen[oeffnung] ?? null}
                      leerErlaubt
                      min={0.01}
                      nachkomma={2}
                      onCommit={(n) => aendereProjekt((x) => mitOeffnungU(x, oeffnung, n))}
                    />
                  ) : (
                    <ZahlEingabe
                      label={`${z.name}: eigener U-Wert`}
                      wert={eigen?.u_wert ?? null}
                      leerErlaubt
                      min={0.001}
                      nachkomma={3}
                      onCommit={(n) => aendereRaum(r, (x) => mitFlaeche(x, z.flaecheKey, { u_wert: n }))}
                    />
                  )}
                  {oeffnung ? (
                    pr.oeffnungen[oeffnung] == null && z.u != null ? (
                      <div class="tk-grund">{fmt(z.u, 2)} für alle {z.art === "fenster" ? "Fenster" : "Türen"}</div>
                    ) : null
                  ) : z.uQuelle === "aufbau" && z.u != null ? (
                    <div class="tk-grund">{fmt(z.u, 3)} aus Aufbau</div>
                  ) : null}
                </div>
              </td>
              <td class="r">{wert(z.delta_k, 1, "K")}</td>
              <td class="r tk-summe">{wert(z.phi_w, 0, "W")}</td>
              <td>
                <Fehlt liste={z.fehlt} />
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={6}>Transmission{e.zeilen.some((z) => z.phi_w == null) ? " (nur die gerechneten Zeilen)" : ""}</td>
          <td class="r">{fmt(e.transmissionTeil_w, 0)} W</td>
          <td />
        </tr>
        <tr>
          <td colSpan={6}>Lüftung: 0,335 Wh/(m³K) · Luftwechsel · Volumen · (innen − außen)</td>
          <td class="r">{wert(e.lueftung_w, 0, "W")}</td>
          <td />
        </tr>
        <tr>
          <td colSpan={6}>Heizlast des Raums</td>
          <td class="r">{wert(e.heizlast_w, 0, "W")}</td>
          <td />
        </tr>
      </tfoot>
    </Tabelle>
  );
}

export function HeizlastMitte() {
  if (raeume.value.length === 0) {
    return (
      <Leer>
        <h2>Noch keine Räume</h2>
        <Klein>Die Heizlast rechnet mit den Räumen aus dem Grundriss. Zeichne zuerst Wände, die einen Raum schließen.</Klein>
      </Leer>
    );
  }
  const r = raumVon(gewaehlterRaum.value);
  const e = r ? heizlast.value.get(r.id) : undefined;
  return (
    <>
      <Uebersicht />
      <Grenzen hinweis={HINWEIS_UEBERSCHLAG} nichtEnthalten={NICHT_ENTHALTEN}>
        <p class="cap">
          Gerechnet wird je Raum: Wärmestrom durch jede Fläche plus Lüftung. Angenommen wird nichts – fehlt eine Angabe, steht dort, welche. Die Flächen sind lichte Innenflächen; das
          Ergebnis liegt dadurch eher zu niedrig.
        </p>
      </Grenzen>
      <RaumTabelle />
      {r && e && e.beheizt ? <FlaechenTabelle r={r} e={e} /> : null}
    </>
  );
}

function Randbedingungen() {
  const p = projekt.value;
  return (
    <Sec titel="Randbedingungen (alle Räume)">
      <div class="pb">
        <ZahlFeld label="außen" einheit="°C" wert={p.aussen_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, aussen_c: n }))} />
        <ZahlFeld label="Erdreich" einheit="°C" wert={p.erdreich_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, erdreich_c: n }))} />
        <ZahlFeld label="unbeheizt" einheit="°C" wert={p.unbeheizt_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, unbeheizt_c: n }))} />
        <ZahlFeld label="U Fenster" einheit="W/(m²K)" wert={p.u_fenster} leerErlaubt min={0.01} nachkomma={2} onCommit={(n) => aendereProjekt((x) => ({ ...x, u_fenster: n }))} />
        <ZahlFeld label="U Türen" einheit="W/(m²K)" wert={p.u_tuer} leerErlaubt min={0.01} nachkomma={2} onCommit={(n) => aendereProjekt((x) => ({ ...x, u_tuer: n }))} />
        <Klein>
          Keine Vorgabewerte: Die Außentemperatur für die Auslegung hängt vom Standort ab, die U-Werte von Fenstern und Türen stehen im Angebot des Herstellers. Einzelne Fenster und
          Türen können in der Flächentabelle einen eigenen Wert bekommen.
        </Klein>
      </div>
    </Sec>
  );
}

export function HeizlastRechts() {
  const r = raumVon(gewaehlterRaum.value);
  if (!r) {
    return (
      <>
        <P art="Heizlast" titel="Kein Raum ausgewählt">
          <Klein>Klicke in der Tabelle auf einen Raum, um Innentemperatur, Luftwechsel und die Flächen festzulegen.</Klein>
        </P>
        <Randbedingungen />
      </>
    );
  }
  const d = raumEingabe(r);
  const e = heizlast.value.get(r.id);
  return (
    <>
      <P
        art="Raum"
        titel={r.name || "Raum ohne Namen"}
        aktionen={
          <Knopf
            voll
            disabled={d.innen_c == null && d.luftwechsel_1h == null}
            onClick={() => {
              const n = uebertrageAufLeere(d);
              toast(n === 0 ? "Kein Raum ohne Wert." : n === 1 ? "In 1 Raum übernommen." : `In ${n} Räume übernommen.`);
            }}
          >
            Auf Räume ohne Wert übertragen
          </Knopf>
        }
      >
        <label class="tk-haken">
          <input type="checkbox" checked={d.beheizt} onChange={(ev) => aendereRaum(r, (x) => ({ ...x, beheizt: ev.currentTarget.checked }))} />
          <span>beheizt</span>
        </label>
        {d.beheizt ? (
          <>
            <ZahlFeld label="innen" einheit="°C" wert={d.innen_c} leerErlaubt nachkomma={1} onCommit={(n) => aendereRaum(r, (x) => ({ ...x, innen_c: n }))} />
            <ZahlFeld
              label="Luftwechsel"
              einheit="1/h"
              wert={d.luftwechsel_1h}
              leerErlaubt
              min={0}
              nachkomma={2}
              onCommit={(n) => aendereRaum(r, (x) => ({ ...x, luftwechsel_1h: n }))}
            />
            <Klein>Luftwechsel mit Außenluft. 0 eintragen, wenn die Lüftung getrennt betrachtet wird.</Klein>
            {r.flaechen.some((f) => d.flaechen[f.key]?.grenzt == null) ? (
              <Sel
                label="offene Flächen"
                optionen={[["", "grenzen an …"], ...GRENZT_OPTIONEN.slice(1)]}
                wert=""
                onChange={(g) => {
                  if (g !== "") aendereRaum(r, (x) => mitGrenztFuerOffene(x, r.flaechen.map((f) => f.key), g));
                }}
              />
            ) : null}
            <Kv name="Bodenfläche">{fmt(r.flaeche_m2, 2)} m²</Kv>
            <Kv name="Volumen">{wert(r.volumen_m3, 1, "m³")}</Kv>
            <Kv name="Heizlast">{wert(e?.heizlast_w, 0, "W")}</Kv>
            {e && e.fehlt.length ? (
              <div class="tk-fehlt">
                <b>Es fehlt:</b>
                {e.fehlt.map((t, i) => (
                  <div key={i}>{t}</div>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <Klein>Unbeheizte Räume werden nicht gerechnet. Flächen anderer Räume, die an diesen Raum grenzen, dort als „unbeheizter Raum“ festlegen.</Klein>
        )}
      </P>
      <Randbedingungen />
    </>
  );
}
