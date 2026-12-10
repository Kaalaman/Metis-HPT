import { computed, effect, signal } from "@preact/signals";
import { bauphysikZeilen, berechneKosten, berechneMengen, berechneZubehoerKosten, gesamtKosten, summiereZubehoer } from "../../../../shared/mengen/index.ts";
import { ladeProjekte, findeProjekt, findeSave, projekteStand } from "../../projekte.ts";
import { projektId, saveId, waehrung, werte } from "../../state.ts";
import { verschnittVorgabe } from "../../werte.ts";
import { toast, toastFehler } from "../../ui/index.ts";
import {
  ALLES,
  exportName,
  gewaehlteFlaechen,
  gewaehlteRaeume,
  installationFuerAuswahl,
  jeGewerk,
  leseAuswahl,
  listeCsv,
  listeJson,
  type Auswahl,
} from "./logik.ts";
import * as quelle from "./quelle.ts";

/**
 * Zustand der Materialübersicht: Auswahl (was gezählt wird), eingestellter Verschnitt,
 * angeklicktes Material – und daraus gerechnet Mengen, Kosten und Installation.
 * Die Auswahl gilt nur auf diesem Gerät und wird je Speicherstand im Browser gemerkt.
 */

const MERK = "metis.material.";

function lies(save: string | null): Auswahl {
  if (!save || typeof localStorage === "undefined") return ALLES;
  try {
    const roh = localStorage.getItem(MERK + save);
    return roh ? leseAuswahl(JSON.parse(roh)) : ALLES;
  } catch {
    return ALLES;
  }
}

const auswahlSignal = signal<Auswahl>(ALLES);
/** Kennung des in der Tabelle angeklickten Materials. */
export const gewaehltesMaterial = signal<string | null>(null);
let geladenFuer: string | null = null;

/** Beim Wechsel des Speicherstands die dort gemerkte Auswahl holen. */
effect(() => {
  const save = saveId.value;
  if (save === geladenFuer) return;
  geladenFuer = save;
  auswahlSignal.value = lies(save);
  gewaehltesMaterial.value = null;
});

export const auswahl = computed(() => auswahlSignal.value);

export function aendereAuswahl(f: (a: Auswahl) => Auswahl): void {
  const neu = f(auswahlSignal.peek());
  auswahlSignal.value = neu;
  const save = saveId.peek();
  if (!save) return;
  try {
    localStorage.setItem(MERK + save, JSON.stringify(neu));
  } catch {
    // nur Komfort: gilt dann bis zum Neuladen
  }
}

export const geschosse = computed(() => quelle.alleGeschosse());
export const raeume = computed(() => quelle.raeume());
export const raeumeGewaehlt = computed(() => gewaehlteRaeume(raeume.value, auswahl.value));
export const flaechenGewaehlt = computed(() => gewaehlteFlaechen(raeume.value, auswahl.value));

const material = (id: string) => quelle.materialVon(id);

export const mengen = computed(() => {
  const ids = new Set(flaechenGewaehlt.value.map((f) => f.id));
  return berechneMengen(quelle.mengenFlaechenFuer(ids), material, {
    verschnitt_prozent: auswahl.value.verschnitt,
    verschnitt_vorgabe: verschnittVorgabe(werte.value),
  });
});

export const kosten = computed(() => berechneKosten(mengen.value, material));

const gewaehlteIds = computed(() => new Set(flaechenGewaehlt.value.map((f) => f.id)));

/** Zubehör aus den Verlegeregeln über die gewählten Flächen: je Schicht und Zubehör ein Posten. */
const zubehoerPosten = computed(() => quelle.zubehoerPostenFuer(gewaehlteIds.value));

/** Dasselbe je Zubehör summiert (Block "Zubehör aus Verlegeregeln": Menge, Rechenweg, Herkunft). */
export const zubehoer = computed(() => summiereZubehoer(zubehoerPosten.value));

/** Zubehör mit zugeordnetem Material als eigene Positionen mit Preis und Kosten. */
export const zubehoerKosten = computed(() => berechneZubehoerKosten(zubehoerPosten.value, material, new Set(kosten.value.zeilen.map((z) => z.materialId))));

/** Summen über Schicht- und Zubehör-Positionen zusammen. */
export const gesamt = computed(() => gesamtKosten(kosten.value, zubehoerKosten.value));

/** Bauphysik je Aufbau der gewählten Flächen (nur für den Export). */
export const bauphysik = computed(() => bauphysikZeilen(quelle.aufbauVerwendungFuer(gewaehlteIds.value), material));

export const installation = computed(() =>
  installationFuerAuswahl(quelle.installationsElemente(), auswahl.value, {
    geschosse: geschosse.value,
    raeume: raeume.value,
    vielecke: quelle.raumVielecke(),
  }),
);

export const gewerkBloecke = computed(() => jeGewerk(installation.value.zeilen));

/** Gibt es überhaupt Installation im Speicherstand (unabhängig von der Auswahl)? */
export const hatInstallation = computed(() => quelle.installationsElemente().length > 0);

/** Die Kostenzeile des angeklickten Materials oder null. */
export const gewaehlteZeile = computed(() => kosten.value.zeilen.find((z) => z.materialId === gewaehltesMaterial.value) ?? null);

// ---------- Export ----------

function namen(): { projekt: string | null; speicherstand: string | null } {
  return { projekt: findeProjekt(projektId.peek())?.name ?? null, speicherstand: findeSave(saveId.peek())?.name ?? null };
}

/** Namen von Projekt und Speicherstand nachladen, falls die Liste noch nie geholt wurde (direkt geöffnete Adresse). */
export function ladeNamen(): void {
  if (projekteStand.peek() === "nein") void ladeProjekte();
}

function ladeDatei(name: string, inhalt: string, typ: string): void {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function exportiere(art: "csv" | "json"): void {
  try {
    const n = namen();
    const jetzt = new Date();
    const name = exportName(n.projekt, n.speicherstand, jetzt, art);
    const k = kosten.peek();
    const inst = installation.peek().zeilen;
    const zub = zubehoer.peek();
    const zusatz = { zubehoerKosten: zubehoerKosten.peek(), bauphysik: bauphysik.peek(), waehrung: waehrung.peek() };
    if (art === "csv") ladeDatei(name, listeCsv(k, inst, zub, zusatz), "text/csv;charset=utf-8");
    else {
      const daten = listeJson(k, inst, { exportiertAm: jetzt.toISOString(), ...n, ohneAufbau: mengen.peek().ohneAufbau, zubehoer: zub, ...zusatz });
      ladeDatei(name, JSON.stringify(daten, null, 2), "application/json");
    }
    toast(`Exportiert: ${name}`);
  } catch (e) {
    toastFehler(e);
  }
}

/** true, wenn es etwas zu exportieren gibt. */
export const exportMoeglich = computed(() => kosten.value.zeilen.length > 0 || installation.value.zeilen.length > 0 || zubehoer.value.length > 0);
