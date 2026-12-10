import { computed, signal } from "@preact/signals";
import { useEffect } from "preact/hooks";
import type { ProjectDto, SaveDto } from "../../../shared/api.ts";
import * as api from "../api.ts";
import { ladeProjekte, projekte, projekteFehler, projekteStand, setzeProjekt, setzeSave } from "../projekte.ts";
import { oeffneSpeicherstand, werte } from "../state.ts";
import { StartBereiche } from "./start/bereiche.tsx";
import { anzahl, bestaetige, F, fmtDatum, Klein, Knopf, Li, Liste, P, Reihe, Sec, toast, toastFehler } from "../ui/index.ts";
import type { Ansicht } from "./typ.ts";

/** Startseite: Projekte und Speicherstände verwalten. Nur hier wird verwaltet. */

const MERK = "metis.start";

function gemerkt(): string | null {
  try {
    return localStorage.getItem(MERK);
  } catch {
    return null;
  }
}

/** Gewähltes Projekt (Kennung) und – wenn ein Speicherstand angeklickt ist – dessen Kennung. */
const gewaehltesProjekt = signal<string | null>(gemerkt());
const gewaehlterSave = signal<string | null>(null);

const projekt = computed<ProjectDto | null>(
  () => projekte.value.find((p) => p.id === gewaehltesProjekt.value) ?? projekte.value[0] ?? null,
);
const save = computed<SaveDto | null>(
  () => projekt.value?.saves.find((s) => s.id === gewaehlterSave.value) ?? null,
);

function waehleProjekt(id: string | null, saveId: string | null = null): void {
  gewaehltesProjekt.value = id;
  gewaehlterSave.value = saveId;
  try {
    if (id) localStorage.setItem(MERK, id);
  } catch {
    // nur Komfort
  }
}

/** Aktion ausführen; Fehler erscheinen als Meldung. */
async function tu(aktion: () => Promise<void>): Promise<void> {
  try {
    await aktion();
  } catch (e) {
    toastFehler(e);
  }
}

function oeffne(p: ProjectDto, s: SaveDto | undefined | null): void {
  const ziel = s ?? p.saves[0];
  if (!ziel) {
    toast("Dieses Projekt hat noch keinen Speicherstand. Lege rechts einen an.");
    return;
  }
  oeffneSpeicherstand(p.id, ziel.id);
}

const neuesProjekt = () =>
  tu(async () => {
    const p = await api.createProject({ name: "Neues Projekt", geschosshoehe_cm: werte.peek().raumhoehe_cm });
    await ladeProjekte();
    waehleProjekt(p.id);
    toast("Projekt angelegt. Den Namen änderst du rechts.");
  });

const importieren = () =>
  tu(async () => {
    const p = await api.projektAusDateiImportieren();
    if (!p) return;
    await ladeProjekte();
    waehleProjekt(p.id);
    toast(`Projekt „${p.name}“ importiert`);
  });

const projektDuplizieren = (p: ProjectDto) =>
  tu(async () => {
    const kopie = await api.duplicateProject(p.id);
    await ladeProjekte();
    waehleProjekt(kopie.id);
    toast("Projekt dupliziert");
  });

const projektLoeschen = (p: ProjectDto) =>
  tu(async () => {
    const ja = await bestaetige({
      titel: `Projekt „${p.name}“ löschen?`,
      text: `Das Projekt wird mit ${anzahl(p.saves.length, "Speicherstand", "Speicherständen")} gelöscht. Das lässt sich nicht rückgängig machen. Tipp: vorher exportieren.`,
      ok: "Löschen",
    });
    if (!ja) return;
    await api.deleteProject(p.id);
    waehleProjekt(null);
    await ladeProjekte();
    toast("Projekt gelöscht");
  });

const neuerSave = (p: ProjectDto) =>
  tu(async () => {
    const s = await api.createSave(p.id, { name: `Stand ${p.saves.length + 1}` });
    await ladeProjekte();
    waehleProjekt(p.id, s.id);
    toast("Leerer Speicherstand angelegt");
  });

const saveDuplizieren = (p: ProjectDto, s: SaveDto) =>
  tu(async () => {
    const kopie = await api.duplicateSave(s.id);
    await ladeProjekte();
    waehleProjekt(p.id, kopie.id);
    toast("Speicherstand dupliziert");
  });

const saveLoeschen = (p: ProjectDto, s: SaveDto) =>
  tu(async () => {
    const ja = await bestaetige({
      titel: `Speicherstand „${s.name}“ löschen?`,
      text: "Wer ihn gerade geöffnet hat, wird zur Startseite geschickt. Das lässt sich nicht rückgängig machen.",
      ok: "Löschen",
    });
    if (!ja) return;
    await api.deleteSave(s.id);
    waehleProjekt(p.id);
    await ladeProjekte();
    toast("Speicherstand gelöscht");
  });

const projektAendern = (p: ProjectDto, teil: { name?: string; description?: string }) =>
  tu(async () => setzeProjekt(await api.updateProject(p.id, teil)));

