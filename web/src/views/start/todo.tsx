import { computed, signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { sortiereTodos, TODO_TEXT_MAX, type TodoAenderung, type TodoDto } from "../../../../shared/todo.ts";
import * as api from "../../api.ts";
import { anzahl, bestaetige, Chip, Eingabe, fmtDatum, Klein, Knopf, toastFehler } from "../../ui/index.ts";

/**
 * To-do der Startseite: kleine Punkte notieren und später abarbeiten. Gemeinsam für alle,
 * gespeichert auf dem Server (shared/todo.ts). Neu laden beim Betreten der Startseite und
 * wenn das Fenster wieder in den Vordergrund kommt.
 */

const liste = signal<TodoDto[]>([]);
const stand = signal<"nein" | "laedt" | "ja" | "fehler">("nein");
const fehler = signal("");
const erledigteZeigen = signal(false);

const offene = computed(() => liste.value.filter((t) => !t.erledigt));
const erledigte = computed(() => liste.value.filter((t) => t.erledigt));

async function lade(): Promise<void> {
  if (stand.peek() !== "ja") stand.value = "laedt";
  try {
    liste.value = await api.listTodos();
    stand.value = "ja";
    fehler.value = "";
  } catch (e) {
    fehler.value = api.fehlerText(e);
    if (stand.peek() !== "ja") stand.value = "fehler";
  }
}

function ersetze(t: TodoDto): void {
  liste.value = sortiereTodos([...liste.peek().filter((x) => x.id !== t.id), t]);
}

async function neu(text: string): Promise<boolean> {
  const t = text.trim();
  if (!t) return false;
  try {
    ersetze(await api.createTodo(t));
    return true;
  } catch (e) {
    toastFehler(e);
    return false;
  }
}

async function aendere(id: string, aenderung: TodoAenderung): Promise<void> {
  try {
    ersetze(await api.updateTodo(id, aenderung));
  } catch (e) {
    toastFehler(e);
    void lade();
  }
}

async function loesche(t: TodoDto): Promise<void> {
  try {
    await api.deleteTodo(t.id);
    liste.value = liste.peek().filter((x) => x.id !== t.id);
  } catch (e) {
    toastFehler(e);
    void lade();
  }
}

async function loescheErledigte(): Promise<void> {
  const n = erledigte.peek().length;
  const ja = await bestaetige({ titel: `${anzahl(n, "erledigten Punkt", "erledigte Punkte")} löschen?`, text: "Das lässt sich nicht rückgängig machen.", ok: "Löschen" });
  if (!ja) return;
  try {
    await api.deleteErledigteTodos();
    liste.value = liste.peek().filter((x) => !x.erledigt);
  } catch (e) {
    toastFehler(e);
  }
}

export function TodoZaehler() {
  if (stand.value === "fehler") return <Chip punkt="bad">nicht geladen</Chip>;
  if (stand.value !== "ja") return <span class="cap">wird geladen …</span>;
  const n = offene.value.length;
  return (
    <>
      {n > 0 ? <Chip punkt="warn">{n} offen</Chip> : <Chip>nichts offen</Chip>}
      {erledigte.value.length > 0 ? <Chip>{erledigte.value.length} erledigt</Chip> : null}
    </>
  );
}

/** Eingabezeile für einen neuen Punkt: Enter notiert, das Feld bleibt für den nächsten. */
function NeuerPunkt() {
  const [text, setText] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const absenden = async () => {
    if (laeuft || !text.trim()) return;
    setLaeuft(true);
    if (await neu(text)) setText("");
    setLaeuft(false);
  };
  return (
    <form
      class="st-leiste st-todo-neu"
      onSubmit={(e) => {
        e.preventDefault();
        void absenden();
      }}
    >
      <span class="in">
        <input
          value={text}
          maxLength={TODO_TEXT_MAX}
          placeholder="Neuer Punkt … (Enter notiert)"
          aria-label="Neuer To-do-Punkt"
          onInput={(e) => setText(e.currentTarget.value)}
        />
      </span>
      <Knopf art="pri" klein type="submit" disabled={laeuft || !text.trim()}>
        Notieren
      </Knopf>
    </form>
  );
}

function Punkt(p: { t: TodoDto }) {
  const { t } = p;
  const [bearbeiten, setBearbeiten] = useState(false);
  const zeile = useRef<HTMLLIElement>(null);
  // Beim Öffnen gleich ins Feld (der Knopf behielte sonst den Fokus).
  useEffect(() => {
    if (bearbeiten) zeile.current?.querySelector<HTMLInputElement>(".in input")?.focus();
  }, [bearbeiten]);
  return (
    <li ref={zeile} class={"st-punkt st-todo" + (t.erledigt ? " zu" : "")}>
      <input
        type="checkbox"
        class="st-haken"
        checked={t.erledigt}
        aria-label={`${t.text} – ${t.erledigt ? "wieder öffnen" : "als erledigt abhaken"}`}
        title={t.erledigt ? "Erledigt – Haken entfernen öffnet den Punkt wieder" : "Als erledigt abhaken"}
        onChange={(e) => void aendere(t.id, { erledigt: e.currentTarget.checked })}
      />
      {bearbeiten ? (
        <Eingabe
          value={t.text}
          label="Text des Punkts"
          maxLength={TODO_TEXT_MAX}
          autoFocus
          onCommit={(text) => {
            setBearbeiten(false);
            if (text.trim() && text.trim() !== t.text) void aendere(t.id, { text: text.trim() });
          }}
        />
      ) : (
        <span class="st-titel st-todo-text" title="Doppelklick zum Ändern" onDblClick={() => setBearbeiten(true)}>
          {t.text}
        </span>
      )}
      <span class="st-todo-knoepfe">
        <Knopf klein onClick={() => setBearbeiten(!bearbeiten)} label={`${t.text} ${bearbeiten ? "fertig" : "ändern"}`}>
          {bearbeiten ? "Fertig" : "Ändern"}
        </Knopf>
        <Knopf klein onClick={() => void loesche(t)} label={`${t.text} löschen`}>
          Löschen
        </Knopf>
      </span>
      <div class="st-stand">
        <span>
          notiert von {t.von} am {fmtDatum(t.am)}
          {t.erledigt && t.erledigt_von ? ` · erledigt von ${t.erledigt_von}${t.erledigt_am ? ` am ${fmtDatum(t.erledigt_am)}` : ""}` : ""}
        </span>
      </div>
    </li>
  );
}

export function TodoInhalt() {
  useEffect(() => {
    void lade();
    const sichtbar = () => {
      if (document.visibilityState === "visible") void lade();
    };
    document.addEventListener("visibilitychange", sichtbar);
    return () => document.removeEventListener("visibilitychange", sichtbar);
  }, []);
  const offen = offene.value;
  const zu = erledigte.value;
  return (
    <>
      <NeuerPunkt />
      {stand.value === "fehler" ? <Klein>To-do konnte nicht geladen werden: {fehler.value}</Klein> : null}
      {offen.length === 0 && stand.value === "ja" ? <p class="st-leer">Nichts offen. Oben einen Punkt notieren.</p> : null}
      {offen.length > 0 ? (
        <ul class="st-liste" aria-label="Offene To-do-Punkte">
          {offen.map((t) => (
            <Punkt key={t.id} t={t} />
          ))}
        </ul>
      ) : null}
      {zu.length > 0 ? (
        <div class="st-leiste">
          <Knopf klein onClick={() => (erledigteZeigen.value = !erledigteZeigen.value)}>
            {erledigteZeigen.value ? "Erledigte ausblenden" : `Erledigte zeigen (${zu.length})`}
          </Knopf>
          {erledigteZeigen.value ? (
            <Knopf klein onClick={() => void loescheErledigte()}>
              Erledigte löschen
            </Knopf>
          ) : null}
        </div>
      ) : null}
      {erledigteZeigen.value && zu.length > 0 ? (
        <ul class="st-liste" aria-label="Erledigte To-do-Punkte">
          {zu.map((t) => (
            <Punkt key={t.id} t={t} />
          ))}
        </ul>
      ) : null}
    </>
  );
}
