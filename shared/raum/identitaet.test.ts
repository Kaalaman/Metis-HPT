import assert from "node:assert/strict";
import { test } from "node:test";
import type { ElementOp } from "../element.ts";
import { punktInPolygon } from "../sketch/geometry.ts";
import type { RaumData } from "../sketch/model.ts";
import { erkenneRaeume, ordneRaeume, raumIdAusSchluessel } from "../sketch/rooms.ts";
import { fromElements, linieTeilen } from "../sketch/sketch.ts";
import { brauchtRaumUebernahme, istAlterSchluessel, mitRaumUebernahme, raumIdentitaetOps, raumPflegeOps, raumUebernahmeOps, wendeOpsAn } from "./identitaet.ts";
import type { ElementEingang } from "./identitaet.ts";

// Nur künstliche Testwerte.

const G = "g1";
const ALT = "w1|w2|w3|w4";

/** Rechteckraum 400 × 300, Wände w1 (oben), w2 (rechts), w3 (unten), w4 (links). */
function rechteck(g = G, vor = ""): ElementEingang[] {
  const ecken = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ] as const;
  const els: ElementEingang[] = [];
  ecken.forEach(([x, y], i) => els.push({ id: `${vor}p${i + 1}`, type: "punkt", data: { geschossId: g, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `${vor}w${i + 1}`,
      type: "linie",
      data: { geschossId: g, a: `${vor}p${i + 1}`, b: `${vor}p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: -1 } },
    });
  }
  return els;
}

/** Alter Datenstand: alles hängt an der Wandmenge, kein Raum-Element (Raum nie benannt). */
function alterStand(): ElementEingang[] {
  return [
    ...rechteck(),
    { id: "d1", type: "raum_daten", data: { geschossId: G, raumKey: ALT, deckenprofil: null, hoehe_cm: 230 } },
    { id: "f1", type: "flaeche", data: { geschossId: G, raumKey: ALT, flaecheKey: "boden", aufbauId: "a1", aussparungen: [], verlegeplaene: { "0": { art: "platten", materialId: "m1" } } } },
    { id: "f2", type: "flaeche", data: { geschossId: G, raumKey: ALT, flaecheKey: "wand:w1", aufbauId: "a2", aussparungen: [{ id: "x", name: "Nische", punkte: [] }] } },
    { id: "h1", type: "inst_heizkreis", data: { geschossId: G, gewerk: "fb", name: "Testkreis", flaeche: [], raumKey: ALT } },
    { id: "ip", type: "inst_punkt", data: { geschossId: G, gewerk: "el", art: "el_steckdose", name: "Testpunkt", x: 10, y: 10, raumKey: null, eigenschaften: {} } },
  ];
}

const daten = (els: readonly ElementEingang[], id: string): Record<string, unknown> => els.find((e) => e.id === id)!.data as Record<string, unknown>;
const puts = (ops: readonly ElementOp[]): Extract<ElementOp, { op: "put" }>[] => ops.filter((o): o is Extract<ElementOp, { op: "put" }> => o.op === "put");

test("istAlterSchluessel: Wandmenge hat einen Strich, eine id nie", () => {
  assert.equal(istAlterSchluessel("w1|w2|w3"), true);
  assert.equal(istAlterSchluessel(raumIdAusSchluessel(G, ALT)), false);
});

test("alter Stand ohne Raum-Element: Raum-Element mit fester id und Anker, alle Bezüge umgeschrieben, nichts verloren", () => {
  const alt = alterStand();
  assert.equal(brauchtRaumUebernahme(alt), true);
  const ops = raumUebernahmeOps(alt);
  const id = raumIdAusSchluessel(G, ALT);
  // Genau ein neues Raum-Element und vier umgeschriebene Bezüge; nichts wird gelöscht.
  assert.equal(ops.filter((o) => o.op === "del").length, 0);
  assert.deepEqual(
    puts(ops).map((o) => `${o.type}:${o.id}`),
    [`raum:${id}`, "raum_daten:d1", "flaeche:f1", "flaeche:f2", "inst_heizkreis:h1"],
  );
  const neu = wendeOpsAn(alt, ops);
  const raum = daten(neu, id) as unknown as RaumData;
  assert.equal(raum.geschossId, G);
  assert.equal(raum.name, "");
  assert.deepEqual(raum.wandIds, ["w1", "w2", "w3", "w4"]);
  // Der Anker liegt im Raum.
  const poly = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 300 },
    { x: 0, y: 300 },
  ];
  assert.ok(raum.anker && punktInPolygon(raum.anker, poly));
  // Inhalte unverändert bis auf raumKey.
  assert.deepEqual(daten(neu, "d1"), { geschossId: G, raumKey: id, deckenprofil: null, hoehe_cm: 230 });
  assert.deepEqual(daten(neu, "f1"), { ...daten(alt, "f1"), raumKey: id });
  assert.deepEqual(daten(neu, "f2"), { ...daten(alt, "f2"), raumKey: id });
  assert.equal(daten(neu, "h1").raumKey, id);
  // Der Punkt ohne Raumbezug bleibt unberührt.
  assert.equal(daten(neu, "ip"), daten(alt, "ip"));
  assert.equal(neu.length, alt.length + 1);
});

test("Übernahme ist idempotent und bei jedem Client gleich (auch bei anderer Reihenfolge der Elemente)", () => {
  const alt = alterStand();
  const ops = raumIdentitaetOps(alt);
  const neu = wendeOpsAn(alt, ops);
  assert.equal(brauchtRaumUebernahme(neu), false);
  assert.deepEqual(raumIdentitaetOps(neu), []);
  // Zweiter Client mit demselben Stand in anderer Reihenfolge: dieselben Änderungen.
  const ops2 = raumIdentitaetOps([...alt].reverse());
  const jeId = (o: readonly ElementOp[]): Record<string, unknown> => Object.fromEntries(puts(o).map((x) => [x.id, x.data]));
  assert.deepEqual(jeId(ops2), jeId(ops));
  // Schreibt der zweite nach dem ersten noch einmal dasselbe, ändert sich nichts.
  assert.deepEqual(wendeOpsAn(neu, ops2).map((e) => e.data), neu.map((e) => e.data));
});

test("alter Stand mit benanntem Raum: das vorhandene Raum-Element wird Ziel und bekommt einen Anker", () => {
  const alt = [...alterStand(), { id: "r1", type: "raum", data: { geschossId: G, name: "Wohnen", wandIds: ["w4", "w3", "w2", "w1"] } }];
  const ops = raumIdentitaetOps(alt);
  const neu = wendeOpsAn(alt, ops);
  assert.equal(daten(neu, "d1").raumKey, "r1");
  assert.equal(daten(neu, "f1").raumKey, "r1");
  assert.equal(daten(neu, "h1").raumKey, "r1");
  // Kein zweites Raum-Element.
  assert.equal(neu.filter((e) => e.type === "raum").length, 1);
  const raum = daten(neu, "r1") as unknown as RaumData;
  assert.equal(raum.name, "Wohnen");
  assert.deepEqual(raum.wandIds, ["w1", "w2", "w3", "w4"]);
  assert.ok(raum.anker);
  assert.deepEqual(raumIdentitaetOps(neu), []);
});

test("alter Schlüssel ohne erkennbaren Raum: Daten bleiben an einem Raum-Element ohne Anker (verwaist), Installation bleibt unverändert", () => {
  // Wand w2 fehlt: kein Raum erkennbar.
  const alt = alterStand().filter((e) => e.id !== "w2");
  const ops = raumIdentitaetOps(alt);
  const id = raumIdAusSchluessel(G, ALT);
  const neu = wendeOpsAn(alt, ops);
  const raum = daten(neu, id) as unknown as RaumData;
  assert.deepEqual(raum.wandIds, ["w1", "w2", "w3", "w4"]);
  assert.equal(raum.anker, undefined);
  assert.equal(daten(neu, "d1").raumKey, id);
  assert.equal(daten(neu, "f1").raumKey, id);
  // Der Heizkreis folgt den Daten des Raums.
  assert.equal(daten(neu, "h1").raumKey, id);
  assert.deepEqual(raumIdentitaetOps(neu), []);
  // Kommt die Wand zurück, ist es wieder derselbe Raum (gleiche Wandmenge).
  const wieder = [...neu, alterStand().find((e) => e.id === "w2")!];
  const skizze = fromElements(wieder, G);
  const zu = ordneRaeume(erkenneRaeume(skizze), [...skizze.raeume.values()], G);
  assert.equal(zu.raeume[0]!.raumId, id);
  // Jetzt wird der Anker nachgetragen.
  const pflege = raumPflegeOps(wieder);
  assert.equal(pflege.length, 1);
  assert.ok((puts(pflege)[0]!.data as RaumData).anker);

  // Nur ein Installations-Element mit altem Schlüssel und ohne Raum: bleibt, wie es ist.
  const nurInst = alt.filter((e) => e.type !== "raum_daten" && e.type !== "flaeche");
  assert.deepEqual(raumIdentitaetOps(nurInst), []);
});

test("Verweis auf ein gelöschtes Raum-Element: es entsteht wieder (passend zum erkannten Raum)", () => {
  const id = raumIdAusSchluessel(G, ALT);
  const stand: ElementEingang[] = [...rechteck(), { id: "f1", type: "flaeche", data: { geschossId: G, raumKey: id, flaecheKey: "boden", aufbauId: "a1", aussparungen: [] } }];
  const ops = raumUebernahmeOps(stand);
  assert.deepEqual(puts(ops).map((o) => `${o.type}:${o.id}`), [`raum:${id}`]);
  const raum = puts(ops)[0]!.data as RaumData;
  assert.deepEqual(raum.wandIds, ["w1", "w2", "w3", "w4"]);
  assert.ok(raum.anker);
  // Fremde id ohne passenden Raum: leeres Raum-Element mit dieser id, die Daten bleiben daran.
  const fremd: ElementEingang[] = [...rechteck(), { id: "f1", type: "flaeche", data: { geschossId: G, raumKey: "gibtesnicht", flaecheKey: "boden", aufbauId: "a1", aussparungen: [] } }];
  const ops2 = raumUebernahmeOps(fremd);
  assert.deepEqual(puts(ops2).map((o) => `${o.type}:${o.id}`), ["raum:gibtesnicht"]);
  assert.deepEqual(raumIdentitaetOps(wendeOpsAn(fremd, ops2)).filter((o) => o.id !== "gibtesnicht"), []);
});

test("zwei Geschosse mit gleichen Wand-ids im Schlüssel: je Geschoss ein eigener Raum", () => {
  const stand: ElementEingang[] = [
    ...rechteck("g1"),
    ...rechteck("g2", "o"),
    { id: "d1", type: "raum_daten", data: { geschossId: "g1", raumKey: ALT, deckenprofil: null, hoehe_cm: 230 } },
    { id: "d2", type: "raum_daten", data: { geschossId: "g2", raumKey: "ow1|ow2|ow3|ow4", deckenprofil: null, hoehe_cm: 260 } },
  ];
  const neu = wendeOpsAn(stand, raumIdentitaetOps(stand));
  assert.equal(daten(neu, "d1").raumKey, raumIdAusSchluessel("g1", ALT));
  assert.equal(daten(neu, "d2").raumKey, raumIdAusSchluessel("g2", "ow1|ow2|ow3|ow4"));
  assert.notEqual(daten(neu, "d1").raumKey, daten(neu, "d2").raumKey);
});

test("nach der Übernahme: Wand teilen ändert die Raum-id nicht; Wände und Anker werden nachgeführt", () => {
  const alt = alterStand();
  let stand = wendeOpsAn(alt, raumIdentitaetOps(alt));
  const id = raumIdAusSchluessel(G, ALT);
  let n = 0;
  const t = linieTeilen(fromElements(stand, G), "w1", 0.25, { neueId: () => `n${++n}` })!;
  stand = wendeOpsAn(stand, t.ops);
  const skizze = fromElements(stand, G);
  const zu = ordneRaeume(erkenneRaeume(skizze), [...skizze.raeume.values()], G);
  assert.equal(zu.raeume.length, 1);
  assert.equal(zu.raeume[0]!.raumId, id);
  assert.equal(brauchtRaumUebernahme(stand), false);
  const pflege = raumIdentitaetOps(stand);
  assert.equal(pflege.length, 1);
  assert.deepEqual((puts(pflege)[0]!.data as RaumData).wandIds, ["n2", "w1", "w2", "w3", "w4"]);
  assert.deepEqual(raumIdentitaetOps(wendeOpsAn(stand, pflege)), []);
});

test("mitRaumUebernahme: neuer Stand kommt unverändert zurück (dieselbe Liste)", () => {
  const neu = wendeOpsAn(alterStand(), raumIdentitaetOps(alterStand()));
  assert.equal(mitRaumUebernahme(neu), neu);
  assert.notEqual(mitRaumUebernahme(alterStand()).length, alterStand().length);
});
