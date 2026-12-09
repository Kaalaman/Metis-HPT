import type { ComponentChildren } from "preact";
import { einstellungen, setzeEinstellungen } from "../state.ts";

/** Grenzen beim Ziehen, wie im Entwurf. */
const MIN = 150;
const maxBreite = () => Math.min(520, innerWidth * 0.4);
const begrenze = (b: number) => Math.round(Math.min(Math.max(b, MIN), maxBreite()));

/**
 * Seitenleiste (links Auswahl, rechts Eigenschaften): einklappbar, Breite per Ziehen
 * oder Pfeiltasten änderbar, Doppelklick bzw. Pos1 setzt zurück. Zustand in state.einstellungen.
 */
export function Seite(p: { seite: "l" | "r"; name: string; id: string; children: ComponentChildren }) {
  const e = einstellungen.value;
  const links = p.seite === "l";
  const offen = links ? e.linksOffen : e.rechtsOffen;
  const setzeBreite = (b: number) => setzeEinstellungen(links ? { breiteLinks: b } : { breiteRechts: b });
  const umschalten = () => setzeEinstellungen(links ? { linksOffen: !offen } : { rechtsOffen: !offen });
  const text = `${p.name} ${offen ? "einklappen" : "ausklappen"}`;

  const zieheAb = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    const griff = ev.currentTarget as HTMLElement;
    const leiste = griff.parentElement;
    if (!leiste) return;
    ev.preventDefault();
    const startX = ev.clientX;
    const startB = leiste.getBoundingClientRect().width;
    griff.classList.add("on");
    document.body.classList.add("rzing");
    const bewege = (m: PointerEvent) => setzeBreite(begrenze(startB + (m.clientX - startX) * (links ? 1 : -1)));
    const ende = () => {
      removeEventListener("pointermove", bewege);
      removeEventListener("pointerup", ende);
      removeEventListener("pointercancel", ende);
      griff.classList.remove("on");
      document.body.classList.remove("rzing");
    };
    addEventListener("pointermove", bewege);
    addEventListener("pointerup", ende);
    addEventListener("pointercancel", ende);
  };

  const taste = (ev: KeyboardEvent) => {
    const leiste = (ev.currentTarget as HTMLElement).parentElement;
    if (!leiste) return;
    const schritt = ev.key === "ArrowRight" ? 16 : ev.key === "ArrowLeft" ? -16 : 0;
    if (schritt) {
      ev.preventDefault();
      setzeBreite(begrenze(leiste.getBoundingClientRect().width + schritt * (links ? 1 : -1)));
    } else if (ev.key === "Home" || ev.key === "Enter") {
      ev.preventDefault();
      setzeBreite(0);
    }
  };

  return (
    <aside class="card" id={p.id} aria-label={p.name}>
      <button type="button" class="tgl" aria-label={text} title={text} aria-expanded={offen} onClick={umschalten}>
        {links === offen ? "‹" : "›"}
      </button>
      {offen ? (
        <>
          <div
            class="rz"
            role="separator"
            aria-orientation="vertical"
            aria-label={`Breite der Spalte ${p.name}`}
            tabIndex={0}
            title="Ziehen ändert die Breite, Doppelklick setzt zurück"
            onPointerDown={zieheAb}
            onDblClick={() => setzeBreite(0)}
            onKeyDown={taste}
          />
          <div class="sbody">{p.children}</div>
        </>
      ) : (
        <span class="vlabel">{p.name}</span>
      )}
    </aside>
  );
}
