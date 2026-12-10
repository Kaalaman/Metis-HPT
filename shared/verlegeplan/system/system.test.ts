import assert from "node:assert/strict";
import { test } from "node:test";
import type { Flaeche } from "../poly.ts";
import type { Verlegeregel } from "../../verlegeregeln.ts";
import { berechneSystemVerlegung, systemStueckliste } from "./index.ts";
import { berechneSystem, type SystemLeiste } from "./kern.ts";
import { ORIGINALNAME, PARAMETER_NAME, PARAMETER_SCHLUESSEL, type SystemParameter } from "./parameter.ts";
import { ausOriginal, ladeFestwerte, vorgabe, type OrigParameter } from "./original.test.ts";
import { herkunftText, vorgabenAusRegel, type RegelEingang } from "./vorgaben.ts";
import { GRUNDEINSTELLUNG, QUELLE_VOREINSTELLUNG, VOREINSTELLUNGEN, voreinstellung, voreinstellungName } from "./voreinstellungen.ts";

const { SYS } = ladeFestwerte();

/** Künstliche Parameter (keine Herstellerwerte). */
const TEST: SystemParameter = {
  plattenlaenge_mm: 1000,
  plattenbreite_mm: 400,
  kante: "nut-feder",
  mitLeisten: true,
  leistenbreite_mm: 50,
  leistenlaenge_mm: 2000,
  reihenrichtung: "x",
  beginnGegenueber: false,
  randabstand_mm: 10,
  randreihenGleich: false,
  ersteReihe_mm: 400,
  randreiheMindestbreite_mm: 0,
  schmaleStreifenVermeiden: false,
  mindestStreifenbreite_mm: 0,
  plattenMindestlaenge_mm: 200,
  plattenVersatz_mm: 200,
  leistenWandabstand_mm: 10,
  leistenStossfuge_mm: 2,
  leistenMindestlaenge_mm: 300,
  leistenVersatz_mm: 300,
  saegeschnitt_mm: 3,
  resteNutzen: true,
  optimieren: false,
  leistenOptimieren: false,
  randreihenAusResten: true,
  laengsrestNutzen: true,
  verschnittzuschlag_prozent: 0,
};

const rechteck = (b: number, h: number, x = 0, y = 0) => [
  { x, y },
  { x: x + b, y },
  { x: x + b, y: y + h },
  { x, y: y + h },
];

test("Parameter: jeder hat Originalname und Beschriftung", () => {
  assert.equal(PARAMETER_SCHLUESSEL.length, 27);
  for (const k of PARAMETER_SCHLUESSEL) {
    assert.ok(ORIGINALNAME[k], k);
    assert.ok(PARAMETER_NAME[k], k);
  }
});

test("Voreinstellungen stimmen mit SYS/defP des Originals überein (feste Werte)", () => {
  const felder: (keyof OrigParameter)[] = ["thick", "plateL", "plateW", "stripW", "stripL", "gap", "stripWall", "stripGap", "minStrip", "offStrip", "minPlate", "offPlate", "minEdgeRow"];
  assert.deepEqual(VOREINSTELLUNGEN.map((v) => v.id).sort(), Object.keys(SYS).sort());
  for (const v of VOREINSTELLUNGEN) {
    const sys = SYS[v.id]!;
    // Wie im Original: allgemeine Vorgaben (floor bzw. base) + Systemwerte (sysParams).
    const o = sys.noStrips ? vorgabe("base") : vorgabe("floor");
    o.system = v.id;
    for (const k of felder) (o as unknown as Record<string, unknown>)[k] = (sys as unknown as Record<string, unknown>)[k];
    o.firstRow = sys.plateW * sys.first;
    if (sys.noStrips) o.symm = false;
    const erwartet = JSON.parse(JSON.stringify(ausOriginal(o, sys))) as ReturnType<typeof ausOriginal>;
    assert.deepEqual(v.parameter, erwartet.p, v.id);
    assert.deepEqual({ ...v.grenzen, quelle: sys.src }, erwartet.grenzen, v.id);
    assert.equal(v.name, sys.name);
    assert.equal(v.kurz, sys.short);
    assert.equal(String(v.dicke_mm), sys.thick);
    assert.equal(v.vermerk, sys.src);
    assert.equal(v.richtwertText, sys.ruleTxt);
    // Sichtbar: neutraler Name und Quelle ohne Herkunftsdatei und ohne den ungeprüften Vermerk des Originals.
    assert.equal(v.grenzen.quelle, QUELLE_VOREINSTELLUNG);
    assert.equal(voreinstellungName(v), `${sys.name} – eigene Voreinstellung`);
    for (const sichtbar of [v.grenzen.quelle, voreinstellungName(v)]) assert.doesNotMatch(sichtbar, /planer|Anleitung|Merkblatt|Datenblatt/i);
  }
  // Die allgemeinen Schalter der Grundeinstellung sind die von defP.floor.
  const f = ausOriginal(vorgabe("floor"), SYS["steico40"]!).p;
  for (const k of Object.keys(GRUNDEINSTELLUNG) as (keyof typeof GRUNDEINSTELLUNG)[]) assert.equal(GRUNDEINSTELLUNG[k], f[k], k);
});