const saveAendern = (s: SaveDto, teil: { name?: string; note?: string }) =>
  tu(async () => setzeSave(await api.updateSave(s.id, teil)));

/** Name speichern; ein leerer Name wird abgelehnt (alter Wert kommt zurück). */
function nameCommit(speichern: (name: string) => void): (text: string) => boolean {
  return (text) => {
    const name = text.trim();
    if (!name) {
      toast("Der Name darf nicht leer sein.");
      return false;
    }
    speichern(name);
    return true;
  };
}

function Links() {
  // Beim Betreten immer frisch laden: andere können inzwischen etwas geändert haben.
  useEffect(() => {
    void ladeProjekte();
    const beiFokus = () => void ladeProjekte();
    addEventListener("focus", beiFokus);
    return () => removeEventListener("focus", beiFokus);
  }, []);

  const liste = projekte.value;
  const stand = projekteStand.value;
  const aktiv = projekt.value;
  return (
    <>
      <Sec titel="Projekte">
        <Liste>
          {liste.map((p) => (
            <Li
              key={p.id}
              titel={p.name || "Ohne Namen"}
              n={anzahl(p.saves.length, "Stand", "Stände")}
              an={p.id === aktiv?.id}
              onClick={() => waehleProjekt(p.id)}
            />
          ))}
        </Liste>
        {liste.length === 0 ? (
          <Klein>
            {stand === "ja" ? "Noch kein Projekt." : stand === "fehler" ? "Die Projekte konnten nicht geladen werden." : "Projekte werden geladen …"}
          </Klein>
        ) : null}
      </Sec>
      <Sec>
        <Reihe>
          <Knopf art="pri" onClick={neuesProjekt}>
            Neues Projekt
          </Knopf>
          <Knopf onClick={importieren}>Importieren</Knopf>
        </Reihe>
        <Klein style="margin-top:10px">Import und Export laufen über eine JSON-Datei.</Klein>
      </Sec>
    </>
  );
}

/**
 * Mittlere Spalte: oben die beiden einklappbaren Bereiche (Änderungsprotokoll, Prüfliste), darunter
 * das gewählte Projekt. Projektbezogene Punkte und Links gelten für den angeklickten Speicherstand,
 * sonst für den neuesten des gewählten Projekts.
 */
function Mitte() {
  const p = projekt.value;
  const s = save.value ?? p?.saves[0] ?? null;
  return (
    <>
      <StartBereiche projektId={p?.id ?? null} projektName={p ? p.name || "Ohne Namen" : null} saveId={s?.id ?? null} saveName={s ? s.name || "Ohne Namen" : null} />
      <ProjektMitte />
    </>
  );
}

