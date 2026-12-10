import { effect, signal } from "@preact/signals";
import { newId } from "../../../../shared/id.ts";
import { artVon } from "../../../../shared/installation/katalog.ts";
import { INST_LEITUNG, type InstLeitungData } from "../../../../shared/installation/model.ts";
import type { PunktTreffer } from "../../drei/Ansicht3D.tsx";
import type { V3 } from "../../drei/typen.ts";
import { geschossId, setzeAuswahl } from "../../state.ts";
import { toast } from "../../ui/toast.tsx";
import { aufbauVon, bibliothekStand, ladeBibliothek } from "../bibliothek/index.tsx";
import { raeume } from "../raeume/daten.ts";
import { fuehreAus, namenImGeschoss, wz } from "./daten.ts";
import { ebeneImAufbau, ebenenMeldung, haengeAn, leitungAusKette, leseZielId, punktInEbene, type ZielLage } from "./drei-zeichnen.ts";
import { naechsterName, neueLeitung } from "./logik.ts";

/**
 * Leitung in der 3D-Ansicht zeichnen: Kette der Punkte (schon in der Installationsebene) und die
 * Aktionen dazu. Rechnung in drei-zeichnen.ts.
 */

/** Gesetzte Punkte der Leitung, die gerade in 3D gezeichnet wird. */
export const kette3D = signal<V3[]>([]);

// Anderes Werkzeug gewählt: die angefangene Kette verwerfen. Leitungswerkzeug: die Bibliothek
// laden, denn die Aufbauten (mit ihrer Installationsebene) kommen von dort.
effect(() => {
  const art = wz.value.werkzeug.art;
  if (art !== "leitung" && kette3D.peek().length) kette3D.value = [];
  if (art === "leitung") void ladeBibliothek();
});

/** Gewählte Leitungsart, wenn in 3D gezeichnet wird; sonst null. */
export function leitungsKennung(): string | null {
  const w = wz.value.werkzeug;
  return w.art === "leitung" ? w.kennung : null;
}

/** Klick in der 3D-Ansicht im Zeichenmodus. */
export function klick3D(t: PunktTreffer | null): void {
  if (!t) {
    toast("Bitte auf eine Wand oder einen Boden eines Raums klicken.", 3500);
    return;
  }
  const ziel = leseZielId(t.id);
  const raum = ziel ? raeume.peek().find((r) => r.raumKey === ziel.raumKey) : undefined;
  const f = ziel ? raum?.flaechen.find((x) => x.flaecheKey === ziel.flaecheKey) : undefined;
  if (!raum || !f) {
    toast("Bitte auf eine Wand oder einen Boden eines Raums klicken.", 3500);
    return;
  }
  if (f.aufbauId && bibliothekStand.peek() !== "ja") {
    void ladeBibliothek();
    toast(bibliothekStand.peek() === "fehler" ? "Die Bibliothek mit den Aufbauten konnte nicht geladen werden." : "Die Aufbauten werden noch geladen – bitte gleich noch einmal klicken.", 3500);
    return;
  }
  const aufbau = aufbauVon(f.aufbauId);
  const ebene = ebeneImAufbau(f.art, aufbau ? aufbau.schichten : null);
  const flaechenName = `${raum.name} – ${f.name}`;
  if (!ebene.ok) {
    toast(ebenenMeldung(ebene.grund, flaechenName, aufbau?.name ?? null), 7000);
    return;
  }
  const d = f.detail;
  const lage: ZielLage = d.art === "wand" ? { art: "wand", a: d.kanteVon, b: d.kanteBis, raum: raum.polygon } : { art: "boden" };
  kette3D.value = haengeAn(kette3D.peek(), punktInEbene(t.punkt, lage, ebene.tiefe_cm));
}

/** Kette als Leitung anlegen (Doppelklick oder Enter). */
export function beende3D(): void {
  const kennung = leitungsKennung();
  const art = kennung ? artVon(kennung) : undefined;
  const g = geschossId.peek();
  const lz = leitungAusKette(kette3D.peek());
  if (!art || !g || !lz) {
    if (kette3D.peek().length > 0) toast("Eine Leitung braucht mindestens zwei Punkte.", 3500);
    return;
  }
  // Vorlage für die übrigen Felder; Punkte und Höhen kommen aus der Kette (auch senkrechte Stücke).
  const vorlage = neueLeitung(g, art, [{ x: 0, y: 0 }, { x: 1, y: 0 }], naechsterName(art.name, namenImGeschoss()));
  if (!vorlage) return;
  const data: InstLeitungData = { ...vorlage, punkte: lz.punkte, hoehen_cm: lz.hoehen_cm, verlegung: "in der Installationsebene (3D gezeichnet)" };
  const id = newId();
  fuehreAus(`${art.name} in 3D zeichnen`, [{ op: "put", id, type: INST_LEITUNG, data }]);
  kette3D.value = [];
  setzeAuswahl([id]);
}

export function brich3DAb(): void {
  kette3D.value = [];
}

export function nimm3DZurueck(): void {
  kette3D.value = kette3D.peek().slice(0, -1);
}
