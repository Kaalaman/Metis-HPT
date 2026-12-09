import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AufbauRecord, Flaechenart, MaterialRecord } from "../../../../shared/library.ts";
import { anzahl } from "../../ui/index.ts";
import "./bibliothek.css";
import { aufbauten, bibliothekStand, ladeBibliothek, materialien } from "./daten.ts";
import { FLAECHENART_NAME, istPlatte, normalisiere, passtZurSuche } from "./logik.ts";

/**
 * Suchauswahl aus der Bibliothek – auch für andere Ansichten gedacht:
 *   <MaterialAuswahl onWahl={(m) => ...} />
 *   <AufbauAuswahl flaechenart="boden" onWahl={(a) => ...} />
 * Beide laden die Bibliothek bei Bedarf selbst und zeigen nur die ersten Treffer;
 * die Suche grenzt ein.
 */

/** Schlichtes Suchfeld (.in), meldet jede Eingabe sofort. */
export function Suchfeld(p: { wert: string; onInput: (text: string) => void; label: string; placeholder?: string; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (p.autoFocus) ref.current?.focus();
  }, []);
  return (
    <span class="in bib-such">
      <input
        ref={ref}
        type="search"
        value={p.wert}
        aria-label={p.label}
        placeholder={p.placeholder ?? "Suchen …"}
        autocomplete="off"
        onInput={(e) => p.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && p.wert !== "") {
            e.stopPropagation();
            p.onInput("");
          }
        }}
      />
    </span>
  );
}

function Stand(p: { leer: string }) {
  const s = bibliothekStand.value;
  return <p class="cap">{s === "fehler" ? "Die Bibliothek konnte nicht geladen werden." : s === "ja" ? p.leer : "Bibliothek wird geladen …"}</p>;
}

export interface MaterialAuswahlProps {
  onWahl: (m: MaterialRecord) => void;
  /** Kennung des aktuell gewählten Materials (wird hervorgehoben). */
  gewaehlt?: string | null;
  /** Nur diese Materialien anbieten, z. B. nur Platten. */
  filter?: (m: MaterialRecord) => boolean;
  /** Höchstens so viele Treffer zeigen (Standard 30). */
  maxTreffer?: number;
  autoFocus?: boolean;
  label?: string;
}

/** Material über Suche (Name, Hersteller, Kategorie, Kennung) aus der Bibliothek wählen. */
export function MaterialAuswahl(p: MaterialAuswahlProps) {
  const [suche, setSuche] = useState("");
  useEffect(() => {
    void ladeBibliothek();
  }, []);
  const alle = materialien.value;
  const max = p.maxTreffer ?? 30;
  const treffer = useMemo(
    () => alle.filter((m) => (!p.filter || p.filter(m)) && passtZurSuche(m, suche)),
    [alle, suche, p.filter],
  );
  return (
    <div class="bib-wahl">
      <Suchfeld wert={suche} onInput={setSuche} label={p.label ?? "Material suchen"} placeholder="Material suchen …" autoFocus={p.autoFocus} />
      <div class="list bib-wahl-liste" role="listbox" aria-label="Treffer">
        {treffer.slice(0, max).map((m) => (
          <button
            key={m.id}
            type="button"
            role="option"
            aria-selected={m.id === p.gewaehlt}
            class={"li" + (m.id === p.gewaehlt ? " on" : "")}
            onClick={() => p.onWahl(m)}
          >
            <span class="t">
              {m.name}
              <span class="cap bib-unter">{[m.kategorie, m.hersteller].filter(Boolean).join(" · ")}</span>
            </span>
            {istPlatte(m) ? <span class="dot" title="Plattenmaterial – Verlegeplan möglich" /> : null}
          </button>
        ))}
      </div>
      {treffer.length === 0 ? (
        <Stand leer="Kein Material gefunden." />
      ) : treffer.length > max ? (
        <p class="cap">
          {max} von {treffer.length} Treffern – Suche eingrenzen.
        </p>
      ) : (
        <p class="cap">{anzahl(treffer.length, "Treffer", "Treffer")}</p>
      )}
    </div>
  );
}

export interface AufbauAuswahlProps {
  onWahl: (a: AufbauRecord) => void;
  gewaehlt?: string | null;
  /** Nur Aufbauten dieser Flächenart anbieten. */
  flaechenart?: Flaechenart;
  maxTreffer?: number;
  autoFocus?: boolean;
  label?: string;
}

/** Aufbau über Suche (Name, Kennung) aus der Bibliothek wählen. */
export function AufbauAuswahl(p: AufbauAuswahlProps) {
  const [suche, setSuche] = useState("");
  useEffect(() => {
    void ladeBibliothek();
  }, []);
  const alle = aufbauten.value;
  const max = p.maxTreffer ?? 30;
  const treffer = useMemo(() => {
    const woerter = normalisiere(suche).split(/\s+/).filter(Boolean);
    return alle.filter((a) => {
      if (p.flaechenart && a.flaechenart !== p.flaechenart) return false;
      const text = normalisiere(`${a.name} ${a.id} ${FLAECHENART_NAME[a.flaechenart]}`);
      return woerter.every((w) => text.includes(w));
    });
  }, [alle, suche, p.flaechenart]);
  return (
    <div class="bib-wahl">
      <Suchfeld wert={suche} onInput={setSuche} label={p.label ?? "Aufbau suchen"} placeholder="Aufbau suchen …" autoFocus={p.autoFocus} />
      <div class="list bib-wahl-liste" role="listbox" aria-label="Treffer">
        {treffer.slice(0, max).map((a) => (
          <button
            key={a.id}
            type="button"
            role="option"
            aria-selected={a.id === p.gewaehlt}
            class={"li" + (a.id === p.gewaehlt ? " on" : "")}
            onClick={() => p.onWahl(a)}
          >
            <span class="t">{a.name}</span>
            <span class="n">
              {FLAECHENART_NAME[a.flaechenart]} · {anzahl(a.schichten.length, "Schicht", "Schichten")}
            </span>
          </button>
        ))}
      </div>
      {treffer.length === 0 ? (
        <Stand leer={p.flaechenart ? `Kein Aufbau für ${FLAECHENART_NAME[p.flaechenart]} gefunden.` : "Kein Aufbau gefunden."} />
      ) : treffer.length > max ? (
        <p class="cap">
          {max} von {treffer.length} Treffern – Suche eingrenzen.
        </p>
      ) : null}
    </div>
  );
}
