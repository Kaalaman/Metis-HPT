/**
 * Zustand und Datenwege des Grundriss-Modus „Ausbau“: Modus (über die Adresse), Werkzeug,
 * Elemente `ausbau` des Geschosses, Prüfung der Einrichtung, eigener Verlauf
 * (Rückgängig/Wiederholen getrennt vom Rohbau) und der EINE Weg, auf dem gespeichert wird.
 * Muster: views/installation/daten.ts.
 */
import { computed, effect, signal } from "@preact/signals";
import { klasseVon, type EinrichtungRecord } from "../../../../../shared/einrichtung.ts";
import type { ElementOp } from "../../../../../shared/element.ts";
import { newId } from "../../../../../shared/id.ts";
import { AUSBAU, ausAchse, ausAltMoebel, ausVorlage, istAchsenArt, leseAusbau, pruefeEinrichtung, type AusbauData, type AusbauElement, type Befund, type PruefRaum, type Vorlage } from "../../../../../shared/ausbau/model.ts";
import { punktInPolygon, type Vec } from "../../../../../shared/sketch/geometry.ts";
import { objektWinkelAbsolut } from "../../../../../shared/sketch/sketch.ts";
import { hoeheAnPunkt } from "../../../../../shared/raum/profil.ts";
import { Verlauf, type Zustand } from "../../../../../shared/sketch/history.ts";
import { geschosse } from "../../../geschosse.ts";
import { einrichtung, einrichtungVon } from "../../../modell/einrichtung.ts";
import { alleRaeume } from "../../../modell/raumdaten.ts";
import { auswahl, geschossId, route, setzeAuswahl, setzeUnterpfad } from "../../../state.ts";
import * as sync from "../../../sync.ts";
import { toast } from "../../../ui/toast.tsx";
import { raeumeFuerGeschoss, skizzeFuerGeschoss } from "../daten.ts";
import { ansicht as rohbauAnsicht } from "../editor.ts";
import { schritt, START, type Aktion, type Ereignis, type Werkzeug, type WzZustand } from "./werkzeug.ts";

/* ---------- Modus ---------- */

export type Modus = "rohbau" | "ausbau";

/** Modus des Reiters Grundriss; steht in der Adresse (`…/grundriss/ausbau`). */
export const modus = computed<Modus>(() => (route.value.ansicht === "grundriss" && route.value.unter[0] === "ausbau" ? "ausbau" : "rohbau"));

// Wechsel des Modus (auch über die Adresse): Auswahl und Werkzeug gehören zum alten Modus.
let letzterModus: Modus | null = null;
effect(() => {
  const m = modus.value;
  if (letzterModus !== null && letzterModus !== m) {
    setzeAuswahl([]);
    wz.value = START;
  }
  letzterModus = m;
});

export function setzeModus(m: Modus): void {
  if (modus.peek() === m) return;
  setzeAuswahl([]);
  wz.value = { ...START, cursor: null };
  setzeUnterpfad(m === "ausbau" ? ["ausbau"] : []);
}

/* ---------- Werkzeug und Kamera ---------- */

export const wz = signal<WzZustand>(START);
/** Kamera der Zeichenfläche: dieselbe wie im Rohbau, damit Zoom und Ausschnitt beim Umschalten bleiben. */
export const ansicht = rohbauAnsicht;

export function setzeWerkzeug(w: Werkzeug): void {
  melde({ art: "werkzeug", werkzeug: w });
}

/** Vorlage zum Einfügen wählen: Achsen-Bauteile mit zwei Klicks, alles andere mit einem. */
export function waehleVorlage(e: EinrichtungRecord | null): void {
  if (!e) setzeWerkzeug({ art: "auswahl" });
  else setzeWerkzeug(istAchsenArt(e.art) ? { art: "achse", vorlageId: e.id } : { art: "setzen", vorlageId: e.id });
}

