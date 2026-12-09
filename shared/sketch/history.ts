/**
 * Rückgängig / Wiederholen als Stapel umkehrbarer Schritte.
 *
 * Ein Schritt merkt sich je betroffenem Element den Stand VOR und NACH der
 * Änderung. Die Umkehrung wird also aus dem Zustand vor der Änderung
 * berechnet (`zustand` = Nachschlagefunktion auf den aktuellen Stand, z. B.
 * der Element-Speicher der Oberfläche).
 *
 * Mehrere Nutzer: Jeder Browser führt seinen eigenen Verlauf, Umkehren
 * betrifft nur die eigenen Schritte. Beim Umkehren wird gegen den AKTUELLEN
 * Stand geprüft und übersprungen statt Fehler zu werfen:
 * - Ein Element, das der Schritt nur geändert hatte und das inzwischen jemand
 *   gelöscht hat, wird nicht wiederbelebt.
 * - Ein Element, das der Schritt angelegt hatte und das schon weg ist, wird
 *   nicht noch einmal gelöscht.
 * - Würde ein wiederhergestelltes Element auf etwas verweisen, das es nicht
 *   mehr gibt (z. B. Linie, deren Punkt ein anderer gelöscht hat), wird es
 *   samt allem, was wiederum darauf verweist, ausgelassen (`referenzen`).
 * Hat inzwischen jemand anderes dasselbe Element geändert, gewinnt wie
 * überall die letzte Änderung – hier also das Umkehren.
 */
import type { ElementOp } from "../element.ts";
import { referenzenVon } from "./model.ts";

export interface Stand {
  type: string;
  data: unknown;
}

/** Nachschlagen des aktuellen Stands eines Elements; undefined = gibt es nicht. */
export type Zustand = (id: string) => Stand | undefined;

export interface SchrittEintrag {
  id: string;
  vorher?: Stand;
  nachher?: Stand;
}

export interface Schritt {
  /** Anzeigename, z. B. "Wand zeichnen". */
  name: string;
  eintraege: SchrittEintrag[];
}

export interface VerlaufOptionen {
  /** Höchste Zahl gemerkter Schritte, Standard 200. */
  limit?: number;
  /** Verweise eines Elements auf andere Elemente; Standard: referenzenVon aus model.ts. */
  referenzen?: (type: string, data: unknown) => string[];
}

/** Schritt aus Ops und dem Zustand VOR der Änderung bilden. Mehrere Ops zur selben id werden zusammengefasst. */
export function erzeugeSchritt(zustand: Zustand, ops: readonly ElementOp[], name = ""): Schritt {
  const nachId = new Map<string, SchrittEintrag>();
  for (const op of ops) {
    let e = nachId.get(op.id);
    if (!e) {
      e = { id: op.id };
      const vor = zustand(op.id);
      if (vor) e.vorher = { type: vor.type, data: vor.data };
      nachId.set(op.id, e);
    }
    if (op.op === "put") e.nachher = { type: op.type, data: op.data };
    else delete e.nachher;
  }
  return { name, eintraege: [...nachId.values()].filter((e) => e.vorher !== undefined || e.nachher !== undefined) };
}

function opsFuer(
  schritt: Schritt,
  richtung: "zurueck" | "vor",
  zustand: Zustand,
  referenzen: (type: string, data: unknown) => string[],
): ElementOp[] {
  const geplant: { id: string; ziel?: Stand }[] = [];
  for (const e of schritt.eintraege) {
    const ziel = richtung === "zurueck" ? e.vorher : e.nachher;
    const quelle = richtung === "zurueck" ? e.nachher : e.vorher;
    const jetzt = zustand(e.id);
    if (ziel) {
      // Nur geändert (nicht von uns gelöscht) und inzwischen von jemand anderem entfernt: nicht wiederbeleben.
      if (quelle && !jetzt) continue;
      geplant.push({ id: e.id, ziel });
    } else if (jetzt) {
      geplant.push({ id: e.id });
    }
  }
  // Wiederherstellungen ohne gültige Verweise auslassen (wiederholt, weil Auslassen weitere nach sich zieht).
  let geaendert = true;
  while (geaendert) {
    geaendert = false;
    const entsteht = new Set<string>();
    const verschwindet = new Set<string>();
    for (const g of geplant) (g.ziel ? entsteht : verschwindet).add(g.id);
    for (let i = geplant.length - 1; i >= 0; i--) {
      const g = geplant[i]!;
      if (!g.ziel) continue;
      const fehlt = referenzen(g.ziel.type, g.ziel.data).some((r) => !entsteht.has(r) && (verschwindet.has(r) || !zustand(r)));
      if (fehlt) {
        geplant.splice(i, 1);
        geaendert = true;
      }
    }
  }
  return geplant.map((g): ElementOp => (g.ziel ? { op: "put", id: g.id, type: g.ziel.type, data: g.ziel.data } : { op: "del", id: g.id }));
}

/** Verlauf eines Nutzers (je Browser-Sitzung und Speicherstand einer). */
export class Verlauf {
  private zurueckStapel: Schritt[] = [];
  private vorStapel: Schritt[] = [];
  private readonly limit: number;
  private readonly referenzen: (type: string, data: unknown) => string[];

  constructor(opt?: VerlaufOptionen) {
    this.limit = opt?.limit ?? 200;
    this.referenzen = opt?.referenzen ?? referenzenVon;
  }

  /**
   * Eigene Änderung vermerken. `zustand` muss den Stand VOR dem Anwenden der
   * Ops liefern. Gibt die Ops unverändert zurück (zum Senden). Leert den
   * Wiederholen-Stapel.
   */
  ausfuehren(zustand: Zustand, ops: readonly ElementOp[], name = ""): ElementOp[] {
    const schritt = erzeugeSchritt(zustand, ops, name);
    if (schritt.eintraege.length > 0) {
      this.zurueckStapel.push(schritt);
      if (this.zurueckStapel.length > this.limit) this.zurueckStapel.shift();
      this.vorStapel = [];
    }
    return [...ops];
  }

  /** Letzten eigenen Schritt umkehren; liefert die zu sendenden Ops (leer, wenn nichts mehr zu tun ist). */
  undo(zustand: Zustand): ElementOp[] {
    const schritt = this.zurueckStapel.pop();
    if (!schritt) return [];
    this.vorStapel.push(schritt);
    return opsFuer(schritt, "zurueck", zustand, this.referenzen);
  }

  /** Zuletzt umgekehrten Schritt wiederholen; liefert die zu sendenden Ops. */
  redo(zustand: Zustand): ElementOp[] {
    const schritt = this.vorStapel.pop();
    if (!schritt) return [];
    this.zurueckStapel.push(schritt);
    return opsFuer(schritt, "vor", zustand, this.referenzen);
  }

  get kannUndo(): boolean {
    return this.zurueckStapel.length > 0;
  }

  get kannRedo(): boolean {
    return this.vorStapel.length > 0;
  }

  /** Name des Schritts, den undo() als nächstes umkehrt. */
  get undoName(): string | undefined {
    return this.zurueckStapel[this.zurueckStapel.length - 1]?.name;
  }

  get redoName(): string | undefined {
    return this.vorStapel[this.vorStapel.length - 1]?.name;
  }

  leeren(): void {
    this.zurueckStapel = [];
    this.vorStapel = [];
  }
}
