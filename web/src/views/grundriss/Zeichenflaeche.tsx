import { computed, signal, type Signal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef } from "preact/hooks";
import type { Vec } from "../../../../shared/sketch/geometry.ts";
import { passeEin, radFaktor, rasterSchritt, STANDARD_KAMERA, verschiebe, zoomeAuf, zuModell } from "./kamera.ts";
import type { Box, Groesse, Kamera } from "./kamera.ts";

/**
 * Zeichenfläche: ein SVG mit Kamera. Wiederverwendbar für Grundriss, Raumflächen
 * und Installation.
 *
 * - Der Inhalt (`children`) steht in Modellkoordinaten (cm, y nach unten) in
 *   einer transformierten Gruppe. Strichstärken hält CSS in Bildschirmgröße
 *   (`vector-effect: non-scaling-stroke` in der Klasse `.zf-modell *`); Schrift
 *   und Griffe teilt der Inhalt selbst durch `ansicht.zoom.value` (siehe `Fest`).
 * - Mausrad zoomt auf den Cursor; mittlere Taste oder Leertaste + Ziehen verschiebt,
 *   mit `linksSchiebt` auch die linke Taste allein (reine Ansicht ohne Werkzeug).
 * - Zeiger-Ereignisse der linken Taste gehen mit Modellkoordinaten an den Aufrufer.
 *   Die rechte Taste (und die Menütaste bzw. Umschalt+F10) ruft `onKontextmenue`; das
 *   Menü des Browsers bleibt aus. Während die linke Taste gedrückt ist, hält die Fläche den
 *   Zeiger fest; welches Element getroffen wurde, steht deshalb nur beim
 *   Drücken in `ev.target`.
 * - Ein kurzer Druck auf die Leertaste ohne Ziehen ruft `onLeertaste`.
 */

export interface Ansicht {
  kamera: Signal<Kamera>;
  /** Größe der Fläche in Pixeln; 0 × 0, solange sie nicht angezeigt wird. */
  groesse: Signal<Groesse>;
  /** Pixel je cm (ändert sich nur beim Zoomen, nicht beim Verschieben). */
  zoom: Signal<number>;
}

/** Zustand einer Zeichenfläche anlegen (als Modul-Signal der Ansicht halten). */
export function erzeugeAnsicht(start: Kamera = STANDARD_KAMERA): Ansicht {
  const kamera = signal<Kamera>(start);
  return { kamera, groesse: signal<Groesse>({ b: 0, h: 0 }), zoom: computed(() => kamera.value.zoom) };
}

/** „Alles zeigen“: Kamera so stellen, dass `box` (Modell, cm) ganz sichtbar ist. */
export function zeigeAlles(ansicht: Ansicht, box: Box | null): void {
  ansicht.kamera.value = passeEin(box, ansicht.groesse.peek());
}

export interface ZeigerInfo {
  /** Lage im Modell (cm). */
  modell: Vec;
  /** Lage auf der Fläche (Pixel). */
  bildschirm: Vec;
  ev: PointerEvent | MouseEvent;
}

export interface ZeichenflaecheProps {
  ansicht: Ansicht;
  /** Rasterweite in cm; 0 oder weggelassen = keine Rasterpunkte. */
  raster_cm?: number;
  /** Inhalt in Modellkoordinaten. */
  children?: ComponentChildren;
  /** Inhalt in Bildschirmkoordinaten über dem Modell (z. B. ein Hinweistext). */
  darueber?: ComponentChildren;
  label: string;
  /** Weitere CSS-Klassen der Fläche (neben `zf`). */
  klasse?: string;
  cursor?: string;
  /** Linke Taste + Ziehen verschiebt die Ansicht (dann kommt kein `onZeigerAb`). */
  linksSchiebt?: boolean;
  onZeigerAb?: (z: ZeigerInfo) => void;
  onZeigerBewegt?: (z: ZeigerInfo) => void;
  onZeigerAuf?: (z: ZeigerInfo) => void;
  onZeigerWeg?: () => void;
  onDoppelklick?: (z: ZeigerInfo) => void;
  onLeertaste?: () => void;
  /**
   * Rechte Maustaste. `tastatur`: mit Menütaste/Umschalt+F10 geöffnet – dann steht der Zeiger
   * an seiner letzten Lage über der Fläche (sonst in der Mitte) und `ev.target` ist die Fläche selbst.
   */
  onKontextmenue?: (z: ZeigerInfo, tastatur: boolean) => void;
}

