import assert from "node:assert/strict";
import { test } from "node:test";
import type { BibAenderung, Peer, ServerMessage } from "../../shared/protocol.ts";
import {
  aenderungenDerArt,
  bearbeitende,
  entferneDatensatz,
  holeNach,
  ladenAbgebrochen,
  ladenBeginnt,
  ladenFertig,
  leererAbgleich,
  spieleDatensatzEin,
  spieleEin,
  type Eingang,
} from "../src/modell/bib-abgleich.ts";
import { leererZustand, wendeNachrichtAn } from "../src/sync-state.ts";

// KÜNSTLICHE TESTDATEN: alle Namen und Zahlen sind erfunden und ohne fachliche Bedeutung.

interface Satz {
  id: string;
  version: number;
  name: string;
}

const satz = (id: string, version: number, name = `Testmaterial ${id}`): Satz => ({ id, version, name });
const put = (s: Satz, name = "Testperson B", eigene = false): Eingang<Satz> => ({ aenderung: { op: "put", datensatz: s }, name, eigene });
const del = (id: string, name = "Testperson B", eigene = false): Eingang<Satz> => ({ aenderung: { op: "del", id }, name, eigene });

test("spieleDatensatzEin: neuere Fassung ersetzt, unbekannter Datensatz wird angefügt", () => {
  const liste = [satz("a", 1), satz("b", 1)];
  const neu = spieleDatensatzEin(liste, satz("a", 2, "Testmaterial A neu"));
  assert.notEqual(neu, liste);
  assert.deepEqual(neu.map((x) => [x.id, x.version, x.name]), [["a", 2, "Testmaterial A neu"], ["b", 1, "Testmaterial b"]]);
  assert.equal(neu[1], liste[1], "unveränderte Einträge behalten ihr Objekt");
  assert.deepEqual(spieleDatensatzEin(liste, satz("c", 1)).map((x) => x.id), ["a", "b", "c"]);
  assert.equal(liste.length, 2, "die alte Liste bleibt unverändert");
});

test("spieleDatensatzEin: ältere Meldung überschreibt den neueren Stand nicht", () => {
  const liste = [satz("a", 5, "neu")];
  assert.equal(spieleDatensatzEin(liste, satz("a", 4, "alt")), liste);
});

test("spieleDatensatzEin: gleiche Version – Server-Fassung ersetzt eine vorläufige, gleicher Inhalt lässt die Liste stehen", () => {
  const liste = [satz("a", 3, "vorläufig")];
  assert.equal(spieleDatensatzEin(liste, satz("a", 3, "vorläufig")), liste);
  assert.equal(spieleDatensatzEin(liste, satz("a", 3, "vom Server"))[0]?.name, "vom Server");
});

test("spieleDatensatzEin: sortiert, wenn eine Reihenfolge angegeben ist", () => {
  const nachName = (x: Satz, y: Satz) => x.name.localeCompare(y.name);
  const neu = spieleDatensatzEin([satz("a", 1, "B"), satz("b", 1, "C")], satz("c", 1, "A"), nachName);
  assert.deepEqual(neu.map((x) => x.name), ["A", "B", "C"]);
});

test("entferneDatensatz: entfernt; unbekannte Kennung lässt die Liste stehen", () => {
  const liste = [satz("a", 1), satz("b", 1)];
  assert.deepEqual(entferneDatensatz(liste, "a").map((x) => x.id), ["b"]);
  assert.equal(entferneDatensatz(liste, "x"), liste);
});

test("aenderungenDerArt: greift eine Art heraus und behält die Reihenfolge", () => {
  const meldung = [
    { art: "material", op: "put", datensatz: satz("m1", 2) },
    { art: "aufbau", op: "del", id: "a1" },
    { art: "material", op: "del", id: "m2" },
  ] as unknown as BibAenderung[];
  assert.deepEqual(aenderungenDerArt<Satz>(meldung, "material"), [
    { op: "put", datensatz: satz("m1", 2) },
    { op: "del", id: "m2" },
  ]);
  assert.deepEqual(aenderungenDerArt<Satz>(meldung, "verlegeregel"), []);
});

