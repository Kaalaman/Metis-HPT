import { waehrung } from "../../state.ts";
import { GEWERKE } from "../../../../shared/installation/index.ts";
import { VERLEGEART_NAME } from "../../../../shared/library.ts";
import {
  EINHEIT_NAME,
  mengeText,
  ZUBEHOER_KOSTEN_HINWEIS,
  ZUBEHOER_TITEL,
  ZUBEHOER_VERLEGEART_TEXT,
  ZUBEHOER_ZUORDNEN_HINWEIS,
  zubehoerGruende,
  zubehoerKostenHinweise,
  zubehoerMengeText,
  type KostenZeile,
  type ZubehoerKostenMenge,
  type ZubehoerKostenZeile,
  type ZubehoerZeile,
} from "../../../../shared/mengen/index.ts";
import { anzahl, fmt, Klein, Knopf, kontextBeitrag, titel, ZahlEingabe } from "../../ui/index.ts";
import {
  aendereAuswahl,
  exportiere,
  exportMoeglich,
  flaechenGewaehlt,
  gesamt,
  gewaehltesMaterial,
  gewerkBloecke,
  hatInstallation,
  installation,
  kosten,
  mengen,
  raeume,
  raeumeGewaehlt,
  zubehoer,
  zubehoerKosten,
} from "./daten.ts";
import { bedarf, instMengeText, nichtGerechnetTexte, ohneKostenText, plattenKennzeichen, setzeVerschnitt, VERSCHNITT_QUELLE_TEXT, weitereMengen } from "./logik.ts";
import { bibliothekStand, materialVon, zeigeMaterial } from "./quelle.ts";

/** Mittlere Spalte: Kennzahlen, Tabelle je Material, Installation, Flächen ohne Aufbau. */

function Kennzahlen() {
  const k = kosten.value;
  const g = gesamt.value;
  const zub = zubehoerKosten.value.zeilen.length;
  return (
    <div class="card stats mat-k">
      <div>
        <h3>Räume gewählt</h3>
        <b>
          {raeumeGewaehlt.value.length} <small>/ {raeume.value.length}</small>
        </b>
      </div>
      <div>
        <h3>Flächen gewählt</h3>
        <b>
          {flaechenGewaehlt.value.length} <small>· {fmt(mengen.value.flaechen_m2, 1)} m² netto</small>
        </b>
      </div>
      <div>
        <h3>Materialien</h3>
        <b>
          {k.zeilen.length}
          {zub > 0 ? <small> + {zub} Zubehör</small> : null}
        </b>
      </div>
      <div>
        <h3>Kosten, nur Materialpreise</h3>
        <b>
          {g.mitKosten > 0 ? (
            <>
              {fmt(g.summe, 2)} <small>{waehrung.value}</small>
            </>
          ) : (
            <small>keine Preise</small>
          )}
        </b>
        {g.summeZubehoer > 0 ? <p class="cap">davon Zubehör aus Verlegeregeln {fmt(g.summeZubehoer, 2)} {waehrung.value}</p> : null}
        {g.ohneKosten > 0 ? <p class="cap">{anzahl(g.ohneKosten, "Zeile", "Zeilen")} ohne Kosten</p> : null}
      </div>
    </div>
  );
}

