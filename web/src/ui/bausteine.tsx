import type { ComponentChildren } from "preact";
import type { Option } from "./feld.tsx";
import { kontextBeitrag, type Handlung } from "./kontextmenue.tsx";
import type { MenueEintrag } from "./menue.ts";

/** Kleine Bausteine mit den Klassen des Entwurfs: Segment, Liste, Abschnitt, Eigenschaften-Kopf, Chip. */

/** Segment-Umschalter (.seg): genau eine Option ist aktiv. */
export function Segment<T extends string>(p: {
  optionen: readonly Option<T>[];
  wert: T | null;
  onChange: (wert: T) => void;
  /** Beschriftung der Gruppe für Vorlesegeräte. */
  label: string;
  /** Umbrechen, wenn viele Optionen (z. B. viele Geschosse). */
  umbruch?: boolean;
  class?: string;
}) {
  return (
    <div class={"seg" + (p.umbruch ? " wrap" : "") + (p.class ? " " + p.class : "")} role="group" aria-label={p.label}>
      {p.optionen.map(([k, t]) => (
        <button key={k} type="button" class={p.wert === k ? "on" : ""} aria-pressed={p.wert === k} onClick={() => p.onChange(k)}>
          {t}
        </button>
      ))}
    </div>
  );
}

/** Abschnitt einer Spalte (.sec) mit optionaler Überschrift. */
export function Sec(p: { titel?: string; children: ComponentChildren; class?: string }) {
  return (
    <div class={"sec" + (p.class ? " " + p.class : "")}>
      {p.titel ? <h3>{p.titel}</h3> : null}
      {p.children}
    </div>
  );
}

/** Liste in der linken Spalte (.list). */
export function Liste(p: { children: ComponentChildren }) {
  return <div class="list">{p.children}</div>;
}

/** Listeneintrag (.li) als Knopf: Titel links, kleine Angabe rechts. */
export function Li(p: {
  /** Titel; alternativ `children` für eigenen Inhalt. */
  titel?: string;
  /** Kleine Angabe rechts (.n), z. B. "3 Stände". */
  n?: string;
  an?: boolean;
  onClick?: () => void;
  /** Einrückung: 1 = .sub, 2 = .sub2. */
  stufe?: 0 | 1 | 2;
  /** Farbfeld vor dem Titel (CSS-Farbe). */
  farbe?: string;
  title?: string;
  children?: ComponentChildren;
  /**
   * Rechte Maustaste: Einträge dieses Eintrags für das Kontextmenü (vor denen der Ansicht).
   * Darf auch nur etwas tun (z. B. den Eintrag auswählen) und nichts zurückgeben.
   */
  kontext?: () => readonly MenueEintrag<Handlung>[] | void;
  /** Die Einträge von `kontext` ersetzen die der Ansicht (siehe `kontextBeitrag`). */
  kontextAllein?: boolean;
}) {
  const klassen = "li" + (p.an ? " on" : "") + (p.stufe === 1 ? " sub" : p.stufe === 2 ? " sub2" : "");
  const kontext = p.kontext;
  return (
    <button
      type="button"
      class={klassen}
      aria-current={p.an ? "true" : undefined}
      onClick={p.onClick}
      title={p.title}
      onContextMenu={kontext ? (ev) => kontextBeitrag(ev, kontext() ?? [], { allein: p.kontextAllein }) : undefined}
    >
      {p.farbe ? <span class="sw" style={{ background: p.farbe }} /> : null}
      {p.titel != null ? <span class="t">{p.titel}</span> : null}
      {p.children}
      {p.n != null ? <span class="n">{p.n}</span> : null}
    </button>
  );
}

/**
 * Eigenschaften-Spalte – das `P` aus dem Entwurf: Kopf mit Art und Titel,
 * darunter die Felder (`children`), unten die Aktionen.
 */
export function P(p: { art: string; titel: string; children?: ComponentChildren; aktionen?: ComponentChildren }) {
  return (
    <>
      <div class="ph">
        <span class="cap">Eigenschaften</span>
        <span class="chip">{p.art}</span>
        <h2>{p.titel}</h2>
      </div>
      <div class="pb">{p.children}</div>
      {p.aktionen ? <div class="pa">{p.aktionen}</div> : null}
    </>
  );
}

/** Chip (.chip), optional mit Punkt. `farbe` färbt den Punkt (z. B. Farbe einer Person). */
export function Chip(p: {
  children: ComponentChildren;
  punkt?: boolean | "warn" | "bad";
  farbe?: string;
  title?: string;
  class?: string;
  style?: string;
}) {
  const punkt = p.punkt || p.farbe;
  return (
    <span class={"chip" + (p.class ? " " + p.class : "")} title={p.title} style={p.style}>
      {punkt ? (
        <span
          class={"dot" + (p.punkt === "warn" ? " warn" : p.punkt === "bad" ? " bad" : "")}
          style={p.farbe ? { background: p.farbe } : undefined}
        />
      ) : null}
      {p.children}
    </span>
  );
}

/** Zeile "Bezeichnung … Wert" (.kv). */
export function Kv(p: { name: string; children: ComponentChildren }) {
  return (
    <div class="kv">
      <span>{p.name}</span>
      <span>{p.children}</span>
    </div>
  );
}

/** Hinweis im gestrichelten Rahmen (.note). */
export function Hinweis(p: { children: ComponentChildren }) {
  return <p class="note">{p.children}</p>;
}

/** Kleiner grauer Text (.cap). */
export function Klein(p: { children: ComponentChildren; style?: string }) {
  return (
    <p class="cap" style={p.style}>
      {p.children}
    </p>
  );
}

/**
 * Karte der mittleren Spalte mit Kopfzeile (.card.stage > .ctx): Pfad links, Zusatz rechts.
 * `pfad` = Teile des Pfads; der erste wird hervorgehoben. Ein Teil mit `zu` ist ein Knopf, der zu
 * dieser Stufe führt; der letzte Teil ist die aktuelle Stelle (`aria-current`) und nie ein Knopf.
 */
export type PfadTeil = string | { text: string; zu?: () => void; title?: string };

export function Karte(p: {
  pfad?: readonly PfadTeil[];
  kopf?: ComponentChildren;
  rechts?: ComponentChildren;
  children?: ComponentChildren;
  /** false = Karte wächst nicht auf die volle Höhe. */
  fuellt?: boolean;
}) {
  return (
    <div class={"card" + (p.fuellt === false ? "" : " stage")}>
      <div class="ctx">
        {p.pfad ? (
          <div class="path" role="group" aria-label="Pfad">
            {p.pfad.map((t, i) => {
              const text = typeof t === "string" ? t : t.text;
              const zu = typeof t === "string" ? undefined : t.zu;
              const letzter = i === p.pfad!.length - 1;
              const inhalt = i === 0 ? <b>{text}</b> : text;
              return (
                <>
                  {i > 0 ? <span aria-hidden="true">›</span> : null}
                  {zu && !letzter ? (
                    <button type="button" onClick={zu} title={typeof t === "string" ? undefined : (t.title ?? `Zu „${text}“`)}>
                      {inhalt}
                    </button>
                  ) : i === 0 ? (
                    <b aria-current={letzter ? "page" : undefined}>{text}</b>
                  ) : (
                    <span aria-current={letzter ? "page" : undefined}>{text}</span>
                  )}
                </>
              );
            })}
          </div>
        ) : null}
        {p.kopf}
        {p.rechts}
      </div>
      {p.children}
    </div>
  );
}
