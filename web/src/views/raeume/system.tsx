import type { ComponentChildren } from "preact";
import { systemStueckliste, type SystemStueckBild } from "../../../../shared/verlegeplan/system/index.ts";
import { PARAMETER_NAME, type Kantenart, type Reihenrichtung, type SystemParameter } from "../../../../shared/verlegeplan/system/parameter.ts";
import { bereichAbweichung, bereichHerkunftText, herkunftText, type SystemVorgaben } from "../../../../shared/verlegeplan/system/vorgaben.ts";
import { VOREINSTELLUNGEN, voreinstellungName } from "../../../../shared/verlegeplan/system/voreinstellungen.ts";
import { anwendungName, regelTitel, unsicherText, wertText } from "../../../../shared/verlegeregeln.ts";
import type { VerlegeRechnung } from "../../modell/raumdaten.ts";
import { Hinweis, Klein, Knopf, Kv, Reihe, Sel, ZahlFeld } from "../../ui/index.ts";
import { regel, regelKandidaten, richtungModus, setzeDrehung, setzeEigenenWert, setzeRegel, setzeVoreinstellung, startpunktModus, verwerfeEigeneWerte } from "./daten.ts";
import { pfadText, z } from "./logik.ts";

/**
 * Oberfläche der System-Verlegung (Reihen mit Mindestversatz, Reststücke, Optimierung, Leisten):
 * Einstellungen mit Herkunft je Wert, Ergebnis mit Stücklisten für Platten und Leisten, Zeichnung.
 * Gerechnet wird in shared/verlegeplan/system; hier wird nur angezeigt und gespeichert.
 */

type SystemRechnung = Extract<VerlegeRechnung, { art: "system" }>;
type ZahlSchluessel = { [K in keyof SystemParameter]: SystemParameter[K] extends number ? K : never }[keyof SystemParameter];
type JaNeinSchluessel = { [K in keyof SystemParameter]: SystemParameter[K] extends boolean ? K : never }[keyof SystemParameter];

// ---------------------------------------------------------------- Einstellungen

/** Zeile unter einem Feld: woher der Wert kommt; bei eigener Eingabe mit "zurücksetzen". */
function Herkunft(p: { v: SystemVorgaben; k: keyof SystemParameter }) {
  const h = p.v.herkunft[p.k];
  const beleg = p.v.belege[p.k];
  const url = typeof beleg?.beleg.url === "string" && /^https?:\/\//.test(beleg.beleg.url) ? beleg.beleg.url : null;
  const titel = wertText(beleg?.beleg.titel) ?? "";
  const zitat = wertText(beleg?.beleg.zitat) ?? "";
  return (
    <p class={"rm-herkunft" + (h === "eigene Eingabe" ? " eigen" : h === "ohne Vorgabe" ? " leer" : "")}>
      <span title={zitat ? `„${zitat}“` : undefined}>
        {h === "ohne Vorgabe" ? (p.v.bereiche[p.k] ? "leer – der Hersteller nennt einen Bereich, bitte einen Wert wählen" : "leer – keine Vorgabe hinterlegt") : h === "Material (Format)" ? "Vorschlag aus dem Format des Materials" : herkunftText(p.v, p.k)}
        {beleg && titel ? (
          <>
            {": "}
            {url ? (
              <a href={url} target="_blank" rel="noopener noreferrer">
                {titel}
              </a>
            ) : (
              titel
            )}
          </>
        ) : null}
      </span>
      {h === "eigene Eingabe" ? (
        <button type="button" onClick={() => setzeEigenenWert(p.k, null)} title="Eigene Eingabe zurücknehmen: Der Wert folgt wieder der Voreinstellung bzw. der Verlegeregel.">
          zurücksetzen
        </button>
      ) : null}
    </p>
  );
}

/**
 * Zeile unter einem Feld, für das der Hersteller einen Bereich statt eines Werts nennt:
 * "Hersteller: 1 bis 5 mm (Beleg 8): Titel"; liegt der wirksame Wert außerhalb, zusätzlich ein Hinweis (keine Sperre).
 */
