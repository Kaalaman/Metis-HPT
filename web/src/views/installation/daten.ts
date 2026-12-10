/**
 * Zustand und Datenwege der Installationsansicht: aktive Ebene, Sichtbarkeit,
 * Werkzeugzustand, Elemente des Geschosses aus dem Live-Abgleich, Verlauf
 * (Rückgängig/Wiederholen) und der EINE Weg, auf dem gespeichert wird (`fuehreAus`).
 */
import { computed, effect, signal } from "@preact/signals";
import type { ElementOp } from "../../../../shared/element.ts";
import { newId } from "../../../../shared/id.ts";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { ART_HEIZKREIS, artVon } from "../../../../shared/installation/katalog.ts";
import {
  INST_HEIZKREIS,
  INST_LEITUNG,
  INST_PUNKT,
  type Gewerk,
  type InstElement,
  type RaumFlaeche,
} from "../../../../shared/installation/model.ts";
import { raumVonPunkt } from "../../../../shared/installation/rechnen.ts";
import { Verlauf, type Zustand } from "../../../../shared/sketch/history.ts";
import { raumElementOps, raumMitId } from "../../modell/raumdaten.ts";
import { auswahl, geschossId, setzeAuswahl } from "../../state.ts";
import * as sync from "../../sync.ts";
import { toast } from "../../ui/toast.tsx";
import {
  duplikatDaten,
  elementName,
  entferneStuetzpunkt,
  leseInstElement,
  naechsterName,
  neueLeitung,
  neuerHeizkreis,
  neuerPunkt,
  setzeStuetzpunkt,
  verschobeneDaten,
  type StuetzTeil,
} from "./logik.ts";
import { erzeugeAnsicht, raeumeFuerGeschoss, type UnterlageRaum } from "./unterlage.tsx";
import { schritt, START, type Aktion, type Ereignis, type Werkzeug, type WzZustand } from "./werkzeug.ts";

/* ---------- Ebenen und Werkzeug ---------- */

/** Aktive Ebene: nur sie wird bearbeitet. */
export const gewerk = signal<Gewerk>("el");
export const sichtbar = signal<Record<Gewerk, boolean>>({ el: true, wa: true, fb: true, lu: true });
export const wz = signal<WzZustand>(START);
/** Kamera der Zeichenfläche (bleibt beim Wechsel der Ansicht erhalten). */
export const ansicht = erzeugeAnsicht();

export function setzeGewerk(g: Gewerk): void {
  if (gewerk.peek() !== g) {
    gewerk.value = g;
    setzeAuswahl([]);
    wz.value = { ...START, cursor: wz.peek().cursor };
  }
  if (!sichtbar.peek()[g]) sichtbar.value = { ...sichtbar.peek(), [g]: true };
}

const FOTOS_MERKEN = "metis.installation.fotos";
function fotosGemerkt(): boolean {
  try {
    return localStorage.getItem(FOTOS_MERKEN) === "1";
  } catch {
    return false;
  }
}
/** 3D: Fotos der Räume (Wände, Böden) als Unterlage zeigen. Vorgabe aus; der Browser merkt sich die Wahl. */
export const fotosZeigen = signal<boolean>(typeof localStorage === "undefined" ? false : fotosGemerkt());

export function setzeFotosZeigen(an: boolean): void {
  fotosZeigen.value = an;
  try {
    localStorage.setItem(FOTOS_MERKEN, an ? "1" : "0");
  } catch {
    // Speicher gesperrt: gilt bis zum Neuladen.
  }
}

export function setzeSichtbar(g: Gewerk, an: boolean): void {
  sichtbar.value = { ...sichtbar.peek(), [g]: an };
}

export function setzeWerkzeug(w: Werkzeug): void {
  melde({ art: "werkzeug", werkzeug: w });
}

/* ---------- Elemente ---------- */

const punkte = sync.byType(INST_PUNKT);
const leitungen = sync.byType(INST_LEITUNG);
const heizkreise = sync.byType(INST_HEIZKREIS);

/** Alle gültigen Installationselemente des Speicherstands. */
export const instAlle = computed<InstElement[]>(() => {
  const aus: InstElement[] = [];
  for (const liste of [punkte.value, leitungen.value, heizkreise.value]) {
    for (const el of liste) {
      const e = leseInstElement(el);
      if (e) aus.push(e);
    }
  }
  return aus;
});

/** Elemente des gewählten Geschosses (alle Gewerke). */
export const instImGeschoss = computed<InstElement[]>(() => {
  const g = geschossId.value;
  return g ? instAlle.value.filter((e) => e.data.geschossId === g) : [];
});

/** Elemente der aktiven Ebene im gewählten Geschoss. */
export const instDerEbene = computed<InstElement[]>(() => instImGeschoss.value.filter((e) => e.data.gewerk === gewerk.value));

/** Anzahl je Gewerk im gewählten Geschoss. */
export const anzahlJeGewerk = computed<Record<Gewerk, number>>(() => {
  const n: Record<Gewerk, number> = { el: 0, wa: 0, fb: 0, lu: 0 };
  for (const e of instImGeschoss.value) n[e.data.gewerk]++;
  return n;
});

