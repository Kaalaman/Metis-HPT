import type { ComponentChildren } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  AENDERUNG_ART_NAME,
  bereicheVon,
  filtereZeilen,
  linkBrauchtProjekt,
  neuesteVersion,
  PUNKT_ART_NAME,
  PUNKT_ARTEN,
  vergleicheVersionen,
  type AenderungsVersion,
  type PruefFilter,
  type PruefZeile,
  type PunktArt,
  type PunktZiel,
} from "../../../../shared/pruefliste.ts";
import { nutzerName } from "../../state.ts";
import { anzahl, Auswahl, Chip, Eingabe, fmtDatum, Klein, Knopf, Segment, type Option } from "../../ui/index.ts";
import {
  aenderungen,
  aenderungenFehler,
  aenderungenOffen,
  aenderungenStand,
  alsGelesenMarkieren,
  dateiFehler,
  filter,
  hrefVon,
  klappe,
  ladeAenderungen,
  ladeProjektPunkte,
  ladePruefliste,
  neueEintraege,
  neueVersionen,
  projektStand,
  prueflisteFehler,
  prueflisteOffen,
  prueflisteStand,
  setzeFilter,
  setzeStatus,
  todoOffen,
  waehleZiel,
  zaehler,
  zeilen,
  type LinkWahl,
} from "./daten.ts";
import "./start.css";
import { TodoInhalt, TodoZaehler } from "./todo.tsx";

/**
 * Die beiden einklappbaren Bereiche der Startseite. Zugeklappt steht nur die Überschrift mit
 * Zähler da; bedient wird alles mit Maus oder Tastatur (Knöpfe, Links, Kontrollkästchen).
 */

/** Projekt und Speicherstand, auf die sich projektbezogene Punkte und Links beziehen. */
export interface BereicheProps {
  projektId: string | null;
  projektName: string | null;
  saveId: string | null;
  saveName: string | null;
}

function Bereich(p: { id: string; titel: string; offen: boolean; onKlappe: () => void; zaehler: ComponentChildren; children: ComponentChildren }) {
  return (
    <section class="st-bereich" aria-labelledby={`${p.id}-titel`}>
      <button type="button" class="st-kopf" aria-expanded={p.offen} aria-controls={p.offen ? `${p.id}-inhalt` : undefined} onClick={p.onKlappe}>
        <svg class="st-pfeil" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="st-h" id={`${p.id}-titel`}>
          {p.titel}
        </span>
        {p.zaehler}
      </button>
      {p.offen ? (
        <div class="st-inhalt" id={`${p.id}-inhalt`}>
          {p.children}
        </div>
      ) : null}
    </section>
  );
}

/** Link zur Stelle in der App; ohne auflösbares Ziel ein kurzer Vermerk, warum es keinen gibt. */
function ZurStelle(p: { link: string | null; ziel?: PunktZiel; wahl: LinkWahl; was: string }) {
  const href = hrefVon(p.link, p.wahl);
  if (href) {
    return (
      <a class="st-link" href={href} onClick={() => waehleZiel(p.ziel)} aria-label={`Zur Stelle: ${p.was}`}>
        Zur Stelle →
      </a>
    );
  }
  if (linkBrauchtProjekt(p.link)) {
    return (
      <span class="cap st-ohnelink" title="Der Link führt in ein Projekt. Wähle links ein Projekt mit Speicherstand.">
        erst Projekt wählen
      </span>
    );
  }
  return (
    <span class="cap st-ohnelink" title="Dazu gibt es keine Stelle in der App.">
      außerhalb der App
    </span>
  );
}

// ---------------------------------------------------------------------------
// Offene Punkte und Prüfliste
// ---------------------------------------------------------------------------

const STAND_OPTIONEN: readonly Option<PruefFilter["stand"]>[] = [
  ["offen", "Offen"],
  ["geprueft", "Geprüft"],
  ["alle", "Alle"],
];

