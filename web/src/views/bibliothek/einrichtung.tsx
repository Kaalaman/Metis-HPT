import { computed, signal } from "@preact/signals";
import { BibFotoLeiste } from "../../ui/bib-fotoleiste.tsx";
import {
  EINRICHTUNG_KATEGORIEN,
  EINRICHTUNG_MAX_CM,
  EINRICHTUNG_SYMBOLE,
  filtereEinrichtung,
  gruppiereEinrichtung,
  klasseVon,
  SYMBOL_NAME,
  symbolPfad,
  type EinrichtungRecord,
  type EinrichtungSymbol,
} from "../../../../shared/einrichtung.ts";
import {
  einrichtung,
  einrichtungAendern,
  einrichtungAnlegen,
  einrichtungDuplizieren,
  einrichtungEntfernen,
  einrichtungStand,
  einrichtungVon,
  ladeEinrichtung,
  setzeBeiFremdGeloescht,
} from "../../modell/einrichtung.ts";
import { anzahl, bestaetige, Chip, F, fmtDatum, Hinweis, Klein, Knopf, Kv, Li, Liste, P, Reihe, Sec, Sel, toast, ZahlFeld, type Option } from "../../ui/index.ts";
import { laengeKurz, laengeText } from "../../ui/einheit.ts";
import { geheZu } from "../../state.ts";
import { AmDatensatz, Bearbeiter } from "./anwesend.tsx";
import { setzeReiter } from "./daten.ts";
import { Suchfeld } from "./auswahl.tsx";
import { FormFelder, FormVorschau } from "./einrichtung-form.tsx";
import { ARTEN, HOEHENBEZUG_NAME, KLASSE_NAME, KLASSEN } from "../../../../shared/ausbau/katalog.ts";

/**
 * Reiter „Einrichtung“ der Bibliothek: alles, was sich einfügen lässt – Einrichtung, Bauteile
 * und Störkonturen – als Vorlagen (shared/einrichtung.ts). Links die Liste nach Klasse und
 * Kategorie, in der Mitte Draufsicht und 3D-Vorschau, rechts das Formular.
 */

const MERK = "metis.bibliothek.einrichtung";

function gemerkt(): string | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(MERK);
  } catch {
    return null;
  }
}

/** Im Reiter „Einrichtung“ gewählter Eintrag. */
export const gewaehlteEinrichtung = signal<string | null>(gemerkt());

export function waehleEinrichtung(id: string | null): void {
  gewaehlteEinrichtung.value = id;
  try {
    if (id) sessionStorage.setItem(MERK, id);
    else sessionStorage.removeItem(MERK);
  } catch {
    // nur Komfort
  }
}

/** Aus einer anderen Ansicht (Grundriss) in die Bibliothek springen und diesen Eintrag zeigen. */
export function zeigeEinrichtung(id: string): void {
  waehleEinrichtung(id);
  setzeReiter("ein");
  geheZu("bibliothek");
}

setzeBeiFremdGeloescht((id) => {
  if (gewaehlteEinrichtung.peek() === id) waehleEinrichtung(null);
});

const suche = signal("");
const treffer = computed(() => filtereEinrichtung(einrichtung.value, suche.value));

/** Legt einen Eintrag mit Platzhaltern an und wählt ihn aus. */
export async function einrichtungNeuAnlegen(): Promise<void> {
  const r = await einrichtungAnlegen({
    name: "Neuer Einrichtungsgegenstand",
    kategorie: "Sonstiges",
    breite_cm: 100,
    tiefe_cm: 60,
    hoehe_cm: null,
    symbol: "rechteck",
    richtwert: false,
    hinweis: null,
    art: "moebel",
    form: { vorlage: "block" },
    hoehenbezug: "boden",
    unterkante_cm: 0,
  });
  if (!r) return;
  waehleEinrichtung(r.id);
  toast("Eintrag angelegt. Name, Maße und Symbol stellst du rechts ein.");
}

/** Aus einer anderen Ansicht: neue Vorlage anlegen und in der Bibliothek öffnen. */
export async function neueVorlageInBibliothek(): Promise<void> {
  await einrichtungNeuAnlegen();
  const id = gewaehlteEinrichtung.peek();
  if (id) zeigeEinrichtung(id);
}