/** Ausgewählte Installationselemente des Geschosses, in der Reihenfolge der Auswahl. */
export const auswahlInst = computed<InstElement[]>(() => {
  const nachId = new Map(instImGeschoss.value.map((e) => [e.id, e]));
  const aus: InstElement[] = [];
  for (const id of auswahl.value) {
    const e = nachId.get(id);
    if (e) aus.push(e);
  }
  return aus;
});

export function elementVon(id: string): InstElement | undefined {
  return instAlle.value.find((e) => e.id === id);
}

/* ---------- Räume ---------- */

export const raeume = computed<UnterlageRaum[]>(() => {
  const g = geschossId.value;
  return g ? raeumeFuerGeschoss(g).value : [];
});

/** Räume in der Form des Rechenkerns (für Raumzuordnung und Auswertung). */
export const raumFlaechen = computed<RaumFlaeche[]>(() => {
  const g = geschossId.value;
  return g ? raeume.value.map((r) => ({ key: r.key, name: r.anzeigeName, punkte: r.punkte, geschossId: g })) : [];
});

/** Raum, in dem ein Punkt liegt (Rand zählt mit); null = in keinem erkannten Raum. */
export function raumBei(p: Punkt): RaumFlaeche | null {
  return raumVonPunkt(p, raumFlaechen.value);
}

export function raumName(key: string | null | undefined): string | null {
  if (!key) return null;
  return raeume.value.find((r) => r.key === key)?.anzeigeName ?? null;
}

/* ---------- Verlauf und Speichern ---------- */

// Installationselemente verweisen auf keine anderen Elemente.
const verlauf = new Verlauf({ referenzen: () => [] });
/** Zählt bei jeder Änderung des Verlaufs hoch, damit die Knöpfe neu zeichnen. */
export const verlaufStand = signal(0);

const zustand: Zustand = (id) => {
  const el = sync.elements.peek().get(id);
  return el ? { type: el.type, data: el.data } : undefined;
};

// Anderer Speicherstand: der Verlauf gehört nicht mehr dazu.
effect(() => {
  sync.saveId.value;
  verlauf.leeren();
  verlaufStand.value = verlaufStand.peek() + 1;
  wz.value = START;
});

/** Änderungen speichern (sofort sichtbar, live an alle) und als EINEN Schritt in den Verlauf legen. */
export function fuehreAus(name: string, ops: readonly ElementOp[]): void {
  if (ops.length === 0) return;
  verlauf.ausfuehren(zustand, ops, name);
  sync.send(ops);
  verlaufStand.value = verlaufStand.peek() + 1;
}

export function verlaufInfo(): { undo: string | null; redo: string | null } {
  verlaufStand.value;
  return { undo: verlauf.kannUndo ? (verlauf.undoName ?? "") : null, redo: verlauf.kannRedo ? (verlauf.redoName ?? "") : null };
}

export function rueckgaengig(): void {
  if (!verlauf.kannUndo) return;
  const name = verlauf.undoName;
  sync.send(verlauf.undo(zustand));
  verlaufStand.value = verlaufStand.peek() + 1;
  toast(`Rückgängig: ${name || "Änderung"}`);
}

export function wiederholen(): void {
  if (!verlauf.kannRedo) return;
  const name = verlauf.redoName;
  sync.send(verlauf.redo(zustand));
  verlaufStand.value = verlaufStand.peek() + 1;
  toast(`Wiederholt: ${name || "Änderung"}`);
}

const put = (el: { id: string; type: string }, data: unknown): ElementOp => ({ op: "put", id: el.id, type: el.type, data });

/** Daten eines Elements ersetzen (ein Schritt im Verlauf). */
export function aendere(el: InstElement, data: InstElement["data"], name = "Eigenschaft ändern"): void {
  fuehreAus(name, [put(el, data)]);
}

export function loesche(ids: readonly string[]): void {
  const vorhanden = new Set(instAlle.peek().map((e) => e.id));
  const weg = ids.filter((id) => vorhanden.has(id));
  if (weg.length === 0) return;
  fuehreAus(weg.length === 1 ? "Element löschen" : `${weg.length} Elemente löschen`, weg.map((id) => ({ op: "del", id }) as const));
  setzeAuswahl(auswahl.peek().filter((id) => !weg.includes(id)));
}

export function dupliziere(el: InstElement): void {
  const id = newId();
  const basis = elementName(el).replace(/ \d+$/, "");
  const name = naechsterName(basis, namenImGeschoss());
  // Versatz nur, damit die Kopie nicht genau auf dem Original liegt (4 Rasterschritte am Bildschirm).
  const versatz = 24 / ansicht.zoom.peek();
  fuehreAus("Duplizieren", [{ op: "put", id, type: el.type, data: duplikatDaten(el, name, versatz) }]);
  setzeAuswahl([id]);
}

export function entferneGriff(el: InstElement, teil: StuetzTeil, index: number): void {
  const d = entferneStuetzpunkt(el, teil, index);
  if (d) aendere(el, d, "Stützpunkt entfernen");
}

