import { computed, signal } from "@preact/signals";
import { effect } from "@preact/signals";
import { useEffect } from "preact/hooks";
import { FLAECHENARTEN, VERLEGEARTEN, VERLEGEART_NAME, type MaterialRecord, type Verlegeart } from "../../../../shared/library.ts";
import { anzahl, Auswahl, Klein, Knopf, Li, Liste, Reihe, Sec, Segment, type Option } from "../../ui/index.ts";
import { setzeBibAuswahl } from "../../modell/bib-sync.ts";
import { Bearbeiter } from "./anwesend.tsx";
import { Suchfeld } from "./auswahl.tsx";
import {
  aufbauAnlegen,
  aufbauten,
  bibliothekExportieren,
  bibliothekImportieren,
  bibliothekStand,
  gewaehlterAufbau,
  gewaehltesMaterial,
  importErgebnis,
  ladeBibliothek,
  materialAnlegen,
  materialien,
  reiter,
  setzeReiter,
  waehleAufbau,
  waehleMaterial,
  type BibReiter,
} from "./daten.ts";
import {
  BEREICHE,
  filterAktiv,
  filtereMaterialien,
  FLAECHENART_NAME,
  gruppeOffen,
  gruppiereNachKategorie,
  istPlatte,
  KEIN_FILTER,
  type MaterialFilter,
} from "./logik.ts";
import { gewaehlteRegel, RegelListe, regelNeuAnlegen } from "./verlegung.tsx";
import { EinrichtungListe, einrichtungNeuAnlegen, gewaehlteEinrichtung } from "./einrichtung.tsx";
import { eintragMenue, REITER } from "./kontextaktion.ts";

/** Linke Spalte der Bibliothek: Umschalter, Suche und Filter, Liste, Import/Export. */

const filter = signal<MaterialFilter>(KEIN_FILTER);
/** Ausdrücklich auf- oder zugeklappte Gruppen (Kategorie → offen). */
const gruppenWahl = signal<Readonly<Record<string, boolean>>>({});
/** Gruppen, die vollständig gezeigt werden (sonst nur die ersten Einträge). */
const ganzGezeigt = signal<readonly string[]>([]);
const importModus = signal<"neu" | "alle">("neu");

/** So viele Einträge zeigt eine aufgeklappte Gruppe zunächst. */
const JE_GRUPPE = 60;

const treffer = computed(() => filtereMaterialien(materialien.value, filter.value));
const gruppen = computed(() => gruppiereNachKategorie(treffer.value));

function setzeFilter(teil: Partial<MaterialFilter>): void {
  filter.value = { ...filter.peek(), ...teil };
  // Nach einer neuen Eingrenzung gilt wieder die Automatik.
  gruppenWahl.value = {};
}

const BEREICH_OPT: readonly Option[] = [["", "Alle Bereiche"], ...BEREICHE, ["eigene", "Eigene"]];
const VERLEGE_OPT: readonly Option[] = [["", "Alle Verlegearten"], ...VERLEGEARTEN.map((v) => [v, VERLEGEART_NAME[v]] as const)];

function Marken(p: { m: MaterialRecord }) {
  const m = p.m;
  return (
    <>
      {m.herkunft === "nutzer" ? (
        <span class="bib-marke" title="Eigenes Material (nicht aus den Stammdaten)">
          eigenes
        </span>
      ) : m.geaendert ? (
        <span class="bib-marke" title="Stammdaten, vom Nutzer geändert">
          geändert
        </span>
      ) : null}
      {istPlatte(m) ? <span class="dot" title="Plattenmaterial – Verlegeplan möglich" /> : null}
    </>
  );
}