/** Draufsicht eines Eintrags als kleines Bild, maßstäblich in die Box eingepasst. */
export function EinrichtungBild(p: { breite_cm: number; tiefe_cm: number; symbol: EinrichtungSymbol; groesse?: number; masse?: boolean }) {
  const g = p.groesse ?? 40;
  const b = p.breite_cm;
  const t = p.tiefe_cm;
  const rand = p.masse ? Math.max(b, t) * 0.18 : Math.max(b, t) * 0.04;
  const w = b + 2 * rand;
  const h = t + 2 * rand;
  const strich = Math.max(b, t) / 150;
  return (
    <svg class="bib-einr-bild" viewBox={`${-w / 2} ${-h / 2} ${w} ${h}`} width={g} height={g} aria-hidden="true">
      <rect x={-b / 2} y={-t / 2} width={b} height={t} rx={Math.min(4, b / 4, t / 4)} fill="var(--surface, #fff)" stroke="currentColor" stroke-width={strich * 1.4} />
      <path d={symbolPfad(p.symbol, b, t)} fill="none" stroke="currentColor" stroke-width={strich} />
      {p.masse ? (
        <>
          <text x={0} y={-t / 2 - rand * 0.35} text-anchor="middle" font-size={rand * 0.45} fill="currentColor">
            {laengeText(b)}
          </text>
          <text x={b / 2 + rand * 0.35} y={0} text-anchor="middle" font-size={rand * 0.45} fill="currentColor" transform={`rotate(90 ${b / 2 + rand * 0.35} 0)`}>
            {laengeText(t)}
          </text>
        </>
      ) : null}
    </svg>
  );
}

function Marken(p: { e: EinrichtungRecord }) {
  const e = p.e;
  return (
    <>
      {e.herkunft === "nutzer" ? (
        <span class="bib-marke" title="Eigener Eintrag (nicht aus den Stammdaten)">
          eigener
        </span>
      ) : e.geaendert ? (
        <span class="bib-marke" title="Stammdaten, vom Nutzer geändert">
          geändert
        </span>
      ) : null}
      {e.richtwert ? <span class="dot warn" title="Typischer Richtwert, keine Herstellerangabe" /> : null}
    </>
  );
}

export function EinrichtungListe() {
  const stand = einrichtungStand.value;
  const alle = einrichtung.value.length;
  const liste = treffer.value;
  const an = gewaehlteEinrichtung.value;
  return (
    <>
      <Sec>
        <div class="bib-filter">
          <Suchfeld wert={suche.value} onInput={(s) => (suche.value = s)} label="Einrichtung durchsuchen" placeholder="Name, Kategorie, Symbol …" />
        </div>
        <div class="bib-zahl">
          <span class="cap" role="status">
            {stand !== "ja" && alle === 0 ? (stand === "fehler" ? "Nicht geladen" : "Wird geladen …") : suche.value.trim() ? `${liste.length} von ${alle} Einträgen` : anzahl(alle, "Eintrag", "Einträge")}
          </span>
        </div>
      </Sec>
      {KLASSEN.flatMap((k) => gruppiereEinrichtung(liste.filter((e) => klasseVon(e) === k)).map((g) => ({ ...g, k }))).map((g) => (
        <Sec key={`${g.k}|${g.kategorie}`} titel={g.k === "einrichtung" ? g.kategorie : `${KLASSE_NAME[g.k]} · ${g.kategorie}`}>
          <Liste>
            {g.eintraege.map((e) => (
              <Li key={e.id} titel={e.name || "Ohne Namen"} n={`${laengeKurz(e.breite_cm)} × ${laengeKurz(e.tiefe_cm)}`} an={e.id === an} onClick={() => waehleEinrichtung(e.id)}>
                <Bearbeiter art="einrichtung" id={e.id} />
                <Marken e={e} />
              </Li>
            ))}
          </Liste>
        </Sec>
      ))}
      {stand === "ja" && liste.length === 0 ? (
        <Sec>
          <Klein>{alle === 0 ? "Noch keine Einrichtung in der Bibliothek." : "Kein Eintrag passt zur Suche."}</Klein>
        </Sec>
      ) : null}
      <Sec>
        <Klein>
          <span class="dot warn bib-legende" /> typischer Richtwert, keine Herstellerangabe. Eingefügt wird eine Kopie (Einrichtung und Bauteile im Grundriss unter „Ausbau“, Störkonturen unter „Rohbau“); spätere Änderungen hier ändern Gesetztes nicht.
        </Klein>
      </Sec>
    </>
  );
}

