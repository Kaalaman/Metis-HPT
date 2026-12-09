import { signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useId, useRef } from "preact/hooks";
import { Knopf } from "./knopf.tsx";

/**
 * Schwebendes Fenster über <dialog> (Fokus bleibt im Fenster, Esc bricht ab).
 * Nur für die Namenswahl und für Rückfragen – alles andere gehört in die drei Spalten.
 */
export function Dialog(p: {
  offen: boolean;
  titel: string;
  /** Esc oder Abbrechen. Fehlt die Funktion, lässt sich das Fenster nicht wegdrücken. */
  onAbbruch?: () => void;
  onSubmit?: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (p.offen && !d.open) d.showModal();
    else if (!p.offen && d.open) d.close();
  }, [p.offen]);

  return (
    <dialog
      ref={ref}
      class="dlg"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        p.onAbbruch?.();
      }}
    >
      {p.offen ? (
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            p.onSubmit?.();
          }}
        >
          <h2 id={id}>{p.titel}</h2>
          {p.children}
        </form>
      ) : null}
    </dialog>
  );
}

export interface Rueckfrage {
  titel: string;
  text?: string;
  /** Beschriftung des Bestätigen-Knopfs, Standard "OK". */
  ok?: string;
  abbrechen?: string;
}

const offen = signal<(Rueckfrage & { antwort: (ja: boolean) => void }) | null>(null);

/** Rückfrage stellen, z. B. vor dem Löschen. Liefert true bei Bestätigung. */
export function bestaetige(frage: Rueckfrage): Promise<boolean> {
  offen.value?.antwort(false);
  return new Promise((fertig) => {
    offen.value = {
      ...frage,
      antwort: (ja) => {
        offen.value = null;
        fertig(ja);
      },
    };
  });
}

/** Einmal im Rahmen einhängen. */
export function DialogHost() {
  const f = offen.value;
  const abbrechen = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Fokus auf "Abbrechen": Enter löscht nicht versehentlich.
    if (f) abbrechen.current?.focus();
  }, [f]);
  return (
    <Dialog offen={f != null} titel={f?.titel ?? ""} onAbbruch={() => f?.antwort(false)} onSubmit={() => f?.antwort(true)}>
      {f?.text ? <p>{f.text}</p> : null}
      <div class="row end">
        <button ref={abbrechen} type="button" class="btn" onClick={() => f?.antwort(false)}>
          {f?.abbrechen ?? "Abbrechen"}
        </button>
        <Knopf type="submit" art="pri">
          {f?.ok ?? "OK"}
        </Knopf>
      </div>
    </Dialog>
  );
}
