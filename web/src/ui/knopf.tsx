import type { ComponentChildren } from "preact";

export interface KnopfProps {
  children: ComponentChildren;
  onClick?: (e: MouseEvent) => void;
  /** "pri" = Hauptaktion (dunkel gefüllt). */
  art?: "pri";
  /** Kleiner Knopf (.sm). */
  klein?: boolean;
  /** Volle Breite (.full), für die Aktionen unten in der Eigenschaften-Spalte. */
  voll?: boolean;
  disabled?: boolean;
  title?: string;
  type?: "button" | "submit";
  /** Für Vorlesegeräte, wenn der sichtbare Text nicht reicht. */
  label?: string;
  class?: string;
}

/** Knopf mit den Klassen des Entwurfs (.btn, .pri, .sm, .full). */
export function Knopf(p: KnopfProps) {
  const klassen = ["btn", p.art === "pri" ? "pri" : "", p.klein ? "sm" : "", p.voll ? "full" : "", p.class ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type={p.type ?? "button"}
      class={klassen}
      onClick={p.onClick}
      disabled={p.disabled}
      title={p.title}
      aria-label={p.label}
    >
      {p.children}
    </button>
  );
}

/** Knöpfe nebeneinander (.row). */
export function Reihe(p: { children: ComponentChildren; class?: string; style?: string }) {
  return (
    <div class={"row" + (p.class ? " " + p.class : "")} style={p.style}>
      {p.children}
    </div>
  );
}