test("Rechteck von Hand: Bänder, Reihen, Stückzahl", () => {
  // Raum 3020 × 1320, Randabstand 10 → belegbar 3000 × 1300.
  // Bänder: Platte 400 | Leiste 50 | Platte 400 | Leiste 50 | Platte 400 → genau 1300.
  const r = berechneSystem({ punkte: rechteck(3020, 1320), hindernisse: [] }, TEST);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(
    r.baender.map((b) => [b.art, Math.round(b.v0), Math.round(b.v1)]),
    [
      ["platte", 10, 410],
      ["leiste", 410, 460],
      ["platte", 460, 860],
      ["leiste", 860, 910],
      ["platte", 910, 1310],
    ],
  );
  assert.equal(r.reihenPlatten, 3);
  assert.equal(r.reihenLeisten, 2);
  // Je Reihe 3 Platten (3000 = 3 × 1000); mit Versatz 200 werden die Folgereihen versetzt begonnen.
  assert.equal(r.plattenVersatzVerstoesse, 0);
  assert.equal(r.plattenZuKurz, 0);
  assert.ok(Math.abs(r.platten.reduce((s, x) => s + x.len, 0) - 9000) < 1e-6);
  assert.ok(r.plattenAnzahl >= 9 && r.plattenAnzahl <= 11, `Platten ${r.plattenAnzahl}`);
  // Leisten: je Reihe 3000 − 2·0 (Wandabstand = Randabstand) → 2000 + 2 Fuge + 998.
  assert.ok(Math.abs(r.leistenMeter - (2 * (3000 - 2)) / 1000) < 1e-6);
  assert.equal(r.leistenGanz + r.leistenZuschnitte, r.leisten.length);
  // Verschnitt in m²: gekauft − Stückrechtecke.
  assert.ok(Math.abs(r.plattenVerlegt_m2 - 3.6) < 1e-9);
  assert.ok(Math.abs(r.plattenGekauft_m2 - r.plattenAnzahl * 0.4) < 1e-9);
  assert.ok(Math.abs(r.plattenVerschnitt_m2 - (r.plattenGekauft_m2 - 3.6)) < 1e-9);
  assert.ok(Math.abs(r.plattenVerschnitt_prozent - r.plattenVerschnittAnteil * 100) < 1e-9);
  assert.ok(Math.abs(r.leistenVerschnitt_m - (r.leistenAnzahl * 2 - r.leistenMeter)) < 1e-9);
  assert.equal(r.echteGeometrie, false);
  // Jede gekaufte Platte: Stücke + Sägeschnitte + Rest ≤ Plattenlänge.
  for (const g of r.plattenGruppen) assert.ok(g.reduce((s, x) => s + x.len, 0) <= 1000 + 1e-6);
  for (const g of r.leistenGruppen) assert.ok(g.reduce((s, x) => s + x.len, 0) <= 2000 + 1e-6);
});

