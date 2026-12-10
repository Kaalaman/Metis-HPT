import { signal } from "@preact/signals";
import {
  ANNAHME_UNABHAENGIG,
  berechneBauteil,
  HINWEIS_UEBERSCHLAG,
  NICHT_ENTHALTEN,
  RQUELLE_NAME,
  temperaturverlauf,
  UEBERGANG_KENNZEICHNUNG,
  UEBERGANG_NORM,
  UEBERGANG_QUELLEN,
  VERFAHREN_QUELLE,
  WAERMESTROM_NAME,
  type BauphysikErgebnis,
  type SchichtTeil,
  type Temperaturverlauf,
} from "../../../../shared/bauphysik/index.ts";
import type { Aufbau } from "../../../../shared/library.ts";
import { Klein, Kv, ZahlFeld } from "../../ui/index.ts";
import { materialVon } from "./daten.ts";
import { fmtSpanne, fmtWert, LEER } from "./logik.ts";

/**
 * Abschnitt „Bauphysik“ eines Aufbaus: U-Wert mit Rechenweg, Tabelle je Schicht,
 * Temperaturverlauf. Gerechnet wird in shared/bauphysik; hier steht nur die Anzeige.
 */

/** Lufttemperaturen für den Temperaturverlauf: nur Ansichtszustand, wird nirgends gespeichert. Vorgabe leer. */
const tempInnen = signal<number | null>(null);
const tempAussen = signal<number | null>(null);

type BpAufbau = Pick<Aufbau, "flaechenart" | "schichten" | "waermestrom" | "rsi_m2k_w" | "rse_m2k_w">;

export function bauphysikVon(a: BpAufbau): BauphysikErgebnis {
  return berechneBauteil(a, (id) => materialVon(id));
}

function Quellen() {
  return (
    <>
      {UEBERGANG_QUELLEN.map((q, i) => (
        <span key={q.url}>
          {i > 0 ? "; " : ""}
          <a class="bib-q" href={q.url} target="_blank" rel="noopener noreferrer" title="Öffnet in neuem Fenster">
            {q.titel} ↗
          </a>
        </span>
      ))}
    </>
  );
}

