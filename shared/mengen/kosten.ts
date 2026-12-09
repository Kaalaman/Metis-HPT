/**
 * Kosten – nur aus Materialpreisen (keine Lohnkosten).
 * Gerechnet wird nur, wenn die Preiseinheit auswertbar ist UND es dazu eine
 * berechnete Menge in genau dieser Einheit gibt. Sonst bleibt die Zeile ohne
 * Kosten und nennt den Grund.
 */
import type { Material } from "../library.ts";
import { type MengenEinheit, EINHEIT_NAME, lesePreisEinheit } from "./einheiten.ts";
import { type MaterialMenge, type MengenErgebnis, mengeIn } from "./mengen.ts";

export type KostenStatus =
  | "ok"
  /** Kein Preis (oder kein Preiswert) hinterlegt bzw. Material unbekannt. */
  | "kein-preis"
  /** Preiseinheit nicht auswertbar oder für dieses Material keine Menge in dieser Einheit. */
  | "einheit-passt-nicht"
  /** Die Menge in der Preiseinheit konnte nicht berechnet werden (Grund im Text, z. B. "Format fehlt", "Bereich, bitte Wert wählen"). */
  | "menge-fehlt";

export interface KostenZeile {
  materialId: string;
  name: string;
  status: KostenStatus;
  /** Klartext für die Zeile: "", "kein Preis", "Einheit passt nicht (€/Rolle)", "Rohdichte nur als Bereich, bitte Wert wählen" … */
  statusText: string;
  preis: number | null;
  /** Preiseinheit, wie sie beim Material steht. */
  preisEinheit: string | null;
  /** Gelesene Einheit des Preises, wenn auswertbar. */
  einheit: MengenEinheit | null;
  /** Die Menge, mit der gerechnet wurde (in `einheit`). */
  menge: number | null;
  kosten: number | null;
  /** Die zugehörige Mengenzeile. */
  material: MaterialMenge;
}

export interface KostenErgebnis {
  zeilen: KostenZeile[];
  /** Summe nur über Zeilen mit Kosten. */
  summe: number;
  mitKosten: number;
  /** Zeilen ohne Kosten insgesamt = keinPreis + einheitPasstNicht + mengeFehlt. */
  ohneKosten: number;
  keinPreis: number;
  einheitPasstNicht: number;
  mengeFehlt: number;
}

export function kostenZeile(mm: MaterialMenge, m: Material | undefined): KostenZeile {
  const basis = {
    materialId: mm.materialId,
    name: mm.name,
    preis: m?.preis?.wert ?? null,
    preisEinheit: m?.preis?.einheit ?? null,
    einheit: null as MengenEinheit | null,
    menge: null as number | null,
    kosten: null as number | null,
    material: mm,
  };
  if (!m || !m.preis || m.preis.wert == null || !Number.isFinite(m.preis.wert)) {
    return { ...basis, status: "kein-preis", statusText: "kein Preis" };
  }
  const e = lesePreisEinheit(m.preis.einheit);
  if (!e) {
    return { ...basis, status: "einheit-passt-nicht", statusText: `Einheit passt nicht (${m.preis.einheit ?? "keine Einheit"})` };
  }
  const menge = mengeIn(mm, e.einheit);
  if (!menge) {
    const grund = mm.nichtBerechnet.find((x) => x.einheit === e.einheit);
    if (grund) {
      return { ...basis, einheit: e.einheit, status: "menge-fehlt", statusText: `${grund.grund} – keine Menge in ${EINHEIT_NAME[e.einheit]}` };
    }
    return { ...basis, einheit: e.einheit, status: "einheit-passt-nicht", statusText: `Einheit passt nicht (${m.preis.einheit})` };
  }
  return {
    ...basis,
    einheit: e.einheit,
    menge: menge.wert,
    kosten: (menge.wert / e.faktor) * m.preis.wert,
    status: "ok",
    statusText: "",
  };
}

export function berechneKosten(
  mengen: MengenErgebnis | readonly MaterialMenge[],
  material: (id: string) => Material | undefined,
): KostenErgebnis {
  const liste: readonly MaterialMenge[] = "materialien" in mengen ? mengen.materialien : mengen;
  const zeilen = liste.map((mm) => kostenZeile(mm, material(mm.materialId)));
  const zaehle = (s: KostenStatus): number => zeilen.filter((z) => z.status === s).length;
  const mitKosten = zaehle("ok");
  return {
    zeilen,
    summe: zeilen.reduce((s, z) => s + (z.kosten ?? 0), 0),
    mitKosten,
    ohneKosten: zeilen.length - mitKosten,
    keinPreis: zaehle("kein-preis"),
    einheitPasstNicht: zaehle("einheit-passt-nicht"),
    mengeFehlt: zaehle("menge-fehlt"),
  };
}