function MaterialListe() {
  const f = filter.value;
  const alle = materialien.value.length;
  const liste = treffer.value;
  const gefiltert = filterAktiv(f);
  const wahl = gruppenWahl.value;
  const ganz = ganzGezeigt.value;
  const gewaehlt = gewaehltesMaterial.value;
  const stand = bibliothekStand.value;

  // Den gewählten Eintrag in den sichtbaren Bereich holen (z. B. nach einem Sprung aus einem Aufbau).
  useEffect(() => {
    document.querySelector("#left .bib-liste .li.on")?.scrollIntoView({ block: "nearest" });
  }, [gewaehlt, stand]);

  return (
    <>
      <Sec>
        <div class="bib-filter">
          <Suchfeld wert={f.suche} onInput={(suche) => setzeFilter({ suche })} label="Materialien durchsuchen" placeholder="Name, Hersteller, Kategorie …" />
          <Auswahl label="Bereich" optionen={BEREICH_OPT} wert={f.bereich} onChange={(bereich) => setzeFilter({ bereich })} />
          <Auswahl
            label="Verlegeart"
            optionen={VERLEGE_OPT}
            wert={f.verlegeart}
            onChange={(v) => setzeFilter({ verlegeart: v as Verlegeart | "" })}
          />
          <label class="bib-haken">
            <input type="checkbox" checked={f.nurMitPreis} onChange={(e) => setzeFilter({ nurMitPreis: e.currentTarget.checked })} />
            nur mit Preis
          </label>
          <label class="bib-haken">
            <input type="checkbox" checked={f.nurGeaenderte} onChange={(e) => setzeFilter({ nurGeaenderte: e.currentTarget.checked })} />
            nur geänderte
          </label>
        </div>
        <div class="bib-zahl">
          <span class="cap" role="status">
            {stand !== "ja" && alle === 0
              ? stand === "fehler"
                ? "Nicht geladen"
                : "Wird geladen …"
              : gefiltert
                ? `${liste.length} von ${alle} Materialien`
                : anzahl(alle, "Material", "Materialien")}
          </span>
          {gefiltert ? (
            <button type="button" class="bib-link" onClick={() => (filter.value = KEIN_FILTER)}>
              Filter löschen
            </button>
          ) : null}
        </div>
      </Sec>
      <Sec class="bib-liste">
        {gruppen.value.map((g) => {
          const enthaelt = gewaehlt != null && g.eintraege.some((m) => m.id === gewaehlt);
          const offen = gruppeOffen(wahl[g.name], enthaelt, gefiltert, liste.length);
          const zeigeAlle = ganz.includes(g.name);
          const sichtbar = zeigeAlle ? g.eintraege : g.eintraege.slice(0, JE_GRUPPE);
          return (
            <div key={g.name} class="bib-grp">
              <button
                type="button"
                class="bib-grpkopf"
                aria-expanded={offen}
                onClick={() => (gruppenWahl.value = { ...gruppenWahl.peek(), [g.name]: !offen })}
              >
                <span class="bib-pfeil" aria-hidden="true">
                  {offen ? "▾" : "▸"}
                </span>
                <span class="t">{g.name}</span>
                <span class="n">{g.eintraege.length}</span>
              </button>
              {offen ? (
                <Liste>
                  {sichtbar.map((m) => (
                    <Li
                      key={m.id}
                      titel={m.name || "Ohne Namen"}
                      an={m.id === gewaehlt}
                      stufe={1}
                      onClick={() => waehleMaterial(m.id)}
                      kontext={() => eintragMenue("material", m.id, m.name || "Ohne Namen")}
                    >
                      <Bearbeiter art="material" id={m.id} />
                      <Marken m={m} />
                    </Li>
                  ))}
                  {sichtbar.length < g.eintraege.length ? (
                    <button type="button" class="bib-link bib-mehr" onClick={() => (ganzGezeigt.value = [...ganzGezeigt.peek(), g.name])}>
                      Alle {g.eintraege.length} zeigen
                    </button>
                  ) : null}
                </Liste>
              ) : null}
            </div>
          );
        })}
        {stand === "ja" && liste.length === 0 ? <Klein>{alle === 0 ? "Die Bibliothek ist leer." : "Kein Material passt zu Suche und Filter."}</Klein> : null}
      </Sec>
    </>
  );
}

function AufbauListe() {
  const alle = aufbauten.value;
  const gewaehlt = gewaehlterAufbau.value;
  return (
    <>
      {FLAECHENARTEN.map((fl) => {
        const liste = alle.filter((a) => a.flaechenart === fl);
        return (
          <Sec key={fl} titel={FLAECHENART_NAME[fl]}>
            <Liste>
              {liste.map((a) => (
                <Li
                  key={a.id}
                  titel={a.name || "Ohne Namen"}
                  n={anzahl(a.schichten.length, "Schicht", "Schichten")}
                  an={a.id === gewaehlt}
                  onClick={() => waehleAufbau(a.id)}
                  kontext={() => eintragMenue("aufbau", a.id, a.name || "Ohne Namen")}
                >
                  <Bearbeiter art="aufbau" id={a.id} />
                </Li>
              ))}
            </Liste>
            {liste.length === 0 ? <Klein>Noch kein Aufbau.</Klein> : null}
          </Sec>
        );
      })}
    </>
  );
}

