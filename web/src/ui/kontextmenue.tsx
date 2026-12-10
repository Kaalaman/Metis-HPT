import { signal } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { aufraeumen, menueLage, naechsterPunkt, type MenueEintrag } from "./menue.ts";

/**
 * Kontextmenü der rechten Maustaste. Einmal im Rahmen einhängen (`KontextmenueHost`),
 * geöffnet wird es mit `oeffneKontextmenue` an einer Bildschirmstelle (clientX/clientY).
 *
 * Bedienung: Pfeiltasten, Pos1/Ende, Enter oder Leertaste wählt, Esc oder Tab schließt.
 * Ein Druck außerhalb, das Mausrad, ein Fensterwechsel oder eine Größenänderung schließt es;
 * der Druck außerhalb wird dabei verschluckt (er zeichnet z. B. keine Wand).
 */

export type Handlung = () => void;

interface Offen {
  x: number;
  y: number;
  eintraege: MenueEintrag<Handlung>[];
  /** Element, das den Fokus nach dem Schließen zurückbekommt. */
  zurueck: HTMLElement | null;
  /** Mit der Tastatur geöffnet: ersten Eintrag gleich markieren. */
  tastatur: boolean;
  /** Zähler: jedes Öffnen baut das Menü neu auf. */
  nr: number;
}

const offen = signal<Offen | null>(null);
let zaehler = 0;

export const kontextmenueOffen = (): boolean => offen.peek() !== null;

export function oeffneKontextmenue(x: number, y: number, eintraege: readonly MenueEintrag<Handlung>[], opt: { tastatur?: boolean } = {}): void {
  const liste = aufraeumen(eintraege);
  if (!liste.some((e) => e.art === "punkt")) {
    offen.value = null;
    return;
  }
  const aktiv = document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? (document.activeElement as HTMLElement) : null;
  offen.value = { x, y, eintraege: liste, zurueck: offen.peek()?.zurueck ?? aktiv, tastatur: !!opt.tastatur, nr: ++zaehler };
}

/**
 * Beiträge einzelner Elemente zum Rechtsklick-Menü der ganzen Oberfläche: Ein Element ruft in
 * seinem `onContextMenu` `kontextBeitrag(ev, eintraege)` auf; der Verteiler im Rahmen
 * (`shell/rechtsklick.ts`) sammelt sie beim Fenster ein – innerstes Element zuerst – und hängt
 * die Einträge der Ansicht und des Rahmens an. Wer das Menü selbst öffnet (z. B. die
 * Zeichenfläche), ruft `preventDefault()`; dann bleibt der Verteiler still.
 */
const beitraege = new WeakMap<Event, MenueEintrag<Handlung>[][]>();
const allein = new WeakSet<Event>();

/**
 * `allein`: Die Einträge beschreiben das angeklickte Element vollständig; die Einträge der Ansicht
 * (zur jetzigen Lage) entfallen dann, die des Rahmens bleiben. Für Listeneinträge, die nicht
 * schon beim Rechtsklick ausgewählt werden (z. B. weil Wählen die Ansicht wechseln würde).
 */
export function kontextBeitrag(ev: Event, eintraege: readonly MenueEintrag<Handlung>[], opt: { allein?: boolean } = {}): void {
  const liste = beitraege.get(ev) ?? [];
  liste.push([...eintraege]);
  beitraege.set(ev, liste);
  if (opt.allein) allein.add(ev);
}

export function beitraegeVon(ev: Event): { teile: MenueEintrag<Handlung>[][]; allein: boolean } {
  return { teile: beitraege.get(ev) ?? [], allein: allein.has(ev) };
}

export function schliesseKontextmenue(fokusZurueck = true): void {
  const o = offen.peek();
  if (!o) return;
  offen.value = null;
  if (fokusZurueck) o.zurueck?.focus?.({ preventScroll: true });
}