function Punkt(p: { zeile: PruefZeile; wahl: LinkWahl }) {
  const { punkt, status, zustand } = p.zeile;
  const [notizOffen, setNotizOffen] = useState(false);
  const geprueft = zustand === "geprueft";
  const notiz = status?.notiz ?? "";
  return (
    <li class={"st-punkt" + (geprueft ? " zu" : "")}>
      <input
        type="checkbox"
        class="st-haken"
        checked={geprueft}
        aria-label={`${punkt.titel} – als geprüft abhaken`}
        title={geprueft ? "Geprüft – Haken entfernen öffnet den Punkt wieder" : "Als geprüft abhaken"}
        onChange={(e) => void setzeStatus(punkt, e.currentTarget.checked)}
      />
      <div class="st-titelzeile">
        <span class="st-titel">{punkt.titel}</span>
        <Chip punkt={punkt.art === "offen" ? "bad" : punkt.art === "pruefen" ? "warn" : undefined}>{PUNKT_ART_NAME[punkt.art]}</Chip>
        <Chip>{punkt.bereich}</Chip>
        {punkt.quelle === "daten" ? <Chip title="Aus den Daten ermittelt; verschwindet von selbst, wenn die Ursache behoben ist.">automatisch</Chip> : null}
        {zustand === "geaendert" ? <Chip punkt="warn" title="Der Punkt war abgehakt; sein Inhalt hat sich seither geändert.">seit der Prüfung geändert</Chip> : null}
      </div>
      <ZurStelle link={punkt.link} ziel={punkt.ziel} wahl={p.wahl} was={punkt.titel} />
      {punkt.beschreibung ? <p class="st-text">{punkt.beschreibung}</p> : null}
      <div class="st-stand">
        {status?.geprueft ? (
          <span>
            {zustand === "geaendert" ? "Zuletzt geprüft" : "Geprüft"} von {status.von} am {fmtDatum(status.am)}
          </span>
        ) : status ? (
          <span>
            Wieder geöffnet von {status.von} am {fmtDatum(status.am)}
          </span>
        ) : null}
        {geprueft ? (
          <Knopf klein onClick={() => void setzeStatus(punkt, false)} label={`${punkt.titel} wieder öffnen`}>
            Wieder öffnen
          </Knopf>
        ) : null}
        {notizOffen ? (
          <Eingabe
            value={notiz}
            label={`Notiz zu ${punkt.titel}`}
            placeholder="Notiz (Enter speichert, Esc verwirft)"
            maxLength={2000}
            autoFocus
            onCommit={(text) => {
              void setzeStatus(punkt, status?.geprueft ?? false, text.trim());
              setNotizOffen(false);
            }}
          />
        ) : notiz ? (
          <span>Notiz: {notiz}</span>
        ) : null}
        <Knopf klein onClick={() => setNotizOffen(!notizOffen)} label={`Notiz zu ${punkt.titel} ${notizOffen ? "schließen" : notiz ? "ändern" : "hinzufügen"}`}>
          {notizOffen ? "Fertig" : notiz ? "Notiz ändern" : "Notiz"}
        </Knopf>
        {punkt.seit_version ? <span>seit {punkt.seit_version}</span> : null}
      </div>
    </li>
  );
}

function PrueflisteZaehler() {
  const z = zaehler.value;
  if (prueflisteStand.value === "fehler") return <Chip punkt="bad">nicht geladen</Chip>;
  if (prueflisteStand.value !== "ja") return <span class="cap">wird geladen …</span>;
  return (
    <>
      {z.offen.offen > 0 ? <Chip punkt="bad">{z.offen.offen} offen</Chip> : null}
      {z.offen.pruefen > 0 ? <Chip punkt="warn">{z.offen.pruefen} zu prüfen</Chip> : null}
      {z.offen.einschraenkung > 0 ? <Chip>{anzahl(z.offen.einschraenkung, "Einschränkung", "Einschränkungen")}</Chip> : null}
      <Chip>
        {z.geprueft} von {z.gesamt} geprüft
      </Chip>
    </>
  );
}