function Herstellerbereich(p: { v: SystemVorgaben; k: keyof SystemParameter }) {
  const text = bereichHerkunftText(p.v, p.k);
  if (text === null) return null;
  const beleg = p.v.bereiche[p.k]?.beleg ?? null;
  const url = typeof beleg?.beleg.url === "string" && /^https?:\/\//.test(beleg.beleg.url) ? beleg.beleg.url : null;
  const titel = wertText(beleg?.beleg.titel) ?? "";
  const zitat = wertText(beleg?.beleg.zitat) ?? "";
  const abweichung = bereichAbweichung(p.v, p.k);
  return (
    <>
      <p class="rm-herkunft">
        <span title={zitat ? `„${zitat}“` : undefined}>
          {text}
          {beleg && titel ? (
            <>
              {": "}
              {url ? (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {titel}
                </a>
              ) : (
                titel
              )}
            </>
          ) : null}
        </span>
      </p>
      {abweichung ? <Hinweis>{abweichung}</Hinweis> : null}
    </>
  );
}

function Zahl(p: { v: SystemVorgaben; k: ZahlSchluessel; einheit?: string; min?: number; max?: number }) {
  const leer = p.v.leer.includes(p.k);
  return (
    <>
      <ZahlFeld
        label={PARAMETER_NAME[p.k]}
        wert={leer ? null : p.v.parameter[p.k]}
        einheit={p.einheit ?? "mm"}
        min={p.min ?? 0}
        max={p.max}
        leerErlaubt
        onCommit={(n) => setzeEigenenWert(p.k, n)}
      />
      <Herkunft v={p.v} k={p.k} />
      <Herstellerbereich v={p.v} k={p.k} />
    </>
  );
}

function JaNein(p: { v: SystemVorgaben; k: JaNeinSchluessel; title?: string }) {
  return (
    <>
      <label class="rm-haken" title={p.title}>
        <input type="checkbox" checked={p.v.parameter[p.k]} onChange={(e) => setzeEigenenWert(p.k, e.currentTarget.checked)} />
        <span>{PARAMETER_NAME[p.k]}</span>
      </label>
      <Herkunft v={p.v} k={p.k} />
    </>
  );
}

function Gruppe(p: { titel: string; children: ComponentChildren }) {
  return (
    <>
      <h3 class="rm-h">{p.titel}</h3>
      {p.children}
    </>
  );
}

/** Einstellungen der System-Verlegung: Voreinstellung, Verlegeregel und jeder Wert mit Herkunft. */
/** Knopf „Richtung an einer Linie ausrichten“ (Klick auf eine Linie in der Fläche). */
export function RichtungAusLinieKnopf() {
  const an = richtungModus.value;
  return (
    <Reihe>
      <Knopf
        klein
        art={an ? "pri" : undefined}
        title="Eine Linie der Fläche anklicken (Umriss, Aussparung oder Hilfslinie); verlegt wird parallel dazu."
        onClick={() => {
          startpunktModus.value = false;
          richtungModus.value = !an;
        }}
      >
        {an ? "Linie in der Fläche anklicken … (abbrechen)" : "Parallel zu einer Linie verlegen"}
      </Knopf>
    </Reihe>
  );
}

