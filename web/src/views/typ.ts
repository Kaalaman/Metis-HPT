import type { ComponentType } from "preact";
import type { AnsichtId } from "../state.ts";

/**
 * Eine Ansicht füllt die drei Spalten des Rahmens. Die Komponenten bekommen keine
 * Eigenschaften; sie lesen ihren Zustand aus Signalen (state.ts, sync.ts, eigene).
 * Eigener Zustand, den alle drei Spalten teilen, gehört als Signal in das Modul der Ansicht.
 */
export interface Ansicht {
  id: AnsichtId;
  /** Beschriftung des Reiters bzw. im Pfad der Kopfzeile. */
  titel: string;
  /** Linke Spalte: Auswahl und Struktur. */
  Links: ComponentType;
  /** Mittlere Spalte: die Ansicht selbst (eine oder mehrere `.card`). */
  Mitte: ComponentType;
  /** Rechte Spalte: Eigenschaften des angeklickten Teils. */
  Rechts: ComponentType;
}
