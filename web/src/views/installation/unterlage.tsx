/**
 * ADAPTER zwischen Installationsansicht und Grundriss-Editor – die EINE Stelle, an
 * der die Installation etwas aus `views/grundriss` holt. Alle anderen Dateien der
 * Installation importieren nur von hier.
 *
 * Aus dem Grundriss-Editor kommen: die Zeichenfläche (SVG mit Zoom/Verschieben,
 * Bildschirm ↔ Modell), der Grundriss blass als Unterlage (`GrundrissEbene` mit
 * `unterlage`), die Skizze und die erkannten Räume eines Geschosses, für 3D der
 * Grundriss als Szene (`grundrissSzene`).
 * Eigenes hier: die Räume in der Form, die die Installation braucht, und
 * Wandkanten/-ecken für den Fang, Wandkörper für die Prüfhinweise der Leitungen.
 */
import { computed, type ReadonlySignal } from "@preact/signals";
import type { Punkt } from "../../../../shared/installation/geo.ts";
import { wandKoerper } from "../../../../shared/sketch/walls.ts";
import {
  boxAus,
  erzeugeAnsicht,
  GrundrissEbene,
  grundrissSzene,
  raeumeFuerGeschoss as editorRaeume,
  skizzeFuerGeschoss,
  skizzenBox,
  tipptInFeld,
  Zeichenflaeche,
  zeigeAlles,
  zuBildschirm,
  type Ansicht,
  type Box,
  type ZeigerInfo,
} from "../grundriss/index.ts";

export { boxAus, erzeugeAnsicht, grundrissSzene, tipptInFeld, Zeichenflaeche, zeigeAlles, zuBildschirm };
// Ausbau (Einrichtung und Bauteile) als Unterlage: Bauteile immer, Einrichtung zuschaltbar.
export { ausbauFuerGeschoss, einrichtungZeigen, setzeEinrichtungZeigen } from "../grundriss/ausbau/daten.ts";
export { baueAusbauSzene } from "../grundriss/ausbau/drei.ts";
export { AusbauUnterlage } from "../grundriss/ausbau/mitte.tsx";
export type { Ansicht, Box, ZeigerInfo };

/** Erkannter Raum, wie ihn die Installation braucht. */
export interface UnterlageRaum {
  /** Dauerhafte Raum-id (id des Raum-Elements bzw. die vorläufige); wird als `raumKey` gespeichert. */
  key: string;
  /** Name für die Anzeige ("Raum 2", solange keiner vergeben ist). */
  anzeigeName: string;
  /** Lichte Kontur an den raumseitigen Wandkanten. */
  punkte: Punkt[];
}

const raumSignale = new Map<string, ReadonlySignal<UnterlageRaum[]>>();

/** Erkannte Räume eines Geschosses mit ihren Namen. */
export function raeumeFuerGeschoss(id: string): ReadonlySignal<UnterlageRaum[]> {
  let s = raumSignale.get(id);
  if (!s) {
    const quelle = editorRaeume(id);
    s = computed(() => quelle.value.map((r): UnterlageRaum => ({ key: r.raumId, anzeigeName: r.anzeigeName, punkte: r.innenPolygon })));
    raumSignale.set(id, s);
  }
  return s;
}

export interface FangGeometrie {
  punkte: { id: string; x: number; y: number }[];
  linien: { id: string; a: Punkt; b: Punkt }[];
}

const fangSignale = new Map<string, ReadonlySignal<FangGeometrie>>();

/** Wandkanten (innen und außen), Wandmitte und Ecken der Wandkörper eines Geschosses für den Fang. */
export function fangGeometrie(id: string): ReadonlySignal<FangGeometrie> {
  let s = fangSignale.get(id);
  if (!s) {
    const skizze = skizzeFuerGeschoss(id);
    s = computed(() => {
      const aus: FangGeometrie = { punkte: [], linien: [] };
      for (const w of wandKoerper(skizze.value).values()) {
        const mitte = (i: 0 | 1): Punkt => ({ x: (w.innenkante[i].x + w.aussenkante[i].x) / 2, y: (w.innenkante[i].y + w.aussenkante[i].y) / 2 });
        aus.linien.push(
          { id: w.id + ":innen", a: w.innenkante[0], b: w.innenkante[1] },
          { id: w.id + ":aussen", a: w.aussenkante[0], b: w.aussenkante[1] },
          // Mitte des Wandkörpers: dort liegen Leitungen in der Wand.
          { id: w.id + ":mitte", a: mitte(0), b: mitte(1) },
        );
        w.polygon.forEach((p, i) => aus.punkte.push({ id: `${w.id}:${i}`, x: p.x, y: p.y }));
      }
      return aus;
    });
    fangSignale.set(id, s);
  }
  return s;
}

const wandSignale = new Map<string, ReadonlySignal<Punkt[][]>>();

/** Wandkörper eines Geschosses als Vielecke (für den Prüfhinweis „frei im Raum“ der Leitungen). */
export function wandVielecke(id: string): ReadonlySignal<Punkt[][]> {
  let s = wandSignale.get(id);
  if (!s) {
    const skizze = skizzeFuerGeschoss(id);
    s = computed(() => [...wandKoerper(skizze.value).values()].map((w) => w.polygon.map((p) => ({ x: p.x, y: p.y }))));
    wandSignale.set(id, s);
  }
  return s;
}

/** Umschließendes Rechteck des Grundrisses eines Geschosses; null, wenn er leer ist. */
export function grundrissBox(id: string): Box | null {
  return skizzenBox(skizzeFuerGeschoss(id).peek());
}

/** Grundriss blass und ohne Zeigerereignisse als Hintergrund. */
export function GrundrissUnterlage(p: { geschossId: string; zoom: number }) {
  return <GrundrissEbene skizze={skizzeFuerGeschoss(p.geschossId).value} zoom={p.zoom} unterlage />;
}
