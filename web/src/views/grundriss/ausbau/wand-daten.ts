/**
 * Zustand der Wandansicht im Ausbau: an/aus, gewählte Wand, eigene Kamera, Anfang einer Achse
 * und die Aktionen auf einen Klick. Rechnung in wand.ts.
 */
import { computed, effect, signal } from "@preact/signals";
import { AUSBAU } from "../../../../../shared/ausbau/model.ts";
import { newId } from "../../../../../shared/id.ts";
import type { Vec } from "../../../../../shared/sketch/geometry.ts";
import { wandNachInnen } from "../../../drei/ziele.ts";
import { einrichtungVon } from "../../../modell/einrichtung.ts";
import { alleRaeume, type FlaecheInfo, type RaumInfo } from "../../../modell/raumdaten.ts";
import { auswahl, geschossId, setzeAuswahl } from "../../../state.ts";
import { toast } from "../../../ui/toast.tsx";
import { boxAus } from "../kamera.ts";
import { erzeugeAnsicht, zeigeAlles } from "../Zeichenflaeche.tsx";
import { deckeBei, fuehreAus, meldeBefund, naechsterName, vorlageAus, wz } from "./daten.ts";
import { achseInWand, setzeInWand, zuRaum, type WandLage } from "./wand.ts";

/** Wandansicht statt Draufsicht bzw. 3D. */
export const wandAn = signal(false);
/** Gewählte Wand (null = die erste des Geschosses). */
export const wandWahl = signal<{ raumKey: string; flaecheKey: string } | null>(null);
/** Kamera der Wandansicht (eigene, die Wand hat andere Koordinaten als der Grundriss). */
export const wandKamera = erzeugeAnsicht();
/** Erster Klick einer Achse (Flächenkoordinaten). */
export const wandAnfang = signal<Vec | null>(null);
export const wandCursor = signal<Vec | null>(null);

/** Fangweite an Boden und Decke in Pixeln. */
export const WAND_FANG_PX = 10;
/** Darstellung: Elemente bis so weit vor bzw. hinter der Wandoberfläche zeigen (cm). */
export const WAND_VORNE_CM = 120;
export const WAND_HINTEN_CM = 60;

effect(() => {
  wz.value.werkzeug;
  wandAnfang.value = null;
});

export interface WandEintrag {
  raum: RaumInfo;
  f: FlaecheInfo;
  lage: WandLage;
}

function lageVon(raum: RaumInfo, f: FlaecheInfo): WandLage | null {
  const d = f.detail;
  if (d.art !== "wand") return null;
  return {
    a: d.kanteVon,
    b: d.kanteBis,
    innen: wandNachInnen(d.kanteVon, d.kanteBis, raum.polygon),
    xVonKantenEnde: d.xVonKantenEnde,
    bodenY_cm: d.bodenY_cm,
    versatz: d.aufmass?.versatz ?? { x: 0, y: 0 },
  };
}

/** Alle Wandflächen der Räume im gewählten Geschoss. */
export const waende = computed<WandEintrag[]>(() => {
  const g = geschossId.value;
  if (!g) return [];
  return alleRaeume()
    .filter((r) => r.geschossId === g)
    .flatMap((raum) =>
      raum.flaechen.flatMap((f) => {
        const lage = lageVon(raum, f);
        return lage ? [{ raum, f, lage }] : [];
      }),
    );
});

export const aktuelleWand = computed<WandEintrag | null>(() => {
  const w = wandWahl.value;
  const alle = waende.value;
  return (w && alle.find((e) => e.raum.raumKey === w.raumKey && e.f.flaecheKey === w.flaecheKey)) || alle[0] || null;
});

export function waehleWand(raumKey: string, flaecheKey: string): void {
  wandWahl.value = { raumKey, flaecheKey };
  wandAnfang.value = null;
}

/** Vorige bzw. nächste Wand (über alle Räume des Geschosses). */
export function blaettereWand(schritt: number): void {
  const alle = waende.peek();
  const jetzt = aktuelleWand.peek();
  if (!alle.length) return;
  const i = jetzt ? alle.indexOf(jetzt) : 0;
  const n = alle[(i + schritt + alle.length) % alle.length]!;
  waehleWand(n.raum.raumKey, n.f.flaecheKey);
}

export function wandAllesZeigen(): void {
  const w = aktuelleWand.peek();
  if (w) zeigeAlles(wandKamera, boxAus(w.f.polygon));
}

export function setzeWandAn(an: boolean): void {
  wandAn.value = an;
  wandAnfang.value = null;
}

/** Wählt die Wand, an der ein Element anliegt bzw. die einem Punkt am nächsten ist. */
export function wandBei(p: Vec): void {
  let best: WandEintrag | null = null;
  let abstand = Infinity;
  for (const e of waende.peek()) {
    const { a, b } = e.lage;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
    if (d < abstand) {
      abstand = d;
      best = e;
    }
  }
  if (best) waehleWand(best.raum.raumKey, best.f.flaecheKey);
}

/** Liegt ein Punkt (Flächenkoordinaten) im umschließenden Rechteck der Wandfläche? */
export function imWandRahmen(w: WandEintrag, p: Vec): boolean {
  const xs = w.f.polygon.map((q) => q.x);
  const ys = w.f.polygon.map((q) => q.y);
  return p.x >= Math.min(...xs) && p.x <= Math.max(...xs) && p.y >= Math.min(...ys) && p.y <= Math.max(...ys);
}

/** Klick in die Wandansicht (Flächenkoordinaten). `treffer` = id eines Elements unter dem Zeiger. */
export function klickWand(p: Vec, treffer: string | null, umschalt: boolean, fang_cm: number): void {
  const w = wz.peek().werkzeug;
  const g = geschossId.peek();
  const wand = aktuelleWand.peek();
  if (!g || !wand) return;
  if (w.art === "auswahl") {
    const alt = auswahl.peek();
    if (!treffer) {
      if (!umschalt) setzeAuswahl([]);
      return;
    }
    if (umschalt) setzeAuswahl(alt.includes(treffer) ? alt.filter((x) => x !== treffer) : [...alt, treffer]);
    else setzeAuswahl([treffer]);
    return;
  }
  const v = einrichtungVon(w.vorlageId);
  if (!v) {
    toast("Die Vorlage ist nicht (mehr) in der Bibliothek.");
    return;
  }
  if (!imWandRahmen(wand, p)) {
    toast("Bitte in die Wandfläche klicken.", 3000);
    return;
  }
  const vorlage = vorlageAus(v);
  if (w.art === "setzen") {
    const ort = zuRaum(wand.lage, p.x, p.y, 0);
    const r = setzeInWand(vorlage, g, wand.lage, p.x, p.y, deckeBei(g, ort), fang_cm, naechsterName(v.name));
    if (!r.ok) {
      toast(r.grund, 4000);
      return;
    }
    const id = newId();
    fuehreAus(`${v.name} setzen`, [{ op: "put", id, type: AUSBAU, data: r.data }]);
    setzeAuswahl([id]);
    meldeBefund(r.data);
    return;
  }
  const a = wandAnfang.peek();
  if (!a) {
    wandAnfang.value = p;
    return;
  }
  const mitte = zuRaum(wand.lage, (a.x + p.x) / 2, (a.y + p.y) / 2, 0);
  const d = achseInWand(vorlage, g, wand.lage, a, p, deckeBei(g, mitte), fang_cm, naechsterName(v.name));
  if (!d) return;
  wandAnfang.value = null;
  const id = newId();
  fuehreAus(`${v.name} setzen`, [{ op: "put", id, type: AUSBAU, data: d }]);
  setzeAuswahl([id]);
}
