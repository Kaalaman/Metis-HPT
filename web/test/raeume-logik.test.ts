import assert from "node:assert/strict";
import { raumIdAusSchluessel } from "../../shared/sketch/rooms.ts";
import { test } from "node:test";
import type { Material } from "../../shared/library.ts";
import { berechneRaeume, type FlaecheInfo, type RaumInfo } from "../src/modell/raumdaten.ts";
import {
  abwicklung,
  bezugsKante,
  flaecheDatenMit,
  neuerLattungPlan,
  neuerPlattenPlan,
  pfadText,
  profilMitBezug,
  profilMitKnick,
  profilMitPunkt,
  profilZweiHoehen,
  punkteText,
  rasterHinweise,
  raumDatenMit,
  rechteckAussparung,
  stueckliste,
  tiefeQuerZu,
  verlegeplaeneMit,
  z,
} from "../src/views/raeume/logik.ts";

// Nur künstliche Testwerte.

const G = "g1";
/** Raum-id des Testraums ohne Raum-Element (fest aus Geschoss und Wand-Schlüssel). */
const RAUMID = raumIdAusSchluessel(G, "w1|w2|w3|w4");
type El = { id: string; type: string; data: unknown };

/** Rechteckraum 400 x 300 (lichte Maße), Höhe 250, Wände w1 (oben), w2 (rechts), w3 (unten), w4 (links). */
function raumElemente(mehr: El[] = []): El[] {
  const ecken = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ] as const;
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, bezug: "innen", hoehe_cm: null, seite: -1 } },
    });
  }
  return [...els, ...mehr];
}
const raum = (mehr: El[] = []): RaumInfo => berechneRaeume(raumElemente(mehr))[0]!;
const fl = (r: RaumInfo, key: string): FlaecheInfo => r.flaechen.find((f) => f.flaecheKey === key)!;

function mat(mehr: Partial<Material>): Material {
  return {
    id: "Testmaterial",
    name: "Testmaterial",
    kategorie: "Test",
    hersteller: null,
    rohdichte_kg_m3: null,
    lambda_w_mk: null,
    mu_min: null,
    mu_max: null,
    sd_m: null,
    sd_max_m: null,
    c_j_kgk: null,
    verlegeart: null,
    format: null,
    ergiebigkeit: null,
    preis: null,
    quellen: [],
    hinweis: null,
    ...mehr,
  };
}

test("z: leere Werte als Strich, nie als 0", () => {
  assert.equal(z(null), "–");
  assert.equal(z(undefined, 1, "m²"), "–");
  assert.equal(z(Number.NaN), "–");
  assert.equal(z(12.345, 2, "m²"), "12,35 m²");
  assert.equal(z(0, 0), "0");
});

test("flaecheDatenMit: neues Element und Ändern ohne Verlust", () => {
  const r = raum();
  const neu = flaecheDatenMit(fl(r, "boden"), { aufbauId: "a1" });
  assert.deepEqual(neu, { geschossId: G, raumKey: RAUMID, flaecheKey: "boden", aufbauId: "a1", aussparungen: [] });

  const r2 = raum([{ id: "f1", type: "flaeche", data: { ...neu, verlegeplaene: { "0": { art: "platten" } } } }]);
  const b = fl(r2, "boden");
  const geaendert = flaecheDatenMit(b, { aussparungen: [{ id: "x", name: "Schacht", punkte: [] }] });
  assert.equal(geaendert.aufbauId, "a1");
  assert.deepEqual(geaendert.verlegeplaene, { "0": { art: "platten" } });
  assert.equal(geaendert.aussparungen.length, 1);

  const plaene = verlegeplaeneMit(b, 1, neuerPlattenPlan(mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: 300, dicken_mm: [] } })).plan);
  assert.deepEqual(Object.keys(plaene).sort(), ["0", "1"]);
  assert.deepEqual(verlegeplaeneMit(b, 0, null), {});
});

test("raumDatenMit: Höhe und Profil getrennt änderbar", () => {
  const r = raum();
  assert.deepEqual(raumDatenMit(r, { hoehe_cm: 230 }), { geschossId: G, raumKey: RAUMID, deckenprofil: null, hoehe_cm: 230 });
  const r2 = raum([{ id: "d1", type: "raum_daten", data: { geschossId: G, raumKey: "w1|w2|w3|w4", deckenprofil: null, hoehe_cm: 230 } }]);
  const p = profilZweiHoehen(r2, 0, 100, 250)!;
  const d = raumDatenMit(r2, { deckenprofil: p });
  assert.equal(d.hoehe_cm, 230);
  assert.equal(d.deckenprofil, p);
});