function ImportExport() {
  const e = importErgebnis.value;
  return (
    <Sec titel="Bibliothek als Datei" class="bib-fuss">
      <Reihe>
        <Knopf klein onClick={() => void bibliothekExportieren()}>
          Exportieren
        </Knopf>
        <Knopf klein onClick={() => void bibliothekImportieren(importModus.value)}>
          Importieren
        </Knopf>
      </Reihe>
      <div class="bib-filter" style="margin-top:8px">
        <Auswahl
          label="Beim Import"
          optionen={[
            ["neu", "Import: nur neue Einträge"],
            ["alle", "Import: auch vorhandene überschreiben"],
          ]}
          wert={importModus.value}
          onChange={(m) => (importModus.value = m)}
        />
      </div>
      {e ? (
        <div class="note bib-ergebnis" role="status">
          <b>Letzter Import</b>
          <span>
            Materialien: {e.materialienNeu} neu, {e.materialienErsetzt} ersetzt, {e.materialienUebersprungen} übersprungen
          </span>
          <span>
            Aufbauten: {e.aufbautenNeu} neu, {e.aufbautenErsetzt} ersetzt, {e.aufbautenUebersprungen} übersprungen
          </span>
          <span>
            {e.verlegeregelnNeu === undefined
              ? "Verlegeregeln: in der Datei nicht enthalten, unverändert"
              : `Verlegeregeln: ${e.verlegeregelnNeu} neu, ${e.verlegeregelnErsetzt ?? 0} ersetzt, ${e.verlegeregelnUebersprungen ?? 0} übersprungen`}
          </span>
          <span>
            {e.einrichtungNeu === undefined
              ? "Einrichtung: in der Datei nicht enthalten, unverändert"
              : `Einrichtung: ${e.einrichtungNeu} neu, ${e.einrichtungErsetzt ?? 0} ersetzt, ${e.einrichtungUebersprungen ?? 0} übersprungen`}
          </span>
        </div>
      ) : null}
    </Sec>
  );
}

export function Links() {
  // Beim Betreten frisch laden: die Bibliothek gilt für alle, andere können sie geändert haben.
  useEffect(() => {
    void ladeBibliothek(true);
    const beiFokus = () => void ladeBibliothek(true);
    addEventListener("focus", beiFokus);
    return () => removeEventListener("focus", beiFokus);
  }, []);

  // Den anderen zeigen, welchen Datensatz ich gerade offen habe – nur solange die Bibliothek offen ist.
  useEffect(() => {
    const ende = effect(() => {
      const r = reiter.value;
      const id = r === "mat" ? gewaehltesMaterial.value : r === "auf" ? gewaehlterAufbau.value : r === "ein" ? gewaehlteEinrichtung.value : gewaehlteRegel.value;
      setzeBibAuswahl(id ? { art: r === "mat" ? "material" : r === "auf" ? "aufbau" : r === "ein" ? "einrichtung" : "verlegeregel", id } : null);
    });
    return () => {
      ende();
      setzeBibAuswahl(null);
    };
  }, []);

  const r = reiter.value;
  return (
    <>
      <Sec titel="Bibliothek">
        <Klein style="margin-bottom:8px">Gemeinsam für alle Projekte</Klein>
        <Segment label="Bereich der Bibliothek" optionen={REITER} wert={r} onChange={setzeReiter} umbruch />
        <Reihe style="margin-top:8px">
          {r === "mat" ? (
            <Knopf art="pri" onClick={() => void materialAnlegen()}>
              Neues Material
            </Knopf>
          ) : r === "auf" ? (
            <Knopf art="pri" onClick={() => void aufbauAnlegen()}>
              Neuer Aufbau
            </Knopf>
          ) : r === "ein" ? (
            <Knopf art="pri" onClick={() => void einrichtungNeuAnlegen()}>
              Neuer Einrichtungsgegenstand
            </Knopf>
          ) : (
            <Knopf art="pri" onClick={() => void regelNeuAnlegen()}>
              Neue Verlegeregel
            </Knopf>
          )}
        </Reihe>
      </Sec>
      {r === "mat" ? <MaterialListe /> : r === "auf" ? <AufbauListe /> : r === "ein" ? <EinrichtungListe /> : <RegelListe />}
      {r === "mat" ? (
        <Sec>
          <Klein>
            <span class="dot bib-legende" /> Plattenmaterial mit Verlegeplan. „geändert“ = Stammdaten von jemandem geändert, „eigenes“ = selbst angelegt.
            Änderungen wirken in allen Projekten.
          </Klein>
        </Sec>
      ) : null}
      <ImportExport />
    </>
  );
}
