import * as api from "../api.ts";
import { findeProjekt, findeSave, ladeProjekte } from "../projekte.ts";
import { geheZu, geheZurStartseite, imProjekt, PROJEKT_REITER, route } from "../state.ts";
import * as sync from "../sync.ts";
import { Chip, fmtDatum, Knopf, toast, toastFehler } from "../ui/index.ts";
import { ANSICHTEN } from "../views/index.ts";

const STATUS_TEXT = { verbunden: "Verbunden", verbindet: "Verbindet …", getrennt: "Getrennt" } as const;
const STATUS_TITEL = {
  verbunden: "Änderungen werden sofort gespeichert und kommen live bei den anderen an.",
  verbindet: "Die Verbindung zum Server wird aufgebaut.",
  getrennt: "Keine Verbindung zum Server. Es wird von selbst neu verbunden; deine Änderungen gehen danach raus.",
} as const;

/** Kopie des geöffneten Speicherstands anlegen – der Zwischenstand bleibt so erhalten. */
async function standFesthalten(projektId: string, saveId: string, name: string): Promise<void> {
  try {
    const kopie = await api.createSave(projektId, {
      name: `${name} – festgehalten ${fmtDatum(new Date().toISOString())}`,
      fromSaveId: saveId,
    });
    await ladeProjekte();
    toast(`Kopie „${kopie.name}“ angelegt. Du arbeitest weiter in „${name}“.`, 5000);
  } catch (e) {
    toastFehler(e);
  }
}

/** Kopfzeile: Haus-Knopf, Pfad, Reiter, rechts Status und Anwesende bzw. die Knöpfe der Startseite. */
export function Kopf() {
  const r = route.value;
  const drin = imProjekt.value;
  const projekt = findeProjekt(r.projektId);
  const save = findeSave(r.saveId);
  const status = sync.status.value;
  const andere = sync.peers.value;
  const ich = sync.self.value;
  const offeneAenderungen = sync.ausstehend.value;

  return (
    <header id="top">
      <button type="button" class="brand" aria-label="Zur Startseite" title="Zur Startseite" onClick={geheZurStartseite}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 11.5 12 4l9 7.5M6 10v10h12V10M10 20v-6h4v6" />
        </svg>
      </button>

      <nav id="crumbs" aria-label="Pfad">
        {r.ansicht === "start" ? (
          <b aria-current="page">Projekte</b>
        ) : (
          <>
            <button type="button" onClick={geheZurStartseite}>
              Projekte
            </button>
            <span aria-hidden="true">›</span>
            {drin ? (
              <>
                <b title={projekt?.name}>{projekt?.name ?? "Projekt"}</b>
                <Chip punkt title="Geöffneter Speicherstand">
                  {save?.name ?? "Speicherstand"}
                </Chip>
              </>
            ) : (
              <b aria-current="page">{r.ansicht === "bibliothek" ? "Materialbibliothek" : ANSICHTEN[r.ansicht].titel}</b>
            )}
          </>
        )}
      </nav>

      {drin ? (
        <nav id="tabs" aria-label="Bereiche">
          {PROJEKT_REITER.map((id) => (
            <button
              key={id}
              type="button"
              class={r.ansicht === id ? "on" : ""}
              aria-current={r.ansicht === id ? "page" : undefined}
              onClick={() => geheZu(id)}
            >
              {ANSICHTEN[id].titel}
            </button>
          ))}
        </nav>
      ) : null}

      <div id="topact">
        {r.ansicht === "start" ? (
          <>
            <Knopf onClick={() => geheZu("bibliothek")}>Materialbibliothek</Knopf>
            <Knopf onClick={() => geheZu("einstellungen")}>Einstellungen</Knopf>
          </>
        ) : null}
        {drin ? (
          <>
            <span role="status" aria-label="Verbindung" style="display:inline-flex">
              <Chip
                punkt={status === "verbunden" ? true : status === "verbindet" ? "warn" : "bad"}
                title={STATUS_TITEL[status] + (offeneAenderungen ? ` Noch nicht bestätigt: ${offeneAenderungen}.` : "")}
              >
                {STATUS_TEXT[status]}
                {offeneAenderungen && status !== "verbunden" ? ` · ${offeneAenderungen} offen` : ""}
              </Chip>
            </span>
            {ich ? (
              <Chip class="peer" farbe={ich.color} title="Das bist du. Mit dieser Farbe sehen die anderen deine Auswahl.">
                {ich.name} (du)
              </Chip>
            ) : null}
            {andere.map((p) => (
              <Chip
                key={p.clientId}
                class="peer"
                farbe={p.color}
                title={`${p.name} arbeitet gerade in diesem Speicherstand${p.selection.length ? ` und hat ${p.selection.length === 1 ? "1 Bauteil" : p.selection.length + " Bauteile"} ausgewählt` : ""}.`}
              >
                {p.name}
              </Chip>
            ))}
            {r.projektId && r.saveId ? (
              <Knopf
                art="pri"
                title="Legt eine Kopie des jetzigen Stands an. Du arbeitest im geöffneten Stand weiter."
                onClick={() => void standFesthalten(r.projektId!, r.saveId!, save?.name ?? "Stand")}
              >
                Stand festhalten
              </Knopf>
            ) : null}
          </>
        ) : null}
      </div>
    </header>
  );
}