export function EinrichtungMitte() {
  const e = einrichtungVon(gewaehlteEinrichtung.value);
  const stand = einrichtungStand.value;
  if (!e)
    return (
      <div class="card bib-k sec">
        {stand === "fehler" ? (
          <>
            <h1>Die Einrichtung konnte nicht geladen werden</h1>
            <Reihe style="margin-top:12px">
              <Knopf onClick={() => void ladeEinrichtung(true)}>Erneut versuchen</Knopf>
            </Reihe>
          </>
        ) : stand !== "ja" ? (
          <h1>Einrichtung wird geladen …</h1>
        ) : (
          <>
            <h1>Kein Eintrag ausgewählt</h1>
            <Klein>Wähle links einen Einrichtungsgegenstand oder lege einen neuen an. Im Grundriss setzt du ihn mit dem Werkzeug „Möbel“.</Klein>
          </>
        )}
      </div>
    );
  return (
    <>
      <AmDatensatz art="einrichtung" id={e.id} />
      <div class="card bib-k">
        <div class="sec">
          <h1>{e.name || "Ohne Namen"}</h1>
          <Reihe>
            <Chip>{KLASSE_NAME[klasseVon(e)]}</Chip>
            <Chip>{ARTEN[e.art]?.name ?? e.art}</Chip>
            <Chip>{e.kategorie}</Chip>
            <Chip>{SYMBOL_NAME[e.symbol]}</Chip>
            {e.richtwert ? (
              <Chip punkt="warn" title="Typischer Richtwert, keine Herstellerangabe">
                Richtwert
              </Chip>
            ) : null}
          </Reihe>
        </div>
        <div class="sec bib-einr-gross">
          <EinrichtungBild breite_cm={e.breite_cm} tiefe_cm={e.tiefe_cm} symbol={e.symbol} groesse={280} masse />
          <Klein>Draufsicht. Oben ist die Rückseite (an der Wand), im Grundriss liegt dort bei 0° auch der Drehgriff.</Klein>
        </div>
        <div class="sec">
          <FormVorschau e={e} />
          <Klein>3D-Vorschau der Form (ziehen dreht). Die Rückseite liegt hinten.</Klein>
        </div>
        <div class="sec">
          <Kv name="Breite">{laengeText(e.breite_cm)}</Kv>
          <Kv name="Tiefe">{laengeText(e.tiefe_cm)}</Kv>
          <Kv name="Höhe">{e.hoehe_cm == null ? <span class="bib-leer">nicht angegeben</span> : laengeText(e.hoehe_cm)}</Kv>
          <Kv name="Höhenlage">{e.hoehenbezug === "boden" ? `${HOEHENBEZUG_NAME.boden}, Unterkante ${laengeText(e.unterkante_cm)}` : HOEHENBEZUG_NAME[e.hoehenbezug]}</Kv>
          {e.hinweis ? <p class="bib-einr-hinweis">{e.hinweis}</p> : null}
          <Klein style="margin-top:8px">
            {e.herkunft === "seed" ? (e.geaendert ? "Stammdaten, geändert" : "Stammdaten") : "Eigener Eintrag"} · zuletzt {e.geaendertVon}, {fmtDatum(e.geaendertAm)}
          </Klein>
        </div>
      </div>
    </>
  );
}

const SYMBOL_OPT: readonly Option<EinrichtungSymbol>[] = EINRICHTUNG_SYMBOLE.map((s) => [s, SYMBOL_NAME[s]] as const);