function ProjektMitte() {
  const p = projekt.value;
  const stand = projekteStand.value;
  if (!p) {
    return (
      <div class="card sec">
        {stand === "fehler" ? (
          <>
            <h1>Der Server ist nicht erreichbar</h1>
            <Klein>{projekteFehler.value}</Klein>
            <Reihe style="margin-top:12px">
              <Knopf onClick={() => void ladeProjekte()}>Erneut versuchen</Knopf>
            </Reihe>
          </>
        ) : stand === "ja" ? (
          <>
            <h1>Noch kein Projekt</h1>
            <Klein>Lege links ein neues Projekt an oder importiere eine Projektdatei.</Klein>
          </>
        ) : (
          <h1>Projekte werden geladen …</h1>
        )}
      </div>
    );
  }
  const neuester = p.saves[0];
  const gewaehlt = save.value;
  return (
    <>
      <div class="card">
        <div class="ctx">
          <div>
            <h1>{p.name || "Ohne Namen"}</h1>
            <p class="cap">{p.description || "Ohne Beschreibung"}</p>
          </div>
          <Reihe style="margin-left:auto">
            <Knopf art="pri" disabled={!neuester} onClick={() => oeffne(p, gewaehlt)} title={neuester ? undefined : "Erst einen Speicherstand anlegen"}>
              Öffnen
            </Knopf>
          </Reihe>
        </div>
        <div class="stats">
          <div>
            <h3>Speicherstände</h3>
            <b>{p.saves.length}</b>
          </div>
          <div>
            <h3>Zuletzt geändert</h3>
            <b style="font-size:calc(15px*var(--fs));line-height:30px">{fmtDatum(p.updatedAt) || "nie"}</b>
          </div>
          <div>
            <h3>Geändert von</h3>
            <b style="font-size:calc(15px*var(--fs));line-height:30px">{p.updatedBy || "–"}</b>
          </div>
          <div>
            <h3>Bauteile im neuesten Stand</h3>
            <b>{neuester ? neuester.elementCount : "–"}</b>
          </div>
        </div>
      </div>
      <div class="card stage st-staende">
        <div class="ctx">
          <h2>Speicherstände</h2>
          <span class="cap">Ein Stand hält das ganze Projekt fest. Geöffnet wird immer ein Stand; Änderungen darin speichern sich selbst.</span>
        </div>
        {p.saves.length === 0 ? (
          <Sec>
            <p>Noch kein Speicherstand.</p>
            <Reihe style="margin-top:10px">
              <Knopf onClick={() => neuerSave(p)}>Neuer Speicherstand</Knopf>
            </Reihe>
          </Sec>
        ) : (
          <div class="scroll tw">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Geändert am</th>
                  <th>Geändert von</th>
                  <th>Notiz</th>
                  <th>
                    <span class="cap" style="position:absolute;clip-path:inset(50%)">Aktion</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {p.saves.map((s) => (
                  <tr
                    key={s.id}
                    class={s.id === gewaehlt?.id ? "on" : ""}
                    tabIndex={0}
                    aria-selected={s.id === gewaehlt?.id}
                    onClick={() => waehleProjekt(p.id, s.id)}
                    onDblClick={() => oeffne(p, s)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        waehleProjekt(p.id, s.id);
                      }
                    }}
                  >
                    <td>{s.name || "Ohne Namen"}</td>
                    <td>{fmtDatum(s.updatedAt)}</td>
                    <td>{s.updatedBy}</td>
                    <td class="cap">{s.note}</td>
                    <td class="r">
                      <Knopf
                        klein
                        label={`Speicherstand ${s.name} öffnen`}
                        onClick={(e) => {
                          e.stopPropagation();
                          oeffne(p, s);
                        }}
                      >
                        Öffnen
                      </Knopf>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function Rechts() {
  const p = projekt.value;
  if (!p) {
    return (
      <P art="Projekt" titel="Nichts ausgewählt">
        <Klein>Wähle links ein Projekt oder lege eines an.</Klein>
      </P>
    );
  }
  const s = save.value;
  if (s) {
    return (
      <P
        key={s.id}
        art="Speicherstand"
        titel={s.name || "Ohne Namen"}
        aktionen={
          <>
            <Knopf art="pri" voll onClick={() => oeffne(p, s)}>
              Öffnen
            </Knopf>
            <Knopf voll onClick={() => saveDuplizieren(p, s)}>
              Duplizieren
            </Knopf>
            <Knopf voll onClick={() => tu(() => api.speicherstandHerunterladen(p.name, s))}>
              Exportieren
            </Knopf>
            <Knopf voll onClick={() => saveLoeschen(p, s)}>
              Löschen
            </Knopf>
            <Knopf voll onClick={() => waehleProjekt(p.id)}>
              Zurück zum Projekt
            </Knopf>
          </>
        }
      >
        <F label="Name" value={s.name} maxLength={120} onCommit={nameCommit((name) => void saveAendern(s, { name }))} />
        <F label="Notiz" value={s.note} maxLength={500} onCommit={(t) => void saveAendern(s, { note: t.trim() })} />
        <F label="Angelegt" value={fmtDatum(s.createdAt)} readOnly />
        <F label="Geändert" value={fmtDatum(s.updatedAt)} readOnly />
        <F label="Geändert von" value={s.updatedBy} readOnly />
        <F label="Bauteile" value={String(s.elementCount)} readOnly />
      </P>
    );
  }
  return (
    <P
      key={p.id}
      art="Projekt"
      titel={p.name || "Ohne Namen"}
      aktionen={
        <>
          <Knopf art="pri" voll disabled={!p.saves[0]} onClick={() => oeffne(p, null)}>
            Öffnen
          </Knopf>
          <Knopf voll onClick={() => neuerSave(p)} title="Legt einen leeren Speicherstand an. Eine Kopie entsteht über „Duplizieren“ am Speicherstand.">
            Neuer Speicherstand
          </Knopf>
          <Knopf voll onClick={() => projektDuplizieren(p)}>
            Duplizieren
          </Knopf>
          <Knopf voll onClick={() => tu(() => api.projektHerunterladen(p))}>
            Exportieren
          </Knopf>
          <Knopf voll onClick={() => projektLoeschen(p)}>
            Löschen
          </Knopf>
        </>
      }
    >
      <F label="Name" value={p.name} maxLength={120} onCommit={nameCommit((name) => void projektAendern(p, { name }))} />
      <F label="Beschreibung" value={p.description} maxLength={500} onCommit={(t) => void projektAendern(p, { description: t.trim() })} />
      <F label="Speicherstände" value={String(p.saves.length)} readOnly />
      <F label="Angelegt" value={fmtDatum(p.createdAt)} readOnly />
      <F label="Geändert" value={fmtDatum(p.updatedAt)} readOnly />
      <F label="Geändert von" value={p.updatedBy} readOnly />
      <Klein>„Öffnen“ öffnet den neuesten Speicherstand. Einen bestimmten wählst du in der Tabelle.</Klein>
    </P>
  );
}

export const startAnsicht: Ansicht = { id: "start", titel: "Projekte", Links, Mitte, Rechts };
