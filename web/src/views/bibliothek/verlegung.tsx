import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import type { MaterialRecord } from "../../../../shared/library.ts";
import {
  ANWENDUNGEN,
  anwendungName,
  belegeFuerFeld,
  bereichText,
  feldText,
  jeDickeVon,
  massText,
  NICHT_ANGEGEBEN,
  querschnittText,
  regelTitel,
  unsicherText,
  verbrauchText,
  VERLEGEREGEL_FELDER,
  verwaisteBelegVerweise,
  wertText,
  ZUBEHOER_BEKANNTE_FELDER,
  ZUBEHOER_ZUSATZ_FELDER,
  zubehoerMaterialId,
  zusatzfelder,
  type VerlegeregelRecord,
  type VerlegeregelZubehoer,
} from "../../../../shared/verlegeregeln.ts";
import { ladeVerlegeregeln, regelAnlegen, verlegeregeln, verlegeregelnFehler, verlegeregelnFuer, verlegeregelnStand } from "../../modell/verlegeregeln.ts";
import { anzahl, Chip, fmtDatum, Klein, Knopf, Li, Liste, P, Reihe, Sec, toast } from "../../ui/index.ts";
import { AmDatensatz, Bearbeiter } from "./anwesend.tsx";
import { bibliothekStand, materialVon, waehleMaterial } from "./daten.ts";
import { sichereUrl } from "./logik.ts";
import { RegelFormular } from "./regel-form.tsx";
import { leereRegel } from "./regel-logik.ts";

/**
 * Verlegeregeln in der Bibliothek: der Abschnitt „Verlegung“ am Material (Anzeige) und der
 * Reiter „Verlegeregeln“ mit allen Regelsätzen – auch denen ohne Material. Bearbeitet wird in
 * der rechten Spalte (regel-form.tsx).
 */

/** Im Reiter „Verlegeregeln“ gewählter Regelsatz. */
export const gewaehlteRegel = signal<string | null>(null);

/** Legt einen leeren Regelsatz an (nur ein Platzhalter als Produkt) und wählt ihn aus. */
export async function regelNeuAnlegen(): Promise<void> {
  const r = await regelAnlegen(leereRegel());
  if (!r) return;
  gewaehlteRegel.value = r.id;
  toast("Regelsatz angelegt. Alle Werte sind noch leer.");
}

const reihenfolge = (r: VerlegeregelRecord): number => {
  const i = (ANWENDUNGEN as readonly string[]).indexOf(r.anwendung ?? "");
  return i < 0 ? ANWENDUNGEN.length : i;
};

/** Leerer Wert: ausgeschrieben, nicht als 0 und nicht als Strich. */
function Wert(p: { text: string | null }) {
  return p.text === null ? <span class="bib-leer">{NICHT_ANGEGEBEN}</span> : <>{p.text}</>;
}

/** Zeigt an einem Wert, ob ein Beleg ihn nennt: „Beleg 2 ↗“ (Link zur Quelle) oder „ohne Beleg“. */
function BelegZeichen(p: { regel: VerlegeregelRecord; feld: string }) {
  const treffer = belegeFuerFeld(p.regel, p.feld);
  if (treffer.length === 0) {
    return (
      <span class="bib-ohnebeleg" title="Kein Beleg dieses Regelsatzes nennt diesen Wert.">
        ohne Beleg
      </span>
    );
  }
  return (
    <>
      {treffer.map(({ index, beleg }) => {
        const url = sichereUrl(typeof beleg.url === "string" ? beleg.url : null);
        const titel = `Beleg ${index + 1}: ${wertText(beleg.titel) ?? wertText(beleg.url) ?? "ohne Titel"}`;
        return url ? (
          <a key={index} class="bib-q" href={url} target="_blank" rel="noopener noreferrer" title={`${titel} (öffnet in neuem Fenster)`}>
            Beleg {index + 1} ↗
          </a>
        ) : (
          <span key={index} class="bib-q" title={titel}>
            Beleg {index + 1}
          </span>
        );
      })}
    </>
  );
}