test("neuer Plattenplan: Vorschlag nur mit vollständigem Format", () => {
  const mit = neuerPlattenPlan(mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: 300, dicken_mm: [] }, verarbeitung: { fuge_mm: 3, verband: "halb" } }));
  assert.equal(mit.plan.art, "platten");
  if (mit.plan.art !== "platten") return;
  assert.equal(mit.plan.formatQuelle, "vorschlag");
  assert.equal(mit.plan.einstellungen.l_mm, 600);
  assert.equal(mit.plan.einstellungen.fuge_mm, 3);
  assert.equal(mit.plan.einstellungen.verband, "halb");
  assert.deepEqual(mit.hinweise, []);

  const ohne = neuerPlattenPlan(mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: null, dicken_mm: [] } }));
  if (ohne.plan.art !== "platten") return;
  assert.equal(ohne.plan.formatQuelle, "eigen");
  // Kein Format angenommen: 0 = leer, der Rechenkern meldet "Format fehlt".
  assert.equal(ohne.plan.einstellungen.l_mm, 0);
  assert.equal(ohne.plan.einstellungen.b_mm, 0);
  // Der neue Plan rechnet "Reihen mit Versatz": keine Meldung des einfachen Rasters.
  assert.deepEqual(ohne.hinweise, []);
});

test("Meldungen des einfachen Rasters nur, wenn der Plan das Raster benutzt", () => {
  // Material ohne Fuge und Verband: Der neue Plan (Verfahren system) meldet davon nichts.
  const m = mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: 300, dicken_mm: [] } });
  const neu = neuerPlattenPlan(m);
  assert.equal(neu.plan.art === "platten" ? neu.plan.verfahren : "", "system");
  assert.deepEqual(neu.hinweise, []);
  assert.deepEqual(rasterHinweise(neu.plan, m), []);
  if (neu.plan.art !== "platten") return;

  // Umschalten auf das einfache Raster: jetzt gelten die neutral vorbelegten Werte und werden gemeldet.
  const raster = { ...neu.plan, verfahren: "raster" as const };
  assert.deepEqual(rasterHinweise(raster, m), ["Keine Fugenbreite hinterlegt – 0 mm vorbelegt", "Kein Verband hinterlegt – Kreuzfuge vorbelegt"]);
  // Ältere Pläne ohne `verfahren` sind Raster-Pläne.
  const { verfahren: _v, system: _s, ...alt } = neu.plan;
  assert.equal(rasterHinweise(alt, m).length, 2);
  // Hat der Nutzer einen Wert schon selbst gesetzt, entfällt dessen Meldung.
  assert.deepEqual(rasterHinweise({ ...raster, einstellungen: { ...raster.einstellungen, fuge_mm: 3 } }, m), ["Kein Verband hinterlegt – Kreuzfuge vorbelegt"]);
  assert.deepEqual(rasterHinweise({ ...raster, einstellungen: { ...raster.einstellungen, fuge_mm: 3, verband: "halb" } }, m), []);
  // Material mit hinterlegter Fuge und Verband: nichts zu melden.
  const voll = mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: 300, dicken_mm: [] }, verarbeitung: { fuge_mm: 3, verband: "halb" } });
  assert.deepEqual(rasterHinweise({ ...neuerPlattenPlan(voll).plan, verfahren: "raster" } as typeof raster, voll), []);

  // Format fehlt: im Verfahren system keine Raster-Meldung, im Raster der Grund – bis ein eigenes Format da ist.
  const ohneFormat = mat({ verlegeart: "platten", format: { l_mm: 600, b_mm: null, dicken_mm: [] } });
  const p = neuerPlattenPlan(ohneFormat).plan;
  if (p.art !== "platten") return;
  assert.deepEqual(rasterHinweise(p, ohneFormat), []);
  assert.deepEqual(rasterHinweise({ ...p, verfahren: "raster" }, ohneFormat), ["Format fehlt (Breite) – bitte Plattenmaß eingeben"]);
  assert.deepEqual(rasterHinweise({ ...p, verfahren: "raster", einstellungen: { ...p.einstellungen, l_mm: 600, b_mm: 300 } }, ohneFormat), []);
  // Lattungspläne und fehlendes Material: nichts.
  assert.deepEqual(rasterHinweise(neuerLattungPlan(mat({ verlegeart: "lattung" })).plan, m), []);
  assert.deepEqual(rasterHinweise(raster, undefined), []);
  assert.deepEqual(rasterHinweise(null, m), []);
});