function Zeile(p: { z: KostenZeile }) {
  const z = p.z;
  const m = z.material;
  const b = bedarf(m);
  const gewaehlt = gewaehltesMaterial.value === m.materialId;
  const waehle = () => (gewaehltesMaterial.value = gewaehlt ? null : m.materialId);
  const gruende = nichtGerechnetTexte(m);
  const platten = plattenKennzeichen(m);
  return (
    <tr
      class={gewaehlt ? "on" : ""}
      tabIndex={0}
      aria-selected={gewaehlt}
      onClick={waehle}
      onContextMenu={(ev) =>
        kontextBeitrag(ev, [
          titel(m.name),
          { art: "punkt", text: gewaehlt ? "Auswahl aufheben" : "Auswählen", wert: waehle },
          { art: "punkt", text: "In der Bibliothek zeigen", aus: !m.bekannt, wert: () => zeigeMaterial(m.materialId) },
        ])
      }
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          waehle();
        }
      }}
    >
      <td class="mat-name">
        {m.name}
        {m.bekannt ? null : <div class="mat-grund">fehlt in der Bibliothek</div>}
      </td>
      <td>{m.verlegeart ? VERLEGEART_NAME[m.verlegeart] : <span class="cap">nicht festgelegt</span>}</td>
      <td class="r">
        {fmt(m.netto_m2, 2)}
        {platten ? (
          <div class={platten.warn ? "mat-fehlt" : "mat-grund"} title={platten.lang}>
            {platten.kurz}
          </div>
        ) : null}
      </td>
      <td class="r" onClick={(e) => e.stopPropagation()}>
        <div class="mat-vs">
          <ZahlEingabeVs id={m.materialId} wert={m.verschnitt_prozent} name={m.name} />
        </div>
        <div class="mat-grund">{VERSCHNITT_QUELLE_TEXT[m.verschnittQuelle]}</div>
      </td>
      <td class="r">
        {b ? (
          <>
            {mengeText(b)}
            {b.herkunft === "ueberschlaegig" || b.herkunft === "teils-verlegeplan" ? <div class="mat-grund">überschlägig</div> : null}
          </>
        ) : (
          <span class="mat-fehlt">{EINHEIT_NAME[m.massgeblich]} nicht gerechnet</span>
        )}
      </td>
      <td class="mat-mehr">
        <div class="mat-zeilen">
          {weitereMengen(m).map((x) => (
            <span key={x.einheit} title={x.hinweis ?? undefined}>
              {mengeText(x)}
            </span>
          ))}
          {gruende.map((g) => (
            <span key={g} class="mat-grund">
              {g}
            </span>
          ))}
        </div>
      </td>
      <td class="r">
        {z.preis != null ? (
          <>
            {fmt(z.preis, 2)} <span class="cap">{z.preisEinheit ?? "ohne Einheit"}</span>
          </>
        ) : (
          <span class="mat-fehlt">kein Preis</span>
        )}
      </td>
      <td class="r">{z.kosten != null ? `${fmt(z.kosten, 2)} ${waehrung.value}` : <span class="mat-fehlt">{ohneKostenText(z)}</span>}</td>
    </tr>
  );
}

/** Verschnitt in % je Material; leeres Feld = zurück zum Wert aus dem Material. */
function ZahlEingabeVs(p: { id: string; wert: number; name: string }) {
  return (
    <ZahlEingabe
      label={`Verschnitt für ${p.name} in Prozent`}
      wert={p.wert}
      einheit="%"
      min={0}
      max={500}
      nachkomma={1}
      leerErlaubt
      onCommit={(v) => aendereAuswahl((a) => setzeVerschnitt(a, p.id, v))}
    />
  );
}

/** "12 Stück", "1,80 kg", "0,125 m³" – Menge einer Zubehör-Position. */
function zubMenge(m: Pick<ZubehoerKostenMenge, "einheit" | "wert">): string {
  return `${fmt(m.wert, m.einheit === "stueck" ? 0 : m.einheit === "m3" ? 3 : 2)} ${EINHEIT_NAME[m.einheit]}`;
}

/** Zubehör aus einer Verlegeregel mit zugeordnetem Material: eigene Zeile der Materialliste (nicht anklickbar). */
function ZubehoerPosition(p: { x: ZubehoerKostenZeile }) {
  const x = p.x;
  const weitere = x.mengen.filter((m) => m.einheit !== x.einheit);
  const hinweise = zubehoerKostenHinweise(x);
  return (
    <tr class="mat-zub">
      <td class="mat-name">
        {x.name}
        <div class="mat-grund">{x.kennzeichnung}</div>
        {x.bekannt ? null : <div class="mat-fehlt">fehlt in der Bibliothek</div>}
      </td>
      <td>{ZUBEHOER_VERLEGEART_TEXT}</td>
      <td class="r">
        <span class="cap">–</span>
        <div class="mat-grund">{x.flaechen.join(", ")}</div>
      </td>
      <td class="r">
        <span class="cap">–</span>
      </td>
      <td class="r">
        {x.menge != null && x.einheit ? zubMenge({ einheit: x.einheit, wert: x.menge }) : <span class="mat-fehlt">nicht gerechnet</span>}
        {x.teils ? <div class="mat-fehlt">nur ein Teil der Flächen</div> : null}
      </td>
      <td class="mat-mehr">
        <div class="mat-zeilen">
          {weitere.map((m) => (
            <span key={m.einheit}>{zubMenge(m)}</span>
          ))}
          {x.nichtLesbar.length > 0
            ? x.zubehoerMengen
                .filter((m) => x.nichtLesbar.includes(m.einheit))
                .map((m) => <span key={"n" + m.einheit}>{zubehoerMengeText(m)}</span>)
            : null}
          {hinweise.map((h, i) => (
            <span key={"h" + i} class="mat-grund">
              {h}
            </span>
          ))}
        </div>
      </td>
      <td class="r">
        {x.preis != null ? (
          <>
            {fmt(x.preis, 2)} <span class="cap">{x.preisEinheit ?? "ohne Einheit"}</span>
          </>
        ) : (
          <span class="mat-fehlt">kein Preis</span>
        )}
      </td>
      <td class="r">{x.kosten != null ? `${fmt(x.kosten, 2)} ${waehrung.value}` : <span class="mat-fehlt">{x.statusText || "keine Kosten"}</span>}</td>
    </tr>
  );
}

