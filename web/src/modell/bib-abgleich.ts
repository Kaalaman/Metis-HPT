import type { BibAenderung, BibArt, Peer } from "../../../shared/protocol.ts";
import { bibSchluessel } from "../../../shared/protocol.ts";

/**
 * Reine Logik für den Live-Abgleich der Bibliothek (Materialien, Aufbauten, Verlegeregeln) –
 * ohne DOM, WebSocket und Signale, damit sie mit node:test prüfbar ist.
 *
 * Regeln:
 *  - Jeder Datensatz trägt eine `version`, die der Server bei jedem Speichern erhöht.
 *    Ein eintreffender Datensatz wird nur übernommen, wenn hier kein neuerer steht
 *    (eine verspätete ältere Meldung überschreibt nichts).
 *  - Läuft gerade eine eigene Änderung an diesem Datensatz zum Server (`offen`), wird die
 *    Meldung zurückgestellt und erst eingespielt, wenn die eigene Antwort da ist.
 *  - Meldungen, die während eines Ladens der ganzen Liste eintreffen, werden nach dem Laden
 *    noch einmal eingespielt (das Geladene kann älter sein als die Meldung).
 * Alle Funktionen geben neue Listen zurück; ändert sich nichts, kommt dieselbe Liste zurück.
 */

export interface Versioniert {
  id: string;
  version: number;
}

/**
 * Datensatz einspielen: ersetzen oder anfügen. Steht hier schon eine neuere Fassung, bleibt
 * die Liste unverändert (dieselbe Liste kommt zurück). Bei gleicher Version gewinnt der
 * eintreffende Datensatz (er kommt vom Server, hier steht evtl. eine vorläufige Fassung);
 * ist er inhaltlich gleich, bleibt die Liste unverändert.
 */
export function spieleDatensatzEin<T extends Versioniert>(liste: readonly T[], r: T, sortiere?: (a: T, b: T) => number): readonly T[] {
  const alt = liste.find((x) => x.id === r.id);
  if (alt) {
    if (alt.version > r.version) return liste;
    if (alt === r || (alt.version === r.version && JSON.stringify(alt) === JSON.stringify(r))) return liste;
  }
  const neu = alt ? liste.map((x) => (x.id === r.id ? r : x)) : [...liste, r];
  return sortiere ? neu.sort(sortiere) : neu;
}

/** Datensatz entfernen; dieselbe Liste, wenn es ihn nicht gibt. */
export function entferneDatensatz<T extends { id: string }>(liste: readonly T[], id: string): readonly T[] {
  return liste.some((x) => x.id === id) ? liste.filter((x) => x.id !== id) : liste;
}

/** Eine Änderung für genau eine Art von Datensatz. */
export type Aenderung<T> = { op: "put"; datensatz: T } | { op: "del"; id: string };

/** Die Änderungen einer Art aus einer Meldung herausgreifen (Reihenfolge bleibt). */
export function aenderungenDerArt<T>(aenderungen: readonly BibAenderung[], art: BibArt): Aenderung<T>[] {
  const out: Aenderung<T>[] = [];
  for (const x of aenderungen) {
    if (x.art !== art) continue;
    out.push(x.op === "put" ? { op: "put", datensatz: x.datensatz as T } : { op: "del", id: x.id });
  }
  return out;
}

export interface Eingang<T> {
  aenderung: Aenderung<T>;
  /** Wer geändert hat. */
  name: string;
  /** true = die Änderung kam von dieser Oberfläche selbst. */
  eigene: boolean;
}

export interface AbgleichZustand<T extends Versioniert> {
  liste: readonly T[];
  /** Zurückgestellte Meldungen je Kennung (eigene Änderung war unterwegs). */
  zurueck: ReadonlyMap<string, Eingang<T>>;
  /** Meldungen seit Beginn eines Ladens; null = es wird nicht geladen. */
  puffer: readonly Eingang<T>[] | null;
}

export function leererAbgleich<T extends Versioniert>(liste: readonly T[] = []): AbgleichZustand<T> {
  return { liste, zurueck: new Map(), puffer: null };
}

/** Was die Oberfläche dem Nutzer zeigen soll. */
export type Ereignis<T> =
  /** Jemand anderes hat diesen Datensatz geändert oder angelegt. */
  | { art: "geaendert"; id: string; name: string }
  /** Jemand anderes hat diesen Datensatz gelöscht. */
  | { art: "geloescht"; datensatz: T; name: string };

