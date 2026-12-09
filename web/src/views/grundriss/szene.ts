/**
 * Signal-Hülle um den Szenenbau (drei.ts): liest Skizze, Räume, Raumhöhen und Geschosse
 * des geöffneten Speicherstands. Je Geschoss und Darstellung wird ein Signal angelegt;
 * es rechnet nur neu, wenn sich die Daten ändern.
 */
import { computed, signal, type ReadonlySignal } from "@preact/signals";
import { vereine } from "../../drei/typen.ts";
import { geschosse } from "../../geschosse.ts";
import { alleRaeume } from "../../modell/raumdaten.ts";
import { raeumeFuerGeschoss, skizzeFuerGeschoss } from "./daten.ts";
import { ANGEDEUTETE_WANDHOEHE_CM, baueGrundrissSzene, versetze, type GrundrissSzene } from "./drei.ts";

/** Schalter „Andere Geschosse zeigen“ der 3D-Ansicht des Grundrisses (Vorgabe aus). */
export const andereGeschosseZeigen = signal(false);

/** Hinterlegte Höhe eines Geschosses; null, wenn keine brauchbare da ist (nichts wird angenommen). */
function geschosshoehe(id: string): number | null {
  const g = geschosse.value.find((x) => x.id === id);
  const h = (g?.data as { hoehe_cm?: unknown } | undefined)?.hoehe_cm;
  return typeof h === "number" && Number.isFinite(h) && h > 0 ? h : null;
}

const szenen = new Map<string, ReadonlySignal<GrundrissSzene>>();

/**
 * Grundriss eines Geschosses als 3D-Szene (z = 0 ist der Boden dieses Geschosses).
 * `blass` und `stumm` machen daraus eine Unterlage (Installation, andere Geschosse).
 * Liest Signale: Komponenten zeichnen bei Änderungen neu.
 */
export function grundrissSzene(geschossId: string, opt?: { blass?: boolean; stumm?: boolean }): GrundrissSzene {
  const blass = opt?.blass === true;
  const stumm = opt?.stumm === true;
  const schluessel = `${geschossId}|${blass ? 1 : 0}|${stumm ? 1 : 0}`;
  let s = szenen.get(schluessel);
  if (!s) {
    const skizze = skizzeFuerGeschoss(geschossId);
    const raeume = raeumeFuerGeschoss(geschossId);
    s = computed(() =>
      baueGrundrissSzene(
        {
          skizze: skizze.value,
          geschosshoehe_cm: geschosshoehe(geschossId),
          raumHoehen: alleRaeume().filter((r) => r.geschossId === geschossId),
          raeume: raeume.value,
        },
        { blass, stumm },
      ),
    );
    szenen.set(schluessel, s);
  }
  return s.value;
}

/**
 * Wie `grundrissSzene`, dazu die übrigen Geschosse blass und nicht anklickbar, um ihre
 * Geschosshöhen nach oben bzw. unten versetzt. Deckenstärken kennt das Modell nicht: die
 * Geschosse stehen ohne Zwischenraum aufeinander. Ohne Geschosshöhe gilt für den Versatz
 * dieselbe Darstellungs-Konstante wie für angedeutete Wände.
 */
export function grundrissSzeneMitGeschossen(geschossId: string): GrundrissSzene {
  let s = stapel.get(geschossId);
  if (!s) {
    s = computed(() => baueStapel(geschossId));
    stapel.set(geschossId, s);
  }
  return s.value;
}

const stapel = new Map<string, ReadonlySignal<GrundrissSzene>>();

function baueStapel(geschossId: string): GrundrissSzene {
  const eigen = grundrissSzene(geschossId);
  const alle = geschosse.value;
  const i = alle.findIndex((g) => g.id === geschossId);
  if (i < 0 || alle.length < 2) return eigen;
  const hoehe = (k: number): number => geschosshoehe(alle[k]!.id) ?? ANGEDEUTETE_WANDHOEHE_CM;
  const teile = [];
  let z = 0;
  for (let k = i + 1; k < alle.length; k++) {
    z += hoehe(k - 1);
    teile.push(versetze(grundrissSzene(alle[k]!.id, { blass: true, stumm: true }), z));
  }
  z = 0;
  for (let k = i - 1; k >= 0; k--) {
    z -= hoehe(k);
    teile.push(versetze(grundrissSzene(alle[k]!.id, { blass: true, stumm: true }), z));
  }
  return { ...vereine(...teile, eigen), hoeheFehlt: eigen.hoeheFehlt, oeffnungenOhneHoehe: eigen.oeffnungenOhneHoehe };
}