/** Tippt gerade jemand in ein Feld? Dann gehören Tasten nicht der Zeichenfläche. */
export function tipptInFeld(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

export function Zeichenflaeche(p: ZeichenflaecheProps) {
  const svg = useRef<SVGSVGElement>(null);
  const { kamera, groesse } = p.ansicht;
  const props = useRef(p);
  props.current = p;
  const rasterId = useMemo(() => "zf-raster-" + Math.random().toString(36).slice(2, 8), []);

  // Leertaste und Verschieben
  const leertaste = useRef({ unten: false, gezogen: false });
  const schieben = useRef<{ x: number; y: number; zeiger: number } | null>(null);
  const greift = useMemo(() => signal(false), []);
  // Letzte Zeigerlage über der Fläche (Bildschirm), für ein mit der Tastatur geöffnetes Menü.
  const letzteLage = useRef<{ x: number; y: number } | null>(null);

  const info = (ev: PointerEvent | MouseEvent): ZeigerInfo => {
    const r = svg.current!.getBoundingClientRect();
    const bildschirm = { x: ev.clientX - r.left, y: ev.clientY - r.top };
    return { bildschirm, modell: zuModell(kamera.peek(), bildschirm), ev };
  };

  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const messe = () => {
      const r = el.getBoundingClientRect();
      const g = groesse.peek();
      if (Math.abs(g.b - r.width) > 0.5 || Math.abs(g.h - r.height) > 0.5) groesse.value = { b: r.width, h: r.height };
    };
    messe();
    const beobachter = new ResizeObserver(messe);
    beobachter.observe(el);

    const rad = (ev: WheelEvent) => {
      ev.preventDefault();
      const r = el.getBoundingClientRect();
      const d = ev.deltaMode === 1 ? ev.deltaY * 32 : ev.deltaY;
      kamera.value = zoomeAuf(kamera.peek(), { x: ev.clientX - r.left, y: ev.clientY - r.top }, radFaktor(d));
    };
    el.addEventListener("wheel", rad, { passive: false });

    const tasteAb = (ev: KeyboardEvent) => {
      // Menütaste bzw. Umschalt+F10: Kontextmenü, solange der Fokus auf der Fläche oder auf keinem Bedienelement liegt.
      if (ev.key === "ContextMenu" || (ev.key === "F10" && ev.shiftKey)) {
        const f = document.activeElement;
        // Ohne eigenes Menü übernimmt der Verteiler des Rahmens (shell/rechtsklick.ts).
        if (props.current.onKontextmenue && (f === el || f === document.body || f === null)) {
          ev.preventDefault();
          menueRef.current(null);
        }
        return;
      }
      if (ev.key !== " " || ev.ctrlKey || ev.metaKey || ev.altKey || tipptInFeld()) return;
      // Sonst rollt die Seite oder der zuletzt geklickte Knopf wird noch einmal ausgelöst.
      ev.preventDefault();
      if (!ev.repeat) {
        leertaste.current = { unten: true, gezogen: false };
        greift.value = true;
      }
    };
    const tasteAuf = (ev: KeyboardEvent) => {
      if (ev.key !== " " || !leertaste.current.unten) return;
      ev.preventDefault();
      const gezogen = leertaste.current.gezogen;
      leertaste.current = { unten: false, gezogen: false };
      greift.value = false;
      if (!gezogen) props.current.onLeertaste?.();
    };
    const verloren = () => {
      leertaste.current = { unten: false, gezogen: false };
      greift.value = false;
    };
    addEventListener("keydown", tasteAb);
    addEventListener("keyup", tasteAuf);
    addEventListener("blur", verloren);
    return () => {
      beobachter.disconnect();
      el.removeEventListener("wheel", rad);
      removeEventListener("keydown", tasteAb);
      removeEventListener("keyup", tasteAuf);
      removeEventListener("blur", verloren);
    };
  }, []);

  const ab = (ev: PointerEvent) => {
    const el = svg.current;
    if (!el) return;
    if (ev.button === 1 || (ev.button === 0 && (leertaste.current.unten || props.current.linksSchiebt))) {
      ev.preventDefault();
      schieben.current = { x: ev.clientX, y: ev.clientY, zeiger: ev.pointerId };
      leertaste.current.gezogen = leertaste.current.unten;
      greift.value = true;
      el.setPointerCapture(ev.pointerId);
      return;
    }
    if (ev.button !== 0) return;
    // Ein Feld, in dem noch getippt wird, übernimmt so seinen Wert, bevor gezeichnet wird.
    if (tipptInFeld()) (document.activeElement as HTMLElement).blur();
    const z = info(ev);
    el.setPointerCapture(ev.pointerId);
    props.current.onZeigerAb?.(z);
  };
  const bewegt = (ev: PointerEvent) => {
    letzteLage.current = { x: ev.clientX, y: ev.clientY };
    const s = schieben.current;
    if (s && s.zeiger === ev.pointerId) {
      kamera.value = verschiebe(kamera.peek(), ev.clientX - s.x, ev.clientY - s.y);
      schieben.current = { ...s, x: ev.clientX, y: ev.clientY };
      return;
    }
    props.current.onZeigerBewegt?.(info(ev));
  };
  const auf = (ev: PointerEvent) => {
    const el = svg.current;
    if (el?.hasPointerCapture(ev.pointerId)) el.releasePointerCapture(ev.pointerId);
    const s = schieben.current;
    if (s && s.zeiger === ev.pointerId) {
      schieben.current = null;
      greift.value = leertaste.current.unten;
      return;
    }
    if (ev.button === 0) props.current.onZeigerAuf?.(info(ev));
  };

  /** Kontextmenü melden; ohne Mausereignis (Tastatur) an der letzten Zeigerlage über der Fläche, sonst in der Mitte. */
  const menue = (ev: MouseEvent | null) => {
    const el = svg.current;
    if (!el || !props.current.onKontextmenue || schieben.current) return;
    if (ev) {
      props.current.onKontextmenue(info(ev), false);
      return;
    }
    const r = el.getBoundingClientRect();
    const l = letzteLage.current;
    const drin = l && l.x >= r.left && l.x <= r.right && l.y >= r.top && l.y <= r.bottom;
    const x = drin ? l.x : r.left + r.width / 2;
    const y = drin ? l.y : r.top + r.height / 2;
    props.current.onKontextmenue(info(new MouseEvent("contextmenu", { clientX: x, clientY: y })), true);
  };

  const menueRef = useRef(menue);
  menueRef.current = menue;

  const transform = useMemo(() => computed(() => `translate(${kamera.value.tx} ${kamera.value.ty}) scale(${kamera.value.zoom})`), []);
  const raster = p.raster_cm ?? 0;
  const schritt = useMemo(() => computed(() => rasterSchritt(kamera.value.zoom, raster)), [raster]);
  const radius = useMemo(() => computed(() => 1.25 / kamera.value.zoom), []);
  const cursor = greift.value || p.linksSchiebt ? (schieben.current ? "grabbing" : "grab") : (p.cursor ?? "default");

  return (
    <svg
      ref={svg}
      class={"zf" + (p.klasse ? " " + p.klasse : "")}
      role="img"
      aria-label={p.label}
      tabIndex={0}
      style={{ cursor }}
      onPointerDown={ab}
      onPointerMove={bewegt}
      onPointerUp={auf}
      onPointerCancel={auf}
      onPointerLeave={() => {
        letzteLage.current = null;
        props.current.onZeigerWeg?.();
      }}
      onDblClick={(ev) => {
        if (!leertaste.current.unten) props.current.onDoppelklick?.(info(ev));
      }}
      onContextMenu={(ev) => {
        // Nach dem Verschieben der Ansicht kein Menü. Ohne `onKontextmenue` bleibt das Ereignis
        // für den Verteiler des Rahmens (Einträge der Ansicht und des Rahmens).
        if (schieben.current) {
          ev.preventDefault();
          return;
        }
        if (!props.current.onKontextmenue) return;
        ev.preventDefault();
        // Maus: button 2. Menütaste/Umschalt+F10 (falls der Browser sie als contextmenu meldet): button 0.
        menue(ev.button === 2 ? ev : null);
      }}
      onAuxClick={(ev) => ev.preventDefault()}
    >
      {raster > 0 ? (
        <>
          <defs>
            <pattern id={rasterId} width={schritt} height={schritt} patternUnits="userSpaceOnUse" patternTransform={transform}>
              <circle class="grid-dot" cx={0} cy={0} r={radius} />
              <circle class="grid-dot" cx={schritt} cy={0} r={radius} />
              <circle class="grid-dot" cx={0} cy={schritt} r={radius} />
              <circle class="grid-dot" cx={schritt} cy={schritt} r={radius} />
            </pattern>
          </defs>
          <rect class="zf-raster" x="0" y="0" width="100%" height="100%" fill={`url(#${rasterId})`} />
        </>
      ) : null}
      <g class="zf-modell" transform={transform}>
        {p.children}
      </g>
      {p.darueber}
    </svg>
  );
}

/**
 * Inhalt in fester Bildschirmgröße an einer Modellstelle: Innerhalb gelten
 * Pixel (z. B. Schriftgröße 12), unabhängig vom Zoom. `winkel` dreht um die Stelle.
 */
export function Fest(p: { x: number; y: number; zoom: number; winkel?: number; children: ComponentChildren; class?: string }) {
  const k = 1 / p.zoom;
  return (
    <g class={p.class} transform={`translate(${p.x} ${p.y})${p.winkel ? ` rotate(${p.winkel})` : ""} scale(${k})`}>
      {p.children}
    </g>
  );
}
