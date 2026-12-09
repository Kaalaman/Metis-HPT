/**
 * Ein Element ist die kleinste einzeln gespeicherte Einheit eines Speicherstands
 * (Geschoss, Punkt, Wand, Bedingung, Objekt ...). Der Server kennt nur die Hülle;
 * `data` ist für ihn undurchsichtiges JSON. Die Bedeutung je `type` steht in
 * shared/sketch/model.ts.
 */
export interface ElementRecord<T = unknown> {
  id: string;
  type: string;
  data: T;
  /** Zählt bei jeder Änderung um 1 hoch, beginnt bei 1. */
  version: number;
  /** Name der Person, die zuletzt geändert hat. */
  updatedBy: string;
  /** ISO-Zeitpunkt der letzten Änderung. */
  updatedAt: string;
}

/** Änderung, wie sie ein Client schickt. Letzte Änderung gewinnt. */
export type ElementOp =
  | { op: "put"; id: string; type: string; data: unknown }
  | { op: "del"; id: string };

/** Änderung, wie sie der Server nach dem Speichern verteilt. */
export type AppliedOp = { op: "put"; el: ElementRecord } | { op: "del"; id: string };

/** Element ohne Verwaltungsfelder, für Export und Import. */
export interface ElementExport {
  id: string;
  type: string;
  data: unknown;
}