function Menue(p: { o: Offen }) {
  const { o } = p;
  const box = useRef<HTMLDivElement>(null);
  const [lage, setLage] = useState({ x: o.x, y: o.y });
  const [markiert, setMarkiert] = useState(() => (o.tastatur ? naechsterPunkt(o.eintraege, -1, 1) : -1));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setLage(menueLage({ x: o.x, y: o.y }, { b: r.width, h: r.height }, { b: innerWidth, h: innerHeight }));
    el.focus({ preventScroll: true });
  }, [o]);

  useEffect(() => {
    const druck = (ev: PointerEvent) => {
      if (box.current?.contains(ev.target as Node)) return;
      ev.stopPropagation();
      ev.preventDefault();
      schliesseKontextmenue(false);
    };
    const zu = () => schliesseKontextmenue(false);
    addEventListener("pointerdown", druck, true);
    addEventListener("wheel", zu, { capture: true, passive: true });
    addEventListener("resize", zu);
    addEventListener("blur", zu);
    return () => {
      removeEventListener("pointerdown", druck, true);
      removeEventListener("wheel", zu, true);
      removeEventListener("resize", zu);
      removeEventListener("blur", zu);
    };
  }, []);

  const waehle = (i: number) => {
    const e = o.eintraege[i];
    if (!e || e.art !== "punkt" || e.aus) return;
    schliesseKontextmenue();
    e.wert();
  };

  const taste = (ev: KeyboardEvent) => {
    // Tasten im Menü gehören nur dem Menü (nicht den Kürzeln der Zeichenfläche).
    ev.stopPropagation();
    const k = ev.key;
    if (k === "ArrowDown" || k === "ArrowUp") {
      ev.preventDefault();
      const n = naechsterPunkt(o.eintraege, markiert < 0 && k === "ArrowUp" ? 0 : markiert, k === "ArrowDown" ? 1 : -1);
      if (n >= 0) setMarkiert(n);
    } else if (k === "Home") {
      ev.preventDefault();
      setMarkiert(naechsterPunkt(o.eintraege, -1, 1));
    } else if (k === "End") {
      ev.preventDefault();
      setMarkiert(naechsterPunkt(o.eintraege, 0, -1));
    } else if (k === "Enter" || k === " ") {
      ev.preventDefault();
      waehle(markiert);
    } else if (k === "Escape") {
      ev.preventDefault();
      schliesseKontextmenue();
    } else if (k === "Tab") {
      ev.preventDefault();
      schliesseKontextmenue();
    }
  };

  return (
    <div
      ref={box}
      class="kmenue"
      role="menu"
      tabIndex={-1}
      style={{ left: `${lage.x}px`, top: `${lage.y}px` }}
      onKeyDown={taste}
      onKeyUp={(ev) => ev.stopPropagation()}
      onContextMenu={(ev) => ev.preventDefault()}
    >
      {o.eintraege.map((e, i) => {
        if (e.art === "trenner") return <div key={i} class="kmenue-trenner" role="separator" />;
        if (e.art === "titel")
          return (
            <div key={i} class="kmenue-titel" role="presentation">
              {e.text}
            </div>
          );
        return (
          <button
            key={i}
            type="button"
            role={e.haken !== undefined ? "menuitemcheckbox" : "menuitem"}
            aria-checked={e.haken !== undefined ? e.haken : undefined}
            aria-disabled={e.aus || undefined}
            tabIndex={-1}
            class={"kmenue-punkt" + (i === markiert ? " an" : "") + (e.aus ? " aus" : "") + (e.gefahr ? " gefahr" : "")}
            onPointerEnter={() => setMarkiert(e.aus ? -1 : i)}
            onClick={() => waehle(i)}
          >
            <span class="kmenue-haken">{e.haken ? "✓" : ""}</span>
            <span class="kmenue-text">{e.text}</span>
            {e.kurz ? <span class="kmenue-kurz">{e.kurz}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Einmal im Rahmen einhängen. */
export function KontextmenueHost() {
  const o = offen.value;
  return o ? <Menue key={o.nr} o={o} /> : null;
}
