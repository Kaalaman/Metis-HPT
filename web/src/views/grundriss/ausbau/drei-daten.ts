/**
 * Setzen in der 3D-Ansicht des Ausbaus: Kette der Achsenpunkte, Zielflächen der Räume und die
 * Aktionen auf einen Klick. Rechnung in drei-setzen.ts, Zielflächen in drei/ziele.ts.
 */
import { computed, effect, signal } from "@preact/signals";
import { AUSBAU, klasseVonArt, type AusbauData } from "../../../../../shared/ausbau/model.ts";
import type { ElementOp } from "../../../../../shared/element.ts";
import { newId } from "../../../../../shared/id.ts";
import type { PunktTreffer } from "../../../drei/Ansicht3D.tsx";
import type { V3 } from "../../../drei/typen.ts";
import { leseZielId, wandNachInnen, type ZielEingang } from "../../../drei/ziele.ts";
import { einrichtungVon } from "../../../modell/einrichtung.ts";
import { alleRaeume, type RaumInfo } from "../../../modell/raumdaten.ts";
import { geschossId, setzeAuswahl } from "../../../state.ts";
import { toast } from "../../../ui/toast.tsx";
import { flaecheImRaum } from "../../raeume/drei.ts";
import { deckeBei, fuehreAus, meldeBefund, naechsterName, vorlageAus, wz } from "./daten.ts";
import { achseAusPunkten, achsPunkt, haengeAchsPunkt, istKettenArt, reichtBisDecke, setzeIn3D, type Anlage } from "./drei-setzen.ts";

/** Achsenpunkte des Bauteils, das gerade in 3D gezeichnet wird. */
export const kette3D = signal<V3[]>([]);

// Anderes Werkzeug oder andere Vorlage: die angefangene Kette verwerfen.
let letzteVorlage: string | null = null;
effect(() => {
  const w = wz.value.werkzeug;
  const v = w.art === "auswahl" ? null : `${w.art}:${w.vorlageId}`;
  if (v !== letzteVorlage && kette3D.peek().length) kette3D.value = [];
  letzteVorlage = v;
});

const raeumeImGeschoss = computed<RaumInfo[]>(() => {
  const g = geschossId.value;
  return g ? alleRaeume().filter((r) => r.geschossId === g) : [];
});

/** Böden, Wände und Decken der Räume des Geschosses als Zielflächen. */
export const ziele3D = computed<ZielEingang[]>(() =>
  raeumeImGeschoss.value.flatMap((r) =>
    r.flaechen.flatMap((f) => {
      const g = flaecheImRaum(r, f);
      return g ? [{ raumKey: r.raumKey, flaecheKey: f.flaecheKey, art: f.art, punkte: g.punkte, loecher: g.loecher }] : [];
    }),
  ),
);

/** Wird in 3D gerade gesetzt (eine Vorlage ist gewählt)? */
export function setztIn3D(): boolean {
  return wz.value.werkzeug.art !== "auswahl";
}

function anlageVon(t: PunktTreffer | null): Anlage | null {
  const ziel = t ? leseZielId(t.id) : null;
  const raum = ziel ? raeumeImGeschoss.peek().find((r) => r.raumKey === ziel.raumKey) : undefined;
  const f = ziel ? raum?.flaechen.find((x) => x.flaecheKey === ziel.flaecheKey) : undefined;
  if (!raum || !f) return null;
  const d = f.detail;
  if (d.art === "wand") return { art: "wand", innen: wandNachInnen(d.kanteVon, d.kanteBis, raum.polygon) };
  return { art: d.art };
}

const DANEBEN = "Bitte auf einen Boden, eine Wand oder eine Decke eines Raums klicken.";

