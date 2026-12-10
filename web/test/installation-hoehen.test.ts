import assert from "node:assert/strict";
import { test } from "node:test";
import { artVon } from "../../shared/installation/katalog.ts";
import { INST_LEITUNG, INST_PUNKT, type Gewerk, type InstElement, type InstLeitungData } from "../../shared/installation/model.ts";
import { baueInstallationSzene } from "../src/views/installation/drei.ts";
import {
  entferneStuetzpunkt,
  fuegeSenkrechtEin,
  leseInstElement,
  neueLeitung,
  neuerPunkt,
  setzeAlleHoehen,
  setzeHoehe,
  setzeStuetzpunkt,
} from "../src/views/installation/logik.ts";

// Nur künstliche Testwerte.

const G = "geschoss-test";
const ALLE: Record<Gewerk, boolean> = { el: true, wa: true, fb: true, lu: true };

function leitung(punkte: { x: number; y: number }[]): InstLeitungData {
  return neueLeitung(G, artVon("el_leitung")!, punkte, "Testleitung")!;
}
const als = (d: InstLeitungData): InstElement => ({ id: "l", type: INST_LEITUNG, data: d });

test("Höhen setzen: Liste folgt den Punkten, alles leer = kein Feld", () => {
  const d = leitung([
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ]);
  assert.equal(d.hoehen_cm, undefined);
  const a = setzeHoehe(d, 1, 30)!;
  assert.deepEqual(a.hoehen_cm, [null, 30, null]);
  assert.equal(setzeHoehe(a, 1, null)!.hoehen_cm, null);
  assert.equal(setzeHoehe(d, 5, 30), null);
  assert.deepEqual(setzeAlleHoehen(d, 250).hoehen_cm, [250, 250, 250]);
  assert.equal(setzeAlleHoehen(a, null).hoehen_cm, null);
});

test("Senkrechtes Stück einfügen, ziehen und Punkt löschen halten Punkte und Höhen zusammen", () => {
  const d = setzeAlleHoehen(
    leitung([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]),
    250,
  );
  const s = fuegeSenkrechtEin(d, 1, 30)!;
  assert.deepEqual(s.punkte, [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 0 },
  ]);
  assert.deepEqual(s.hoehen_cm, [250, 250, 30]);
  // Ziehen des Punkts 2 nimmt den Punkt an derselben Stelle mit, Punkt 1 bleibt.
  const z = setzeStuetzpunkt(als(s), "punkte", 2, { x: 150, y: 20 }) as InstLeitungData;
  assert.deepEqual(z.punkte, [
    { x: 0, y: 0 },
    { x: 150, y: 20 },
    { x: 150, y: 20 },
  ]);
  assert.deepEqual(z.hoehen_cm, [250, 250, 30]);
  // Löschen nimmt die Höhe an derselben Stelle mit.
  const e = entferneStuetzpunkt(als(s), "punkte", 1) as InstLeitungData;
  assert.deepEqual(e.hoehen_cm, [250, 30]);
});

test("Lesen: unbrauchbares Höhenfeld wird geleert, gültige Leitung bleibt dasselbe Objekt", () => {
  const d = leitung([
    { x: 0, y: 0 },
    { x: 100, y: 0 },
  ]);
  const gut = { id: "l", type: INST_LEITUNG, data: { ...d, hoehen_cm: [0, 250] } };
  assert.equal(leseInstElement(gut), gut);
  const kaputt = leseInstElement({ id: "l", type: INST_LEITUNG, data: { ...d, hoehen_cm: "hoch" } });
  assert.equal((kaputt!.data as InstLeitungData).hoehen_cm, null);
});

test("3D: Leitung auf der Höhe ihrer Punkte, Senkrechte zum Symbol am Ende", () => {
  const d = fuegeSenkrechtEin(
    setzeAlleHoehen(
      leitung([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ]),
      250,
    ),
    1,
    250,
  )!;
  const dose: InstElement = { id: "s", type: INST_PUNKT, data: { ...neuerPunkt(G, artVon("el_steckdose")!, { x: 100, y: 0 }, "Dose"), hoehe_cm: 30 } };
  const szene = baueInstallationSzene({ elemente: [als(d), dose], sichtbar: ALLE });
  assert.equal(szene.leitungenOhneHoehe, 0);
  const linien = szene.linien.filter((l) => l.id === "l");
  assert.deepEqual(
    linien.map((l) => l.punkte.map((p) => p.z)),
    [
      [250, 250, 250],
      [250, 30],
    ],
  );
  const ohne = baueInstallationSzene({
    elemente: [
      als(
        leitung([
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ]),
      ),
      dose,
    ],
    sichtbar: ALLE,
  });
  assert.equal(ohne.leitungenOhneHoehe, 1);
  // Ohne Höhe am Leitungsende keine Senkrechte zum Symbol.
  assert.equal(ohne.linien.filter((l) => l.id === "l").length, 1);
});