test("neuer Lattungsplan: Achsabstand nur aus dem Material, wenn hinterlegt", () => {
  const mit = neuerLattungPlan(mat({ verlegeart: "lattung", verarbeitung: { achsabstand_mm: 625 } }));
  assert.equal(mit.plan.art === "lattung" ? mit.plan.achsQuelle : "", "vorschlag");
  assert.equal(mit.plan.art === "lattung" ? mit.plan.einstellungen.achsabstand_mm : -1, 625);
  const ohne = neuerLattungPlan(mat({ verlegeart: "lattung" }));
  assert.equal(ohne.plan.art === "lattung" ? ohne.plan.achsQuelle : "", "eigen");
  assert.equal(ohne.plan.art === "lattung" ? ohne.plan.einstellungen.achsabstand_mm : -1, 0);
  assert.equal(ohne.plan.art === "lattung" ? ohne.plan.einstellungen.lieferlaenge_mm : 0, null);
  assert.equal(ohne.hinweise.length, 1);
});

test("rechteckAussparung: Boden ab oben links, Wand ab Boden", () => {
  const r = raum();
  const e = { name: " Kamin ", links_cm: 50, lage_cm: 20, breite_cm: 60, hoehe_cm: 40 };
  const b = rechteckAussparung(fl(r, "boden"), e, "x1")!;
  assert.equal(b.name, "Kamin");
  assert.deepEqual(b.punkte, [
    { x: 50, y: 20 },
    { x: 110, y: 20 },
    { x: 110, y: 60 },
    { x: 50, y: 60 },
  ]);
  // Wand 250 hoch: Unterkante 20 über dem Boden, 40 hoch → y von 250 - 20 - 40 = 190 bis 230
  const w = rechteckAussparung(fl(r, "wand:w1"), e, "x2")!;
  assert.deepEqual(w.punkte, [
    { x: 50, y: 190 },
    { x: 110, y: 190 },
    { x: 110, y: 230 },
    { x: 50, y: 230 },
  ]);
  assert.equal(rechteckAussparung(fl(r, "boden"), { ...e, breite_cm: 0 }, "x3"), null);
  assert.equal(rechteckAussparung(fl(r, "boden"), { ...e, name: "" }, "x4")!.name, "Aussparung");
});

test("Nutzer-Aussparung in der Wand mindert die Nettofläche", () => {
  const r0 = raum();
  const a = rechteckAussparung(fl(r0, "wand:w1"), { name: "Nische", links_cm: 50, lage_cm: 20, breite_cm: 60, hoehe_cm: 40 }, "x1")!;
  const r = raum([{ id: "f1", type: "flaeche", data: flaecheDatenMit(fl(r0, "wand:w1"), { aussparungen: [a] }) }]);
  // 4,00 * 2,50 = 10 m²; abzüglich 0,6 * 0,4 = 0,24 m²
  assert.ok(Math.abs(fl(r, "wand:w1").netto_m2 - 9.76) < 1e-9);
});