export function namenImGeschoss(): string[] {
  return instImGeschoss.peek().map((e) => (typeof e.data.name === "string" ? e.data.name : ""));
}

/* ---------- Ereignisse der Zeichenfläche ---------- */

/** Ereignis an den Werkzeug-Automaten geben und dessen Aktionen ausführen. */
export function melde(e: Ereignis): void {
  const r = schritt(wz.peek(), e);
  if (r.zustand !== wz.peek()) wz.value = r.zustand;
  for (const a of r.aktionen) wendeAn(a);
}

function wendeAn(a: Aktion): void {
  const g = geschossId.peek();
  switch (a.art) {
    case "auswahl":
      setzeAuswahl(a.ids);
      return;
    case "meldung":
      toast(a.text, 4500);
      return;
    case "loeschen":
      loesche(a.ids);
      return;
    case "punkt_setzen": {
      const art = artVon(a.kennung);
      if (!g || !art) return;
      const id = newId();
      fuehreAus(`${art.name} setzen`, [{ op: "put", id, type: INST_PUNKT, data: neuerPunkt(g, art, a.punkt, naechsterName(art.name, namenImGeschoss())) }]);
      setzeAuswahl([id]);
      return;
    }
    case "leitung_anlegen": {
      const art = artVon(a.kennung);
      if (!g || !art) return;
      const data = neueLeitung(g, art, a.punkte, naechsterName(art.name, namenImGeschoss()));
      if (!data) return;
      const id = newId();
      fuehreAus(`${art.name} zeichnen`, [{ op: "put", id, type: INST_LEITUNG, data }]);
      setzeAuswahl([id]);
      return;
    }
    case "heizkreis_anlegen": {
      if (!g) return;
      const basis = artVon(ART_HEIZKREIS)?.name ?? "Heizkreis";
      const data = neuerHeizkreis(g, a.flaeche, naechsterName(basis, namenImGeschoss()), a.raumKey);
      if (!data) {
        toast("Die Fläche ist kein gültiges Vieleck.");
        return;
      }
      const id = newId();
      // Der Heizkreis verweist mit `raumKey` auf die Raum-id: Das Raum-Element anlegen, falls der Raum
      // noch keines hat – sonst ginge der Bezug beim Teilen einer Wand verloren. Bewusst NICHT im
      // Verlauf: "Rückgängig" nimmt den Heizkreis zurück, nicht den Raum (an ihm kann inzwischen mehr hängen).
      const raum = a.raumKey ? raumMitId(g, a.raumKey) : undefined;
      if (raum) sync.send(raumElementOps(raum));
      fuehreAus("Heizkreis anlegen", [{ op: "put", id, type: INST_HEIZKREIS, data }]);
      setzeAuswahl([id]);
      return;
    }
    case "anschluss_setzen": {
      const el = elementVon(a.id);
      if (el?.type !== INST_HEIZKREIS) return;
      aendere(el, { ...el.data, anschluss: { x: a.punkt.x, y: a.punkt.y } }, "Anschluss setzen");
      return;
    }
    case "zuleitung_setzen": {
      const el = elementVon(a.id);
      if (el?.type !== INST_HEIZKREIS) return;
      aendere(el, { ...el.data, zuleitung: a.punkte.map((p) => ({ x: p.x, y: p.y })) }, "Zuleitung zeichnen");
      return;
    }
    case "verschieben": {
      const ops: ElementOp[] = [];
      for (const id of a.ids) {
        const el = elementVon(id);
        // Als Ganzes werden nur Symbole gezogen; Leitungen und Flächen über ihre Griffe.
        if (el?.type === INST_PUNKT) ops.push(put(el, verschobeneDaten(el, a.dx, a.dy)));
      }
      fuehreAus(ops.length === 1 ? "Symbol verschieben" : "Symbole verschieben", ops);
      return;
    }
    case "stuetz_setzen": {
      const el = elementVon(a.id);
      const d = el ? setzeStuetzpunkt(el, a.teil, a.index, a.punkt) : null;
      if (el && d) aendere(el, d, "Stützpunkt verschieben");
      return;
    }
  }
}

/**
 * Elemente, wie sie gerade gezeichnet werden: während des Ziehens mit der
 * vorläufigen Lage (gespeichert wird erst beim Loslassen).
 */
export const anzeige = computed<InstElement[]>(() => {
  const zug = wz.value.zug;
  const alle = instImGeschoss.value;
  if (!zug || !zug.bewegt) return alle;
  if (zug.art === "elemente") {
    const ids = new Set(zug.ids);
    return alle.map((e) => (ids.has(e.id) && e.type === INST_PUNKT ? ({ ...e, data: verschobeneDaten(e, zug.dx, zug.dy) } as InstElement) : e));
  }
  return alle.map((e) => {
    if (e.id !== zug.id) return e;
    const d = setzeStuetzpunkt(e, zug.teil, zug.index, zug.ziel);
    return d ? ({ ...e, data: d } as InstElement) : e;
  });
});
