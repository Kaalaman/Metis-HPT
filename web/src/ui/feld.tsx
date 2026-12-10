import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { ausAnzeige, inAnzeige, nachkommaFuer, type Groesse } from "../werte.ts";
import { einheitFuer } from "./einheit.ts";
import { fmtEingabe, parseZahl } from "./zahl.ts";

/**
 * Eingaben mit den Klassen des Entwurfs (.f, .in). Gespeichert wird beim Verlassen
 * des Felds oder mit Enter; Esc verwirft die Eingabe.
 */

interface EingabeProps {
  /** Angezeigter Wert; ändert er sich von außen, übernimmt ihn das Feld (außer während des Tippens). */
  value: string;
  einheit?: string;
  readOnly?: boolean;
  /** Wird nur gerufen, wenn sich der Text geändert hat. `false` zurückgeben = Eingabe ablehnen (alter Wert kommt zurück). */
  onCommit?: (text: string) => void | boolean;
  /** Zahlentastatur auf Geräten mit Bildschirmtastatur. */
  zahl?: boolean;
  placeholder?: string;
  maxLength?: number;
  id?: string;
  /** Beschriftung, wenn das Feld nicht in einem <label> steht. */
  label?: string;
  autoFocus?: boolean;
}

/** Nur das umrandete Eingabefeld (.in) ohne Beschriftung, z. B. für die Einstellungen. */
export function Eingabe(p: EingabeProps) {
  const [text, setText] = useState(p.value);
  const tippt = useRef(false);
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!tippt.current) setText(p.value);
  }, [p.value]);
  useEffect(() => {
    if (p.autoFocus) ref.current?.select();
  }, []);

  const fertig = () => {
    tippt.current = false;
    if (p.readOnly || text === p.value) return;
    if (p.onCommit?.(text) === false) setText(p.value);
  };

  return (
    <span class="in">
      <input
        ref={ref}
        id={p.id}
        value={text}
        readOnly={p.readOnly}
        inputMode={p.zahl ? "decimal" : undefined}
        placeholder={p.placeholder}
        maxLength={p.maxLength}
        aria-label={p.label}
        autocomplete="off"
        onInput={(e) => {
          tippt.current = true;
          setText(e.currentTarget.value);
        }}
        onBlur={fertig}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            fertig();
            // Wert kann sich beim Speichern ändern (z. B. gerundet): danach wieder von außen übernehmen.
            e.currentTarget.select();
          } else if (e.key === "Escape" && tippt.current) {
            e.stopPropagation();
            tippt.current = false;
            setText(p.value);
          }
        }}
      />
      {p.einheit ? <i>{p.einheit}</i> : null}
    </span>
  );
}

/** Beschriftete Zeile (.f): links die Beschriftung, rechts beliebiger Inhalt. */
export function Zeile(p: { label: string; children: ComponentChildren }) {
  return (
    <label class="f">
      <span>{p.label}</span>
      {p.children}
    </label>
  );
}

export interface FProps extends Omit<EingabeProps, "label"> {
  label: string;
}

/** Textfeld mit Beschriftung und optionaler Einheit – das `F` aus dem Entwurf. */
export function F(p: FProps) {
  const { label, ...rest } = p;
  return (
    <Zeile label={label}>
      <Eingabe {...rest} />
    </Zeile>
  );
}

interface ZahlProps {
  /** null = leer. */
  wert: number | null;
  einheit?: string;
  readOnly?: boolean;
  /** Bekommt die gelesene Zahl, oder null bei leerem Feld (nur wenn `leerErlaubt`). */
  onCommit?: (wert: number | null) => void;
  min?: number;
  max?: number;
  /** Höchstens so viele Nachkommastellen anzeigen (Standard 3). */
  nachkomma?: number;
  leerErlaubt?: boolean;
  id?: string;
  /**
   * Länge (Modell in cm) oder Schichtdicke (Modell in mm): Das Feld zeigt und liest dann in der
   * Einheit aus den Einstellungen; `wert`, `min`, `max`, `nachkomma` und `onCommit` bleiben in der
   * Modelleinheit. `einheit` wird dabei überschrieben.
   */
  groesse?: Groesse;
}

/** Felder mit `groesse` in die angezeigte Einheit umrechnen; sonst unverändert. */
function inEinheit(p: ZahlProps): ZahlProps {
  if (!p.groesse) return p;
  const u = einheitFuer(p.groesse);
  const an = (x: number | undefined) => (x == null ? undefined : inAnzeige(x, u));
  return {
    ...p,
    wert: p.wert == null ? null : inAnzeige(p.wert, u),
    einheit: u.einheit,
    min: an(p.min),
    max: an(p.max),
    nachkomma: nachkommaFuer(p.nachkomma ?? 3, u),
    onCommit: p.onCommit ? (n) => p.onCommit!(n == null ? null : ausAnzeige(n, u)) : undefined,
  };
}

function zahlCommit(p: ZahlProps): (text: string) => boolean {
  return (text) => {
    if (text.trim() === "") {
      if (!p.leerErlaubt) return false;
      p.onCommit?.(null);
      return true;
    }
    const n = parseZahl(text);
    if (n == null || (p.min != null && n < p.min) || (p.max != null && n > p.max)) return false;
    p.onCommit?.(n);
    return true;
  };
}

/** Nur das Zahlenfeld (.in). Deutsche Schreibweise, Eingabe mit Komma oder Punkt; Ungültiges wird verworfen. */
export function ZahlEingabe(roh: ZahlProps & { label?: string }) {
  const p = { ...inEinheit(roh), label: roh.label };
  return (
    <Eingabe
      id={p.id}
      label={p.label}
      value={fmtEingabe(p.wert, p.nachkomma ?? 3)}
      einheit={p.einheit}
      readOnly={p.readOnly}
      zahl
      onCommit={zahlCommit(p)}
    />
  );
}

/** Zahlenfeld mit Beschriftung und Einheit. */
export function ZahlFeld(p: ZahlProps & { label: string }) {
  const { label, ...rest } = p;
  return (
    <Zeile label={label}>
      <ZahlEingabe {...rest} />
    </Zeile>
  );
}

export type Option<T extends string = string> = readonly [wert: T, text: string];

interface AuswahlProps<T extends string> {
  optionen: readonly Option<T>[];
  wert: T;
  onChange: (wert: T) => void;
  disabled?: boolean;
  id?: string;
  label?: string;
}

/** Nur die Auswahlliste (.in > select). */
export function Auswahl<T extends string>(p: AuswahlProps<T>) {
  return (
    <span class="in">
      <select
        id={p.id}
        aria-label={p.label}
        disabled={p.disabled}
        value={p.wert}
        onChange={(e) => p.onChange(e.currentTarget.value as T)}
      >
        {p.optionen.map(([k, t]) => (
          <option key={k} value={k}>
            {t}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Auswahlliste mit Beschriftung – das `Sel` aus dem Entwurf. */
export function Sel<T extends string>(p: AuswahlProps<T> & { label: string }) {
  const { label, ...rest } = p;
  return (
    <Zeile label={label}>
      <Auswahl {...rest} />
    </Zeile>
  );
}