function PrueflisteInhalt(p: BereicheProps) {
  const alle = zeilen.value;
  const f = filter.value;
  const sichtbar = filtereZeilen(alle, f);
  const wahl: LinkWahl = { projektId: p.projektId, saveId: p.saveId };
  const projekt = projektStand.value;
  const artOptionen: Option<PunktArt | "">[] = [["", "Alle Arten"], ...PUNKT_ARTEN.map((a): Option<PunktArt | ""> => [a, PUNKT_ART_NAME[a]])];
  const bereiche = bereicheVon(alle);
  const bereichOptionen: Option[] = [["", "Alle Bereiche"], ...bereiche.map((b): Option => [b, b])];
  const fehler = [...(prueflisteStand.value === "fehler" ? [prueflisteFehler.value] : []), ...dateiFehler.value];
  return (
    <>
      <div class="st-leiste">
        <Segment optionen={STAND_OPTIONEN} wert={f.stand} onChange={(stand) => setzeFilter({ stand })} label="Nach Stand filtern" />
        <Auswahl optionen={artOptionen} wert={f.art} onChange={(art) => setzeFilter({ art })} label="Nach Art filtern" />
        <Auswahl
          optionen={bereichOptionen}
          wert={bereiche.includes(f.bereich) ? f.bereich : ""}
          onChange={(bereich) => setzeFilter({ bereich })}
          label="Nach Bereich filtern"
        />
        <span class="cap">
          {sichtbar.length} von {anzahl(alle.length, "Punkt", "Punkten")}
        </span>
      </div>
      <div class="st-leiste">
        <span class="cap" style="margin-left:0">
          {p.saveId
            ? projekt?.stand === "laedt"
              ? `Projektpunkte: „${p.projektName}“ › „${p.saveName}“ wird untersucht …`
              : projekt?.stand === "fehler"
                ? `Projektpunkte: „${p.projektName}“ › „${p.saveName}“ konnte nicht untersucht werden (${projekt.fehler}).`
                : `Projektpunkte und Links ins Projekt gelten für „${p.projektName}“ › „${p.saveName}“ (links wählbar).`
            : "Kein Projekt mit Speicherstand gewählt: Punkte aus dem Projekt fehlen, Links ins Projekt sind aus."}
        </span>
        <Knopf
          klein
          onClick={() => {
            void ladePruefliste();
            void ladeProjektPunkte(p.saveId, true);
          }}
          title="Liste, Stand und Projektpunkte neu vom Server holen"
        >
          Aktualisieren
        </Knopf>
      </div>
      {fehler.map((t) => (
        <p key={t} class="cap st-leer" role="alert">
          {t}
        </p>
      ))}
      {sichtbar.length === 0 ? (
        <p class="cap st-leer">{alle.length === 0 ? "Keine Punkte vorhanden." : "Kein Punkt passt zum Filter."}</p>
      ) : (
        <ul class="st-liste" aria-label="Offene Punkte und Prüfliste">
          {sichtbar.map((z) => (
            <Punkt key={z.punkt.id} zeile={z} wahl={wahl} />
          ))}
        </ul>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Neu seit dem letzten Update
// ---------------------------------------------------------------------------

function Version(p: { v: AenderungsVersion; neu?: boolean; wahl: LinkWahl }) {
  const datum = p.v.datum ? fmtDatum(p.v.datum).split(",")[0] : "";
  return (
    <div class={"st-version" + (p.neu ? " neu st-neu" : "")}>
      <h3>
        Version {p.v.version}
        {datum ? ` · ${datum}` : ""}
      </h3>
      <ul class="st-eintraege">
        {p.v.eintraege.map((e, i) => (
          <li key={i} class="st-eintrag">
            <span>
              <Chip>{AENDERUNG_ART_NAME[e.art]}</Chip>
            </span>
            <span class="st-titel">{e.titel}</span>
            {e.link ? <ZurStelle link={e.link} wahl={p.wahl} was={e.titel} /> : <span />}
            {e.beschreibung ? <p class="st-text">{e.beschreibung}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AenderungenZaehler() {
  const a = aenderungen.value;
  if (aenderungenStand.value === "fehler") return <Chip punkt="bad">nicht geladen</Chip>;
  if (!a) return <span class="cap">wird geladen …</span>;
  const n = neueEintraege.value;
  return (
    <>
      {n > 0 ? <Chip punkt>{n} neu</Chip> : a.versionen.length > 0 ? <Chip>alles gelesen</Chip> : null}
      <Chip>Version {a.version}</Chip>
    </>
  );
}

function AenderungenInhalt(p: BereicheProps) {
  const a = aenderungen.value;
  const wahl: LinkWahl = { projektId: p.projektId, saveId: p.saveId };
  if (!a) {
    return <p class="cap st-leer">{aenderungenStand.value === "fehler" ? aenderungenFehler.value : "Wird geladen …"}</p>;
  }
  const neu = neueVersionen.value;
  const neueste = neuesteVersion(a.versionen);
  const name = nutzerName.value;
  return (
    <>
      {a.fehler.map((t) => (
        <p key={t} class="cap st-leer" role="alert">
          {t}
        </p>
      ))}
      {neueste !== null && vergleicheVersionen(neueste, a.version) !== 0 ? (
        <p class="cap st-leer">
          Installiert ist Version {a.version}; das Protokoll reicht bis Version {neueste}.
        </p>
      ) : null}
      {a.versionen.length === 0 ? <p class="cap st-leer">Das Änderungsprotokoll ist leer.</p> : null}
      {neu.length > 0 ? (
        <>
          <div class="st-fuss">
            <h3 style="margin-right:auto">
              {a.gesehen ? `Neu seit deinem letzten Besuch (zuletzt gelesen: Version ${a.gesehen})` : "Neueste Version – noch nichts als gelesen markiert"}
            </h3>
            <Knopf klein onClick={() => void alsGelesenMarkieren()} title={`Merkt für „${name || "unbekannt"}“, dass alles bis Version ${neueste} gelesen ist – auf jedem Gerät.`}>
              Als gelesen markieren
            </Knopf>
          </div>
          {neu.map((v) => (
            <Version key={v.version} v={v} neu wahl={wahl} />
          ))}
        </>
      ) : a.versionen.length > 0 ? (
        <p class="cap st-leer">Nichts Neues seit deinem letzten Besuch (gelesen bis Version {a.gesehen}).</p>
      ) : null}
      {a.versionen.length > 0 ? (
        <details class="st-protokoll">
          <summary>Ganzes Änderungsprotokoll ({anzahl(a.versionen.length, "Version", "Versionen")})</summary>
          <div class="st-rollen">
            {a.versionen.map((v) => (
              <Version key={v.version} v={v} wahl={wahl} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------

/** Karte mit beiden Bereichen; gehört ganz nach oben in die mittlere Spalte der Startseite. */
export function StartBereiche(p: BereicheProps) {
  const name = nutzerName.value;
  // Beim Betreten laden; das Protokoll auch neu, wenn der Name wechselt ("zuletzt gesehen" hängt am Namen).
  useEffect(() => {
    void ladePruefliste();
  }, []);
  useEffect(() => {
    void ladeAenderungen();
  }, [name]);
  useEffect(() => {
    void ladeProjektPunkte(p.saveId);
  }, [p.saveId]);

  return (
    <div class="card st-bereiche">
      <Bereich id="st-todo" titel="To-do" offen={todoOffen.value} onKlappe={() => klappe("todo")} zaehler={<TodoZaehler />}>
        <TodoInhalt />
      </Bereich>
      <Bereich id="st-neu" titel="Neu seit dem letzten Update" offen={aenderungenOffen.value} onKlappe={() => klappe("neu")} zaehler={<AenderungenZaehler />}>
        <AenderungenInhalt {...p} />
      </Bereich>
      <Bereich id="st-pruef" titel="Offene Punkte und Prüfliste" offen={prueflisteOffen.value} onKlappe={() => klappe("pruef")} zaehler={<PrueflisteZaehler />}>
        <PrueflisteInhalt {...p} />
      </Bereich>
    </div>
  );
}