export function EinrichtungRechts() {
  const e = einrichtungVon(gewaehlteEinrichtung.value);
  if (!e) {
    const stand = einrichtungStand.value;
    return (
      <P art="Einrichtung" titel="Nichts ausgewählt">
        <Klein>{stand === "ja" ? "Wähle links einen Eintrag oder lege einen neuen an." : stand === "fehler" ? "Die Einrichtung ist nicht geladen." : "Wird geladen …"}</Klein>
      </P>
    );
  }
  const setze = (teil: Partial<EinrichtungRecord>) => void einrichtungAendern(e.id, (alt) => ({ ...alt, ...teil }));
  const kategorien: Option[] = EINRICHTUNG_KATEGORIEN.map((k) => [k, k] as const);
  if (!kategorien.some(([k]) => k === e.kategorie)) kategorien.push([e.kategorie, e.kategorie]);
  return (
    <>
      <AmDatensatz art="einrichtung" id={e.id} rand />
      <P
        art="Einrichtung"
        titel={e.name || "Ohne Namen"}
        aktionen={
          <>
            <Knopf
              voll
              onClick={async () => {
                const k = await einrichtungDuplizieren(e.id);
                if (k) {
                  waehleEinrichtung(k.id);
                  toast("Eintrag dupliziert");
                }
              }}
            >
              Duplizieren
            </Knopf>
            <Knopf
              voll
              onClick={async () => {
                const ja = await bestaetige({
                  titel: `„${e.name}“ löschen?`,
                  text: "Die Bibliothek gilt für alle Projekte. Bereits gesetzte Möbel im Grundriss bleiben erhalten. Das Löschen lässt sich nicht rückgängig machen.",
                  ok: "Löschen",
                });
                if (ja && (await einrichtungEntfernen(e.id))) {
                  waehleEinrichtung(null);
                  toast("Eintrag gelöscht");
                }
              }}
            >
              Löschen
            </Knopf>
          </>
        }
      >
        <Hinweis>Änderungen wirken in allen Projekten für künftig gesetzte Möbel; bereits gesetzte bleiben, wie sie sind.</Hinweis>
        <F key={`n${e.id}${e.version}`} label="Name" value={e.name} maxLength={80} onCommit={(t) => (t.trim() ? setze({ name: t.trim() }) : false)} />
        <Sel label="Kategorie" optionen={kategorien} wert={e.kategorie} onChange={(kategorie) => setze({ kategorie })} />
        <F key={`k${e.id}${e.version}`} label="Eigene Kategorie" value="" placeholder="Neue Kategorie eintippen" maxLength={40} onCommit={(t) => (t.trim() ? setze({ kategorie: t.trim() }) : undefined)} />
        <Sel label="Symbol" optionen={SYMBOL_OPT} wert={e.symbol} onChange={(symbol) => setze({ symbol })} />
        <ZahlFeld label="Breite" wert={e.breite_cm} groesse="laenge" min={1} max={EINRICHTUNG_MAX_CM} onCommit={(n) => n != null && setze({ breite_cm: n })} />
        <ZahlFeld label="Tiefe" wert={e.tiefe_cm} groesse="laenge" min={1} max={EINRICHTUNG_MAX_CM} onCommit={(n) => n != null && setze({ tiefe_cm: n })} />
        <ZahlFeld label="Höhe" wert={e.hoehe_cm} groesse="laenge" min={1} max={EINRICHTUNG_MAX_CM} leerErlaubt onCommit={(n) => setze({ hoehe_cm: n })} />
        <label class="bib-haken" title="Gekennzeichnet als typische Größe, nicht als Maß eines bestimmten Produkts">
          <input type="checkbox" checked={e.richtwert} onChange={(ev) => setze({ richtwert: ev.currentTarget.checked })} />
          Maße sind typische Richtwerte (keine Herstellerangabe)
        </label>
        <F key={`h${e.id}${e.version}`} label="Hinweis" value={e.hinweis ?? ""} maxLength={400} onCommit={(t) => setze({ hinweis: t.trim() || null })} />
        <Klein>Breite = entlang der Vorderseite, Tiefe = von der Rückseite (Wand) nach vorn. Höhe leer = in 3D eine Darstellungshöhe.</Klein>
        <FormFelder e={e} setze={setze} />
        <BibFotoLeiste art="einrichtung" id={e.id} />
      </P>
    </>
  );
}