const MERK_EINR = "metis.ausbau.einrichtung";
/** Installation: Einrichtung über dem Grundriss zeigen (Bauteile immer). Der Browser merkt sich die Wahl. */
export const einrichtungZeigen = signal<boolean>(typeof localStorage === "undefined" ? true : (() => {
  try {
    return localStorage.getItem(MERK_EINR) !== "0";
  } catch {
    return true;
  }
})());

export function setzeEinrichtungZeigen(an: boolean): void {
  einrichtungZeigen.value = an;
  try {
    localStorage.setItem(MERK_EINR, an ? "1" : "0");
  } catch {
    // gilt bis zum Neuladen
  }
}

/* ---------- Elemente ---------- */

const roh = sync.byType(AUSBAU);

export const ausbauAlle = computed<AusbauElement[]>(() => roh.value.map(leseAusbau).filter((e): e is AusbauElement => e !== null));

const jeGeschoss = new Map<string, ReturnType<typeof computed<AusbauElement[]>>>();
/** Ausbau-Elemente eines Geschosses (auch für Installation und Räume). */
export function ausbauFuerGeschoss(g: string) {
  let s = jeGeschoss.get(g);
  if (!s) {
    s = computed(() => ausbauAlle.value.filter((e) => e.data.geschossId === g));
    jeGeschoss.set(g, s);
  }
  return s;
}

export const ausbauImGeschoss = computed<AusbauElement[]>(() => {
  const g = geschossId.value;
  return g ? ausbauFuerGeschoss(g).value : [];
});

export const auswahlAusbau = computed<AusbauElement[]>(() => {
  const nachId = new Map(ausbauImGeschoss.value.map((e) => [e.id, e]));
  return auswahl.value.map((id) => nachId.get(id)).filter((e): e is AusbauElement => e !== undefined);
});

export function ausbauVon(id: string): AusbauElement | undefined {
  return ausbauAlle.peek().find((e) => e.id === id);
}

/** Vorlage aus der Bibliothek in der Form zum Einfügen. */
export function vorlageAus(e: EinrichtungRecord): Vorlage {
  return { id: e.id, name: e.name, art: e.art, breite_cm: e.breite_cm, tiefe_cm: e.tiefe_cm, hoehe_cm: e.hoehe_cm, hoehenbezug: e.hoehenbezug, unterkante_cm: e.unterkante_cm, form: e.form };
}

/** Einfügbar im Ausbau: Einrichtung und Bauteile (Störkonturen gehören in den Rohbau). */
export const ausbauVorlagen = computed<EinrichtungRecord[]>(() => einrichtung.value.filter((e) => klasseVon(e) !== "stoerkontur"));

/* ---------- Räume, Decke, Prüfung ---------- */

function geschosshoehe(id: string): number | null {
  const g = geschosse.value.find((x) => x.id === id);
  const h = (g?.data as { hoehe_cm?: unknown } | undefined)?.hoehe_cm;
  return typeof h === "number" && Number.isFinite(h) && h > 0 ? h : null;
}

const pruefRaeumeJe = new Map<string, ReturnType<typeof computed<PruefRaum[]>>>();
/** Räume eines Geschosses mit lichtem Umriss und Deckenhöhe am Punkt. */
export function pruefRaeume(g: string) {
  let s = pruefRaeumeJe.get(g);
  if (!s) {
    const erkannt = raeumeFuerGeschoss(g);
    s = computed<PruefRaum[]>(() => {
      const hoehen = alleRaeume().filter((r) => r.geschossId === g);
      const gh = geschosshoehe(g);
      return erkannt.value.map((r) => {
        const h = hoehen.find((x) => x.raumKey === r.raumId);
        const profil = h?.daten?.data.deckenprofil ?? null;
        const waag = h?.hoehe_cm ?? gh;
        return {
          key: r.raumId,
          name: r.anzeigeName,
          punkte: r.innenPolygon,
          decke: (p: Vec) => (waag == null && !profil ? null : hoeheAnPunkt(profil, waag ?? 0, p, r.innenPolygon) || null),
        };
      });
    });
    pruefRaeumeJe.set(g, s);
  }
  return s;
}

