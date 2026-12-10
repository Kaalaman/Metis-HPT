import { waehrung } from "../../state.ts";
import { VERLEGEART_NAME } from "../../../../shared/library.ts";
import { EINHEIT_NAME, mengeText } from "../../../../shared/mengen/index.ts";
import { fmt, Klein, Knopf, Kv, P, ZahlFeld } from "../../ui/index.ts";
import { aendereAuswahl, exportiere, exportMoeglich, gewaehlteZeile } from "./daten.ts";
import { HERKUNFT_TEXT, ohneKostenText, plattenKennzeichen, setzeVerschnitt, VERSCHNITT_QUELLE_TEXT } from "./logik.ts";
import { materialVon, zeigeMaterial } from "./quelle.ts";
import { dickenEinheit, dickeText, dickeZahl } from "../../ui/einheit.ts";

/** Rechte Spalte: Details zum angeklickten Material – woher jede Menge kommt, wo es liegt, Hinweise. */

const ART_NAME: Record<string, string> = { boden: "Boden", wand: "Wand", decke: "Decke" };

/** Nur http(s)-Adressen werden als Link gezeigt. */
function sichereUrl(url: string | null | undefined): string | null {
  const u = (url ?? "").trim();
  return /^https?:\/\/\S+$/i.test(u) ? u : null;
}

function Export() {
  const an = exportMoeglich.value;
  return (
    <>
      <Knopf voll disabled={!an} onClick={() => exportiere("csv")}>
        Liste als CSV (Excel)
      </Knopf>
      <Knopf voll disabled={!an} onClick={() => exportiere("json")}>
        Liste als JSON
      </Knopf>
    </>
  );
}