test("spieleEin: fremde Änderung wird übernommen und gemeldet; eigene ohne Meldung", () => {
  const z = leererAbgleich([satz("a", 1)]);
  const fremd = spieleEin(z, put(satz("a", 2, "geändert")));
  assert.equal(fremd.zustand.liste[0]?.name, "geändert");
  assert.deepEqual(fremd.ereignisse, [{ art: "geaendert", id: "a", name: "Testperson B" }]);

  const eigene = spieleEin(z, put(satz("a", 2, "geändert"), "Testperson A", true));
  assert.equal(eigene.zustand.liste[0]?.name, "geändert");
  assert.deepEqual(eigene.ereignisse, []);
});

test("spieleEin: Reihenfolge – verspätete ältere Meldung ändert nichts und meldet nichts", () => {
  let z = leererAbgleich([satz("a", 1)]);
  z = spieleEin(z, put(satz("a", 3, "Stand 3"))).zustand;
  const spaet = spieleEin(z, put(satz("a", 2, "Stand 2")));
  assert.equal(spaet.zustand.liste, z.liste);
  assert.deepEqual(spaet.ereignisse, []);
  assert.equal(spaet.zustand.liste[0]?.name, "Stand 3");
});

test("spieleEin: Löschen entfernt und meldet den gelöschten Datensatz; Unbekanntes löschen ist folgenlos", () => {
  const z = leererAbgleich([satz("a", 1), satz("b", 1)]);
  const r = spieleEin(z, del("a"));
  assert.deepEqual(r.zustand.liste.map((x) => x.id), ["b"]);
  assert.deepEqual(r.ereignisse, [{ art: "geloescht", datensatz: satz("a", 1), name: "Testperson B" }]);
  const nichts = spieleEin(z, del("x"));
  assert.equal(nichts.zustand.liste, z.liste);
  assert.deepEqual(nichts.ereignisse, []);
});

test("spieleEin: noch nicht geladene Liste bleibt unberührt", () => {
  const z = leererAbgleich<Satz>();
  const r = spieleEin(z, put(satz("a", 1)), { geladen: false });
  assert.equal(r.zustand.liste.length, 0);
  assert.deepEqual(r.ereignisse, []);
});

test("eigene Änderung unterwegs: Meldung wird zurückgestellt und nach der eigenen Antwort eingespielt, wenn sie neuer ist", () => {
  // Hier steht die vorläufige eigene Fassung (Version 1, noch nicht bestätigt).
  let z = leererAbgleich([satz("a", 1, "meine Eingabe")]);
  const offen = (id: string) => id === "a";

  // Fall 1: Die fremde Änderung (Version 2) wurde VOR meiner gespeichert; meine wird Version 3.
  let r = spieleEin(z, put(satz("a", 2, "fremd")), { offen });
  assert.equal(r.zustand.liste[0]?.name, "meine Eingabe", "meine Eingabe bleibt sichtbar");
  assert.deepEqual(r.ereignisse, []);
  z = { ...r.zustand, liste: [satz("a", 3, "meine Eingabe")] }; // Antwort des Servers auf meine Änderung
  r = holeNach(z, "a");
  assert.equal(r.zustand.liste[0]?.name, "meine Eingabe", "die ältere fremde Fassung überschreibt meine nicht");
  assert.equal(r.zustand.zurueck.size, 0);
  assert.deepEqual(r.ereignisse, []);

  // Fall 2: Die fremde Änderung (Version 3) wurde NACH meiner (Version 2) gespeichert, kam aber vor meiner Antwort an.
  z = leererAbgleich([satz("a", 1, "meine Eingabe")]);
  z = spieleEin(z, put(satz("a", 3, "fremd, zuletzt")), { offen }).zustand;
  z = { ...z, liste: [satz("a", 2, "meine Eingabe")] };
  r = holeNach(z, "a");
  assert.equal(r.zustand.liste[0]?.name, "fremd, zuletzt", "letzte gespeicherte Änderung gewinnt");
  assert.deepEqual(r.ereignisse, [{ art: "geaendert", id: "a", name: "Testperson B" }]);
});

