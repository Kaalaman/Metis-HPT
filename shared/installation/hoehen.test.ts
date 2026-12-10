import { test } from "node:test";
import assert from "node:assert/strict";
import { auswerten } from "./auswertung.ts";
import type { InstElement, InstLeitungData, InstPunktData, RaumFlaeche } from "./model.ts";
import { hoehenListe, leitungLaenge, leitungsAbschnitte, leitungsAnschluesse, leitungsHinweise } from "./rechnen.ts";

const G = "g1";

function leitung(teil: Partial<InstLeitungData>): InstLeitungData {
  return {
    geschossId: G,
    gewerk: "el",
    art: "el_leitung",
    name: "L",
    punkte: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
    ],
    eigenschaften: {},
    ...teil,
  };
}

function symbol(id: string, x: number, y: number, hoehe_cm: number | null, gewerk: InstPunktData["gewerk"] = "el"): { id: string; type: "inst_punkt"; data: InstPunktData } {
  return { id, type: "inst_punkt", data: { geschossId: G, gewerk, art: "el_steckdose", name: id, x, y, hoehe_cm, eigenschaften: {} } };
}

const nah = (a: number | undefined, b: number, eps = 1e-9) => assert.ok(Math.abs((a ?? NaN) - b) < eps, `${a} ≠ ${b}`);

test("Höhen: ohne Höhen bleibt die Länge wie bisher (Plan + Zusatz + Zuschlag)", () => {
  const l = leitungLaenge(leitung({ senkrecht_cm: 50, zuschlag_prozent: 10 }));
  nah(l.waagrecht_m, 3);
  nah(l.senkrecht_m, 0.5);
  nah(l.zuschlag_m, 0.35);
  nah(l.gesamt_m, 3.85);
  nah(l.hoehe_m, 0);
});

test("Höhen: schräger Abschnitt rechnet √(Plan² + Δh²), senkrechtes Stück den Höhenunterschied", () => {
  // 300 cm im Plan, 0 → 400 cm Höhe: √(300² + 400²) = 500 cm, Mehrlänge 200 cm.
  const schraeg = leitungLaenge(leitung({ hoehen_cm: [0, 400] }));
  nah(schraeg.waagrecht_m, 3);
  nah(schraeg.hoehe_m, 2);
  nah(schraeg.gesamt_m, 5);
  // An der Decke (250) waagrecht 300, dann senkrecht an derselben Stelle auf 30.
  const d = leitung({
    punkte: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 0 },
    ],
    hoehen_cm: [250, 250, 30],
  });
  const ab = leitungsAbschnitte(d);
  assert.equal(ab.length, 2);
  nah(ab[1]!.plan_cm, 0);
  nah(ab[1]!.raum_cm, 220);
  nah(leitungLaenge(d).gesamt_m, 5.2);
});

test("Höhen: fehlende Höhe an einem Ende zählt nur im Plan und gibt einen Hinweis", () => {
  const d = leitung({
    punkte: [
      { x: 0, y: 0 },
      { x: 300, y: 0 },
      { x: 300, y: 100 },
    ],
    hoehen_cm: [250, null],
  });
  assert.deepEqual(hoehenListe(d), [250, null, null]);
  nah(leitungLaenge(d).gesamt_m, 4);
  const h = leitungsHinweise(d, { waende: [], geschosshoehe_cm: 250 });
  assert.deepEqual(
    h.map((x) => [x.art, x.index]),
    [
      ["ohne_hoehe", 1],
      ["ohne_hoehe", 2],
    ],
  );
});

test("Anschluss: Leitungsende am Symbol mit Höhe ergänzt die Senkrechte, nur bei Höhe am Ende und gleichem Gewerk", () => {
  const d = leitung({ hoehen_cm: [250, 250] });
  const dose = symbol("s1", 301, 0, 30); // 1 cm daneben: innerhalb der Fangweite
  const fremd = symbol("s2", 0, 0, 110, "wa");
  const a = leitungsAnschluesse(d, [dose, fremd]);
  assert.deepEqual(a.map((x) => [x.ende, x.symbolId, x.laenge_cm]), [["ende", "s1", 220]]);
  const l = leitungLaenge(d, [dose, fremd]);
  nah(l.anschluss_m, 2.2);
  nah(l.gesamt_m, 5.2);
  // Ohne Höhe am Endpunkt: nichts ergänzt.
  assert.deepEqual(leitungsAnschluesse(leitung({}), [dose]), []);
  // Symbol ohne Höhe oder zu weit weg: nichts ergänzt.
  assert.deepEqual(leitungsAnschluesse(d, [symbol("s3", 300, 0, null), symbol("s4", 305, 0, 30)]), []);
});

test("Hinweis: Abschnitt frei im Raum, in der Wand, am Boden und an der Decke", () => {
  const wand = [
    { x: -10, y: -10 },
    { x: 310, y: -10 },
    { x: 310, y: 10 },
    { x: -10, y: 10 },
  ];
  const umgebung = { waende: [wand], geschosshoehe_cm: 250 };
  const art = (d: InstLeitungData) => leitungsHinweise(d, umgebung).map((x) => x.art);
  assert.deepEqual(art(leitung({ hoehen_cm: [110, 110] })), []); // in der Wand
  assert.deepEqual(art(leitung({ hoehen_cm: [0, 0], punkte: [{ x: 0, y: 100 }, { x: 300, y: 100 }] })), []); // Boden
  assert.deepEqual(art(leitung({ hoehen_cm: [250, 250], punkte: [{ x: 0, y: 100 }, { x: 300, y: 100 }] })), []); // Decke
  assert.deepEqual(art(leitung({ hoehen_cm: [110, 110], punkte: [{ x: 0, y: 100 }, { x: 300, y: 100 }] })), ["frei_im_raum"]);
  assert.deepEqual(art(leitung({ hoehen_cm: [300, 300] })), ["ueber_geschoss", "ueber_geschoss"]);
  // Ohne Geschosshöhe kein Hinweis zur Lage.
  assert.deepEqual(leitungsHinweise(leitung({ hoehen_cm: [110, 110], punkte: [{ x: 0, y: 100 }, { x: 300, y: 100 }] }), { waende: [], geschosshoehe_cm: null }), []);
});

test("Auswertung: Höhen und Anschluss zählen senkrecht, mit Raumfilter anteilig", () => {
  const l: InstElement = {
    id: "l1",
    type: "inst_leitung",
    data: leitung({
      punkte: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 0 },
      ],
      hoehen_cm: [250, 250, 30],
      dimension: "NYM 3x1,5",
    }),
  };
  const dose = symbol("s1", 0, 0, 110);
  const zeile = (z: ReturnType<typeof auswerten>) => z.find((x) => x.art === "el_leitung")!;
  // Plan 4 m, senkrecht 2,2 m (Stück an x = 400) + 1,4 m (Anschluss an die Dose am Anfang).
  const alle = zeile(auswerten([l, dose]));
  nah(alle.menge ?? NaN, 7.6);
  assert.match(alle.details, /senkrecht 3,60 m/);
  // Raum nur über der linken Hälfte: Plan 2 m, Anschluss am Anfang zählt, Senkrechte bei x = 400 nicht.
  const raum: RaumFlaeche = {
    key: "r1",
    name: "R",
    punkte: [
      { x: -1, y: -100 },
      { x: 200, y: -100 },
      { x: 200, y: 100 },
      { x: -1, y: 100 },
    ],
  };
  const links = zeile(auswerten([l, dose], { raumKeys: ["r1"], raeume: [raum] }));
  nah(links.menge ?? NaN, 3.4);
});