test("Deckenprofil: Raumtiefe, zwei Höhen, Bezug wechseln, Knick", () => {
  const r = raum();
  const oben = r.kanten.findIndex((k) => k.wandId === "w1");
  const rechts = r.kanten.findIndex((k) => k.wandId === "w2");
  assert.equal(tiefeQuerZu(r.polygon, r.kanten[oben]!.a, r.kanten[oben]!.b), 300);
  assert.equal(tiefeQuerZu(r.polygon, r.kanten[rechts]!.a, r.kanten[rechts]!.b), 400);

  const p = profilZweiHoehen(r, oben, 100, 250)!;
  assert.deepEqual(p.punkte, [
    { abstand_cm: 0, hoehe_cm: 100 },
    { abstand_cm: 300, hoehe_cm: 250 },
  ]);
  assert.equal(bezugsKante(r, p), oben);
  assert.equal(bezugsKante(r, null), -1);

  const q = profilMitBezug(r, p, rechts)!;
  assert.equal(bezugsKante(r, q), rechts);
  assert.deepEqual(q.punkte.map((x) => x.abstand_cm), [0, 400]);

  // Knick in der Mitte: Abstand 150, Höhe (100 + 250) / 2 = 175 – die Form bleibt gleich.
  const k = profilMitKnick(p);
  assert.deepEqual(k.punkte[1], { abstand_cm: 150, hoehe_cm: 175 });
  assert.equal(k.punkte.length, 3);
  // First: Knickpunkt auf 300 heben
  const first = profilMitPunkt(k, 1, { hoehe_cm: 300 });
  assert.deepEqual(first.punkte.map((x) => x.hoehe_cm), [100, 300, 250]);
  // Abstand über den letzten Punkt hinaus: Liste bleibt geordnet
  assert.deepEqual(profilMitPunkt(k, 1, { abstand_cm: 350 }).punkte.map((x) => x.abstand_cm), [0, 300, 350]);

  // Im Raum angewendet: zwei Deckenflächen 0–150 und 150–300
  const mitFirst = raum([{ id: "d1", type: "raum_daten", data: raumDatenMit(r, { deckenprofil: first }) }]);
  assert.equal(mitFirst.kennwerte.decken.length, 2);
  // Neigungen atan(200/150) = 53,1301° und atan(50/150) = 18,4349°
  assert.ok(Math.abs(mitFirst.kennwerte.decken[0]!.neigung_grad - 53.1301) < 1e-3);
  assert.ok(Math.abs(mitFirst.kennwerte.decken[1]!.neigung_grad - 18.4349) < 1e-3);
  // Schräge Längen √(150² + 200²) = 250 und √(150² + 50²) = 158,1139
  assert.ok(Math.abs(mitFirst.kennwerte.decken[0]!.schraegeLaenge_cm - 250) < 1e-6);
  assert.ok(Math.abs(mitFirst.kennwerte.decken[1]!.schraegeLaenge_cm - 158.1139) < 1e-3);
});

test("stueckliste fasst gleiche Maße zusammen", () => {
  const s = (ganz: boolean, laenge_mm: number, breite_mm: number, zuKlein = false) => ({ ganz, laenge_mm, breite_mm, zuKlein });
  const liste = stueckliste([s(true, 600, 300), s(false, 200, 300), s(true, 600, 300), s(false, 200, 300, true), s(false, 600, 100)]);
  assert.deepEqual(liste, [
    { ganz: true, laenge_mm: 600, breite_mm: 300, anzahl: 2, zuKlein: 0 },
    // Gleiche Rechteckfläche (600 cm²): das längere Stück zuerst.
    { ganz: false, laenge_mm: 600, breite_mm: 100, anzahl: 1, zuKlein: 0 },
    { ganz: false, laenge_mm: 200, breite_mm: 300, anzahl: 2, zuKlein: 1 },
  ]);
});

test("abwicklung: Boden und Decke oben, Wände darunter", () => {
  const r = raum();
  const ab = abwicklung(r.flaechen, 60);
  const teil = (key: string) => ab.teile.find((t) => t.flaecheKey === key)!;
  assert.deepEqual(teil("boden"), { flaecheKey: "boden", dx: 0, dy: 0, breite: 400, hoehe: 300 });
  assert.deepEqual(teil("decke:0"), { flaecheKey: "decke:0", dx: 460, dy: 0, breite: 400, hoehe: 300 });
  // Wände in der Reihenfolge der Raumkanten, 30 Abstand, alle 250 hoch, ab y = 300 + 60
  const waende = ab.teile.filter((t) => t.flaecheKey.startsWith("wand:"));
  assert.equal(waende.length, 4);
  assert.ok(waende.every((w) => w.dy === 360 && w.hoehe === 250));
  // Zwei Wände 400 und zwei 300 breit: 1400 + 3 * 30 = 1490
  assert.equal(ab.breite, 1490);
  assert.equal(ab.hoehe, 610);
});

test("punkteText und pfadText", () => {
  assert.equal(punkteText([{ x: 0, y: 0 }, { x: 10.126, y: 5 }], 1, 2), "1,2 11.13,7");
  assert.equal(pfadText([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], [[{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 2 }]]), "M0 0L10 0L10 10ZM1 1L2 1L2 2Z");
});
