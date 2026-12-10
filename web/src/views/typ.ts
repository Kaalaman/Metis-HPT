import type { ComponentType } from "preact";
import type { AnsichtId } from "../state.ts";
import type { Handlung } from "../ui/kontextmenue.tsx";
import type { Bereich, MenueEintrag } from "../ui/menue.ts";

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
  /**
   * Rechte Maustaste irgendwo in einer der drei Spalten (außer dort, wo ein Element das Menü
   * selbst öffnet): Einträge der Ansicht, nach denen des angeklickten Elements und vor denen
   * des Rahmens. Wird beim Öffnen aufgerufen und darf den Zustand lesen (`peek`).
   */
  kontext?: (bereich: Exclude<Bereich, "kopf">) => readonly MenueEintrag<Handlung>[];
}