test("Leisten-Wandabstand größer als Randabstand kürzt die Leisten an beiden Enden", () => {
  const r = berechneSystem({ punkte: rechteck(3020, 1320), hindernisse: [] }, { ...TEST, leistenWandabstand_mm: 30 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  for (const reihe of [0, 1]) {
    const st: SystemLeiste[] = r.leisten.filter((x: SystemLeiste) => x.reihe === reihe);
    assert.ok(Math.abs(Math.min(...st.map((x) => x.u0)) - 30) < 1e-6);
    assert.ok(Math.abs(Math.max(...st.map((x) => x.u1)) - 2990) < 1e-6);
  }
});

test("Ohne Leisten: keine Leistenbänder, Lieferlänge nicht nötig; mit Leisten ohne Breite: Fehler", () => {
  const ohne = berechneSystem({ punkte: rechteck(3000, 1200), hindernisse: [] }, { ...TEST, mitLeisten: false, leistenlaenge_mm: 0, randabstand_mm: 0 });
  assert.equal(ohne.ok, true);
  if (!ohne.ok) return;
  assert.equal(ohne.leisten.length, 0);
  assert.equal(ohne.leistenAnzahl, 0);
  assert.equal(ohne.ohneLeisten, true);
  assert.deepEqual(
    ohne.baender.map((b) => b.art),
    ["platte", "platte", "platte"],
  );
  const fehler = berechneSystem({ punkte: rechteck(3000, 1200), hindernisse: [] }, { ...TEST, leistenbreite_mm: 0 });
  assert.deepEqual(fehler, { ok: false, grund: "Materialmaße unvollständig." });
});

test("Reste nutzen aus: jedes Stück zählt als eigene Platte", () => {
  const r = berechneSystem({ punkte: rechteck(3520, 1320), hindernisse: [] }, { ...TEST, resteNutzen: false });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.plattenAnzahl, r.platten.length);
  assert.equal(r.leistenAnzahl, r.leisten.length);
  assert.equal(r.plattenReste.length, 0);
  const mit = berechneSystem({ punkte: rechteck(3520, 1320), hindernisse: [] }, TEST);
  assert.ok(mit.ok && mit.plattenAnzahl <= r.plattenAnzahl);
});

test("Mindestversatz nicht einhaltbar wird gemeldet", () => {
  // Versatz größer als die halbe Plattenlänge und Reihen genau eine Plattenlänge + etwas: nicht lösbar ohne Verstoß oder kurzes Stück.
  const r = berechneSystem({ punkte: rechteck(1500, 1300), hindernisse: [] }, { ...TEST, randabstand_mm: 0, mitLeisten: false, plattenVersatz_mm: 600, plattenMindestlaenge_mm: 450 });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.ok(r.plattenVersatzVerstoesse + r.plattenZuKurz > 0);
  assert.ok(r.hinweise.some((h) => /Versatz zur Vorreihe|kürzer als/.test(h)), r.hinweise.join(" | "));
});

test("Rechteckbänder laufen über den Rechenweg des Originals, alles andere über die echte Geometrie", () => {
  // Schräge Wand: beide Reihen echt. Hindernis auf Teilhöhe: nur die betroffene Reihe.
  // Hindernis über die volle Reihenhöhe: Rechteckband mit zwei Abschnitten.
  const schraeg = berechneSystem({ punkte: [{ x: 0, y: 0 }, { x: 3000, y: 0 }, { x: 3600, y: 1300 }, { x: 0, y: 1300 }], hindernisse: [] }, { ...TEST, randabstand_mm: 0 });
  assert.ok(schraeg.ok && schraeg.echteGeometrie && schraeg.baender.every((b) => b.echt));
  const teil = berechneSystem({ punkte: rechteck(3000, 1300), hindernisse: [rechteck(300, 200, 1200, 100)] }, { ...TEST, randabstand_mm: 0 });
  assert.ok(teil.ok);
  if (teil.ok) {
    assert.deepEqual(teil.baender.map((b) => b.echt), [true, false, false, false, false]);
    assert.equal(teil.baender[0]!.abschnitte.length, 1);
  }
  const ganz = berechneSystem({ punkte: rechteck(3000, 1300), hindernisse: [rechteck(300, 400, 1200, 0)] }, { ...TEST, randabstand_mm: 0 });
  assert.ok(ganz.ok);
  if (ganz.ok) {
    assert.equal(ganz.baender[0]!.abschnitte.length, 2);
    assert.equal(ganz.echteGeometrie, false);
  }
});

test("berechneSystemVerlegung: Fläche der App in cm, Stücke als Vielecke, Richtung und Aussparung", () => {
  const f: Flaeche = { punkte: rechteck(302, 132), aussparungen: [rechteck(30, 40, 120, 1)] };
  const v = berechneSystemVerlegung(f, TEST);
  assert.equal(v.status, "ok");
  assert.ok(v.ergebnis);
  assert.equal(v.platten.length, v.ergebnis!.platten.length);
  assert.equal(v.leisten.length, v.ergebnis!.leisten.length);
  // Alle Stücke liegen in der Fläche (cm) und haben 4 Ecken im Rechteck.
  for (const s of [...v.platten, ...v.leisten]) {
    assert.equal(s.rechteck.length, 4);
    for (const q of s.rechteck) assert.ok(q.x >= 1 - 1e-6 && q.x <= 301 + 1e-6 && q.y >= 1 - 1e-6 && q.y <= 131 + 1e-6, JSON.stringify(q));
    assert.ok(s.teile.length >= 1);
    assert.ok(s.laenge_mm > 0 && s.breite_mm > 0);
  }
  // Belegbar: Randabstand 10 mm = 1 cm; Aussparung um 1 cm vergrößert.
  assert.deepEqual(
    v.belegbar.punkte.map((q) => [Math.round(q.x), Math.round(q.y)]).sort(),
    [
      [1, 1],
      [1, 131],
      [301, 1],
      [301, 131],
    ].sort(),
  );
  assert.equal(v.belegbar.aussparungen.length, 1);
  // Kein Stück der ersten Reihe liegt in der Aussparung (sie reicht über die ganze erste Reihe: y 0…41 cm ≥ Reihe 1…41).
  for (const s of v.platten.filter((x) => x.reihe === 0)) {
    const xs = s.rechteck.map((q) => q.x);
    assert.ok(Math.max(...xs) <= 119 + 1e-6 || Math.min(...xs) >= 151 - 1e-6, JSON.stringify(xs));
  }
  // Reihen entlang y: Rechtecke sind hochkant.
  const quer = berechneSystemVerlegung({ punkte: rechteck(132, 302), aussparungen: [] }, { ...TEST, reihenrichtung: "y" });
  assert.equal(quer.status, "ok");
  const p0 = quer.platten.find((x) => x.ganz)!;
  const bx = Math.max(...p0.rechteck.map((q) => q.x)) - Math.min(...p0.rechteck.map((q) => q.x));
  const by = Math.max(...p0.rechteck.map((q) => q.y)) - Math.min(...p0.rechteck.map((q) => q.y));
  assert.ok(Math.abs(bx - 40) < 1e-6 && Math.abs(by - 100) < 1e-6);
  // Stückliste fasst gleiche Maße zusammen.
  const sl = systemStueckliste(v.platten);
  assert.equal(
    sl.reduce((s, z) => s + z.anzahl, 0),
    v.platten.length,
  );
  // Fehlendes Maß: Fehler mit Klartext, keine Stücke.
  const leer = berechneSystemVerlegung(f, { ...TEST, plattenlaenge_mm: 0 });
  assert.equal(leer.status, "fehler");
  assert.equal(leer.grund, "Materialmaße unvollständig.");
  assert.equal(leer.platten.length, 0);
});

// ---------------------------------------------------------------- Vorgaben

/** Künstlicher Regelsatz (Testwerte, keine Herstellerangaben). */
const REGEL: RegelEingang = {
  id: "t-regel",
  produkt: "Testplatte",
  hersteller: "Testhersteller",
  mindestversatz_mm: 111,
  mindestlaenge_reststueck_mm: null,
  randabstand_mm: 7,
  fugenbreite_mm: null,
  kreuzfugen_erlaubt: false,
  verband: null,
  kante: "Nut und Feder",
  deckmass: { l_mm: 900, b_mm: 300 },
  zubehoer: [
    { name: "Testkleber", art: "kleber", querschnitt_mm: null, laenge_mm: null, achsabstand_mm: null, abstand_wand_mm: null },
    { name: "Testleiste", art: "leiste", querschnitt_mm: [44, 30], laenge_mm: 1800, achsabstand_mm: 344, abstand_wand_mm: 9, stossfuge_mm: 2, mindestversatz_mm: 333 },
  ],
  hinweise: ["Testhinweis"],
  belege: [
    { felder: ["mindestversatz_mm", "randabstand_mm"], url: "https://example.invalid/a", titel: "Testbeleg A", zitat: "…" },
    { felder: ["deckmass"], url: "https://example.invalid/b", titel: "Testbeleg B", zitat: null },
    { felder: ["zubehoer"], url: "https://example.invalid/c", titel: "Testbeleg C", zitat: null },
  ],
  unsicher: "Testzweifel",
};

test("vorgabenAusRegel: Werte der Regel mit Beleg, Unbekanntes bleibt leer (nie 0 als Herstellerangabe)", () => {
  const v = vorgabenAusRegel(REGEL);
  assert.equal(v.parameter.plattenVersatz_mm, 111);
  assert.equal(v.herkunft.plattenVersatz_mm, "Hersteller (Beleg)");
  assert.equal(v.belege.plattenVersatz_mm?.beleg.titel, "Testbeleg A");
  assert.equal(v.parameter.randabstand_mm, 7);
  assert.equal(v.belege.randabstand_mm?.beleg.titel, "Testbeleg A");
  assert.equal(v.parameter.plattenlaenge_mm, 900);
  assert.equal(v.parameter.plattenbreite_mm, 300);
  assert.equal(v.belege.plattenlaenge_mm?.beleg.titel, "Testbeleg B");
  assert.equal(v.parameter.kante, "nut-feder");
  assert.equal(v.herkunft.kante, "Hersteller (ohne Beleg)");
  assert.equal(v.belege.kante, undefined);
  assert.equal(herkunftText(v, "kante"), "Hersteller (ohne Beleg)");
  assert.equal(herkunftText(v, "plattenVersatz_mm"), "Hersteller (Beleg 1)");
  assert.equal(herkunftText(v, "plattenlaenge_mm"), "Hersteller (Beleg 2)");
  assert.equal(herkunftText(v, "leistenlaenge_mm"), "Hersteller (Beleg 3)");
  // Leiste
  assert.equal(v.parameter.mitLeisten, true);
  assert.equal(v.parameter.leistenbreite_mm, 44);
  assert.equal(v.parameter.leistenlaenge_mm, 1800);
  assert.equal(v.parameter.leistenWandabstand_mm, 9);
  assert.equal(v.parameter.leistenStossfuge_mm, 2);
  assert.equal(v.parameter.leistenVersatz_mm, 333);
  assert.equal(v.belege.leistenbreite_mm?.beleg.titel, "Testbeleg C");
  assert.deepEqual(v.leiste, { name: "Testleiste", materialId: null });
  // Unbekannt (null) → leer, mit Hinweis; kein Wert einer Voreinstellung.
  assert.equal(v.herkunft.plattenMindestlaenge_mm, "ohne Vorgabe");
  assert.ok(v.leer.includes("plattenMindestlaenge_mm"));
  assert.ok(v.leer.includes("leistenMindestlaenge_mm"));
  assert.ok(v.hinweise.some((h) => /Mindestlänge der Plattenstücke ist leer/.test(h)));
  assert.ok(v.hinweise.some((h) => /Leisten: Mindestlänge ist leer/.test(h)));
  // Allgemeine Arbeitsvorgaben ohne Herstellerbezug: "Standard der App".
  assert.equal(v.herkunft.saegeschnitt_mm, "Standard der App");
  assert.equal(herkunftText(v, "saegeschnitt_mm"), "Standard der App");
  assert.equal(v.parameter.saegeschnitt_mm, 3);
  // Erste Reihe folgt der Plattenbreite.
  assert.equal(v.parameter.ersteReihe_mm, 300);
  assert.ok(v.hinweise.includes("Verlegeregel: Testhinweis"));
  assert.ok(v.hinweise.includes("Verlegeregel unsicher: Testzweifel"));
  assert.equal(v.grenzen?.plattenVersatzMin_mm, 111);
  assert.match(v.grenzen?.quelle ?? "", /^Verlegeregel/);
  assert.equal(v.grenzen?.quellen?.plattenVersatzMin_mm, "Hersteller (Beleg 1)");
  assert.equal(v.grenzen?.quellen?.leistenVersatzMin_mm, "Hersteller (Beleg 3)");
  // Genau die 10 Grundwerte sind "Standard der App"; ohne gewählte Voreinstellung heißt nichts "Eigene Voreinstellung".
  assert.deepEqual(PARAMETER_SCHLUESSEL.filter((k) => v.herkunft[k] === "Standard der App").sort(), Object.keys(GRUNDEINSTELLUNG).sort());
  assert.equal(Object.keys(GRUNDEINSTELLUNG).length, 10);
  for (const k of PARAMETER_SCHLUESSEL) assert.notEqual(v.herkunft[k], "Eigene Voreinstellung", k);
  assert.deepEqual(v.meldungen, []);
  // Nichts Sichtbares nennt die frühere Datei.
  for (const t of [...v.hinweise, ...PARAMETER_SCHLUESSEL.map((k) => herkunftText(v, k))]) assert.doesNotMatch(t, /planer/i);
});

test("vorgabenAusRegel: gewählte Voreinstellung ohne Regel – alles \"Eigene Voreinstellung\" bzw. \"Standard der App\", eigene Grenzen", () => {
  const vor = voreinstellung("steico40")!;
  const v = vorgabenAusRegel(null, "steico40");
  assert.deepEqual(v.parameter, vor.parameter);
  assert.deepEqual(vorgabenAusRegel(null, "base40").parameter, voreinstellung("base40")!.parameter);
  assert.equal(v.herkunft.plattenlaenge_mm, "Eigene Voreinstellung");
  assert.equal(v.herkunft.randabstand_mm, "Eigene Voreinstellung");
  assert.equal(herkunftText(v, "randabstand_mm"), "Eigene Voreinstellung");
  // Grundwerte, die dem Standard entsprechen, heißen auch mit Voreinstellung "Standard der App".
  assert.equal(v.herkunft.saegeschnitt_mm, "Standard der App");
  // base40 weicht bei zwei Grundwerten ab: dort "Eigene Voreinstellung".
  const base = vorgabenAusRegel(null, "base40");
  assert.equal(base.herkunft.mindestStreifenbreite_mm, "Eigene Voreinstellung");
  assert.equal(base.herkunft.leistenOptimieren, "Eigene Voreinstellung");
  assert.equal(base.herkunft.resteNutzen, "Standard der App");
  // Nie als Herstellerangabe oder belegt.
  for (const k of PARAMETER_SCHLUESSEL) assert.doesNotMatch(v.herkunft[k], /Hersteller/, k);
  assert.deepEqual(v.belege, {});
  assert.equal(v.leer.length, 0);
  // Grenzen und Richtwert: die eigenen, mit eigener Quelle.
  assert.deepEqual({ ...v.grenzen, quellen: undefined }, { ...vor.grenzen, quellen: undefined });
  assert.equal(v.grenzen?.quelle, QUELLE_VOREINSTELLUNG);
  assert.deepEqual(v.richtwert, { jeM2: 1.3, quelle: QUELLE_VOREINSTELLUNG, abweichend: [] });
  assert.ok(v.hinweise.some((h) => /^Voreinstellung „STEICOfloor 40 mm – eigene Voreinstellung“: eigene Einstellungen, keine geprüften Herstellerangaben\.$/.test(h)), v.hinweise.join(" | "));
  for (const t of [...v.hinweise, ...PARAMETER_SCHLUESSEL.map((k) => herkunftText(v, k))]) assert.doesNotMatch(t, /planer|STEICO-Anleitung/i);
  // Prüfhinweis des Rechenkerns nennt die eigene Voreinstellung, nicht die frühere Datei.
  const r = berechneSystem({ punkte: rechteck(3020, 1320), hindernisse: [] }, { ...v.parameter, randabstand_mm: 20 }, v.grenzen);
  assert.ok(r.ok && r.hinweise.includes("Randabstand außerhalb 5–12 mm (eigene Voreinstellung, kein Herstellerbeleg)."), r.ok ? r.hinweise.join(" | ") : "");
});

test("vorgabenAusRegel: Vorrang in der Voreinstellung – gleich, Bereich, Widerspruch (künstliche Regel)", () => {
  const vor = voreinstellung("steico40")!;
  // Künstliche Regel um die Werte der Voreinstellung herum (keine Herstellerangaben).
  const regel: RegelEingang = {
    id: "t-vorrang",
    produkt: "Testplatte",
    hersteller: "Testhersteller",
    mindestversatz_mm: vor.parameter.plattenVersatz_mm, // gleich, belegt
    mindestlaenge_reststueck_mm: vor.parameter.plattenMindestlaenge_mm, // gleich, ohne Beleg
    randabstand_mm: 7, // anders, belegt → Hersteller geht vor
    deckmass: { l_mm: 900, b_mm: 300 }, // anders, ohne Beleg → eigene Voreinstellung bleibt, Hinweis
    zubehoer: [
      {
        name: "Testleiste",
        art: "leiste",
        querschnitt_mm: [vor.parameter.leistenbreite_mm, 30],
        laenge_mm: vor.parameter.leistenlaenge_mm,
        abstand_wand_mm: { min: 4, max: 15 }, // Bereich belegt, eigener Wert 10 liegt darin
        stossfuge_mm: { min: 6, max: 9 }, // Bereich belegt, eigener Wert 3 liegt außerhalb → nächste Grenze
        mindestversatz_mm: { min: 1, max: 2 }, // unbrauchbar für eine Zahl → unbekannt
        verbrauch: { wert: 0.9, einheit: "Stück/m²" },
      },
    ],
    hinweise: [],
    belege: [
      { felder: ["mindestversatz_mm", "randabstand_mm"], titel: "Testbeleg A" },
      { felder: ["zubehoer[0].abstand_wand_mm", "zubehoer[0].stossfuge_mm"], titel: "Testbeleg B" },
    ],
  };
  const v = vorgabenAusRegel(regel, { voreinstellung: "steico40", eigene: { plattenbreite_mm: 333 } });
  // Eigene Eingabe geht allem vor.
  assert.equal(v.herkunft.plattenbreite_mm, "eigene Eingabe");
  // Gleich und belegt → Hersteller (Beleg n).
  assert.equal(v.parameter.plattenVersatz_mm, vor.parameter.plattenVersatz_mm);
  assert.equal(herkunftText(v, "plattenVersatz_mm"), "Hersteller (Beleg 1)");
  // Gleich, aber ohne Beleg → eigene Voreinstellung (nicht als belegt ausgegeben).
  assert.equal(herkunftText(v, "plattenMindestlaenge_mm"), "Eigene Voreinstellung");
  assert.equal(herkunftText(v, "leistenbreite_mm"), "Eigene Voreinstellung");
  // Widerspruch zu einem belegten Einzelwert → Herstellerwert, Abweichung ausgewiesen.
  assert.equal(v.parameter.randabstand_mm, 7);
  assert.equal(herkunftText(v, "randabstand_mm"), "Hersteller (Beleg 1)");
  assert.ok(v.hinweise.includes("Randabstand: eigene Voreinstellung 10 mm, Hersteller 7 mm (Beleg 1) – gerechnet wird mit 7 mm."), v.hinweise.join(" | "));
  // Abweichung von einem UNBELEGTEN Wert der Regel → eigene Voreinstellung bleibt, Hinweis.
  assert.equal(v.parameter.plattenlaenge_mm, vor.parameter.plattenlaenge_mm);
  assert.equal(herkunftText(v, "plattenlaenge_mm"), "Eigene Voreinstellung");
  assert.ok(v.hinweise.some((h) => /^Plattenlänge \(Deckmaß\): eigene Voreinstellung 1186 mm weicht von der Verlegeregel ab \(900 mm, ohne Beleg\) – gerechnet wird mit der eigenen Voreinstellung 1186 mm\.$/.test(h)), v.hinweise.join(" | "));
  // Bereich, eigener Wert darin → bleibt, Herkunft nennt Bereich und Beleg.
  assert.equal(v.parameter.leistenWandabstand_mm, 10);
  assert.equal(herkunftText(v, "leistenWandabstand_mm"), "Eigene Voreinstellung, innerhalb der Herstellerangabe 4 bis 15 mm (Beleg 2)");
  assert.equal(v.belege.leistenWandabstand_mm, undefined);
  assert.ok(!v.hinweise.some((h) => /Abstand Ende zur Wand/.test(h)));
  // Bereich belegt, eigener Wert außerhalb → nächstliegende Grenze des Herstellers, Abweichung ausgewiesen.
  assert.equal(v.parameter.leistenStossfuge_mm, 6);
  assert.equal(herkunftText(v, "leistenStossfuge_mm"), "Hersteller (Beleg 2)");
  assert.ok(v.hinweise.includes("Leiste: Stoßfuge: eigene Voreinstellung 3 mm, Hersteller 6 bis 9 mm (Beleg 2) – gerechnet wird mit 6 mm (nächstliegender Wert der Herstellerangabe)."), v.hinweise.join(" | "));
  // Was die Regel nicht (brauchbar) nennt, bleibt eigene Voreinstellung.
  assert.equal(v.parameter.leistenVersatz_mm, vor.parameter.leistenVersatz_mm);
  assert.equal(herkunftText(v, "leistenVersatz_mm"), "Eigene Voreinstellung");
  assert.equal(v.leer.length, 0);
  // Prüfgrenzen: aus der Regel, wo sie dort stehen; sonst die eigenen – je mit Quelle.
  assert.deepEqual(v.grenzen?.leistenStossfuge_mm, [6, 9]);
  assert.equal(v.grenzen?.quellen?.leistenStossfuge_mm, "Hersteller (Beleg 2)");
  assert.equal(v.grenzen?.leistenWandabstandMin_mm, 4);
  assert.equal(v.grenzen?.quellen?.leistenWandabstandMin_mm, "Hersteller (Beleg 2)");
  assert.deepEqual(v.grenzen?.randabstand_mm, [5, 12]); // die Regel nennt keinen Bereich: eigene Grenze bleibt
  assert.equal(v.grenzen?.quellen?.randabstand_mm, undefined);
  assert.equal(v.grenzen?.leistenVersatzMin_mm, 500);
  assert.equal(v.grenzen?.quelle, QUELLE_VOREINSTELLUNG);
  // Richtwert aus der Regel (hier ohne Beleg), nicht der der Voreinstellung.
  assert.deepEqual(v.richtwert, { jeM2: 0.9, quelle: "Verlegeregel Testplatte, ohne Beleg", abweichend: [] });
  assert.equal(v.grenzen?.leistenJeM2, 0.9);
  // Der Rechenkern nennt je Grenze ihre Quelle: Randabstand 7 liegt in der eigenen Grenze 5–12 → kein Hinweis;
  // eine eigene Eingabe außerhalb der Herstellergrenze der Stoßfuge nennt den Beleg.
  const aussen = vorgabenAusRegel(regel, { voreinstellung: "steico40", eigene: { leistenStossfuge_mm: 2, randabstand_mm: 20 } });
  const r = berechneSystem({ punkte: rechteck(3040, 1340), hindernisse: [] }, aussen.parameter, aussen.grenzen);
  assert.ok(r.ok);
  if (r.ok) {
    assert.ok(r.hinweise.includes("Stirnfuge der Leisten außerhalb 6–9 mm (Hersteller (Beleg 2))."), r.hinweise.join(" | "));
    assert.ok(r.hinweise.includes("Randabstand außerhalb 5–12 mm (eigene Voreinstellung, kein Herstellerbeleg)."), r.hinweise.join(" | "));
    assert.equal(r.leistenRichtwert, Math.ceil(r.flaeche_m2 * 0.9 - 1e-9));
  }
  for (const t of [...v.hinweise, ...PARAMETER_SCHLUESSEL.map((k) => herkunftText(v, k))]) assert.doesNotMatch(t, /planer/i);
});

test("vorgabenAusRegel: gespeicherte Voreinstellung oder Verlegeregel gibt es nicht mehr → Meldung, nichts wird still umgerechnet", () => {
  // Unbekannte Voreinstellung: gerechnet wird ohne Voreinstellung, mit Meldung.
  const weg = vorgabenAusRegel(REGEL, { voreinstellung: "gibt-es-nicht", eigene: {} });
  assert.deepEqual(weg.parameter, vorgabenAusRegel(REGEL).parameter);
  assert.equal(weg.meldungen.length, 1);
  assert.equal(weg.meldungen[0]!.art, "voreinstellung");
  assert.match(weg.meldungen[0]!.text, /^Die gespeicherte Voreinstellung „gibt-es-nicht“ gibt es nicht mehr – es wird ohne Voreinstellung gerechnet .*Bitte prüfen\.$/);
  // Bekannte Voreinstellung, keine Kennung, passende Kennung: keine Meldung.
  assert.deepEqual(vorgabenAusRegel(REGEL, { voreinstellung: "steico40" }).meldungen, []);
  assert.deepEqual(vorgabenAusRegel(REGEL, { voreinstellung: null, regelId: null }).meldungen, []);
  assert.deepEqual(vorgabenAusRegel(REGEL, { regelId: "t-regel" }).meldungen, []);
  // Gespeicherte Regel gibt es nicht mehr: gerechnet wird mit dem übergebenen Satz (Vorgabe), mit Meldung.
  const andere = vorgabenAusRegel(REGEL, { regelId: "vr-geloescht" });
  assert.equal(andere.meldungen[0]!.art, "regel");
  assert.match(andere.meldungen[0]!.text, /^Die gespeicherte Verlegeregel „vr-geloescht“ gibt es nicht mehr .* – es wird mit der Verlegeregel „Testhersteller Testplatte“ gerechnet\. Bitte prüfen\.$/);
  // … oder ohne Verlegeregel, wenn keine mehr passt.
  const keine = vorgabenAusRegel(null, { regelId: "vr-geloescht", voreinstellung: "weg" });
  assert.deepEqual(keine.meldungen.map((m) => m.art), ["voreinstellung", "regel"]);
  assert.match(keine.meldungen[1]!.text, /es wird ohne Verlegeregel gerechnet\. Bitte prüfen\.$/);
});

test("vorgabenAusRegel: ohne Regel – Format des Materials, sonst leer", () => {
  const leer = vorgabenAusRegel(null);
  assert.equal(leer.herkunft.plattenlaenge_mm, "ohne Vorgabe");
  assert.ok(leer.hinweise.some((h) => /Plattenmaß fehlt/.test(h)));
  assert.equal(leer.grenzen, null);
  assert.equal(leer.leiste, null);
  const mitFormat = vorgabenAusRegel(null, null, { format: { l_mm: 1200, b_mm: 600 } });
  assert.equal(mitFormat.parameter.plattenlaenge_mm, 1200);
  assert.equal(mitFormat.herkunft.plattenbreite_mm, "Material (Format)");
  assert.equal(mitFormat.parameter.ersteReihe_mm, 600);
  assert.equal(mitFormat.parameter.mitLeisten, false);
  // Deckmaß je Dicke
  const jeDicke = vorgabenAusRegel({ deckmass: null, deckmass_je_dicke_mm: { "40": { l_mm: 800, b_mm: 250 } } }, null, { format: { l_mm: 1200, b_mm: 600 }, dicke_mm: 40 });
  assert.equal(jeDicke.parameter.plattenlaenge_mm, 800);
  assert.equal(jeDicke.herkunft.plattenlaenge_mm, "Hersteller (ohne Beleg)");
  // Rechnet mit dem Vorschlag.
  const r = berechneSystemVerlegung({ punkte: rechteck(400, 300), aussparungen: [] }, mitFormat.parameter, mitFormat.grenzen);
  assert.equal(r.status, "ok");
});

test("vorgabenAusRegel nimmt einen Regelsatz in der Form von shared/verlegeregeln.ts (Typprüfung)", () => {
  const regel: Verlegeregel = {
    id: "t",
    material_ids: ["t-m"],
    produkt: "Testplatte",
    hersteller: null,
    anwendung: "boden",
    mindestversatz_mm: "viel", // unbrauchbar → unbekannt
    deckmass: { l_mm: 700, b_mm: null }, // unvollständig → unbekannt
    zubehoer: [{ name: "Testleiste", art: "leiste", querschnitt_mm: { b_mm: 40, h_mm: 20 }, laenge_mm: 1500 }],
    hinweise: [],
    belege: [],
  };
  const v = vorgabenAusRegel(regel);
  assert.equal(v.herkunft.plattenVersatz_mm, "ohne Vorgabe");
  assert.equal(v.herkunft.plattenlaenge_mm, "ohne Vorgabe");
  assert.equal(v.parameter.leistenbreite_mm, 40);
  assert.equal(v.parameter.mitLeisten, true);
});

test("vorgabenAusRegel: Kante \"N+F\" gilt als Nut und Feder; Deckmaß je Dicke geht dem allgemeinen vor", () => {
  // Künstliche Rechenwerte (Testhersteller), keine Herstellerangaben.
  const regel: RegelEingang = {
    kante: "N+F",
    deckmass: { l_mm: 1000, b_mm: 400 },
    deckmass_je_dicke_mm: { "40": { l_mm: 1000, b_mm: 400 }, "60": { l_mm: 990, b_mm: 390 } },
    belege: [],
  };
  const v40 = vorgabenAusRegel(regel, undefined, { dicke_mm: 40 });
  assert.equal(v40.parameter.kante, "nut-feder");
  assert.equal(v40.parameter.plattenlaenge_mm, 1000);
  const v60 = vorgabenAusRegel(regel, undefined, { dicke_mm: 60 });
  assert.equal(v60.parameter.plattenlaenge_mm, 990);
  assert.equal(v60.parameter.plattenbreite_mm, 390);
  // Dicke ohne eigenen Eintrag: allgemeines Deckmaß.
  const v50 = vorgabenAusRegel(regel, undefined, { dicke_mm: 50 });
  assert.equal(v50.parameter.plattenbreite_mm, 400);
});

test("Drehung: 0° rechnet wie ohne Angabe, gedrehte Fläche mit gleicher Drehung wie ungedreht", async () => {
  const { dreheUmUrsprung } = await import("./index.ts");
  const p: SystemParameter = { ...TEST, mitLeisten: false };
  const f: Flaeche = { punkte: rechteck(410, 330), aussparungen: [] };
  const ohne = berechneSystemVerlegung(f, p);
  const null0 = berechneSystemVerlegung(f, p, null, { drehung_grad: 0 });
  assert.deepEqual(null0.platten, ohne.platten);

  // Fläche um 30° gedreht und Verlegung um 30° gedreht: dieselben Platten wie ungedreht.
  const gedreht: Flaeche = { punkte: f.punkte.map((q) => dreheUmUrsprung(q, 30)), aussparungen: [] };
  const mit = berechneSystemVerlegung(gedreht, p, null, { drehung_grad: 30 });
  assert.equal(mit.status, "ok");
  assert.equal(mit.ergebnis?.plattenBestellung, ohne.ergebnis?.plattenBestellung);
  assert.equal(mit.platten.length, ohne.platten.length);
  // Die Stücke liegen in der gedrehten Fläche: zurückgedreht wieder im Rechteck.
  for (const s of mit.platten)
    for (const q of s.teile[0]!.punkte) {
      const z = dreheUmUrsprung(q, -30);
      assert.ok(z.x > -0.01 && z.x < 410.01 && z.y > -0.01 && z.y < 330.01, JSON.stringify(z));
    }

  // Schräg verlegt in der ungedrehten Fläche: belegte Fläche gleich wie gerade (bis auf Rundung).
  const schraeg = berechneSystemVerlegung(f, p, null, { drehung_grad: 30 });
  const summe = (v: typeof ohne) => v.platten.reduce((a, s) => a + s.flaeche_m2, 0);
  assert.ok(Math.abs(summe(schraeg) - summe(ohne)) < 0.01, `${summe(schraeg)} ≠ ${summe(ohne)}`);
});

test("dreheUmUrsprung: Vielfache von 90° exakt", async () => {
  const { dreheUmUrsprung } = await import("./index.ts");
  assert.deepEqual(dreheUmUrsprung({ x: 3, y: 4 }, 90), { x: -4, y: 3 });
  assert.deepEqual(dreheUmUrsprung({ x: 3, y: 4 }, -90), { x: 4, y: -3 });
  assert.deepEqual(dreheUmUrsprung({ x: 3, y: 4 }, 540), { x: -3, y: -4 });
});