/** Klick in der 3D-Ansicht, während eine Vorlage gewählt ist. */
export function klick3D(t: PunktTreffer | null): void {
  const st = wz.peek();
  const w = st.werkzeug;
  const g = geschossId.peek();
  if (w.art === "auswahl" || !g) return;
  const anlage = anlageVon(t);
  if (!t || !anlage) {
    toast(DANEBEN, 3500);
    return;
  }
  const v = einrichtungVon(w.vorlageId);
  if (!v) {
    toast("Die Vorlage ist nicht (mehr) in der Bibliothek.");
    return;
  }
  const vorlage = vorlageAus(v);
  const decke = deckeBei(g, t.punkt);
  if (w.art === "setzen") {
    const r = setzeIn3D(vorlage, g, t.punkt, anlage, decke, st.winkel_grad, naechsterName(v.name));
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
  kette3D.value = haengeAchsPunkt(kette3D.peek(), achsPunkt(vorlage, t.punkt, anlage, decke));
  if (!istKettenArt(v.art) && kette3D.peek().length >= 2) beende3D();
}

/** Kette als Bauteil(e) anlegen: je Stück ein Element (Doppelklick oder Enter; Balken nach zwei Punkten). */
export function beende3D(): void {
  const w = wz.peek().werkzeug;
  const g = geschossId.peek();
  const kette = kette3D.peek();
  const v = w.art === "achse" ? einrichtungVon(w.vorlageId) : undefined;
  if (!v || !g || kette.length < 2) {
    if (kette.length > 0) toast("Es braucht mindestens zwei Punkte.", 3500);
    return;
  }
  const vorlage = vorlageAus(v);
  const ops: ElementOp[] = [];
  const ids: string[] = [];
  const namen = new Set<string>();
  let senkrecht = 0;
  for (let i = 1; i < kette.length; i++) {
    const a = kette[i - 1]!;
    const b = kette[i]!;
    const mitte = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const name = naechsterName(v.name, namen);
    const d: AusbauData | null = achseAusPunkten(vorlage, g, a, b, deckeBei(g, mitte), name);
    if (!d) {
      senkrecht++;
      continue;
    }
    namen.add(name);
    const id = newId();
    ids.push(id);
    ops.push({ op: "put", id, type: AUSBAU, data: d });
  }
  kette3D.value = [];
  if (senkrecht) toast(`${senkrecht} senkrechte${senkrecht === 1 ? "s Stück wurde" : " Stücke wurden"} übergangen – Bauteile liegen waagrecht.`, 5000);
  if (!ops.length) return;
  fuehreAus(ops.length === 1 ? `${v.name} setzen` : `${ops.length} × ${v.name} setzen`, ops);
  setzeAuswahl(ids);
}

export function brich3DAb(): void {
  kette3D.value = [];
}

export function nimm3DZurueck(): void {
  kette3D.value = kette3D.peek().slice(0, -1);
}

/** Hinweis über der 3D-Ansicht beim Setzen. */
export function hinweis3D(): string | null {
  const w = wz.value.werkzeug;
  if (w.art === "auswahl") return null;
  const v = einrichtungVon(w.vorlageId);
  if (!v) return null;
  const n = kette3D.value.length;
  if (w.art === "setzen" && reichtBisDecke(v.art)) return `„${v.name}“ setzen: auf Boden, Wand oder Decke klicken – reicht vom Boden bis zur Decke. Esc beendet.`;
  if (w.art === "setzen" && v.art === "nische") return `„${v.name}“ setzen: auf eine Wand klicken – die Mitte der Nische liegt auf der Klickhöhe. Esc beendet.`;
  if (w.art === "setzen") {
    const wand = klasseVonArt(v.art) === "einrichtung" ? "an einer Wand mit der Rückseite an die Wand" : "an einer Wand an die Wand";
    return `„${v.name}“ setzen: auf den Boden klicken (R dreht), ${wand}, an der Decke darunter hängend. Esc beendet.`;
  }
  if (istKettenArt(v.art)) {
    return n === 0
      ? `„${v.name}“: Punkte auf Boden, Wand oder Decke klicken – das Bauteil liegt an der Fläche. Doppelklick oder Enter legt es an.`
      : `${n} Punkt${n === 1 ? "" : "e"} gesetzt. Weiter klicken; Doppelklick oder Enter legt an, Rücktaste nimmt den letzten weg, Esc bricht ab.`;
  }
  return n === 0 ? `„${v.name}“: Anfang klicken (Oberkante an der Decke).` : "Ende klicken. Esc bricht ab.";
}