/** Eine Zeile „Name – Wert – Beleg“. Bei leerem Wert entfällt das Belegzeichen. */
function Zeile(p: { name: ComponentChildren; text: string | null; regel: VerlegeregelRecord; feld: string }) {
  return (
    <div class="kv bib-regelzeile">
      <span>{p.name}</span>
      <span>
        <Wert text={p.text} />
        {p.text !== null ? (
          <>
            {" "}
            <BelegZeichen regel={p.regel} feld={p.feld} />
          </>
        ) : null}
      </span>
    </div>
  );
}

function achsabstandName(art: unknown): string {
  return typeof art === "string" && /schraub|klammer|nagel|nägel|befestig|dübel|duebel/i.test(art) ? "Befestigungsabstand" : "Achsabstand";
}

function Zubehoer(p: { z: VerlegeregelZubehoer; regel: VerlegeregelRecord; index: number }) {
  const { z } = p;
  const zeilen: [string, string | null][] = [
    ["Querschnitt B × H", querschnittText(z.querschnitt_mm)],
    ["Länge", wertText(z.laenge_mm, "mm")],
    [achsabstandName(z.art), wertText(z.achsabstand_mm, "mm")],
    ["Abstand zur Wand", wertText(z.abstand_wand_mm, "mm")],
    ["Verbrauch", verbrauchText(z.verbrauch)],
  ];
  // Optionale benannte Felder: nur zeigen, wenn vorhanden.
  for (const f of ZUBEHOER_ZUSATZ_FELDER) {
    // Zahl oder Bereich ("1 bis 5 mm"); alles andere als Text.
    const t = bereichText(z[f.feld], f.einheit) ?? wertText(z[f.feld], f.einheit);
    if (t !== null) zeilen.push([f.name, t]);
  }
  const zugeordnet = zubehoerMaterialId(z);
  const zugeordnetText = zugeordnet ? (materialVon(zugeordnet)?.name ?? `${zugeordnet} (fehlt in der Bibliothek)`) : wertText(z.material_id);
  const weitere = Object.entries(z).filter(([k, w]) => !ZUBEHOER_BEKANNTE_FELDER.includes(k) && wertText(w) !== null);
  const hinweis = wertText(z.hinweis);
  return (
    <div class="bib-block bib-zub">
      <div class="bib-schichtkopf">
        <b class="bib-schichtname">{wertText(z.name) ?? "Zubehör ohne Namen"}</b>
        <Chip>{wertText(z.art) ?? "Art nicht angegeben"}</Chip>
        <span class="bib-zubbeleg">
          <BelegZeichen regel={p.regel} feld={`zubehoer[${p.index}]`} />
        </span>
      </div>
      {zeilen.map(([name, text]) => (
        <div key={name} class="kv">
          <span>{name}</span>
          <span>
            <Wert text={text} />
          </span>
        </div>
      ))}
      {zugeordnetText !== null ? (
        <div class="kv" title="Über dieses Material der Bibliothek zählt das Zubehör in Mengen und Kosten der Materialübersicht (bisher: Leisten aus dem Verlegeplan).">
          <span>Material der Bibliothek</span>
          <span>{zugeordnetText}</span>
        </div>
      ) : null}
      {weitere.map(([k, w]) => (
        <div key={k} class="kv">
          <span>
            <code class="bib-feld">{k}</code>
          </span>
          <span>{wertText(w)}</span>
        </div>
      ))}
      {hinweis ? <p class="cap bib-zubhinweis">{hinweis}</p> : null}
    </div>
  );
}

