import { BEREICH_NAME, HINWEIS_UEBERSCHLAG, LUEFTUNG_NICHT_ENTHALTEN } from "../../../../shared/auslegung/index.ts";
import { fmt, Klein, P, Sec, ZahlFeld } from "../../ui/index.ts";
import { Fehlt, Grenzen, Leer, Tabelle, wert } from "./bausteine.tsx";
import { aendereProjekt, kanaele, luft, projekt, raumVon, ventile } from "./daten.ts";
import { KANAL_ART_TEXT } from "./logik.ts";

/** Teilbereich Lüftung: Luftmengen je Raum aus den Ventilen, Bilanz, Druckverlust der Kanäle. */

const FORM_NAME: Record<string, string> = { rund: "rund", flach: "flach", rechteckig: "rechteckig" };

function Uebersicht() {
  const b = luft.value.bilanz;
  const ausgeglichen = Math.abs(b.differenz_m3h) < 0.5;
  return (
    <div class="card stats tk-k">
      <div>
        <span class="cap">Zuluft</span>
        <b>
          {fmt(b.zuluft_m3h, 0)} <small>m³/h</small>
        </b>
      </div>
      <div>
        <span class="cap">Abluft</span>
        <b>
          {fmt(b.abluft_m3h, 0)} <small>m³/h</small>
        </b>
      </div>
      <div>
        <span class="cap">Zuluft − Abluft</span>
        <b>
          {fmt(b.differenz_m3h, 0)} <small>m³/h</small>
        </b>
        <p class={ausgeglichen ? "cap" : "tk-fehlt"}>{ausgeglichen ? "ausgeglichen" : "nicht ausgeglichen"}</p>
      </div>
      <div>
        <span class="cap">Ventile</span>
        <b>
          {ventile.value.length} <small>{b.ohneWert ? `${b.ohneWert} ohne Volumenstrom` : ventile.value.length ? "alle mit Volumenstrom" : ""}</small>
        </b>
        {b.ohneRaum ? <p class="tk-fehlt">{b.ohneRaum} ohne Raum</p> : null}
      </div>
    </div>
  );
}

function Raeume() {
  const zeilen = luft.value.raeume;
  if (zeilen.length === 0) return null;
  return (
    <Tabelle titel="Luftmengen je Raum" unter="Summe der Ventile im Raum · Luftwechsel = größere Menge / Raumvolumen">
      <thead>
        <tr>
          <th>Raum</th>
          <th class="r">Volumen</th>
          <th class="r">Zuluft</th>
          <th class="r">Abluft</th>
          <th class="r">Luftwechsel</th>
          <th>fehlt</th>
        </tr>
      </thead>
      <tbody class="tk-ruhig">
        {zeilen.map((z) => {
          const r = raumVon(z.raumKey);
          return (
            <tr key={z.raumKey}>
              <td class="tk-name">
                {r ? r.name || "Raum ohne Namen" : "Raum nicht mehr vorhanden"}
                {r ? <div class="tk-grund">{r.geschossName}</div> : null}
              </td>
              <td class="r">{wert(r?.volumen_m3, 1, "m³")}</td>
              <td class="r">{z.zuluft_m3h ? `${fmt(z.zuluft_m3h, 0)} m³/h` : "–"}</td>
              <td class="r">{z.abluft_m3h ? `${fmt(z.abluft_m3h, 0)} m³/h` : "–"}</td>
              <td class="r">{wert(z.luftwechsel_1h, 2, "1/h")}</td>
              <td>{z.ohneWert ? <span class="tk-fehlt">{z.ohneWert === 1 ? "1 Ventil ohne Volumenstrom" : `${z.ohneWert} Ventile ohne Volumenstrom`}</span> : null}</td>
            </tr>
          );
        })}
      </tbody>
    </Tabelle>
  );
}

