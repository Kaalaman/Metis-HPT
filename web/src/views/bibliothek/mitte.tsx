import { EinrichtungMitte } from "./einrichtung.tsx";
import type { ComponentChildren } from "preact";
import {
  aufbauKennzahlen,
  VERLEGEART_NAME,
  type AufbauRecord,
  type MaterialQuelle,
  type MaterialRecord,
} from "../../../../shared/library.ts";
import { anzahl, Chip, fmtDatum, Klein, Knopf, Kv, Li, Liste, Reihe } from "../../ui/index.ts";
import {
  aufbauten,
  aufbauVon,
  bibliothekFehler,
  bibliothekStand,
  gewaehlterAufbau,
  gewaehltesMaterial,
  ladeBibliothek,
  materialien,
  materialVon,
  reiter,
  waehleAufbau,
  waehleMaterial,
} from "./daten.ts";
import {
  BEREICH_VERMERK,
  bereichName,
  fehlVermerk,
  feldName,
  FLAECHENART_NAME,
  fmtDicken,
  fmtSpanne,
  fmtWert,
  formatNamen,
  hauptwert,
  istPlatte,
  kennzahlenAnzeige,
  LEER,
  quelleFuer,
  schichtR,
  schichtRichtung,
  sichereUrl,
  verwendetIn,
  zusatzwerte,
  type Zusatzwert,
} from "./logik.ts";
import { AmDatensatz } from "./anwesend.tsx";
import { BauphysikKarte } from "./bauphysik.tsx";
import { RegelMitte, VerlegungAmMaterial } from "./verlegung.tsx";
import { dickeKurz, dickenEinheit } from "../../ui/einheit.ts";

/** Mittlere Spalte der Bibliothek: ein Material oder ein Aufbau zum Lesen. */

const VERBAND_NAME = { kreuz: "Kreuzfuge", halb: "Halbverband", drittel: "Drittelverband" } as const;

/** Link in neuem Fenster; ohne gültige http(s)-Adresse nur der Text. */
function Extern(p: { url: string | null | undefined; children: ComponentChildren; title?: string; class?: string }) {
  const url = sichereUrl(p.url);
  if (!url) return <span class={p.class}>{p.children}</span>;
  return (
    <a class={p.class} href={url} target="_blank" rel="noopener noreferrer" title={p.title}>
      {p.children}
    </a>
  );
}

/** Kleines Zeichen an einer Kachel: führt zur Quelle dieses Werts. */
function QuellZeichen(p: { quelle: MaterialQuelle | undefined; url?: string | null }) {
  const url = sichereUrl(p.url ?? p.quelle?.url);
  const titel = p.quelle?.titel || "Quelle";
  if (!p.quelle && !url) return null;
  if (!url) {
    return (
      <span class="bib-q" title={`Quelle: ${titel}`}>
        Quelle
      </span>
    );
  }
  return (
    <a class="bib-q" href={url} target="_blank" rel="noopener noreferrer" title={`Quelle: ${titel} (öffnet in neuem Fenster)`}>
      Quelle ↗
    </a>
  );
}

/** Kennwert-Kachel. `text` ist bereits fertig formatiert ("–" bei leerem Wert). */
function Kachel(p: { name: string; text: string; einheit?: string; quelle?: MaterialQuelle; quelleUrl?: string | null; vermerk?: ComponentChildren }) {
  return (
    <div>
      <h3>
        {p.name} <QuellZeichen quelle={p.quelle} url={p.quelleUrl} />
      </h3>
      <b>
        {p.text}
        {p.einheit && p.text !== LEER ? <small> {p.einheit}</small> : null}
      </b>
      {p.vermerk ? <p class="cap bib-vermerk">{p.vermerk}</p> : null}
    </div>
  );
}

function KartenKopf(p: { titel: string; rechts?: ComponentChildren }) {
  return (
    <div class="ctx">
      <h2>{p.titel}</h2>
      {p.rechts ? <span class="cap">{p.rechts}</span> : null}
    </div>
  );
}