/** Deckenhöhe an einem Punkt des Geschosses (Raum, sonst Geschosshöhe; null = unbekannt). */
export function deckeBei(g: string, p: Vec): number | null {
  const r = pruefRaeume(g).peek().find((x) => punktInPolygon(p, x.punkte as Vec[]));
  return r ? r.decke(p) : geschosshoehe(g);
}

/** Einrichtung mit Befund (passt nicht mehr) im gewählten Geschoss. */
export const befunde = computed<Map<string, Befund[]>>(() => {
  const g = geschossId.value;
  const aus = new Map<string, Befund[]>();
  if (!g) return aus;
  const raeume = pruefRaeume(g).value;
  for (const e of ausbauImGeschoss.value) {
    const b = pruefeEinrichtung(e.data, raeume);
    if (b.length) aus.set(e.id, b);
  }
  return aus;
});

/* ---------- Alte Möbel aus dem Rohbau ---------- */

export const alteMoebel = computed(() => {
  const g = geschossId.value;
  if (!g) return [];
  const s = skizzeFuerGeschoss(g).value;
  return [...s.objekte.values()].filter((o) => o.data.art === "moebel").map((o) => ({ id: o.id, data: o.data, winkel: objektWinkelAbsolut(s, o.data) }));
});

/** Alte Möbel als Ausbau-Elemente anlegen und die Objekte löschen – ein Schritt im Verlauf. */
export function uebernimmAlteMoebel(): void {
  const liste = alteMoebel.peek();
  if (!liste.length) return;
  const ops: ElementOp[] = [];
  for (const o of liste) {
    const v = einrichtungVon(o.data.vorlageId);
    const d = ausAltMoebel({ ...o.data, winkel_grad: o.winkel }, v ? { art: v.art, form: v.form } : null);
    ops.push({ op: "put", id: newId(), type: AUSBAU, data: d }, { op: "del", id: o.id });
  }
  fuehreAus(liste.length === 1 ? "Möbel übernehmen" : `${liste.length} Möbel übernehmen`, ops);
  toast(`${liste.length} Möbel in den Ausbau übernommen.`);
}

/* ---------- Verlauf und Speichern ---------- */

const verlauf = new Verlauf({ referenzen: () => [] });
export const verlaufStand = signal(0);

const zustand: Zustand = (id) => {
  const el = sync.elements.peek().get(id);
  return el ? { type: el.type, data: el.data } : undefined;
};

effect(() => {
  sync.saveId.value;
  verlauf.leeren();
  verlaufStand.value = verlaufStand.peek() + 1;
  wz.value = START;
});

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

/** Daten eines Elements ersetzen (ein Schritt). Einrichtung, die danach nicht mehr passt, wird gemeldet. */
export function aendere(e: AusbauElement, data: AusbauData, name = "Eigenschaft ändern"): void {
  fuehreAus(name, [{ op: "put", id: e.id, type: AUSBAU, data }]);
  meldeBefund(data);
}

export function loesche(ids: readonly string[]): void {
  const da = new Set(ausbauAlle.peek().map((e) => e.id));
  const weg = ids.filter((id) => da.has(id));
  if (!weg.length) return;
  fuehreAus(weg.length === 1 ? "Element löschen" : `${weg.length} Elemente löschen`, weg.map((id) => ({ op: "del", id }) as const));
  setzeAuswahl(auswahl.peek().filter((id) => !weg.includes(id)));
}

export function dupliziere(e: AusbauElement): void {
  const id = newId();
  const versatz = 24 / ansicht.zoom.peek();
  fuehreAus("Duplizieren", [{ op: "put", id, type: AUSBAU, data: { ...e.data, name: naechsterName(e.data.name.replace(/ \d+$/, "")), x: e.data.x + versatz, y: e.data.y + versatz } }]);
  setzeAuswahl([id]);
}

