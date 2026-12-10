import assert from "node:assert/strict";
import { test } from "node:test";
import type { AussparungData } from "../../shared/raum/model.ts";
import { aufmassGrundlageNeu, aufmassMitForm, diagonalPaare, neuesAufmass, normiereAufmass, umrissAlsForm, UMRISS, verschobenePlanStarts } from "../src/views/raeume/logik.ts";

// Nur künstliche Testwerte.
const P = (x: number, y: number) => ({ x, y });
const rechteck = [P(0, 0), P(400, 0), P(400, 300), P(0, 300)];

test("Aufmaß anlegen und als Form hin und zurück", () => {
  const a = neuesAufmass(rechteck);
  assert.deepEqual(a.punkte, rechteck);
  assert.deepEqual(a.grundlage, rechteck);
  assert.notEqual(a.punkte, a.grundlage);
  const form = umrissAlsForm(a);
  assert.equal(form.id, UMRISS);
  assert.equal(form.masse, undefined);
  const neu = aufmassMitForm(a, { ...form, punkte: [P(0, 0), P(410, 0), P(400, 300), P(0, 300)], masse: [{ id: "k", art: "laenge", kante: 0, wert_cm: 410 }] });
  assert.equal(neu.punkte[1]!.x, 410);
  assert.equal(neu.masse?.length, 1);
  assert.deepEqual(neu.grundlage, rechteck);
  assert.equal(aufmassMitForm(neu, { ...form, masse: [] }).masse, undefined);
});

test("Normieren: Ecke links über den Rand verschiebt Aufmaß, Aussparungen und Randabstände", () => {
  const a = { ...neuesAufmass(rechteck), punkte: [P(-10, 0), P(400, 0), P(400, 300), P(0, 300)] };
  const aus: AussparungData[] = [
    {
      id: "x",
      name: "Schacht",
      punkte: [P(50, 50), P(80, 50), P(80, 80)],
      masse: [
        { id: "m1", art: "abstand", ecke: 0, rand: "links", wert_cm: 50 },
        { id: "m2", art: "abstand", ecke: 0, rand: "rechts", wert_cm: 350 },
      ],
    },
  ];
  const n = normiereAufmass(a, aus);
  assert.deepEqual(n.aufmass.punkte[0], P(0, 0));
  assert.deepEqual(n.aufmass.versatz, { x: 10, y: 0 });
  assert.deepEqual(n.aussparungen[0]!.punkte[0], P(60, 50));
  assert.equal((n.aussparungen[0]!.masse![0] as { wert_cm: number }).wert_cm, 60);
  assert.equal((n.aussparungen[0]!.masse![1] as { wert_cm: number }).wert_cm, 350);
  // Nichts über dem Rand: unverändert (gleiches Objekt).
  const ok = normiereAufmass(neuesAufmass(rechteck), aus);
  assert.equal(ok.aufmass.versatz, undefined);
  // Versatz addiert sich.
  const zweimal = normiereAufmass({ ...n.aufmass, punkte: n.aufmass.punkte.map((p, i) => (i === 3 ? P(p.x, -5) : p)) }, n.aussparungen);
  assert.deepEqual(zweimal.aufmass.versatz, { x: 10, y: 5 });
});

test("Grundlage neu übernimmt den Grundriss ohne Versatz; Planstarts und Diagonalen", () => {
  const a = { ...neuesAufmass(rechteck), versatz: { x: 10, y: 0 } };
  const g = aufmassGrundlageNeu(a, [P(10, 0), P(430, 0), P(430, 300), P(10, 300)]);
  assert.deepEqual(g.grundlage, [P(0, 0), P(420, 0), P(420, 300), P(0, 300)]);
  assert.deepEqual(g.punkte, a.punkte);

  const plaene = { "0": { art: "platten", einstellungen: { start: { x: 5, y: 7 }, b: 1 } }, "1": { art: "lattung" } };
  const v = verschobenePlanStarts(plaene, 10, -2) as Record<string, { einstellungen?: { start: unknown; b?: number } }>;
  assert.deepEqual(v["0"]!.einstellungen, { start: { x: 15, y: 5 }, b: 1 });
  assert.deepEqual(v["1"], { art: "lattung" });
  assert.equal(verschobenePlanStarts(undefined, 1, 1), undefined);

  assert.deepEqual(diagonalPaare(3), []);
  assert.deepEqual(diagonalPaare(4), [
    [0, 2],
    [1, 3],
  ]);
  assert.equal(diagonalPaare(6).length, 9);
});

test("Kantenzuordnung folgt eingefügten und gelöschten Ecken", async () => {
  const { kantenNach } = await import("../src/views/raeume/logik.ts");
  const a = neuesAufmass(rechteck);
  assert.deepEqual(a.kanten, [0, 1, 2, 3]);
  // Ecke auf Kante 1 eingefügt (Index 2)
  const ein = [P(0, 0), P(400, 0), P(405, 150), P(400, 300), P(0, 300)];
  assert.deepEqual(kantenNach(a, ein), [0, 1, 1, 2, 3]);
  // Ecke vor der ersten eingefügt (Index 0): gehört zur letzten Kante
  const vorn = [P(0, 150), P(0, 0), P(400, 0), P(400, 300), P(0, 300)];
  assert.deepEqual(kantenNach(a, vorn), [3, 0, 1, 2, 3]);
  // wieder löschen
  assert.deepEqual(kantenNach({ ...a, punkte: ein, kanten: [0, 1, 1, 2, 3] }, rechteck), [0, 1, 2, 3]);
  // altes Aufmaß ohne Liste, gleiche Eckenzahl: Kante j ↔ j
  assert.deepEqual(kantenNach({ punkte: rechteck, grundlage: rechteck }, rechteck), [0, 1, 2, 3]);
  assert.equal(kantenNach({ punkte: ein, grundlage: rechteck }, rechteck), undefined);
});
