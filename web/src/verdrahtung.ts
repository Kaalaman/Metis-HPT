import { effect } from "@preact/signals";
import { registerUser } from "./api.ts";
import { geschosse } from "./geschosse.ts";
import { ladeProjekte } from "./projekte.ts";
import { auswahl, gemerktesGeschoss, geheZurStartseite, geschossId, nutzerName, route, setzeAuswahl } from "./state.ts";
import * as sync from "./sync.ts";
import { toast } from "./ui/toast.tsx";

/**
 * Verbindet Zustand (state.ts), Live-Abgleich (sync.ts) und Server miteinander.
 * Einmal beim Start aufrufen.
 */
export function verdrahte(): void {
  // Adresse → Speicherstand öffnen oder schließen. Ohne Namen wird noch nicht verbunden.
  let offen: string | null = null;
  let mitName = "";
  effect(() => {
    const save = route.value.saveId;
    const name = nutzerName.value;
    const ziel = save && name ? save : null;
    if (ziel === offen) {
      // Name geändert: neu verbinden, damit die anderen den neuen Namen sehen.
      if (ziel && name !== mitName) sync.reconnect();
      mitName = name;
      return;
    }
    offen = ziel;
    mitName = name;
    setzeAuswahl([]);
    geschossId.value = null;
    if (ziel) {
      sync.openSave(ziel);
      void ladeProjekte(); // für Projekt- und Standnamen in der Kopfzeile
    } else sync.closeSave();
  });

  // Aktuelles Geschoss gültig halten: gemerktes, sonst das unterste; null, wenn es keines gibt.
  effect(() => {
    if (!sync.geladen.value) return;
    const alle = geschosse.value;
    const aktuell = geschossId.value;
    if (aktuell && alle.some((g) => g.id === aktuell)) return;
    const save = sync.saveId.peek();
    const gemerkt = save ? gemerktesGeschoss(save) : null;
    const ziel = alle.find((g) => g.id === gemerkt) ?? alle[0] ?? null;
    if ((ziel?.id ?? null) !== aktuell) geschossId.value = ziel?.id ?? null;
  });

  // Auswahl: gelöschte Elemente fallen heraus; die anderen sehen meine Auswahl.
  effect(() => {
    if (!sync.geladen.value) return;
    const vorhanden = sync.elements.value;
    const ids = auswahl.value;
    const gueltig = ids.filter((id) => vorhanden.has(id));
    if (gueltig.length !== ids.length) setzeAuswahl(gueltig);
    else sync.setSelection(ids);
  });

  // Meldungen des Servers zu abgelehnten Änderungen.
  effect(() => {
    const m = sync.meldung.value;
    if (!m) return;
    toast("Änderung nicht gespeichert: " + m, 6000);
    sync.meldungGelesen();
  });

  // Speicherstand gibt es nicht (mehr): zur Startseite mit Hinweis.
  effect(() => {
    const f = sync.fehler.value;
    if (!f) return;
    geheZurStartseite();
    toast(f.replace(/[.!]?$/, ".") + " Du bist zurück auf der Startseite.", 7000);
    void ladeProjekte();
  });

  // Namen beim Server melden ("zuletzt gesehen").
  effect(() => {
    const name = nutzerName.value;
    if (name) registerUser(name).catch(() => {});
  });
}
