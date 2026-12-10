import assert from "node:assert/strict";
import { test } from "node:test";
import { ladeReferenz, type OrigParameter } from "../referenz/lade.test.ts";
import type { Flaeche } from "../poly.ts";
import type { Verlegeregel } from "../../verlegeregeln.ts";
import { berechneSystemVerlegung, systemStueckliste } from "./index.ts";
import { berechneSystem, type SystemLeiste } from "./kern.ts";
import { ORIGINALNAME, PARAMETER_NAME, PARAMETER_SCHLUESSEL, type SystemParameter } from "./parameter.ts";
import { ausOriginal } from "./original.test.ts";
import { herkunftText, vorgabenAusRegel, type RegelEingang } from "./vorgaben.ts";
import { GRUNDEINSTELLUNG, VOREINSTELLUNGEN, voreinstellung } from "./voreinstellungen.ts";

const { Floor, defP } = ladeReferenz();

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

test("Voreinstellungen stimmen mit SYS/defP aus planer.html überein", () => {
  const felder: (keyof OrigParameter)[] = ["thick", "plateL", "plateW", "stripW", "stripL", "gap", "stripWall", "stripGap", "minStrip", "offStrip", "minPlate", "offPlate", "minEdgeRow"];
  assert.deepEqual(VOREINSTELLUNGEN.map((v) => v.id).sort(), Object.keys(Floor.SYS).sort());
  for (const v of VOREINSTELLUNGEN) {
    const sys = Floor.SYS[v.id]!;
    // Wie im Original: allgemeine Vorgaben (floor bzw. base) + Systemwerte (sysParams).
    const o = sys.noStrips ? defP.base() : defP.floor();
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
    assert.match(v.grenzen.quelle, /^Voreinstellung aus planer\.html/);
  }
  // Die allgemeinen Schalter der Grundeinstellung sind die von defP.floor.
  const f = ausOriginal(defP.floor(), Floor.SYS["steico40"]!).p;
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
  assert.deepEqual(r.vereinfachungen, []);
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

test("Vereinfachungen werden ausgewiesen: schräge Kante und Hindernis auf Teilbreite", () => {
  const schraeg = berechneSystem(
    {
      punkte: [
        { x: 0, y: 0 },
        { x: 3000, y: 0 },
        { x: 3600, y: 1300 },
        { x: 0, y: 1300 },
      ],
      hindernisse: [],
    },
    { ...TEST, randabstand_mm: 0 },
  );
  assert.ok(schraeg.ok);
  if (schraeg.ok) {
    assert.match(schraeg.vereinfachungen[0] ?? "", /schräger Kante/);
    assert.match(schraeg.vereinfachungen.at(-1) ?? "", /größer als die wirklich belegte Fläche/);
  }
  // Hindernis 300 × 200 mitten in der ersten Reihe (Reihe 0…400): belegt nur einen Teil der Reihenbreite.
  const teil = berechneSystem({ punkte: rechteck(3000, 1300), hindernisse: [rechteck(300, 200, 1200, 100)] }, { ...TEST, randabstand_mm: 0 });
  assert.ok(teil.ok);
  if (teil.ok) {
    assert.match(teil.vereinfachungen[0] ?? "", /Stufe oder Hindernis auf einem Teil der Reihenbreite/);
    // Die Reihe ist nicht geteilt: ein durchgehender Abschnitt.
    assert.equal(teil.baender[0]!.abschnitte.length, 1);
  }
  // Hindernis über die ganze Reihenbreite teilt die Reihe – keine Vereinfachung.
  const ganz = berechneSystem({ punkte: rechteck(3000, 1300), hindernisse: [rechteck(300, 400, 1200, 0)] }, { ...TEST, randabstand_mm: 0 });
  assert.ok(ganz.ok);
  if (ganz.ok) {
    assert.equal(ganz.baender[0]!.abschnitte.length, 2);
    assert.deepEqual(ganz.vereinfachungen, []);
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
  // Unbekannt (null) → leer, mit Hinweis; kein planer.html-Wert.
  assert.equal(v.herkunft.plattenMindestlaenge_mm, "ohne Vorgabe");
  assert.ok(v.leer.includes("plattenMindestlaenge_mm"));
  assert.ok(v.leer.includes("leistenMindestlaenge_mm"));
  assert.ok(v.hinweise.some((h) => /Mindestlänge der Plattenstücke ist leer/.test(h)));
  assert.ok(v.hinweise.some((h) => /Leisten: Mindestlänge ist leer/.test(h)));
  // Allgemeine Schalter ohne Herstellerbezug: aus planer.html, so gekennzeichnet.
  assert.equal(v.herkunft.saegeschnitt_mm, "aus planer.html");
  assert.equal(v.parameter.saegeschnitt_mm, 3);
  // Erste Reihe folgt der Plattenbreite.
  assert.equal(v.parameter.ersteReihe_mm, 300);
  assert.ok(v.hinweise.includes("Verlegeregel: Testhinweis"));
  assert.ok(v.hinweise.includes("Verlegeregel unsicher: Testzweifel"));
  assert.equal(v.grenzen?.plattenVersatzMin_mm, 111);
  assert.match(v.grenzen?.quelle ?? "", /^Verlegeregel/);
  // Kein Wert außer den allgemeinen Schaltern kommt ungewählt aus planer.html.
  for (const k of PARAMETER_SCHLUESSEL) if (v.herkunft[k] === "aus planer.html") assert.ok(k in GRUNDEINSTELLUNG, k);
});

test("vorgabenAusRegel: gewählte Voreinstellung und eigene Eingabe, Abweichung zur Regel wird gemeldet", () => {
  const v = vorgabenAusRegel(REGEL, { voreinstellung: "steico40", eigene: { plattenVersatz_mm: 400 } });
  const vor = voreinstellung("steico40")!;
  assert.equal(v.parameter.plattenVersatz_mm, 400);
  assert.equal(v.herkunft.plattenVersatz_mm, "eigene Eingabe");
  assert.equal(v.parameter.plattenlaenge_mm, vor.parameter.plattenlaenge_mm);
  assert.equal(v.herkunft.plattenlaenge_mm, "aus planer.html");
  assert.equal(v.belege.plattenlaenge_mm, undefined);
  assert.equal(v.leer.length, 0);
  assert.equal(v.grenzen, vor.grenzen);
  assert.ok(v.hinweise.some((h) => /keine geprüfte Herstellerangabe/.test(h)));
  assert.ok(v.hinweise.some((h) => /Randabstand: Voreinstellung 10 mm weicht von der Verlegeregel ab \(7 mm\)/.test(h)), v.hinweise.join(" | "));
  // Kurzform: nur die id.
  assert.deepEqual(vorgabenAusRegel(null, "base40").parameter, voreinstellung("base40")!.parameter);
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