function MaterialTabelle() {
  const k = kosten.value;
  const zk = zubehoerKosten.value;
  const g = gesamt.value;
  return (
    <div class="card mat-k">
      <div class="ctx">
        <h2>Material</h2>
        <span class="cap">
          Kosten: nur Materialpreise, keine Lohnkosten · Öffnungen sind abgezogen, soweit eingetragen (Netto-m²) · Platten mit Verlegeplan zählen nach gekauften Platten
        </span>
      </div>
      <div class="tw">
        <table class="mat-tab">
          <thead>
            <tr>
              <th>Material</th>
              <th>Verlegeart</th>
              <th class="r">Netto m²</th>
              <th class="r">Verschnitt</th>
              <th class="r">Bedarf</th>
              <th>Weitere Mengen</th>
              <th class="r">Preis {waehrung.value}</th>
              <th class="r">Kosten</th>
            </tr>
          </thead>
          <tbody>
            {k.zeilen.map((z) => (
              <Zeile key={z.materialId} z={z} />
            ))}
            {zk.zeilen.length > 0 ? (
              <tr class="mat-gruppe">
                <td colSpan={8}>
                  {ZUBEHOER_TITEL} – mit zugeordnetem Material
                  <span class="cap"> · eigene Zeilen, in der Summe enthalten, soweit Menge und Preis vorliegen</span>
                </td>
              </tr>
            ) : null}
            {zk.zeilen.map((x) => (
              <ZubehoerPosition key={"zub:" + x.schluessel} x={x} />
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={7}>
                Summe, nur Materialpreise ({anzahl(g.mitKosten, "Zeile", "Zeilen")} mit Kosten
                {zk.zeilen.length > 0 ? `; Schichten ${fmt(g.summeSchichten, 2)} ${waehrung.value} + Zubehör ${fmt(g.summeZubehoer, 2)} ${waehrung.value}` : ""})
              </td>
              <td class="r">{g.mitKosten > 0 ? `${fmt(g.summe, 2)} ${waehrung.value}` : "–"}</td>
            </tr>
            <tr>
              <td colSpan={7}>
                Zeilen ohne Kosten – in der Summe nicht enthalten
                {g.ohneKosten > 0
                  ? ` (kein Preis: ${g.keinPreis}, Einheit passt nicht: ${g.einheitPasstNicht}, Menge fehlt: ${g.mengeFehlt})`
                  : ""}
              </td>
              <td class="r">{g.ohneKosten}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function ZubehoerZeileAnzeige(p: { z: ZubehoerZeile; alsPosition: boolean }) {
  const z = p.z;
  const gruende = zubehoerGruende(z);
  const zugeordnet = z.zugeordnetesMaterialId ? (materialVon(z.zugeordnetesMaterialId)?.name ?? z.zugeordnetesMaterialId) : null;
  return (
    <tr>
      <td class="mat-name">
        {z.name}
        {z.unsicher ? (
          <div class="mat-fehlt" title={z.unsicher}>
            Regelsatz unsicher
          </div>
        ) : null}
      </td>
      <td>{z.art ?? <span class="cap">nicht angegeben</span>}</td>
      <td>
        {z.materialien.join(", ")}
        <div class="mat-grund">{z.flaechen.join(", ")}</div>
      </td>
      <td class="r">
        {z.mengen.length > 0 ? (
          <div class="mat-zeilen">
            {z.mengen.map((m) => (
              <span key={m.einheit}>{zubehoerMengeText(m)}</span>
            ))}
          </div>
        ) : (
          <span class="mat-fehlt">nicht berechnet</span>
        )}
        {z.status === "teils" ? <div class="mat-fehlt">nur ein Teil der Flächen</div> : null}
      </td>
      <td class="mat-mehr">
        <div class="mat-zeilen">
          {z.rechenwege.map((r, i) => (
            <span key={"r" + i} class="mat-grund">
              {r.flaeche}: {r.text}
            </span>
          ))}
          {gruende.map((g) => (
            <span key={g} class="mat-fehlt">
              nicht berechnet – {g}
            </span>
          ))}
          <span class="mat-grund">{z.herkunft}</span>
          {p.alsPosition ? (
            <span class="mat-grund">Dem Material „{zugeordnet}“ zugeordnet: steht oben in der Materialliste als eigene Zeile „Zubehör aus Verlegeregel …“ mit Preis und Kosten.</span>
          ) : null}
          {zugeordnet ? null : <span class="mat-grund">Kein Material zugeordnet – zählt nicht in Mengen und Kosten. {ZUBEHOER_ZUORDNEN_HINWEIS}.</span>}
        </div>
      </td>
    </tr>
  );
}

/** Eigener Block: Zubehör aus den Verlegeregeln, je Zubehör über die gewählten Flächen summiert. */
function Zubehoer() {
  const zeilen = zubehoer.value;
  if (zeilen.length === 0) return null;
  const offen = zeilen.filter((z) => z.status !== "berechnet").length;
  const positionen = new Set(zubehoerKosten.value.zeilen.map((x) => x.schluessel));
  return (
    <div class="card mat-k">
      <div class="ctx">
        <h2>{ZUBEHOER_TITEL}</h2>
        <span class="cap">
          Summe über die gewählten Flächen · Mengen mit Rechenweg; Preise stehen in der Materialliste{offen > 0 ? ` · ${anzahl(offen, "Zeile", "Zeilen")} nicht oder nur teils berechnet` : ""}
        </span>
      </div>
      <div class="tw">
        <table class="mat-tab mat-inst">
          <thead>
            <tr>
              <th>Zubehör</th>
              <th>Art</th>
              <th>Material · Flächen</th>
              <th class="r">Menge</th>
              <th>Rechenweg und Herkunft</th>
            </tr>
          </thead>
          <tbody>
            {zeilen.map((z) => (
              <ZubehoerZeileAnzeige key={z.schluessel} z={z} alsPosition={positionen.has(z.schluessel)} />
            ))}
          </tbody>
        </table>
      </div>
      <p class="note" style="margin:8px 14px 12px">
        {ZUBEHOER_KOSTEN_HINWEIS} Fehlt ein Wert in der Verlegeregel, wird nicht gerechnet.
      </p>
    </div>
  );
}

function Installation() {
  const bloecke = gewerkBloecke.value;
  const hinweise = installation.value.hinweise;
  if (!hatInstallation.value) return null;
  return (
    <div class="card mat-k">
      <div class="ctx">
        <h2>Installation</h2>
        <span class="cap">Stückzahlen und Längen aus der Zeichnung · ohne Preise</span>
      </div>
      {bloecke.length === 0 ? (
        <div class="mat-leer">
          <Klein>Für die gewählten Geschosse, Räume und Gewerke gibt es keine Installation.</Klein>
        </div>
      ) : (
        <div class="tw">
          <table class="mat-tab mat-inst">
            <thead>
              <tr>
                <th>Bezeichnung</th>
                <th class="r">Menge</th>
                <th>Einheit</th>
                <th>Erläuterung</th>
              </tr>
            </thead>
            <tbody>
              {bloecke.map((b) => (
                <>
                  <tr key={b.gewerk} class="mat-gewerk">
                    <td colSpan={4}>
                      <span class="mat-gpunkt" style={{ background: `var(${GEWERKE[b.gewerk].farbe})` }} />
                      {b.name}
                      <span class="cap">
                        {" "}
                        · {b.stueck} Stück, {fmt(b.meter, 2)} m{b.offen ? `, ${anzahl(b.offen, "Zeile", "Zeilen")} nicht gerechnet` : ""}
                      </span>
                    </td>
                  </tr>
                  {b.zeilen.map((z, i) => (
                    <tr key={b.gewerk + i} class={z.istSumme ? "mat-summe" : ""}>
                      <td class="mat-name">{z.bezeichnung}</td>
                      <td class="r">{z.menge == null ? <span class="mat-fehlt">nicht gerechnet</span> : instMengeText(z)}</td>
                      <td>{z.einheit}</td>
                      <td class="mat-grund">{z.details}</td>
                    </tr>
                  ))}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {hinweise.map((h) => (
        <p key={h} class="note" style="margin:8px 14px 12px">
          {h}
        </p>
      ))}
    </div>
  );
}

function OhneAufbau() {
  const liste = mengen.value.ohneAufbau;
  if (liste.length === 0) return null;
  return (
    <div class="card mat-k mat-warn" role="note">
      <div class="ctx">
        <h2>Flächen ohne Aufbau</h2>
        <span class="cap">{anzahl(liste.length, "Fläche trägt", "Flächen tragen")} nichts zur Liste bei</span>
      </div>
      <div class="mat-warnliste">
        {liste.map((f) => (
          <span key={f.id}>
            {f.raumName} · {f.name}
          </span>
        ))}
        <Klein style="margin-top:4px">Weise diesen Flächen im Reiter „Räume“ einen Aufbau zu, damit ihr Material gezählt wird.</Klein>
      </div>
    </div>
  );
}

function Leer() {
  const keineRaeume = raeume.value.length === 0;
  const nichtsGewaehlt = !keineRaeume && flaechenGewaehlt.value.length === 0;
  const stand = bibliothekStand.value;
  return (
    <div class="card mat-k">
      <div class="ctx">
        <h2>Material</h2>
      </div>
      <div class="mat-leer">
        {stand === "laedt" || stand === "nein" ? (
          <p>Die Bibliothek wird geladen …</p>
        ) : keineRaeume ? (
          <>
            <p>Noch keine Räume.</p>
            <Klein>
              Sobald im Grundriss Räume gezeichnet sind und ihre Flächen im Reiter „Räume“ einen Aufbau haben, erscheint hier die Materialliste mit Mengen und Kosten.
            </Klein>
          </>
        ) : nichtsGewaehlt ? (
          <>
            <p>Keine Fläche gewählt.</p>
            <Klein>Kreuze links mindestens einen Raum mit einer Fläche an.</Klein>
          </>
        ) : (
          <>
            <p>Noch kein Aufbau zugewiesen.</p>
            <Klein>
              Die gewählten Flächen haben noch keinen Aufbau. Weise ihnen im Reiter „Räume“ einen Aufbau aus der Bibliothek zu – daraus entstehen die Mengen.
            </Klein>
          </>
        )}
        {stand === "fehler" ? <Klein>Die Bibliothek konnte nicht geladen werden; Namen und Preise fehlen deshalb.</Klein> : null}
      </div>
    </div>
  );
}

export function Mitte() {
  const hatMaterial = kosten.value.zeilen.length > 0;
  return (
    <>
      <div class="card mat-k">
        <div class="ctx">
          <div class="path">
            <b>Materialübersicht</b>
            <span>Summe über die links angekreuzten Flächen</span>
          </div>
          <span class="cap" style="display:flex;gap:6px">
            <Knopf klein disabled={!exportMoeglich.value} onClick={() => exportiere("csv")} title="Materialliste, Zubehör, Installation und Bauphysik je Aufbau als eine CSV-Datei für Excel">
              CSV
            </Knopf>
            <Knopf klein disabled={!exportMoeglich.value} onClick={() => exportiere("json")}>
              JSON
            </Knopf>
          </span>
        </div>
      </div>
      {hatMaterial ? (
        <>
          <Kennzahlen />
          <MaterialTabelle />
        </>
      ) : (
        <Leer />
      )}
      <Zubehoer />
      <OhneAufbau />
      <Installation />
    </>
  );
}