function ZusatzZeile(p: { z: Zusatzwert; quelle: MaterialQuelle | undefined }) {
  const { z } = p;
  const a = z.anzeige;
  const name = (
    <span>
      {z.bekannt ? z.name : <code class="bib-feld">{z.name}</code>} <QuellZeichen quelle={p.quelle} />
    </span>
  );
  if (a.art === "tabelle") {
    return (
      <div class="bib-zusatz">
        {name}
        <table class="bib-tab">
          <thead>
            <tr>
              <th>Dicke</th>
              <th class="r">{z.einheit || "Wert"}</th>
            </tr>
          </thead>
          <tbody>
            {a.zeilen.map((r) => (
              <tr key={r.dicke_mm}>
                <td>{fmtWert(r.dicke_mm)} mm</td>
                <td class="r">{fmtWert(r.wert)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div class="kv">
      {name}
      <span>
        {a.art === "zahl" ? `${fmtWert(a.wert)}${z.einheit ? " " + z.einheit : ""}` : a.art === "janein" ? (a.wert ? "ja" : "nein") : a.wert}
      </span>
    </div>
  );
}

function MaterialMitte(p: { m: MaterialRecord }) {
  const m = p.m;
  const rho = hauptwert(m, "rohdichte_kg_m3");
  const lam = hauptwert(m, "lambda_w_mk");
  const zeigeSd = m.verlegeart === "bahn" || m.sd_m != null || m.sd_max_m != null;
  const zusatz = zusatzwerte(m);
  const fn = formatNamen(m.verlegeart);
  const f = m.format;
  const e = m.ergiebigkeit;
  const v = m.verarbeitung;
  const verwendet = verwendetIn(aufbauten.value, m.id);
  const preisText = m.preis?.wert != null ? fmtWert(m.preis.wert, 2) : LEER;

  const vorgaben: [string, string][] = [];
  if (v?.verband) vorgaben.push(["Verband als Vorschlag", VERBAND_NAME[v.verband]]);
  if (v?.fuge_mm != null) vorgaben.push(["Fugenbreite", `${fmtWert(v.fuge_mm)} mm`]);
  if (v?.achsabstand_mm != null) vorgaben.push(["Achsabstand", `${fmtWert(v.achsabstand_mm)} mm`]);
  if (v?.querschnitt_b_mm != null || v?.querschnitt_h_mm != null) {
    vorgaben.push(["Querschnitt B × H", `${fmtWert(v.querschnitt_b_mm)} × ${fmtWert(v.querschnitt_h_mm)} mm`]);
  }
  if (v?.verdichtung_prozent != null) vorgaben.push(["Zuschlag für Verdichtung", `${fmtWert(v.verdichtung_prozent)} %`]);
  if (v?.verschnitt_prozent != null) vorgaben.push(["Zuschlag für Verschnitt", `${fmtWert(v.verschnitt_prozent)} %`]);

  return (
    <>
      <div class="card bib-k">
        <div class="ctx">
          <div>
            <h1>{m.name || "Ohne Namen"}</h1>
            <p class="cap">
              {[m.kategorie, m.hersteller, m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : "Verlegeart nicht festgelegt"].filter(Boolean).join(" · ")}
            </p>
          </div>
          <Reihe style="margin-left:auto">
            {istPlatte(m) ? <Chip punkt>Verlegeplan möglich</Chip> : null}
            {m.herkunft === "nutzer" ? (
              <Chip title="Nicht aus den mitgelieferten Stammdaten">eigenes Material</Chip>
            ) : m.geaendert ? (
              <Chip punkt="warn" title={`Zuletzt geändert von ${m.geaendertVon}, ${fmtDatum(m.geaendertAm)}`}>
                vom Nutzer geändert
              </Chip>
            ) : (
              <Chip>Stammdaten</Chip>
            )}
          </Reihe>
        </div>
        <div class="stats bib-stats">
          <Kachel
            name="Rohdichte ρ"
            text={rho.text}
            einheit="kg/m³"
            quelle={quelleFuer(m, "rohdichte_kg_m3", "rohdichte_min_kg_m3", "rohdichte_max_kg_m3")}
            vermerk={rho.nurBereich ? BEREICH_VERMERK : undefined}
          />
          <Kachel
            name="Wärmeleitfähigkeit λ"
            text={lam.text}
            einheit="W/(m·K)"
            quelle={quelleFuer(m, "lambda_w_mk", "lambda_min_w_mk", "lambda_max_w_mk")}
            vermerk={lam.nurBereich ? BEREICH_VERMERK : undefined}
          />
          <Kachel name="Diffusionswiderstand μ" text={fmtSpanne(m.mu_min, m.mu_max)} quelle={quelleFuer(m, "mu_min", "mu_max")} />
          {zeigeSd ? <Kachel name="sd-Wert" text={fmtSpanne(m.sd_m, m.sd_max_m)} einheit="m" quelle={quelleFuer(m, "sd_m", "sd_max_m")} /> : null}
          <Kachel name="Wärmekapazität c" text={fmtWert(m.c_j_kgk)} einheit="J/(kg·K)" quelle={quelleFuer(m, "c_j_kgk")} />
          <Kachel
            name="Preis (nur Material)"
            text={preisText}
            einheit={m.preis?.einheit ?? undefined}
            quelle={quelleFuer(m, "preis")}
            quelleUrl={m.preis?.quelle_url}
            vermerk={m.preis?.stand ? `Stand ${m.preis.stand}` : undefined}
          />
        </div>
      </div>

      {m.hinweis ? (
        <div class="card bib-k bib-hinweis" role="note">
          <KartenKopf titel="Hinweis" rechts="enthält auch Unsicherheiten und Widersprüche der Quellen" />
          <p class="bib-hinweistext">{m.hinweis}</p>
        </div>
      ) : null}

      {zusatz.length > 0 ? (
        <div class="card bib-k">
          <KartenKopf titel="Weitere Werte" rechts={anzahl(zusatz.length, "Wert", "Werte")} />
          <div class="sec bib-kvs">
            {zusatz.map((z) => (
              <ZusatzZeile key={z.feld} z={z} quelle={quelleFuer(m, z.feld)} />
            ))}
          </div>
        </div>
      ) : null}

      <div class="card bib-k">
        <KartenKopf titel="Verarbeitung" rechts={m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : "Verlegeart nicht festgelegt"} />
        <div class="sec bib-kvs">
          <Kv name="Verlegeart">{m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : LEER}</Kv>
          <Kv name={`Format: ${fn.l} × ${fn.b}`}>
            {f && (f.l_mm != null || f.b_mm != null) ? `${fmtWert(f.l_mm)} × ${fmtWert(f.b_mm)} mm` : LEER}
            {quelleFuer(m, "format") ? (
              <>
                {" "}
                <QuellZeichen quelle={quelleFuer(m, "format")} />
              </>
            ) : null}
          </Kv>
          <Kv name={fn.d}>{f && f.dicken_mm.length > 0 ? `${fmtDicken(f.dicken_mm)} mm` : LEER}</Kv>
          <Kv name="Ergiebigkeit">
            {e?.wert != null ? `${fmtWert(e.wert)}${e.einheit ? " " + e.einheit : ""}` : LEER}
            {e && (e.min != null || e.max != null) ? ` (Bereich ${fmtSpanne(e.min, e.max)}${e.einheit ? " " + e.einheit : ""})` : ""}
          </Kv>
          {vorgaben.map(([name, wert]) => (
            <Kv key={name} name={name}>
              {wert}
            </Kv>
          ))}
          {vorgaben.length === 0 ? <Klein>Keine Verarbeitungsvorgaben hinterlegt. Sie lassen sich rechts eintragen.</Klein> : null}
          {istPlatte(m) ? (
            <Klein>Flächen mit diesem Material können einen Verlegeplan bekommen. Format, Verband und Fuge dienen dort als Vorschlag.</Klein>
          ) : null}
        </div>
      </div>

      <VerlegungAmMaterial m={m} />

      <div class="card bib-k">
        <KartenKopf titel="Quellen" rechts={anzahl(m.quellen.length, "Quelle", "Quellen")} />
        <div class="sec bib-quellen">
          {m.quellen.map((q, i) => (
            <div key={i} class="bib-quelle">
              <Extern url={q.url} class="bib-qtitel" title="Öffnet in neuem Fenster">
                {q.titel || q.url}
                {sichereUrl(q.url) ? " ↗" : ""}
              </Extern>
              <span class="cap">{q.felder.length > 0 ? `belegt: ${q.felder.map(feldName).join(", ")}` : "ohne Angabe, welche Werte sie belegt"}</span>
            </div>
          ))}
          {m.preis?.quelle_url ? (
            <div class="bib-quelle">
              <Extern url={m.preis.quelle_url} class="bib-qtitel" title="Öffnet in neuem Fenster">
                Preisquelle{sichereUrl(m.preis.quelle_url) ? " ↗" : `: ${m.preis.quelle_url}`}
              </Extern>
              <span class="cap">belegt: Preis{m.preis.stand ? `, Stand ${m.preis.stand}` : ""}</span>
            </div>
          ) : null}
          {m.quellen.length === 0 && !m.preis?.quelle_url ? <Klein>Keine Quelle hinterlegt.</Klein> : null}
        </div>
      </div>

      <div class="card bib-k">
        <KartenKopf titel="Verwendet in Aufbauten" rechts={anzahl(verwendet.length, "Aufbau", "Aufbauten")} />
        <div class="sec">
          <Liste>
            {verwendet.map((a) => (
              <Li key={a.id} titel={a.name} n={FLAECHENART_NAME[a.flaechenart]} onClick={() => waehleAufbau(a.id)} />
            ))}
          </Liste>
          {verwendet.length === 0 ? <Klein>Noch in keinem Aufbau verwendet.</Klein> : null}
        </div>
      </div>

      <p class="cap bib-fusszeile">
        Kennung {m.id} · Bereich {bereichName(m.bereich)} · Fassung {m.version}, zuletzt gespeichert von {m.geaendertVon || LEER}
        {m.geaendertAm ? `, ${fmtDatum(m.geaendertAm)}` : ""}
      </p>
    </>
  );
}

function AufbauMitte(p: { a: AufbauRecord }) {
  const a = p.a;
  const n = a.schichten.length;
  const k = kennzahlenAnzeige(aufbauKennzahlen(a, materialVon), n);
  const unbekannt = a.schichten.filter((s) => !materialVon(s.materialId)).length;
  const vermerke = [
    fehlVermerk(k.flaechengewicht.fehlend, n, "Rohdichte"),
    fehlVermerk(k.r.fehlend, n, "λ"),
    fehlVermerk(k.sd.fehlend, n, "μ bzw. sd"),
  ];
  return (
    <>
      <div class="card bib-k">
        <div class="ctx">
          <div>
            <h1>{a.name || "Ohne Namen"}</h1>
            <p class="cap">
              Aufbau für {FLAECHENART_NAME[a.flaechenart]} · {anzahl(n, "Schicht", "Schichten")}
            </p>
          </div>
          <Reihe style="margin-left:auto">
            {unbekannt > 0 ? <Chip punkt="bad">{anzahl(unbekannt, "Schicht", "Schichten")} ohne Material</Chip> : null}
            {a.herkunft === "seed" && a.geaendert ? <Chip punkt="warn">vom Nutzer geändert</Chip> : null}
          </Reihe>
        </div>
        <div class="stats bib-stats">
          <Kachel name="Gesamtdicke" text={dickeKurz(k.dicke_mm, 2) || LEER} einheit={dickenEinheit()} />
          <Kachel name="Flächengewicht" text={fmtWert(k.flaechengewicht.wert, 1)} einheit="kg/m²" vermerk={vermerke[0] || undefined} />
          <Kachel name="Wärmedurchlasswiderstand R" text={fmtWert(k.r.wert, 3)} einheit="m²K/W" vermerk={vermerke[1] || undefined} />
          <Kachel name="sd-Wert" text={fmtSpanne(k.sd.min, k.sd.max, 2)} einheit="m" vermerk={vermerke[2] || undefined} />
        </div>
      </div>

      {a.hinweis ? (
        <div class="card bib-k bib-hinweis" role="note">
          <KartenKopf titel="Hinweis" />
          <p class="bib-hinweistext">{a.hinweis}</p>
        </div>
      ) : null}

      <div class="card bib-k">
        <KartenKopf titel="Schichten" rechts={`${schichtRichtung(a.flaechenart)} · R = Dicke / λ je Schicht`} />
        <div class="layers bib-schichten">
          {a.schichten.map((s, i) => {
            const m = materialVon(s.materialId);
            const r = schichtR(s.dicke_mm, m);
            if (!m) {
              return (
                <div key={i} class="layer bib-unbekannt">
                  <span class="n">{i + 1}</span>
                  <span class="t">
                    Unbekanntes Material <code class="bib-feld">{s.materialId}</code>
                  </span>
                  <Chip punkt="bad">fehlt in der Bibliothek</Chip>
                  <span class="n">R {LEER}</span>
                  <span class="n">{dickeKurz(s.dicke_mm, 4) || LEER} {dickenEinheit()}</span>
                </div>
              );
            }
            return (
              <button key={i} type="button" class="layer li bib-schicht" title="Material anzeigen" onClick={() => waehleMaterial(m.id)}>
                <span class="n">{i + 1}</span>
                <span class="t">{m.name}</span>
                {istPlatte(m) ? (
                  <Chip punkt>
                    Platten{m.format && (m.format.l_mm != null || m.format.b_mm != null) ? ` ${fmtWert(m.format.l_mm)} × ${fmtWert(m.format.b_mm)} mm` : ""}
                  </Chip>
                ) : m.verlegeart ? (
                  <Chip>{VERLEGEART_NAME[m.verlegeart]}</Chip>
                ) : null}
                <span class="n">R {r == null ? LEER : fmtWert(r, 3)}</span>
                <span class="n">{dickeKurz(s.dicke_mm, 4) || LEER} {dickenEinheit()}</span>
              </button>
            );
          })}
          {n === 0 ? <Klein>Noch keine Schicht. Schichten fügst du rechts hinzu.</Klein> : null}
        </div>
        <p class="cap bib-norm">
          Kein Nachweis nach Norm. Die Summen oben und R je Schicht hier sind ohne Wärmeübergangswiderstände und ohne zweites Material gerechnet;
          Schichten ohne Kennwert sind nicht mitgerechnet – es wird nichts geschätzt. U-Wert, Gefach und Rechenweg stehen im Abschnitt „Bauphysik“.
        </p>
      </div>

      <BauphysikKarte a={a} />
    </>
  );
}

function Leer(p: { titel: string; text: string }) {
  const stand = bibliothekStand.value;
  return (
    <div class="card bib-k sec">
      {stand === "fehler" ? (
        <>
          <h1>Die Bibliothek konnte nicht geladen werden</h1>
          <Klein>{bibliothekFehler.value}</Klein>
          <Reihe style="margin-top:12px">
            <Knopf onClick={() => void ladeBibliothek(true)}>Erneut versuchen</Knopf>
          </Reihe>
        </>
      ) : stand !== "ja" ? (
        <h1>Bibliothek wird geladen …</h1>
      ) : (
        <>
          <h1>{p.titel}</h1>
          <Klein>{p.text}</Klein>
          <Klein style="margin-top:8px">
            {anzahl(materialien.value.length, "Material", "Materialien")} und {anzahl(aufbauten.value.length, "Aufbau", "Aufbauten")} in der Bibliothek.
            Sie gilt gemeinsam für alle Projekte.
          </Klein>
        </>
      )}
    </div>
  );
}

export function Mitte() {
  if (reiter.value === "mat") {
    const m = materialVon(gewaehltesMaterial.value);
    return m ? (
      <>
        <AmDatensatz art="material" id={m.id} />
        <MaterialMitte key={m.id} m={m} />
      </>
    ) : <Leer titel="Kein Material ausgewählt" text="Wähle links ein Material oder lege ein neues an." />;
  }
  if (reiter.value === "vr") return <RegelMitte />;
  if (reiter.value === "ein") return <EinrichtungMitte />;
  const a = aufbauVon(gewaehlterAufbau.value);
  return a ? (
    <>
      <AmDatensatz art="aufbau" id={a.id} />
      <AufbauMitte key={a.id} a={a} />
    </>
  ) : <Leer titel="Kein Aufbau ausgewählt" text="Wähle links einen Aufbau oder lege einen neuen an." />;
}
