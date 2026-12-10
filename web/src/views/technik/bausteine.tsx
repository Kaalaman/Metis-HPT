import type { ComponentChildren } from "preact";
import { fmt } from "../../ui/index.ts";

/** Kleine gemeinsame Bausteine der Technik-Teilbereiche. */

/** Zahl mit Einheit oder ein Strich, wenn sie fehlt. */
export function wert(n: number | null | undefined, nachkomma: number, einheit = ""): string {
  if (n == null) return "–";
  return fmt(n, nachkomma) + (einheit ? " " + einheit : "");
}

/** Karte „Überschlag, kein Nachweis“ mit der Liste dessen, was nicht enthalten ist. */
export function Grenzen(p: { hinweis: string; nichtEnthalten: readonly string[]; children?: ComponentChildren }) {
  return (
    <div class="card tk-k">
      <div class="tk-grenzen">
        <p class="tk-warn">{p.hinweis}</p>
        {p.children}
        <p class="cap">Nicht enthalten: {p.nichtEnthalten.join(" · ")}.</p>
      </div>
    </div>
  );
}

/** Kopf einer Tabellenkarte. */
export function Tabelle(p: { titel: string; unter?: ComponentChildren; class?: string; children: ComponentChildren }) {
  return (
    <div class="card tk-k">
      <div class="ctx">
        <h2>{p.titel}</h2>
        {p.unter ? <span class="cap">{p.unter}</span> : null}
      </div>
      <div class="tw">
        <table class={"tk-tab" + (p.class ? " " + p.class : "")}>{p.children}</table>
      </div>
    </div>
  );
}

/** Liste fehlender Eingaben in einer Tabellenzelle. */
export function Fehlt(p: { liste: readonly string[] }) {
  if (p.liste.length === 0) return null;
  return (
    <div class="tk-fehlt">
      {p.liste.map((t, i) => (
        <div key={i}>{t}</div>
      ))}
    </div>
  );
}

export function Leer(p: { children: ComponentChildren }) {
  return (
    <div class="card tk-k">
      <div class="tk-leer">{p.children}</div>
    </div>
  );
}