export function SystemEinstellungen(p: { re: SystemRechnung; voreinstellung: string | null; flaechenArt: "boden" | "wand" | "decke"; drehung_grad: number }) {
  const v = p.re.vorgaben;
  const par = v.parameter;
  const r = regel.value;
  const kandidaten = regelKandidaten.value;
  // Gleiche Titel (z. B. derselbe Hersteller mit zwei Sätzen) über die Kennung unterscheidbar machen.
  const regelName = (x: (typeof kandidaten)[number], i: number): string => {
    const titel = `${regelTitel(x)} (${anwendungName(x)})`;
    const doppelt = kandidaten.some((y, j) => j !== i && `${regelTitel(y)} (${anwendungName(y)})` === titel);
    return `${titel}${doppelt ? ` – ${x.id}` : ""}${i === 0 ? " – Vorgabe" : ""}${unsicherText(x) ? " – unsicher" : ""}`;
  };
  const eigene = Object.values(v.herkunft).filter((h) => h === "eigene Eingabe").length;
  const laengs = p.flaechenArt === "wand" ? "waagrecht (entlang der Wandlänge)" : "entlang der Breite der Fläche (x)";
  const quer = p.flaechenArt === "wand" ? "senkrecht (vom Boden zur Decke)" : "entlang der Tiefe der Fläche (y)";
  // Eine gespeicherte Voreinstellung, die es nicht mehr gibt, bleibt in der Auswahl sichtbar (statt still "keine" zu zeigen).
  const unbekannt = p.voreinstellung && !VOREINSTELLUNGEN.some((x) => x.id === p.voreinstellung) ? p.voreinstellung : null;
  return (
    <>
      <Gruppe titel="Vorgaben">
        {v.meldungen.map((m, i) => (
          <Hinweis key={i}>
            {m.text}{" "}
            {m.art === "regel" ? (
              <Knopf klein onClick={() => setzeRegel(null)}>
                Verweis entfernen
              </Knopf>
            ) : (
              <Knopf klein onClick={() => setzeVoreinstellung(null)}>
                Voreinstellung abwählen
              </Knopf>
            )}
          </Hinweis>
        ))}
        <Sel
          label="Voreinstellung"
          optionen={[
            ["", "keine"] as const,
            ...VOREINSTELLUNGEN.map((x) => [x.id, voreinstellungName(x)] as const),
            ...(unbekannt ? [[unbekannt, `„${unbekannt}“ – gibt es nicht mehr`] as const] : []),
          ]}
          wert={p.voreinstellung ?? ""}
          onChange={(w) => setzeVoreinstellung(w === "" ? null : w)}
        />
        <Klein>
          Voreinstellungen sind eigene Einstellungen, keine geprüften Herstellerangaben. Nennt die Verlegeregel einen belegten Wert, gilt dieser. Ohne Voreinstellung gelten die Werte der
          Verlegeregel; was dort fehlt, bleibt leer.
        </Klein>
        {kandidaten.length > 1 && r ? (
          <>
            <Sel label="Verlegeregel" optionen={kandidaten.map((x, i) => [x.id, regelName(x, i)] as const)} wert={r.id} onChange={(id) => setzeRegel(id)} />
            <Klein>
              {kandidaten.length} Regelsätze passen zu diesem Material auf dieser Fläche. Der gewählte gilt für diesen Verlegeplan und für das Zubehör in der Materialübersicht; ohne Wahl gilt der
              erste.
            </Klein>
          </>
        ) : (
          <Kv name="Verlegeregel">{r ? regelTitel(r) : "keine zugeordnet"}</Kv>
        )}
        {eigene > 0 ? (
          <Reihe>
            <Knopf klein onClick={verwerfeEigeneWerte}>
              {eigene === 1 ? "1 eigene Eingabe zurücksetzen" : `${eigene} eigene Eingaben zurücksetzen`}
            </Knopf>
          </Reihe>
        ) : null}
        {v.hinweise.length > 0 ? (
          <details class="rm-details" open={v.leer.length > 0}>
            <summary>Hinweise zu den Vorgaben ({v.hinweise.length})</summary>
            {v.hinweise.map((h, i) => (
              <Hinweis key={i}>{h}</Hinweis>
            ))}
          </details>
        ) : null}
      </Gruppe>

      <Gruppe titel="Platte">
        <Zahl v={v} k="plattenlaenge_mm" min={1} />
        <Zahl v={v} k="plattenbreite_mm" min={1} />
        <Sel<Kantenart>
          label={PARAMETER_NAME.kante}
          optionen={[
            ["nut-feder", "Nut und Feder / Falz"],
            ["stumpf", "stumpf"],
          ]}
          wert={par.kante}
          onChange={(w) => setzeEigenenWert("kante", w)}
        />
        <Herkunft v={v} k="kante" />
        <Zahl v={v} k="plattenVersatz_mm" />
        <Zahl v={v} k="plattenMindestlaenge_mm" />
      </Gruppe>

      <Gruppe titel="Lage der Reihen">
        <Sel<Reihenrichtung>
          label={PARAMETER_NAME.reihenrichtung}
          optionen={[
            ["x", laengs],
            ["y", quer],
          ]}
          wert={par.reihenrichtung}
          onChange={(w) => setzeEigenenWert("reihenrichtung", w)}
        />
        <Herkunft v={v} k="reihenrichtung" />
        <ZahlFeld label="Drehung" wert={p.drehung_grad} einheit="°" min={-360} max={360} nachkomma={2} onCommit={(n) => n != null && setzeDrehung(n)} />
        <RichtungAusLinieKnopf />
        <Klein>Drehung: Winkel der Reihen gegen die gewählte Richtung (positiv von x nach y). Gerechnet wird in der gedrehten Lage.</Klein>
        <JaNein v={v} k="beginnGegenueber" title="Die erste Reihe beginnt an der gegenüberliegenden Seite." />
        <Zahl v={v} k="randabstand_mm" />
        <JaNein v={v} k="randreihenGleich" title="Erste und letzte Plattenreihe gleich breit; die Breite der ersten Reihe wird dann berechnet." />
        {!par.randreihenGleich && !par.schmaleStreifenVermeiden ? <Zahl v={v} k="ersteReihe_mm" min={1} /> : null}
        <Klein>
          Wirksame Breite der 1. Reihe: {z(p.re.verlegung.ergebnis?.ersteReihe_mm, 0, "mm")}
          {p.re.verlegung.ergebnis?.autoErsteReihe_mm != null ? " (automatisch gewählt)" : par.randreihenGleich ? " (aus „Randreihen gleich breit“)" : ""}
        </Klein>
        <Zahl v={v} k="randreiheMindestbreite_mm" />
        <JaNein v={v} k="schmaleStreifenVermeiden" title="Die Breite der 1. Reihe wird so gewählt, dass keine schmalen Streifen entstehen (langsamer)." />
        {par.schmaleStreifenVermeiden ? <Zahl v={v} k="mindestStreifenbreite_mm" /> : null}
      </Gruppe>

      <Gruppe titel="Leisten zwischen den Reihen">
        <JaNein v={v} k="mitLeisten" title="Zwischen je zwei Plattenreihen liegt eine Leiste als eigenes Band." />
        {par.mitLeisten ? (
          <>
            <Zahl v={v} k="leistenbreite_mm" min={1} />
            <Zahl v={v} k="leistenlaenge_mm" min={1} />
            <Zahl v={v} k="leistenWandabstand_mm" />
            <Zahl v={v} k="leistenStossfuge_mm" />
            <Zahl v={v} k="leistenMindestlaenge_mm" />
            <Zahl v={v} k="leistenVersatz_mm" />
          </>
        ) : null}
      </Gruppe>

      <Gruppe titel="Zuschnitt und Reststücke">
        <Zahl v={v} k="saegeschnitt_mm" />
        <JaNein v={v} k="resteNutzen" />
        <JaNein v={v} k="optimieren" title="Stoßlage aller Reihen gemeinsam so wählen, dass weniger Platten nötig sind. Wirkt nur mit Reststück-Nutzung." />
        {par.mitLeisten ? <JaNein v={v} k="leistenOptimieren" /> : null}
        {par.kante === "nut-feder" ? (
          <>
            <JaNein v={v} k="randreihenAusResten" title="Randreihen mit Teilbreite teilen sich die Platten und Reste mit allen anderen Reihen." />
            <JaNein v={v} k="laengsrestNutzen" title="Passen erste und letzte Reihe zusammen in eine Plattenbreite, kommen beide aus denselben Platten." />
          </>
        ) : null}
        <Zahl v={v} k="verschnittzuschlag_prozent" einheit="%" max={100} />
      </Gruppe>
    </>
  );
}