export function drehe(ids: readonly string[]): void {
  const ops: ElementOp[] = [];
  for (const id of ids) {
    const e = ausbauVon(id);
    if (e) ops.push({ op: "put", id, type: AUSBAU, data: { ...e.data, winkel_grad: (e.data.winkel_grad + 90) % 360 } });
  }
  fuehreAus("Drehen", ops);
}

/** Höhenlage neu aus dem Bezug: Oberkante an die Decke bzw. Boden bis Decke am jetzigen Ort. */
export function anDeckeAnpassen(e: AusbauElement): void {
  const decke = deckeBei(e.data.geschossId, e.data);
  if (decke == null) {
    toast("Hier ist keine Deckenhöhe bekannt (Raum- oder Geschosshöhe fehlt).");
    return;
  }
  const d = e.data;
  const neu = d.hoehenbezug === "voll" ? { unterkante_cm: 0, hoehe_cm: decke } : { unterkante_cm: Math.max(0, decke - d.hoehe_cm), hoehe_cm: Math.min(d.hoehe_cm, decke) };
  aendere(e, { ...d, ...neu }, "An Decke anpassen");
}

/** Nächster freier Name „Basis n“ im Geschoss; `dazu` = Namen, die gerade mit vergeben werden. */
export function naechsterName(basis: string, dazu: ReadonlySet<string> = new Set()): string {
  const namen = new Set(ausbauImGeschoss.peek().map((e) => e.data.name));
  for (let i = 1; ; i++) if (!namen.has(`${basis} ${i}`) && !dazu.has(`${basis} ${i}`)) return `${basis} ${i}`;
}

export function meldeBefund(d: AusbauData): void {
  const b = pruefeEinrichtung(d, pruefRaeume(d.geschossId).peek());
  if (b.length) toast(`„${d.name}“ passt hier nicht: Einrichtung berührt nur die fertige Oberfläche. Siehe links unter „Passt nicht“.`, 5000);
}

/* ---------- Ereignisse ---------- */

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
    case "loeschen":
      loesche(a.ids);
      return;
    case "drehen":
      drehe(a.ids);
      return;
    case "setzen":
    case "achse": {
      const v = einrichtungVon(a.vorlageId);
      if (!g || !v) {
        toast("Die Vorlage ist nicht (mehr) in der Bibliothek.");
        return;
      }
      const vorlage = vorlageAus(v);
      const name = naechsterName(v.name);
      const d =
        a.art === "setzen"
          ? ausVorlage(vorlage, g, a.punkt, a.winkel_grad, deckeBei(g, a.punkt), name)
          : ausAchse(vorlage, g, a.a, a.b, deckeBei(g, { x: (a.a.x + a.b.x) / 2, y: (a.a.y + a.b.y) / 2 }), name);
      if (!d) return;
      const id = newId();
      fuehreAus(`${v.name} setzen`, [{ op: "put", id, type: AUSBAU, data: d }]);
      setzeAuswahl([id]);
      meldeBefund(d);
      return;
    }
    case "verschieben": {
      const ops: ElementOp[] = [];
      const neu: AusbauData[] = [];
      for (const id of a.ids) {
        const e = ausbauVon(id);
        if (!e) continue;
        const d = { ...e.data, x: Math.round((e.data.x + a.dx) * 10) / 10, y: Math.round((e.data.y + a.dy) * 10) / 10 };
        ops.push({ op: "put", id, type: AUSBAU, data: d });
        neu.push(d);
      }
      fuehreAus(ops.length === 1 ? "Verschieben" : `${ops.length} verschieben`, ops);
      for (const d of neu) meldeBefund(d);
      return;
    }
  }
}

/** Elemente, wie sie gerade gezeichnet werden (beim Ziehen mit vorläufiger Lage). */
export const anzeige = computed<AusbauElement[]>(() => {
  const zug = wz.value.zug;
  const alle = ausbauImGeschoss.value;
  if (!zug || !zug.bewegt) return alle;
  const ids = new Set(zug.ids);
  return alle.map((e) => (ids.has(e.id) ? { ...e, data: { ...e.data, x: e.data.x + zug.dx, y: e.data.y + zug.dy } } : e));
});