test("holeNach ohne Zurückgestelltes ändert nichts; Löschen verwirft Zurückgestelltes", () => {
  let z = leererAbgleich([satz("a", 1)]);
  assert.equal(holeNach(z, "a").zustand, z);
  z = spieleEin(z, put(satz("a", 2)), { offen: () => true }).zustand;
  assert.equal(z.zurueck.size, 1);
  z = spieleEin(z, del("a")).zustand;
  assert.equal(z.zurueck.size, 0);
  assert.equal(z.liste.length, 0);
});

test("Laden: Meldungen während des Ladens gelten auch gegenüber dem (älteren) geladenen Stand", () => {
  let z = leererAbgleich([satz("a", 1), satz("b", 1)]);
  z = ladenBeginnt(z);
  // Während die Liste unterwegs ist: a wird geändert, b gelöscht, c angelegt.
  z = spieleEin(z, put(satz("a", 2, "neu"))).zustand;
  z = spieleEin(z, del("b")).zustand;
  z = spieleEin(z, put(satz("c", 1))).zustand;
  // Der Server hatte die Liste VOR diesen Änderungen gelesen.
  z = ladenFertig(z, [satz("a", 1), satz("b", 1)]);
  assert.deepEqual(z.liste.map((x) => [x.id, x.version]), [["a", 2], ["c", 1]]);
  assert.equal(z.puffer, null);
});

test("Laden: geladener Stand ist neuer als die Meldung – er bleibt", () => {
  let z = ladenBeginnt(leererAbgleich([satz("a", 1)]));
  z = spieleEin(z, put(satz("a", 2, "Meldung"))).zustand;
  z = ladenFertig(z, [satz("a", 3, "geladen")]);
  assert.equal(z.liste[0]?.name, "geladen");
});

test("Laden: erstes Laden (Liste noch nicht geladen) merkt Meldungen vor; Abbruch verwirft die Mitschrift", () => {
  let z = ladenBeginnt(leererAbgleich<Satz>());
  z = spieleEin(z, put(satz("a", 2)), { geladen: false }).zustand;
  assert.equal(z.liste.length, 0);
  assert.equal(z.puffer?.length, 1);
  const fertig = ladenFertig(z, [satz("a", 1), satz("b", 1)]);
  assert.deepEqual(fertig.liste.map((x) => [x.id, x.version]), [["a", 2], ["b", 1]]);
  assert.equal(ladenAbgebrochen(z).puffer, null);
});

test("bearbeitende: wer hat diesen Datensatz ausgewählt", () => {
  const peers: Peer[] = [
    { clientId: "c1", name: "Testperson B", color: "#111111", selection: ["material:m1"] },
    { clientId: "c2", name: "Testperson C", color: "#222222", selection: ["aufbau:m1"] },
    { clientId: "c3", name: "Testperson D", color: "#333333", selection: [] },
  ];
  assert.deepEqual(bearbeitende(peers, "material", "m1").map((p) => p.name), ["Testperson B"]);
  assert.deepEqual(bearbeitende(peers, "aufbau", "m1").map((p) => p.name), ["Testperson C"]);
  assert.deepEqual(bearbeitende(peers, "verlegeregel", "m1"), []);
});

test("Projekt-Abgleich ignoriert unbekannte Nachrichten (z. B. von einem neueren Server)", () => {
  const z = leererZustand();
  const r = wendeNachrichtAn(z, { t: "kommt-spaeter", x: 1 } as unknown as ServerMessage);
  assert.equal(r.zustand, z);
  assert.equal(r.fehler, null);
  const bib = wendeNachrichtAn(z, { t: "bib-neu", by: { clientId: null, name: "Testperson B" } });
  assert.equal(bib.zustand, z);
});