function Meldungen(p: { e: BauphysikErgebnis }) {
  const fehler = p.e.meldungen.filter((m) => m.art === "fehler");
  const hinweise = p.e.meldungen.filter((m) => m.art === "hinweis");
  if (fehler.length === 0 && hinweise.length === 0) return null;
  return (
    <div class="bp-meldungen">
      {fehler.length > 0 ? (
        <div class="note bp-fehler" role="alert">
          <b>Kein U-Wert – es fehlt:</b>
          <ul>
            {fehler.map((m, i) => (
              <li key={i}>{m.text}</li>
            ))}
          </ul>
          <span>Es wird nichts angenommen. Fehlende Werte am Material nachtragen oder rechts an der Schicht festlegen.</span>
        </div>
      ) : null}
      {hinweise.length > 0 ? (
        <div class="note bp-hinweis">
          <b>Hinweise</b>
          <ul>
            {hinweise.map((m, i) => (
              <li key={i}>{m.text}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function lambdaText(t: SchichtTeil): string {
  if (t.lambda_w_mk != null) return fmtWert(t.lambda_w_mk);
  if (t.lambdaMin != null || t.lambdaMax != null) return `${fmtSpanne(t.lambdaMin, t.lambdaMax)} (Bereich)`;
  return LEER;
}

function Tabelle(p: { e: BauphysikErgebnis }) {
  const e = p.e;
  const summeR = e.inhomogen || e.schichten.some((s) => s.r == null) ? null : e.schichten.reduce((s, x) => s + x.r!, 0);
  return (
    <div class="bp-rollen">
      <table class="bp-tab">
        <thead>
          <tr>
            <th>Nr.</th>
            <th>Material</th>
            <th class="r">d [mm]</th>
            <th class="r">λ [W/(m·K)]</th>
            <th class="r">R [m²K/W]</th>
            <th class="r">μ</th>
            <th class="r">sd [m]</th>
            <th class="r">Masse [kg/m²]</th>
            <th class="r">ρ·c·d [kJ/(m²K)]</th>
            <th>Quelle des Werts</th>
          </tr>
        </thead>
        <tbody>
          {e.schichten.flatMap((s) => [
              <tr key={s.index} class={s.haupt.r == null ? "bp-fehlt" : ""}>
                <td>{s.index + 1}</td>
                <td>
                  {s.haupt.name ?? `Unbekanntes Material (${s.haupt.materialId})`}
                  {s.zweites && s.zweites.anteil != null ? <span class="cap"> · Anteil {fmtWert((1 - s.zweites.anteil) * 100, 2)} %</span> : null}
                </td>
                <td class="r">{fmtWert(s.dicke_mm)}</td>
                <td class="r">{lambdaText(s.haupt)}</td>
                <td class="r">{fmtWert(s.haupt.r, 4)}</td>
                <td class="r">{fmtSpanne(s.mu_min, s.mu_max)}</td>
                <td class="r">{fmtSpanne(s.sd_min_m, s.sd_max_m, 3)}</td>
                <td class="r">{fmtWert(s.masse_kg_m2, 2)}</td>
                <td class="r">{fmtWert(s.speicher_kj_m2k, 2)}</td>
                <td>
                  {RQUELLE_NAME[s.haupt.quelle]}
                  {s.haupt.grund ? <span class="cap"> – {s.haupt.grund}</span> : null}
                </td>
              </tr>,
              s.zweites ? (
                <tr key={`${s.index}b`} class={"bp-zweit" + (s.zweites.r == null || s.zweites.anteil == null ? " bp-fehlt" : "")}>
                  <td />
                  <td>
                    ↳ {s.zweites.name ?? `Unbekanntes Material (${s.zweites.materialId})`}
                    <span class="cap">
                      {" "}
                      · Anteil {s.zweites.anteil == null ? "fehlt" : `${fmtWert(s.zweites.anteil * 100, 2)} %`}
                      {s.zweites.anteilAus === "breite" ? " (Breite / Achsabstand)" : ""}
                    </span>
                  </td>
                  <td class="r">{fmtWert(s.dicke_mm)}</td>
                  <td class="r">{lambdaText(s.zweites)}</td>
                  <td class="r">{fmtWert(s.zweites.r, 4)}</td>
                  <td class="r cap" colSpan={4}>
                    sd nur erstes Material; Masse und ρ·c·d anteilig in der Zeile darüber
                  </td>
                  <td>
                    {RQUELLE_NAME[s.zweites.quelle]}
                    {s.zweites.grund ? <span class="cap"> – {s.zweites.grund}</span> : null}
                  </td>
                </tr>
              ) : null,
          ])}
        </tbody>
        <tfoot>
          <tr>
            <td />
            <td>Summe der Schichten</td>
            <td class="r">{fmtWert(e.dicke_mm, 2)}</td>
            <td />
            <td class="r">{e.inhomogen ? "siehe Rechenweg" : fmtWert(summeR, 4)}</td>
            <td />
            <td class="r">{fmtSpanne(e.sd.min, e.sd.max, 3)}</td>
            <td class="r">{fmtWert(e.masse.wert, 2)}</td>
            <td class="r">{fmtWert(e.speicher.wert, 2)}</td>
            <td class="cap">
              {[
                e.sd.fehlend > 0 ? `sd: ${e.sd.fehlend} ohne Wert` : "",
                e.masse.fehlend > 0 ? `Masse: ${e.masse.fehlend} ohne Rohdichte` : "",
                e.speicher.fehlend > 0 ? `ρ·c·d: ${e.speicher.fehlend} ohne ρ oder c` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "alle Schichten mitgerechnet"}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Rechenweg(p: { e: BauphysikErgebnis }) {
  const e = p.e;
  if (e.schritte.length === 0) return null;
  return (
    <details class="bp-details" open>
      <summary>Rechenweg {e.inhomogen ? "(oberer und unterer Grenzwert)" : "(homogene Schichten)"}</summary>
      <ol class="bp-schritte">
        {e.schritte.map((s, i) => (
          <li key={i} class={s.name === "U" || s.name === "R_T" ? "bp-haupt" : ""}>
            <span class="bp-sname">{s.name}</span>
            <span class="bp-formel">= {s.formel}</span>
            <b>
              = {fmtWert(s.wert, 4)}
              {s.einheit ? ` ${s.einheit}` : ""}
            </b>
          </li>
        ))}
      </ol>
      <p class="cap">
        Schicht: R = d / λ. {e.inhomogen ? "Oberer Grenzwert: 1/R′_T = Σ f_m / R_Tm über die Abschnitte. Unterer Grenzwert: je Schicht 1/R_j = Σ f_m / R_mj, R″_T = Rsi + ΣR_j + Rse. R_T = (R′_T + R″_T) / 2. " : "R_T = Rsi + ΣR + Rse. "}
        U = 1 / R_T.
      </p>
      {e.inhomogen ? (
        <p class="cap">
          Verfahren oberer/unterer Grenzwert nach{" "}
          <a class="bib-q" href={VERFAHREN_QUELLE.url} target="_blank" rel="noopener noreferrer" title="Öffnet in neuem Fenster">
            {VERFAHREN_QUELLE.titel} ↗
          </a>
          . {ANNAHME_UNABHAENGIG}
        </p>
      ) : null}
    </details>
  );
}

// ---------- Temperaturverlauf ----------

const B = 640;
const H = 250;
const RAND_L = 52;
const RAND_R = 52;
const RAND_O = 22;
const RAND_U = 34;

function Diagramm(p: { v: Temperaturverlauf; titel: string }) {
  const v = p.v;
  const dicke = v.stufen[v.stufen.length - 1]!.bis_mm;
  const temps = [v.innen_c, v.aussen_c, ...v.stufen.flatMap((s) => [s.von_c, s.bis_c])];
  let tMin = Math.min(...temps);
  let tMax = Math.max(...temps);
  if (tMax - tMin < 1e-9) {
    tMin -= 1;
    tMax += 1;
  }
  const x = (mm: number): number => RAND_L + (dicke > 0 ? (mm / dicke) * (B - RAND_L - RAND_R) : 0);
  const y = (t: number): number => RAND_O + ((tMax - t) / (tMax - tMin)) * (H - RAND_O - RAND_U);
  const schichten = v.stufen.filter((s) => s.schicht != null);
  // Linie: Raumluft innen → innere Oberfläche → Schichtgrenzen → äußere Oberfläche → Außenluft
  const punkte: [number, number][] = [
    [8, y(v.innen_c)],
    [x(0) - 14, y(v.innen_c)],
    [x(0), y(v.oberflaecheInnen_c)],
    ...schichten.map((s) => [x(s.bis_mm), y(s.bis_c)] as [number, number]),
    [x(dicke) + 14, y(v.aussen_c)],
    [B - 8, y(v.aussen_c)],
  ];
  // Temperaturen an den Grenzen; zu eng liegende Beschriftungen entfallen (die Tabelle darunter nennt alle).
  const grenzen = [{ mm: 0, t: v.oberflaecheInnen_c }, ...schichten.map((s) => ({ mm: s.bis_mm, t: s.bis_c }))];
  let letztesX = -Infinity;
  const beschriftet = grenzen.filter((g, i) => {
    const gx = x(g.mm);
    const zeigen = i === 0 || gx - letztesX >= 46;
    if (zeigen) letztesX = gx;
    return zeigen;
  });
  const grad = (t: number): string => `${fmtWert(t, 1)} °C`;
  return (
    <figure class="bp-fig">
      <figcaption>{p.titel}</figcaption>
      <svg class="bp-svg" viewBox={`0 0 ${B} ${H}`} role="img" aria-label={`Temperaturverlauf: ${p.titel}`}>
        {schichten.map((s, i) => (
          <rect key={i} class={i % 2 === 0 ? "bp-s0" : "bp-s1"} x={x(s.von_mm)} y={RAND_O} width={Math.max(0, x(s.bis_mm) - x(s.von_mm))} height={H - RAND_O - RAND_U} />
        ))}
        {grenzen.map((g, i) => (
          <line key={i} class="bp-grenze" x1={x(g.mm)} y1={RAND_O} x2={x(g.mm)} y2={H - RAND_U} />
        ))}
        {schichten.map((s, i) =>
          x(s.bis_mm) - x(s.von_mm) >= 18 ? (
            <text key={i} class="bp-nr" x={(x(s.von_mm) + x(s.bis_mm)) / 2} y={H - RAND_U + 14} text-anchor="middle">
              {s.schicht! + 1}
            </text>
          ) : null,
        )}
        <text class="bp-seite" x={8} y={H - 6}>
          innen
        </text>
        <text class="bp-seite" x={B - 8} y={H - 6} text-anchor="end">
          außen
        </text>
        <polyline class="bp-linie" points={punkte.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(" ")} />
        {grenzen.map((g, i) => (
          <circle key={i} class="bp-punkt" cx={x(g.mm)} cy={y(g.t)} r={3} />
        ))}
        {beschriftet.map((g, i) => (
          <text key={i} class="bp-temp" x={x(g.mm)} y={Math.max(11, y(g.t) - 7)} text-anchor="middle">
            {grad(g.t)}
          </text>
        ))}
        <text class="bp-temp" x={8} y={Math.max(11, y(v.innen_c) - 6)}>
          {grad(v.innen_c)}
        </text>
        <text class="bp-temp" x={B - 8} y={Math.max(11, y(v.aussen_c) - 6)} text-anchor="end">
          {grad(v.aussen_c)}
        </text>
      </svg>
      <div class="bp-rollen">
        <table class="bp-tab bp-temptab">
          <thead>
            <tr>
              <th>von innen nach außen</th>
              <th class="r">R [m²K/W]</th>
              <th class="r">Abfall [K]</th>
              <th class="r">Temperatur innenseitig</th>
              <th class="r">Temperatur außenseitig</th>
            </tr>
          </thead>
          <tbody>
            {v.stufen.map((s, i) => (
              <tr key={i}>
                <td>{s.schicht == null ? (s.name === "Rsi" ? "Übergang innen (Rsi)" : "Übergang außen (Rse)") : `${s.schicht + 1} ${s.name}`}</td>
                <td class="r">{fmtWert(s.r, 4)}</td>
                <td class="r">{fmtWert(s.abfall_k, 2)}</td>
                <td class="r">{grad(s.von_c)}</td>
                <td class="r">{grad(s.bis_c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="cap">
        Oberfläche innen {fmtWert(v.oberflaecheInnen_c, 2)} °C · Oberfläche außen {fmtWert(v.oberflaecheAussen_c, 2)} °C · Wärmestromdichte q ={" "}
        {fmtWert(v.q_w_m2, 2)} W/m² · R_T dieses Verlaufs {fmtWert(v.rT, 4)} m²K/W
      </p>
    </figure>
  );
}

function Temperatur(p: { e: BauphysikErgebnis }) {
  const e = p.e;
  const ti = tempInnen.value;
  const ta = tempAussen.value;
  const verlaeufe = ti != null && ta != null ? temperaturverlauf(e, ti, ta) : [];
  const einGefach = e.schichten.filter((s) => s.zweites).length === 1;
  return (
    <div class="sec bp-temp-sec">
      <h3>Temperaturverlauf</h3>
      <div class="bp-eingabe">
        <ZahlFeld label="Lufttemperatur innen" wert={ti} einheit="°C" min={-100} max={100} nachkomma={2} leerErlaubt onCommit={(w) => (tempInnen.value = w)} />
        <ZahlFeld label="Lufttemperatur außen" wert={ta} einheit="°C" min={-100} max={100} nachkomma={2} leerErlaubt onCommit={(w) => (tempAussen.value = w)} />
      </div>
      <Klein>Beide Temperaturen trägst du selbst ein; es gibt keine Vorgabe. Sie werden nicht gespeichert.</Klein>
      {e.rT == null ? (
        <Klein>Ohne U-Wert gibt es keinen Temperaturverlauf.</Klein>
      ) : ti == null || ta == null ? null : (
        <>
          {e.inhomogen ? (
            <p class="note bp-hinweis">
              Inhomogenes Bauteil: Gezeigt sind getrennte eindimensionale Verläufe je Abschnitt (im Gefach und in der Rippe), ohne Wärmeleitung quer
              zwischen den Abschnitten. Jeder Verlauf rechnet mit dem R_T seines Abschnitts, nicht mit dem gemittelten R_T des Bauteils.
            </p>
          ) : null}
          {verlaeufe.map((v, i) => {
            const rippe = e.abschnitte[i]?.wahl.some((w) => w === 1) ?? false;
            const titel = !e.inhomogen
              ? "Verlauf durch das Bauteil"
              : `${einGefach ? (rippe ? "Rippenabschnitt" : "Gefachabschnitt") : `Abschnitt ${i + 1}`} – ${v.name} (Flächenanteil ${fmtWert(v.anteil * 100, 2)} %), eindimensionaler Verlauf`;
            return <Diagramm key={i} v={v} titel={titel} />;
          })}
          <Klein>
            Stationär gerechnet: q = (θi − θe) / R_T, Temperaturabfall je Schicht bzw. Übergang = q · R. Die Nummern unter dem Diagramm sind die
            Schichtnummern; innen ist bei Wand und Boden die letzte, bei der Decke die erste Schicht.
          </Klein>
        </>
      )}
    </div>
  );
}

// ---------- Karte in der Bibliothek ----------

/** Abschnitt „Bauphysik“ in der mittleren Spalte der Bibliothek. */
export function BauphysikKarte(p: { a: BpAufbau }) {
  const e = bauphysikVon(p.a);
  return (
    <div class="card bib-k bp-karte">
      <div class="ctx">
        <h2>Bauphysik</h2>
        <span class="cap">
          Wärmestrom {WAERMESTROM_NAME[e.richtung]}
          {e.richtungVorgabe ? " (Vorbelegung aus der Flächenart)" : " (am Aufbau festgelegt)"}
        </span>
      </div>
      <p class="bp-pflicht" role="note">
        {HINWEIS_UEBERSCHLAG}
      </p>
      <div class="stats bib-stats">
        <div>
          <h3>U-Wert</h3>
          <b>
            {fmtWert(e.u, 3)}
            {e.u != null ? <small> W/(m²K)</small> : null}
          </b>
          <p class="cap bib-vermerk">{e.u == null ? "nicht berechenbar – siehe Meldung" : e.inhomogen ? "Mittel aus oberem und unterem Grenzwert" : "homogene Schichten"}</p>
        </div>
        <div>
          <h3>Wärmedurchgangswiderstand R_T</h3>
          <b>
            {fmtWert(e.rT, 3)}
            {e.rT != null ? <small> m²K/W</small> : null}
          </b>
          {e.rTOben != null && e.rTUnten != null ? (
            <p class="cap bib-vermerk">
              R′_T {fmtWert(e.rTOben, 3)} · R″_T {fmtWert(e.rTUnten, 3)} · Verhältnis {fmtWert(e.verhaeltnis, 2)}
            </p>
          ) : null}
        </div>
        <div>
          <h3>sd-Wert (Summe)</h3>
          <b>
            {fmtSpanne(e.sd.min, e.sd.max, 2)}
            {e.sd.min != null ? <small> m</small> : null}
          </b>
          {e.sd.fehlend > 0 ? <p class="cap bib-vermerk">{e.sd.fehlend} Schicht(en) ohne μ bzw. sd nicht mitgerechnet</p> : null}
          {e.abschnitte.length > 1 ? <p class="cap bib-vermerk">Bei Gefach gilt sd nur für das erste Material der Schicht.</p> : null}
        </div>
        <div>
          <h3>Flächenbezogene Masse</h3>
          <b>
            {fmtWert(e.masse.wert, 1)}
            {e.masse.wert != null ? <small> kg/m²</small> : null}
          </b>
          {e.masse.fehlend > 0 ? <p class="cap bib-vermerk">{e.masse.fehlend} Schicht(en) ohne Rohdichte nicht mitgerechnet</p> : null}
        </div>
        <div>
          <h3>Wärmespeicherfähigkeit</h3>
          <b>
            {fmtWert(e.speicher.wert, 1)}
            {e.speicher.wert != null ? <small> kJ/(m²K)</small> : null}
          </b>
          <p class="cap bib-vermerk">
            Summe ρ·c·d aller Schichten, ohne Normverfahren
            {e.speicher.fehlend > 0 ? ` · ${e.speicher.fehlend} Schicht(en) ohne ρ oder c nicht mitgerechnet` : ""}
          </p>
        </div>
      </div>
      <Meldungen e={e} />
      <Tabelle e={e} />
      <div class="sec bp-uebergang">
        <Kv name={`Rsi (innen)${e.rsiEigen ? ", eigener Wert" : ""}`}>{fmtWert(e.rsi, 4)} m²K/W</Kv>
        <Kv name={`Rse (außen)${e.rseEigen ? ", eigener Wert" : ""}`}>{fmtWert(e.rse, 4)} m²K/W</Kv>
        <p class="cap">
          Vorgaben der Wärmeübergangswiderstände (aufwärts Rsi 0,10 · horizontal Rsi 0,13 · abwärts Rsi 0,17 · Rse jeweils 0,04 m²K/W):{" "}
          <b>{UEBERGANG_KENNZEICHNUNG}</b>. Quellen: <Quellen />; dort genannt: {UEBERGANG_NORM} (ohne Ausgabejahr). Richtung und eigene Werte
          lassen sich rechts am Aufbau festlegen.
        </p>
        <Rechenweg e={e} />
      </div>
      <Temperatur e={e} />
      <div class="sec">
        <h3>Noch nicht enthalten</h3>
        <ul class="bp-fehlt-liste">
          {NICHT_ENTHALTEN.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------- Kurzfassung für andere Ansichten (Räume) ----------

/** U-Wert und R_T eines zugewiesenen Aufbaus mit Pflichthinweis; ohne Ergebnis die Meldungen. */
export function BauphysikKurz(p: { a: BpAufbau }) {
  const e = bauphysikVon(p.a);
  const fehler = e.meldungen.filter((m) => m.art === "fehler");
  const hinweise = e.meldungen.filter((m) => m.art === "hinweis").length;
  return (
    <div class="bp-kurz">
      <Kv name="U-Wert">{e.u == null ? LEER : `${fmtWert(e.u, 3)} W/(m²K)`}</Kv>
      <Kv name={`R_T (mit Rsi ${fmtWert(e.rsi, 2)} / Rse ${fmtWert(e.rse, 2)})`}>{e.rT == null ? LEER : `${fmtWert(e.rT, 3)} m²K/W`}</Kv>
      {e.u != null ? (
        <Klein>
          Wärmestrom {WAERMESTROM_NAME[e.richtung]}
          {e.inhomogen ? "; inhomogene Schicht, Mittel aus oberem und unterem Grenzwert" : ""}
          {hinweise > 0 ? `; ${hinweise} Hinweis${hinweise === 1 ? "" : "e"} in der Bibliothek` : ""}. Rechenweg in der Bibliothek am Aufbau.
        </Klein>
      ) : (
        <div class="note bp-fehler">
          <b>Kein U-Wert:</b>
          <ul>
            {fehler.slice(0, 3).map((m, i) => (
              <li key={i}>{m.text}</li>
            ))}
            {fehler.length > 3 ? <li>… und {fehler.length - 3} weitere</li> : null}
          </ul>
        </div>
      )}
      <p class="note bp-pflicht-kurz">{HINWEIS_UEBERSCHLAG}</p>
    </div>
  );
}