export interface AbgleichErgebnis<T extends Versioniert> {
  zustand: AbgleichZustand<T>;
  ereignisse: Ereignis<T>[];
}

export interface EinspielOptionen<T> {
  /** Läuft zu dieser Kennung gerade eine eigene Änderung zum Server? */
  offen?: (id: string) => boolean;
  sortiere?: (a: T, b: T) => number;
  /** false = Liste ist noch nicht geladen: nur vormerken (Puffer), nichts einspielen. */
  geladen?: boolean;
  /** true = keine Ereignisse melden (erneutes Einspielen nach dem Laden). */
  still?: boolean;
}

/** Eine eintreffende Meldung anwenden. */
export function spieleEin<T extends Versioniert>(z: AbgleichZustand<T>, e: Eingang<T>, opt: EinspielOptionen<T> = {}): AbgleichErgebnis<T> {
  const ereignisse: Ereignis<T>[] = [];
  const puffer = z.puffer && !opt.still ? [...z.puffer, e] : z.puffer;
  if (opt.geladen === false) return { zustand: { ...z, puffer }, ereignisse };

  const x = e.aenderung;
  if (x.op === "put") {
    const id = x.datensatz.id;
    if (opt.offen?.(id)) {
      const zurueck = new Map(z.zurueck);
      zurueck.set(id, e);
      return { zustand: { ...z, zurueck, puffer }, ereignisse };
    }
    const liste = spieleDatensatzEin(z.liste, x.datensatz, opt.sortiere);
    if (liste !== z.liste && !e.eigene && !opt.still) ereignisse.push({ art: "geaendert", id, name: e.name });
    return { zustand: { ...z, liste, puffer }, ereignisse };
  }

  let zurueck = z.zurueck;
  if (zurueck.has(x.id)) {
    const m = new Map(zurueck);
    m.delete(x.id);
    zurueck = m;
  }
  const weg = z.liste.find((r) => r.id === x.id);
  if (weg && !e.eigene && !opt.still) ereignisse.push({ art: "geloescht", datensatz: weg, name: e.name });
  return { zustand: { liste: entferneDatensatz(z.liste, x.id), zurueck, puffer }, ereignisse };
}

/** Laden der ganzen Liste beginnt: ab jetzt Meldungen mitschreiben. */
export function ladenBeginnt<T extends Versioniert>(z: AbgleichZustand<T>): AbgleichZustand<T> {
  return { ...z, puffer: [] };
}

/** Laden ohne Ergebnis beendet (Fehler): Mitschrift verwerfen, Liste bleibt. */
export function ladenAbgebrochen<T extends Versioniert>(z: AbgleichZustand<T>): AbgleichZustand<T> {
  return z.puffer ? { ...z, puffer: null } : z;
}

/**
 * Die frisch geladene Liste übernehmen und die Meldungen, die während des Ladens kamen, noch
 * einmal einspielen: Neueres bleibt, inzwischen Gelöschtes kommt nicht zurück.
 */
export function ladenFertig<T extends Versioniert>(z: AbgleichZustand<T>, geladen: readonly T[], opt: EinspielOptionen<T> = {}): AbgleichZustand<T> {
  let neu: AbgleichZustand<T> = { liste: geladen, zurueck: z.zurueck, puffer: null };
  for (const e of z.puffer ?? []) neu = spieleEin(neu, e, { ...opt, geladen: true, still: true }).zustand;
  return neu;
}

/**
 * Die eigene Änderung an `id` ist beantwortet (oder gescheitert): eine zurückgestellte Meldung
 * jetzt einspielen. Ist sie neuer als der Stand hier, gewinnt sie (letzte Änderung gewinnt).
 */
export function holeNach<T extends Versioniert>(z: AbgleichZustand<T>, id: string, opt: EinspielOptionen<T> = {}): AbgleichErgebnis<T> {
  const e = z.zurueck.get(id);
  if (!e) return { zustand: z, ereignisse: [] };
  const zurueck = new Map(z.zurueck);
  zurueck.delete(id);
  return spieleEin({ ...z, zurueck }, e, { ...opt, geladen: true });
}

/** Wer (außer mir) hat diesen Datensatz der Bibliothek gerade ausgewählt? */
export function bearbeitende(peers: readonly Peer[], art: BibArt, id: string): Peer[] {
  const s = bibSchluessel(art, id);
  return peers.filter((p) => p.selection.includes(s));
}