/** Ein Regelsatz als Karte. `mitMaterial` zeigt zusätzlich die Zuordnung zu Materialien. */
export function RegelKarte(p: { regel: VerlegeregelRecord; mitMaterial?: boolean }) {
  const r = p.regel;
  const unsicher = unsicherText(r);
  const jeDicke = jeDickeVon(r.deckmass_je_dicke_mm);
  const jeDickeText = jeDicke ? null : wertText(r.deckmass_je_dicke_mm);
  const zusatz = zusatzfelder(r);
  const unbekannt = r.material_ids.filter((id) => !materialVon(id));
  const bibGeladen = bibliothekStand.value === "ja";
  const verwaist = verwaisteBelegVerweise(r);

  return (
    <div class="card bib-k bib-regel">
      <div class="ctx">
        <div>
          <h2>Verlegung: {anwendungName(r)}</h2>
          <p class="cap">{regelTitel(r)}</p>
        </div>
        <Reihe style="margin-left:auto">
          {unsicher ? <Chip punkt="warn">unsicher</Chip> : null}
          {r.belege.length === 0 ? <Chip title="Für diesen Regelsatz ist kein Beleg hinterlegt.">ohne Beleg</Chip> : null}
          {r.herkunft === "nutzer" ? (
            <Chip title="Nicht aus den mitgelieferten Stammdaten">eigener Regelsatz</Chip>
          ) : r.geaendert ? (
            <Chip punkt="warn" title={`Zuletzt geändert von ${r.geaendertVon}, ${fmtDatum(r.geaendertAm)}`}>
              vom Nutzer geändert
            </Chip>
          ) : (
            <Chip>Stammdaten</Chip>
          )}
        </Reihe>
      </div>

      {unsicher ? (
        <div class="bib-unsicher" role="note">
          <b>
            <span aria-hidden="true">⚠ </span>Unsicher:
          </b>{" "}
          {unsicher}
        </div>
      ) : null}

      <div class="sec bib-kvs">
        {VERLEGEREGEL_FELDER.map((f) => (
          <Zeile key={f.feld} name={f.name} text={feldText(r, f.feld)} regel={r} feld={f.feld} />
        ))}
        {jeDicke ? (
          jeDicke.map((d) => (
            <Zeile
              key={d.dicke_mm}
              name={`Deckmaß bei ${wertText(d.dicke_mm, "mm")} Dicke`}
              text={massText(d.wert)}
              regel={r}
              feld="deckmass_je_dicke_mm"
            />
          ))
        ) : jeDickeText !== null ? (
          <Zeile name="Deckmaß je Dicke" text={jeDickeText} regel={r} feld="deckmass_je_dicke_mm" />
        ) : null}
        {zusatz.map((z) => (
          <Zeile key={z.feld} name={<code class="bib-feld">{z.feld}</code>} text={wertText(z.wert)} regel={r} feld={z.feld} />
        ))}
      </div>

      <div class="sec bib-regelteil">
        <h3>Zubehör</h3>
        {r.zubehoer.map((z, i) => (
          <Zubehoer key={i} z={z} regel={r} index={i} />
        ))}
        {r.zubehoer.length === 0 ? <Klein>Kein Zubehör angegeben.</Klein> : null}
      </div>

      <div class="sec bib-regelteil">
        <h3>Hinweise</h3>
        {r.hinweise.length > 0 ? (
          <ul class="bib-hinweise">
            {r.hinweise.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        ) : (
          <Klein>Keine Hinweise angegeben.</Klein>
        )}
      </div>

      <div class="sec bib-regelteil">
        <h3>Belege</h3>
        {r.belege.map((b, i) => {
          const url = sichereUrl(typeof b.url === "string" ? b.url : null);
          const titel = wertText(b.titel);
          const adresse = wertText(b.url);
          const zitat = wertText(b.zitat);
          return (
            <div key={i} class="bib-quelle bib-beleg">
              <span>
                <span class="cap">Beleg {i + 1}: </span>
                {url ? (
                  <a class="bib-qtitel" href={url} target="_blank" rel="noopener noreferrer" title="Öffnet in neuem Fenster">
                    {titel ?? url} ↗
                  </a>
                ) : (
                  <span class="bib-qtitel">
                    {titel ?? "Ohne Titel"}
                    {adresse ? ` (${adresse})` : ""}
                  </span>
                )}
              </span>
              <span class="cap">{b.felder.length > 0 ? `belegt: ${b.felder.join(", ")}` : "ohne Angabe, welche Werte er belegt"}</span>
              {verwaist.some((v) => v.beleg === i) ? (
                <span class="cap bib-verwaist">
                  ⚠ Verweist auf Zubehör, das es in diesem Regelsatz nicht gibt:{" "}
                  {verwaist
                    .filter((v) => v.beleg === i)
                    .map((v) => v.feld)
                    .join(", ")}
                </span>
              ) : null}
              {zitat ? <blockquote class="bib-zitat">„{zitat}“</blockquote> : null}
            </div>
          );
        })}
        {r.belege.length === 0 ? <Klein>Kein Beleg hinterlegt – alle Werte sind unbelegt.</Klein> : null}
      </div>

      {p.mitMaterial || unbekannt.length > 0 ? (
        <div class="sec bib-regelteil">
          <h3>Materialien</h3>
          {r.material_ids.length === 0 ? <Klein>Keinem Material der Bibliothek zugeordnet.</Klein> : null}
          <Liste>
            {(p.mitMaterial ? r.material_ids : []).map((id) => {
              const m = materialVon(id);
              return m ? <Li key={id} titel={m.name || "Ohne Namen"} n={m.kategorie} onClick={() => waehleMaterial(m.id)} /> : null;
            })}
          </Liste>
          {bibGeladen && unbekannt.length > 0 ? (
            <p class="cap bib-unbekanntes">
              Zugeordnet zu {unbekannt.length === 1 ? "einem Material" : "Materialien"}, die es in der Bibliothek nicht (mehr) gibt:{" "}
              {unbekannt.map((id, i) => (
                <>
                  {i > 0 ? ", " : ""}
                  <code class="bib-feld">{id}</code>
                </>
              ))}
            </p>
          ) : null}
        </div>
      ) : null}

      <p class="cap bib-fusszeile">
        Kennung {r.id} · Fassung {r.version}, zuletzt gespeichert von {r.geaendertVon || "–"}
        {r.geaendertAm ? `, ${fmtDatum(r.geaendertAm)}` : ""}
      </p>
    </div>
  );
}

/** Abschnitt „Verlegung“ am Material: alle Regelsätze des Materials, je Anwendung eine Karte. */
export function VerlegungAmMaterial(p: { m: MaterialRecord }) {
  const regeln = [...verlegeregelnFuer(p.m.id)].sort((a, b) => reihenfolge(a) - reihenfolge(b));
  const stand = verlegeregelnStand.value;
  if (regeln.length > 0) {
    return (
      <>
        {regeln.map((r) => (
          <RegelKarte key={r.id} regel={r} />
        ))}
      </>
    );
  }
  if (stand !== "fehler" && p.m.verlegeart !== "platten") return null;
  return (
    <div class="card bib-k">
      <div class="ctx">
        <h2>Verlegung</h2>
      </div>
      <div class="sec">
        <Klein>
          {stand === "fehler"
            ? `Die Verlegeregeln konnten nicht geladen werden: ${verlegeregelnFehler.value}`
            : stand === "ja"
              ? "Zu diesem Material sind keine Verlegeregeln hinterlegt."
              : "Verlegeregeln werden geladen …"}
        </Klein>
      </div>
    </div>
  );
}

// ---------- Reiter „Verlegeregeln“ ----------

/** Regelsätze, die zu keinem vorhandenen Material gehören (leere oder nur unbekannte Zuordnung). */
function ohneMaterial(r: VerlegeregelRecord): boolean {
  return !r.material_ids.some((id) => materialVon(id));
}

function gewaehlt(): VerlegeregelRecord | undefined {
  const id = gewaehlteRegel.value;
  return id ? verlegeregeln.value.find((r) => r.id === id) : undefined;
}

export function RegelListe() {
  const alle = verlegeregeln.value;
  const stand = verlegeregelnStand.value;
  const ohne = alle.filter(ohneMaterial);
  const mit = alle.filter((r) => !ohneMaterial(r));
  const an = gewaehlteRegel.value;
  const liste = (regeln: VerlegeregelRecord[]) => (
    <Liste>
      {regeln.map((r) => (
        <Li key={r.id} titel={regelTitel(r)} n={anwendungName(r)} an={r.id === an} onClick={() => (gewaehlteRegel.value = r.id)}>
          <Bearbeiter art="verlegeregel" id={r.id} />
          {r.herkunft === "nutzer" ? (
            <span class="bib-marke" title="Eigener Regelsatz (nicht aus den Stammdaten)">
              eigener
            </span>
          ) : r.geaendert ? (
            <span class="bib-marke" title="Stammdaten, vom Nutzer geändert">
              geändert
            </span>
          ) : null}
          {r.belege.length === 0 ? (
            <span class="bib-marke" title="Kein Beleg hinterlegt">
              ohne Beleg
            </span>
          ) : null}
          {unsicherText(r) ? <span class="dot warn" title="Als unsicher gekennzeichnet" /> : null}
        </Li>
      ))}
    </Liste>
  );
  return (
    <>
      <Sec>
        <Klein>
          {stand === "ja"
            ? `${anzahl(alle.length, "Regelsatz", "Regelsätze")}. Stammdaten sind recherchierte Herstellerangaben mit Beleg; eigene Regelsätze können ohne Beleg sein.`
            : stand === "fehler"
              ? "Nicht geladen"
              : "Wird geladen …"}
        </Klein>
      </Sec>
      <Sec titel="Verlegeregeln ohne Material">
        {liste(ohne)}
        {stand === "ja" && ohne.length === 0 ? <Klein>Alle Regelsätze sind einem Material zugeordnet.</Klein> : null}
      </Sec>
      <Sec titel="Mit Material">
        {liste(mit)}
        {stand === "ja" && mit.length === 0 ? <Klein>Noch kein Regelsatz mit Material.</Klein> : null}
      </Sec>
      <Sec>
        <Klein>
          <span class="dot warn bib-legende" /> als unsicher gekennzeichnet. „geändert“ = Stammdaten von jemandem geändert, „eigener“ = selbst angelegt.
          Regelsätze mit Material stehen auch beim Material unter „Verlegung“.
        </Klein>
      </Sec>
    </>
  );
}

export function RegelMitte() {
  const r = gewaehlt();
  if (r)
    return (
      <>
        <AmDatensatz art="verlegeregel" id={r.id} />
        <RegelKarte key={r.id} regel={r} mitMaterial />
      </>
    );
  const stand = verlegeregelnStand.value;
  return (
    <div class="card bib-k sec">
      {stand === "fehler" ? (
        <>
          <h1>Die Verlegeregeln konnten nicht geladen werden</h1>
          <Klein>{verlegeregelnFehler.value}</Klein>
          <Reihe style="margin-top:12px">
            <Knopf onClick={() => void ladeVerlegeregeln(true)}>Erneut versuchen</Knopf>
          </Reihe>
        </>
      ) : stand !== "ja" ? (
        <h1>Verlegeregeln werden geladen …</h1>
      ) : (
        <>
          <h1>Kein Regelsatz ausgewählt</h1>
          <Klein>
            {verlegeregeln.value.length === 0
              ? "Es sind noch keine Verlegeregeln hinterlegt. Mit „Neue Verlegeregel“ legst du eine an."
              : "Wähle links einen Regelsatz oder lege einen neuen an. Regelsätze ohne Material stehen oben in der Liste."}
          </Klein>
        </>
      )}
    </div>
  );
}

export function RegelRechts() {
  const r = gewaehlt();
  if (r)
    return (
      <>
        <AmDatensatz art="verlegeregel" id={r.id} rand />
        <RegelFormular key={r.id} r={r} onWahl={(id) => (gewaehlteRegel.value = id)} />
      </>
    );
  const stand = verlegeregelnStand.value;
  return (
    <P art="Verlegeregel" titel="Nichts ausgewählt">
      <Klein>
        {stand === "ja" ? "Wähle links einen Regelsatz oder lege einen neuen an." : stand === "fehler" ? "Die Verlegeregeln sind nicht geladen." : "Wird geladen …"}
      </Klein>
      <Klein>
        „{NICHT_ANGEGEBEN}“ heißt, dass kein Wert hinterlegt ist – es wird nichts angenommen. „ohne Beleg“ heißt, dass kein Beleg des Regelsatzes den Wert nennt.
      </Klein>
    </P>
  );
}