// ---------------------------------------------------------------- Ergebnis

function Stueckliste(p: { titel: string; stuecke: readonly SystemStueckBild[]; mitBreite: boolean }) {
  const sl = systemStueckliste(p.stuecke);
  return (
    <details class="rm-details">
      <summary>
        {p.titel} ({p.stuecke.length})
      </summary>
      <table class="rm-tab">
        <thead>
          <tr>
            <th>Stück</th>
            <th>Form</th>
            <th class="r">{p.mitBreite ? "L × B mm" : "Länge mm"}</th>
            <th class="r">Anzahl</th>
            <th class="r">aus Rest</th>
          </tr>
        </thead>
        <tbody>
          {sl.map((s, i) => (
            <tr key={i}>
              <td>
                {s.ganz ? "ganz" : "Zuschnitt"}
                {s.zuKurz > 0 ? ` (${s.zuKurz} zu kurz)` : ""}
              </td>
              <td title={s.formText || undefined}>{s.ganz ? "" : s.form}</td>
              <td class="r">{p.mitBreite ? `${z(s.laenge_mm, 0)} × ${z(s.breite_mm, 0)}` : z(s.laenge_mm, 0)}</td>
              <td class="r">{s.anzahl}</td>
              <td class="r">{s.ausRest || ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {sl.some((s) => s.form !== "gerade") ? (
        <Klein>
          Maß = kleinstes Rechteck in Plattenrichtung, aus dem das Stück geschnitten wird. Schrägschnitte und Ausklinkungen stehen mit allen Maßen in der Schnittliste.
        </Klein>
      ) : null}
    </details>
  );
}

function Schnittliste(p: { titel: string; liste: readonly { nr: string; mass: string; form: string }[]; kopf: string }) {
  return (
    <details class="rm-details">
      <summary>
        {p.titel} ({p.liste.length})
      </summary>
      {p.liste.length === 0 ? (
        <Klein>Keine Zuschnitte.</Klein>
      ) : (
        <table class="rm-tab">
          <thead>
            <tr>
              <th>Nr.</th>
              <th class="r">{p.kopf}</th>
              <th>Form</th>
            </tr>
          </thead>
          <tbody>
            {p.liste.map((s, i) => (
              <tr key={i}>
                <td>{s.nr}</td>
                <td class="r">{s.mass}</td>
                <td>{s.form}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  );
}

function Reste(p: { titel: string; reste: readonly { aus: string; laenge_mm: number; breite_mm: number }[]; mitBreite: boolean }) {
  if (p.reste.length === 0) return null;
  return (
    <details class="rm-details">
      <summary>
        {p.titel} ({p.reste.length})
      </summary>
      <table class="rm-tab">
        <thead>
          <tr>
            <th>aus Nr.</th>
            <th class="r">{p.mitBreite ? "L × B mm" : "Länge mm"}</th>
          </tr>
        </thead>
        <tbody>
          {p.reste.map((r, i) => (
            <tr key={i}>
              <td>{r.aus}</td>
              <td class="r">{p.mitBreite ? `${z(r.laenge_mm, 0)} × ${z(r.breite_mm, 0)}` : z(r.laenge_mm, 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

/** Ergebnis der System-Verlegung: Kennzahlen und Stücklisten für Platten und Leisten. */
export function SystemErgebnisAnzeige(p: { re: SystemRechnung }) {
  const { re } = p;
  const e = re.verlegung.ergebnis;
  if (re.grund || !e) return <Hinweis>{re.grund ?? "Nicht berechenbar."}</Hinweis>;
  const zuschlag = e.parameter.verschnittzuschlag_prozent;
  const leiste = re.vorgaben.leiste;
  const richtwert = re.vorgaben.richtwert;
  return (
    <>
      {re.hinweise.map((h, i) => (
        <Hinweis key={i}>{h}</Hinweis>
      ))}
      <h3 class="rm-h">Platten</h3>
      <Kv name="Platten zu kaufen">{`${z(e.plattenBestellung, 0, "Stück")}${zuschlag > 0 ? ` (${e.plattenAnzahl} + ${z(zuschlag, 0, "%")})` : ""}`}</Kv>
      <Kv name="davon ganz verlegt">{z(e.plattenGanz, 0)}</Kv>
      <Kv name="Zuschnitte (Stücke)">{z(e.plattenZuschnitte, 0)}</Kv>
      <Kv name="Reihen">{z(e.reihenPlatten, 0)}</Kv>
      <Kv name="Fläche netto">{z(e.flaeche_m2, 2, "m²")}</Kv>
      <Kv name="gekauft">{z(e.plattenGekauft_m2, 2, "m²")}</Kv>
      <Kv name="verlegt">{z(e.plattenVerlegt_m2, 2, "m²")}</Kv>
      <Kv name="Verschnitt">{`${z(e.plattenVerschnitt_m2, 2, "m²")} · ${z(e.plattenVerschnitt_prozent, 1, "%")}`}</Kv>
      {e.plattenSchraeg > 0 ? <Kv name="Stücke mit Schrägschnitt">{z(e.plattenSchraeg, 0)}</Kv> : null}
      {e.plattenAusgeklinkt > 0 ? <Kv name="Stücke mit Ausklinkung">{z(e.plattenAusgeklinkt, 0)}</Kv> : null}
      <Kv name="übrige Reststücke">{z(e.plattenReste.length, 0)}</Kv>
      {e.optimierung ? (
        <Kv name="Optimierung">{e.optimierung.an ? `${e.optimierung.vorher} → ${e.optimierung.nachher} Platten` : "aus"}</Kv>
      ) : null}
      {e.plattenVersatzVerstoesse > 0 ? <Kv name="Stöße mit zu wenig Versatz">{z(e.plattenVersatzVerstoesse, 0)}</Kv> : null}
      {e.plattenZuKurz > 0 ? <Kv name="Stücke zu kurz">{z(e.plattenZuKurz, 0)}</Kv> : null}
      <Klein>
        Verschnitt = gekaufte Fläche minus wirklich verlegte Fläche (Schrägschnitte und Ausklinkungen abgezogen); die übrigen Reststücke sind darin enthalten. „Fläche netto“ ist die
        Fläche ohne Randabstand.
      </Klein>
      <Stueckliste titel="Stückliste Platten" stuecke={re.verlegung.platten} mitBreite />
      <Schnittliste titel="Schnittliste Platten" liste={e.plattenSchnittliste} kopf="L × B mm" />
      {e.plattenSchraeg + e.plattenAusgeklinkt > 0 ? (
        <Klein>
          Schnittliste: „Vorreihe“ ist die Stückkante zum Verlegebeginn hin, „Folgereihe“ die gegenüberliegende; „Stückanfang“ liegt am Anfang der Reihe. Winkel zwischen Schnittkante und
          Längskante der Platte.
        </Klein>
      ) : null}
      <Reste titel="Übrige Reststücke Platten" reste={e.plattenReste} mitBreite />

      {!e.ohneLeisten ? (
        <>
          <h3 class="rm-h">Leisten{leiste ? `: ${leiste.name}` : ""}</h3>
          <Kv name={leiste?.materialId ? "Leisten zu kaufen" : "Leisten (ohne Material)"}>
            {`${z(e.leistenBestellung, 0, "Stück")}${zuschlag > 0 ? ` (${e.leistenAnzahl} + ${z(zuschlag, 0, "%")})` : ""}`}
          </Kv>
          <Kv name="Lieferlänge">{z(e.parameter.leistenlaenge_mm, 0, "mm")}</Kv>
          <Kv name="davon ganz verlegt">{z(e.leistenGanz, 0)}</Kv>
          <Kv name="Zuschnitte (Stücke)">{z(e.leistenZuschnitte, 0)}</Kv>
          <Kv name="dafür angeschnitten">{z(e.leistenAngeschnitten, 0)}</Kv>
          <Kv name="Reihen">{z(e.reihenLeisten, 0)}</Kv>
          <Kv name="verlegte Länge">{z(e.leistenMeter, 2, "m")}</Kv>
          <Kv name="Verschnitt">{`${z(e.leistenVerschnitt_m, 2, "m")} · ${z(e.leistenVerschnitt_prozent, 1, "%")}`}</Kv>
          <Kv name="übrige Reststücke">{z(e.leistenReste.length, 0)}</Kv>
          {e.leistenOptimierung ? <Kv name="Optimierung">{`${e.leistenOptimierung.vorher} → ${e.leistenOptimierung.nachher} Leisten`}</Kv> : null}
          {e.leistenRichtwert != null ? (
            <>
              <Kv name={richtwert ? `Richtwert ${richtwert.quelle}` : "Richtwert"}>
                {`${z(e.leistenRichtwert, 0, "Stück")}${richtwert ? ` (${z(richtwert.jeM2, 2, "Stück/m²")} × ${z(e.flaeche_m2, 2, "m²")})` : ""}`}
              </Kv>
              {richtwert && richtwert.abweichend.length > 0 ? <Klein>Abweichende Angabe zum Leistenbedarf: {richtwert.abweichend.join("; ")}</Klein> : null}
            </>
          ) : null}
          <Klein>
            {leiste?.materialId
              ? "Die Leisten sind einem Material zugeordnet und zählen in der Material-Ansicht mit."
              : "Die Leisten sind keinem Material zugeordnet: Sie stehen nur in dieser Stückliste und zählen nicht in Mengen und Kosten."}
          </Klein>
          <Stueckliste titel="Stückliste Leisten" stuecke={re.verlegung.leisten} mitBreite={false} />
          <Schnittliste titel="Schnittliste Leisten" liste={e.leistenSchnittliste} kopf="Länge mm" />
          <Reste titel="Übrige Reststücke Leisten" reste={e.leistenReste} mitBreite={false} />
        </>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- Zeichnung

/** Text für den Tooltip eines Stücks: Form mit Maßen, wenn es kein Rechteck ist. */
function formZusatz(s: SystemStueckBild): string {
  return s.form.art === "gerade" ? "" : ` – ${s.form.text}`;
}

/** Stücke der System-Verlegung als SVG (Flächenkoordinaten, cm): jedes Stück mit seiner wirklichen Kontur. */
export function SystemBild(p: { re: SystemRechnung }) {
  const v = p.re.verlegung;
  return (
    <g>
      {v.platten.map((s) => (
        <g key={s.id}>
          {s.teile.map((t, i) => (
            <path key={i} class={"rm-st" + (s.ganz ? "" : " cut") + (s.herkunft === "rest" ? " rest" : "") + (s.zuKurz ? " klein" : "")} fill-rule="evenodd" d={pfadText(t.punkte, t.loecher)}>
              <title>
                {`Platte ${s.nr}: ${s.ganz ? "ganz" : "Zuschnitt"} ${z(s.laenge_mm, 0)} × ${z(s.breite_mm, 0)} mm${formZusatz(s)}${s.herkunft === "rest" ? " – aus Reststück" : ""}${s.zuKurz ? " – kürzer als die Mindestlänge" : ""}`}
              </title>
            </path>
          ))}
          {s.laenge_mm >= 150 && s.breite_mm >= 60 ? (
            <text class="rm-nr" style={{ fontSize: `${Math.min(s.breite_mm, s.laenge_mm) / 10 / 3.2}px` }} x={s.mitte.x} y={s.mitte.y}>
              {s.nr}
            </text>
          ) : null}
        </g>
      ))}
      {v.leisten.map((s) => (
        <g key={s.id}>
          {s.teile.map((t, i) => (
            <path key={i} class={"rm-leiste" + (s.zuKurz ? " klein" : "")} fill-rule="evenodd" d={pfadText(t.punkte, t.loecher)}>
              <title>{`Leiste ${s.nr}: ${s.ganz ? "ganz" : "Zuschnitt"} ${z(s.laenge_mm, 0)} mm${formZusatz(s)}${s.herkunft === "rest" ? " – aus Reststück" : ""}${s.zuKurz ? " – kürzer als die Mindestlänge" : ""}`}</title>
            </path>
          ))}
        </g>
      ))}
      {p.re.vorgaben.parameter.randabstand_mm > 0 && v.belegbar.punkte.length >= 3 ? (
        <polygon class="rm-rand" points={v.belegbar.punkte.map((q) => `${q.x},${q.y}`).join(" ")} />
      ) : null}
    </g>
  );
}