function Kanaele() {
  const zeilen = kanaele.value;
  if (zeilen.length === 0) return null;
  const grenze = projekt.value.kanal_grenze_ms;
  return (
    <Tabelle titel="Kanäle" unter="Länge aus dem Reiter „Installation“ · Volumenstrom vom Ventil am Kanalende · Druckverlust nur Rohrreibung, ohne Bögen und Einbauten">
      <thead>
        <tr>
          <th>Kanal</th>
          <th>Querschnitt</th>
          <th class="r">Länge</th>
          <th class="r">Volumenstrom</th>
          <th class="r">Geschw.</th>
          <th class="r">Druckverlust</th>
          <th>fehlt / Hinweise</th>
        </tr>
      </thead>
      <tbody class="tk-ruhig">
        {zeilen.map((k) => (
          <tr key={k.id}>
            <td class="tk-name">
              {k.name}
              <div class="tk-grund">{KANAL_ART_TEXT[k.art]}</div>
            </td>
            <td>
              {k.form ? FORM_NAME[k.form] : <span class="cap">nicht gewählt</span>}
              {k.querschnitt_cm2 != null ? <div class="tk-grund">{fmt(k.querschnitt_cm2, 1)} cm²</div> : null}
            </td>
            <td class="r">{fmt(k.laenge_m, 2)} m</td>
            <td class="r">
              {wert(k.volumenstrom_m3h, 1, "m³/h")}
              {k.herkunft === "summe" ? <div class="tk-grund">Summe aller Ventile</div> : null}
            </td>
            <td class={"r" + (k.zuSchnell ? " tk-fehlt" : "")}>
              {wert(k.v_ms, 2, "m/s")}
              {k.bereich ? (
                <div class="tk-grund">
                  Re {k.reynolds} · {BEREICH_NAME[k.bereich]}
                </div>
              ) : null}
            </td>
            <td class="r tk-summe">{wert(k.druck_pa, 1, "Pa")}</td>
            <td>
              <Fehlt liste={k.fehlt} />
              {k.zuSchnell && grenze != null ? <div class="tk-fehlt">schneller als {fmt(grenze, 1)} m/s</div> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </Tabelle>
  );
}

export function LueftungMitte() {
  const leer = ventile.value.length === 0 && kanaele.value.length === 0;
  return (
    <>
      <Uebersicht />
      <Grenzen hinweis={HINWEIS_UEBERSCHLAG} nichtEnthalten={LUEFTUNG_NICHT_ENTHALTEN}>
        <p class="cap">
          Ventile und Kanäle kommen aus dem Reiter „Installation“, Gewerk Lüftung. Der Volumenstrom steht dort am Ventil, der Querschnitt (rund, flach, rechteckig) am Kanal. Welche
          Luftmenge ein Raum braucht, gibt das Programm nicht vor.
        </p>
      </Grenzen>
      {leer ? (
        <Leer>
          <h2>Noch keine Lüftung gezeichnet</h2>
          <Klein>Setze im Reiter „Installation“ Zuluft- und Abluftventile mit Volumenstrom und zeichne die Kanäle bis an die Ventile.</Klein>
        </Leer>
      ) : (
        <>
          <Raeume />
          <Kanaele />
        </>
      )}
    </>
  );
}

export function LueftungRechts() {
  const p = projekt.value;
  return (
    <>
      <P art="Lüftung" titel="Kanalmaße">
        <ZahlFeld label="rund innen" einheit="mm" wert={p.kanal_rund_mm} leerErlaubt min={1} nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, kanal_rund_mm: n }))} />
        <ZahlFeld label="flach Breite" einheit="mm" wert={p.kanal_flach_b_mm} leerErlaubt min={1} nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, kanal_flach_b_mm: n }))} />
        <ZahlFeld label="flach Höhe" einheit="mm" wert={p.kanal_flach_h_mm} leerErlaubt min={1} nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, kanal_flach_h_mm: n }))} />
        <ZahlFeld label="Grenze" einheit="m/s" wert={p.kanal_grenze_ms} leerErlaubt min={0.1} nachkomma={1} onCommit={(n) => aendereProjekt((x) => ({ ...x, kanal_grenze_ms: n }))} />
        <Klein>Innenmaße nach Hersteller, gelten für alle Kanäle dieser Form. „Grenze“ ist die höchste gewünschte Luftgeschwindigkeit; schnellere Kanäle werden markiert.</Klein>
      </P>
      <Sec titel="Rechenwerte">
        <div class="pb">
          <Klein>Luft bei etwa 20 °C: Dichte 1,2 kg/m³, kinematische Viskosität 15 · 10⁻⁶ m²/s – übliche Rechenwerte, nicht belegt.</Klein>
          <Klein>Flache und rechteckige Kanäle: Querschnitt Breite · Höhe, hydraulischer Durchmesser 2 · b · h / (b + h).</Klein>
        </div>
      </Sec>
    </>
  );
}