export function Rechts() {
  const z = gewaehlteZeile.value;
  if (!z) {
    return (
      <P art="Material" titel="Nichts ausgewählt" aktionen={<Export />}>
        <Klein>Klicke in der Tabelle auf ein Material. Hier steht dann, woher jede Menge kommt und in welchen Räumen es liegt.</Klein>
        <Klein>
          Der Export enthält die Materialliste (mit dem Zubehör aus Verlegeregeln, dem ein Material zugeordnet ist), das Zubehör mit Rechenweg, die Installation und je
          verwendetem Aufbau die Bauphysik (U-Wert, sd, Masse, Wärmespeicherfähigkeit).
        </Klein>
      </P>
    );
  }
  const m = z.material;
  const stamm = materialVon(m.materialId);
  const preisUrl = sichereUrl(stamm?.preis?.quelle_url);
  const hinweis = typeof stamm?.hinweis === "string" ? stamm.hinweis.trim() : "";
  const platten = plattenKennzeichen(m);

  return (
    <P
      art="Material"
      titel={m.name}
      aktionen={
        <>
          {m.bekannt ? (
            <Knopf voll onClick={() => zeigeMaterial(m.materialId)}>
              In Bibliothek öffnen
            </Knopf>
          ) : null}
          <Export />
        </>
      }
    >
      <Kv name="Verlegeart">{m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : "nicht festgelegt"}</Kv>
      <Kv name="Schichtdicken">{m.dicken_mm.map((d) => dickeZahl(d, 1)).join(" / ")} {dickenEinheit()}</Kv>
      <Kv name="Fläche netto">{fmt(m.netto_m2, 2)} m²</Kv>
      <Kv name="Fläche mit Verschnitt">{fmt(m.brutto_m2, 2)} m²</Kv>
      <Kv name="Volumen netto">{fmt(m.volumen_m3, 3)} m³</Kv>
      {platten ? (
        <p class="note">
          <b>{m.plattenKauf?.status === "ohne-plan" ? "Ohne Verlegeplan" : m.plattenKauf?.status === "teils" ? "Teils ohne Verlegeplan" : "Nach Verlegeplan"}:</b> {platten.lang}
        </p>
      ) : null}

      <div class="mat-abschnitt">
        <ZahlFeld
          label="Verschnitt"
          wert={m.verschnitt_prozent}
          einheit="%"
          min={0}
          max={500}
          nachkomma={1}
          leerErlaubt
          onCommit={(v) => aendereAuswahl((a) => setzeVerschnitt(a, m.materialId, v))}
        />
        <Klein>
          Quelle: {VERSCHNITT_QUELLE_TEXT[m.verschnittQuelle]}
          {m.verschnittQuelle === "keine" ? " (kein Zuschlag hinterlegt, gerechnet mit 0 %)" : ""}
          {m.verschnittQuelle === "vorgabe" ? ` aus den Einstellungen für ${m.verlegeart === "platten" ? "Plattenmaterial" : "übriges Material"}` : ""}
          {m.verschnittQuelle === "eingestellt" ? " – gilt nur in dieser Übersicht auf diesem Gerät" : ""}
        </Klein>
        {m.verschnittQuelle === "eingestellt" ? (
          <Knopf klein onClick={() => aendereAuswahl((a) => setzeVerschnitt(a, m.materialId, null))}>
            Wert des Materials verwenden
          </Knopf>
        ) : null}
      </div>

      <div class="mat-abschnitt">
        <h3>Mengen und ihre Herkunft</h3>
        {m.mengen.map((x) => (
          <div key={x.einheit} class="mat-block">
            <b>
              {mengeText(x)}
              {x.einheit === m.massgeblich ? " · Bedarf" : ""}
            </b>
            <span class="cap">
              {HERKUNFT_TEXT[x.herkunft]}
              {x.mitVerschnitt ? `, mit ${fmt(m.verschnitt_prozent, 1)} % Verschnitt` : ", ohne Zuschlag (echter Verschnitt enthalten)"}
            </span>
            {x.hinweis ? <span class="cap">{x.hinweis}</span> : null}
          </div>
        ))}
        {m.nichtBerechnet.map((n) => (
          <div key={n.einheit} class="mat-block">
            <b>{EINHEIT_NAME[n.einheit]}: nicht gerechnet</b>
            <span class="cap">{n.grund}</span>
          </div>
        ))}
      </div>

      <div class="mat-abschnitt">
        <h3>Preis und Kosten</h3>
        <Kv name="Preis">{z.preis != null ? `${fmt(z.preis, 2)} ${z.preisEinheit ?? "(ohne Einheit)"}` : "kein Preis"}</Kv>
        {stamm?.preis?.stand ? <Kv name="Stand">{stamm.preis.stand}</Kv> : null}
        {z.menge != null && z.einheit ? (
          <Kv name="Gerechnet mit">
            {fmt(z.menge, z.einheit === "stueck" ? 0 : z.einheit === "m3" ? 3 : 2)} {EINHEIT_NAME[z.einheit]}
          </Kv>
        ) : null}
        <Kv name="Kosten">{z.kosten != null ? `${fmt(z.kosten, 2)} ${waehrung.value}` : ohneKostenText(z)}</Kv>
        <Klein>Nur Materialpreis, keine Lohnkosten.</Klein>
        {preisUrl ? (
          <a class="mat-pquelle" href={preisUrl} target="_blank" rel="noopener noreferrer" title="Preisquelle (öffnet in neuem Fenster)">
            Preisquelle öffnen
          </a>
        ) : stamm?.preis?.quelle_url ? (
          <Klein>Preisquelle: {stamm.preis.quelle_url}</Klein>
        ) : null}
      </div>

      <div class="mat-abschnitt">
        <h3>Verteilung auf Räume</h3>
        {m.raeume.map((r) => (
          <Kv key={r.raumName} name={r.raumName || "Raum ohne Namen"}>
            {fmt(r.netto_m2, 2)} m²
          </Kv>
        ))}
      </div>

      <div class="mat-abschnitt">
        <h3>Positionen</h3>
        {m.positionen.map((p) => (
          <div key={`${p.flaecheId}-${p.schichtIndex}`} class="mat-block">
            <b>
              {p.raumName} · {p.flaechenName || ART_NAME[p.art] || p.art}
            </b>
            <span class="cap">
              Schicht {p.schichtIndex + 1}, {dickeText(p.dicke_mm, 1)} · {fmt(p.netto_m2, 2)} m² · {fmt(p.volumen_m3, 3)} m³
              {p.ausVerlegeplan ? " · aus Verlegeplan" : ""}
            </span>
          </div>
        ))}
      </div>

      {m.hinweise.length > 0 || hinweis ? (
        <div class="mat-abschnitt">
          <h3>Hinweise</h3>
          {m.hinweise.map((h) => (
            <p key={h} class="note">
              {h}
            </p>
          ))}
          {hinweis ? (
            <p class="note mat-hinweis">
              <b>Aus der Bibliothek:</b> {hinweis}
            </p>
          ) : null}
        </div>
      ) : null}
    </P>
  );
}
