import { signal } from "@preact/signals";
import { fehlerText } from "../api.ts";

const text = signal("");
const sichtbar = signal(false);
let uhr: ReturnType<typeof setTimeout> | null = null;

/** Kurze Meldung unten in der Mitte; verschwindet von selbst. */
export function toast(meldung: string, dauerMs = 2600): void {
  text.value = meldung;
  sichtbar.value = true;
  if (uhr) clearTimeout(uhr);
  uhr = setTimeout(() => {
    sichtbar.value = false;
  }, dauerMs);
}

/** Fehler als Meldung zeigen (bleibt etwas länger stehen). */
export function toastFehler(e: unknown): void {
  toast(fehlerText(e), 5000);
}

/** Einmal im Rahmen einhängen. */
export function ToastHost() {
  return (
    <div id="toast" role="status" aria-live="polite" class={sichtbar.value ? "show" : ""}>
      {text.value}
    </div>
  );
}
