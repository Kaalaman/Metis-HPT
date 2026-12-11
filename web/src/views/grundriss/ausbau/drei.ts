/**
 * Ausbau-Elemente als 3D-Szene – rein, ohne DOM (Tests: web/test/ausbau-drei.test.ts).
 * Jedes Element aus den Teilen seiner Form (shared/ausbau/form.ts), über `teileFlaechen`.
 */
import { ARTEN } from "../../../../../shared/ausbau/katalog.ts";
import { ausbauTeile, klasseVonArt, type AusbauElement } from "../../../../../shared/ausbau/model.ts";
import type { Szene } from "../../../drei/typen.ts";
import { teileFlaechen } from "./koerper.ts";

export interface AusbauSzenenOptionen {
  /** Blass (Unterlage im Rohbau, in der Installation). */
  blass?: boolean;
  /** Nicht anklickbar. */
  stumm?: boolean;
  /** Einrichtung mitzeichnen (Vorgabe ja); Bauteile immer. */
  einrichtung?: boolean;
  /** Ids mit Befund („passt nicht“): mit Warnrand. */
  befund?: ReadonlySet<string>;
}

export const FARBE_BEFUND = "var(--warn, #c77700)";

export function baueAusbauSzene(elemente: readonly AusbauElement[], opt: AusbauSzenenOptionen = {}): Szene {
  const flaechen = [];
  for (const e of elemente) {
    const d = e.data;
    const klasse = klasseVonArt(d.art);
    if (klasse === "einrichtung" && opt.einrichtung === false) continue;
    const negativ = ARTEN[d.art]?.negativ === true;
    const deckkraft = opt.blass ? 0.3 : negativ ? 0.35 : undefined;
    const stil = {
      id: e.id,
      fuellung: "var(--surface)",
      rand: opt.befund?.has(e.id) ? FARBE_BEFUND : "var(--ink)",
      ...(deckkraft !== undefined ? { deckkraft } : {}),
      ...(opt.stumm ? { stumm: true } : {}),
    };
    flaechen.push(...teileFlaechen(ausbauTeile(d), { x: d.x, y: d.y, winkel_grad: d.winkel_grad, z0: d.unterkante_cm }, stil));
  }
  return { flaechen, linien: [], marken: [] };
}
