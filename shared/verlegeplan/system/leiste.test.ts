import assert from "node:assert/strict";
import { test } from "node:test";
import { berechneZubehoer, type ZubehoerSchicht } from "../../mengen/zubehoer.ts";
import { bereichText, leseVerlegeregel, wertText, ZUBEHOER_BEKANNTE_FELDER, ZUBEHOER_ZUSATZ_FELDER, type Verlegeregel } from "../../verlegeregeln.ts";
import { bereichAbweichung, bereichHerkunftText, herkunftText, leisteAusRegel, vorgabenAusRegel } from "./vorgaben.ts";

// Alle Angaben sind künstliche Testwerte ohne fachliche Bedeutung (Hersteller "Testhersteller").

/** Regelsatz mit zwei Leisten je Plattendicke (Testdicken 30 und 50 mm) und einem Bereich als Stoßfuge. */
const regel = (teil: Partial<Verlegeregel> = {}): Verlegeregel => ({
  id: "vr-test-leisten",
  material_ids: ["t-platte"],
  produkt: "Testplatte",
  hersteller: "Testhersteller",
  anwendung: "boden",
  deckmass: { l_mm: 1000, b_mm: 400 },
  deckmass_je_dicke_mm: { "30": { l_mm: 1000, b_mm: 400 }, "50": { l_mm: 990, b_mm: 390 } },
  zubehoer: [
    /* 0 */ { name: "Testkleber", art: "kleber" },
    /* 1 */ { name: "Testleiste dünn", art: "leiste", querschnitt_mm: [44, 25], laenge_mm: 1800, fuer_dicke_mm: 30, mindestversatz_mm: 333, stossfuge_mm: { min: 2, max: 6 }, material_id: "t-leiste-duenn" },
    /* 2 */ { name: "Testleiste dick", art: "leiste", querschnitt_mm: [48, 45], laenge_mm: 2200, fuer_dicke_mm: 50, mindestversatz_mm: 444, stossfuge_mm: 3, material_id: "t-leiste-dick" },
  ],
  hinweise: [],
  belege: [
    { felder: ["deckmass", "deckmass_je_dicke_mm"], titel: "Testbeleg A" },
    { felder: ["zubehoer[1].mindestversatz_mm", "zubehoer[1].stossfuge_mm (Testzusatz)"], titel: "Testbeleg B", url: "https://example.invalid/b" },
    { felder: ["zubehoer[2].mindestversatz_mm"], titel: "Testbeleg C" },
  ],
  ...teil,
});

test("leisteAusRegel: Leiste nach Schichtdicke; keine passende oder ohne Feld → die erste", () => {
  const r = regel();
  const duenn = leisteAusRegel(r, 30)!;
  assert.equal(duenn.index, 1);
  assert.equal(duenn.passtZurDicke, true);
  assert.equal(duenn.hinweis, null);
  const dick = leisteAusRegel(r, 50)!;
  assert.equal(dick.index, 2);
  assert.equal(dick.leiste.name, "Testleiste dick");
  assert.equal(dick.hinweis, null);

  // Keine Leiste gehört zur Dicke: die erste, mit Hinweis (Leisten mit fuer_dicke_mm sind da).
  const keine = leisteAusRegel(r, 40)!;
  assert.equal(keine.index, 1);
  assert.equal(keine.passtZurDicke, false);
  assert.match(keine.hinweis ?? "", /Keine Leiste der Verlegeregel gehört zur Schichtdicke 40 mm \(Leisten hinterlegt für 30, 50 mm\).*ersten Leiste „Testleiste dünn“/);
  // Schichtdicke unbekannt: ebenfalls die erste, mit Hinweis.
  const ohneDicke = leisteAusRegel(r)!;
  assert.equal(ohneDicke.index, 1);
  assert.match(ohneDicke.hinweis ?? "", /Schichtdicke ist nicht bekannt/);

  // Keine Leiste führt das Feld: wie bisher die erste, ohne Hinweis.
  const ohneFeld = regel({
    zubehoer: [
      { name: "Testleiste A", art: "Leiste" },
      { name: "Testleiste B", art: "leiste" },
    ],
  });
  const erste = leisteAusRegel(ohneFeld, 30)!;
  assert.equal(erste.index, 0);
  assert.equal(erste.passtZurDicke, false);
  assert.equal(erste.hinweis, null);
  // Kein Zubehör "leiste": null.
  assert.equal(leisteAusRegel(regel({ zubehoer: [{ name: "Testkleber", art: "kleber" }] }), 30), null);
  assert.equal(leisteAusRegel(null, 30), null);
});

test("vorgabenAusRegel: Maße, Versatz und Material kommen von der Leiste zur Schichtdicke", () => {
  const v30 = vorgabenAusRegel(regel(), null, { dicke_mm: 30 });
  assert.equal(v30.parameter.leistenbreite_mm, 44);
  assert.equal(v30.parameter.leistenlaenge_mm, 1800);
  assert.equal(v30.parameter.mitLeisten, true);
  assert.deepEqual(v30.leiste, { name: "Testleiste dünn", materialId: "t-leiste-duenn" });
  // Mindestversatz der Leisten aus der Leiste, mit dem Beleg genau dieser Leiste.
  assert.equal(v30.parameter.leistenVersatz_mm, 333);
  assert.equal(herkunftText(v30, "leistenVersatz_mm"), "Hersteller (Beleg 2)");
  assert.equal(v30.grenzen?.leistenVersatzMin_mm, 333);
  assert.equal(v30.parameter.plattenbreite_mm, 400);

  const v50 = vorgabenAusRegel(regel(), null, { dicke_mm: 50 });
  assert.equal(v50.parameter.leistenbreite_mm, 48);
  assert.equal(v50.parameter.leistenlaenge_mm, 2200);
  assert.deepEqual(v50.leiste, { name: "Testleiste dick", materialId: "t-leiste-dick" });
  assert.equal(v50.parameter.leistenVersatz_mm, 444);
  assert.equal(herkunftText(v50, "leistenVersatz_mm"), "Hersteller (Beleg 3)");
  assert.equal(v50.parameter.plattenbreite_mm, 390);
  assert.ok(!v50.hinweise.some((h) => /gehört zur Schichtdicke/.test(h)));

  // Keine passende Leiste: die erste, und der Hinweis steht bei den Vorgaben.
  const v40 = vorgabenAusRegel(regel(), null, { dicke_mm: 40 });
  assert.equal(v40.parameter.leistenbreite_mm, 44);
  assert.deepEqual(v40.leiste, { name: "Testleiste dünn", materialId: "t-leiste-duenn" });
  assert.ok(v40.hinweise.some((h) => /Keine Leiste der Verlegeregel gehört zur Schichtdicke 40 mm/.test(h)));
});

test("Stoßfuge: einzelne Zahl wird vorbelegt, ein Bereich nicht (leer + Bereich gemeldet)", () => {
  // Einzelne Zahl (Leiste für 50 mm): vorbelegt, ohne Beleg für dieses Feld.
  const zahl = vorgabenAusRegel(regel(), null, { dicke_mm: 50 });
  assert.equal(zahl.parameter.leistenStossfuge_mm, 3);
  assert.equal(zahl.herkunft.leistenStossfuge_mm, "Hersteller (ohne Beleg)");
  assert.ok(!zahl.leer.includes("leistenStossfuge_mm"));
  assert.equal(zahl.bereiche.leistenStossfuge_mm, undefined);
  assert.equal(bereichHerkunftText(zahl, "leistenStossfuge_mm"), null);

  // Bereich (Leiste für 30 mm): KEINE Zahl, Feld leer, Bereich mit Beleg gemeldet.
  const bereich = vorgabenAusRegel(regel(), null, { dicke_mm: 30 });
  assert.equal(bereich.herkunft.leistenStossfuge_mm, "ohne Vorgabe");
  assert.ok(bereich.leer.includes("leistenStossfuge_mm"));
  assert.equal(bereich.parameter.leistenStossfuge_mm, 0); // neutraler Rechenwert, keine Herstellerangabe
  assert.equal(bereich.belege.leistenStossfuge_mm, undefined);
  assert.equal(bereich.bereiche.leistenStossfuge_mm?.min, 2);
  assert.equal(bereich.bereiche.leistenStossfuge_mm?.max, 6);
  assert.equal(bereich.bereiche.leistenStossfuge_mm?.beleg?.nr, 2);
  assert.equal(bereichHerkunftText(bereich, "leistenStossfuge_mm"), "Hersteller: 2 bis 6 mm (Beleg 2)");
  assert.equal(bereichAbweichung(bereich, "leistenStossfuge_mm"), null);
  assert.ok(bereich.hinweise.some((h) => /Stoßfuge ist leer – der Hersteller nennt 2 bis 6 mm \(Beleg 2\); bitte einen Wert wählen/.test(h)));
  assert.ok(!bereich.hinweise.includes("Leisten: Stoßfuge ist leer – gerechnet wird mit 0 mm."));
  // Der Bereich ist auch Prüfgrenze des Rechenkerns – aus der Regel, ohne Voreinstellung, mit dem Beleg als Quelle.
  assert.deepEqual(bereich.grenzen?.leistenStossfuge_mm, [2, 6]);
  assert.equal(bereich.grenzen?.quellen?.leistenStossfuge_mm, "Hersteller (Beleg 2)");

  // Eigene Eingabe im Bereich: kein Hinweis. Außerhalb: Hinweis, aber der Wert gilt (keine Sperre).
  const innen = vorgabenAusRegel(regel(), { eigene: { leistenStossfuge_mm: 4 } }, { dicke_mm: 30 });
  assert.equal(innen.parameter.leistenStossfuge_mm, 4);
  assert.equal(innen.herkunft.leistenStossfuge_mm, "eigene Eingabe");
  assert.equal(bereichAbweichung(innen, "leistenStossfuge_mm"), null);
  assert.equal(bereichHerkunftText(innen, "leistenStossfuge_mm"), "Hersteller: 2 bis 6 mm (Beleg 2)");
  assert.ok(!innen.hinweise.some((h) => /außerhalb der Herstellerangabe/.test(h)));
  const aussen = vorgabenAusRegel(regel(), { eigene: { leistenStossfuge_mm: 9 } }, { dicke_mm: 30 });
  assert.equal(aussen.parameter.leistenStossfuge_mm, 9);
  assert.match(bereichAbweichung(aussen, "leistenStossfuge_mm") ?? "", /9 mm \(eigene Eingabe\) liegt außerhalb der Herstellerangabe 2 bis 6 mm \(Beleg 2\)/);
  assert.ok(aussen.hinweise.some((h) => /außerhalb der Herstellerangabe 2 bis 6 mm/.test(h)));
  // Auch 0 als eigene Eingabe ist eine Eingabe (nicht "leer") und liegt hier außerhalb.
  const null0 = vorgabenAusRegel(regel(), { eigene: { leistenStossfuge_mm: 0 } }, { dicke_mm: 30 });
  assert.ok(!null0.leer.includes("leistenStossfuge_mm"));
  assert.ok(bereichAbweichung(null0, "leistenStossfuge_mm"));

  // Randabstand und Wandabstand der Leiste als Bereich: ebenso leer, Bereich am Feld, Prüfgrenze aus der Regel.
  const abstaende = regel({ randabstand_mm: { min: 4, max: 9 }, belege: [{ felder: ["randabstand_mm", "zubehoer[1].abstand_wand_mm"], titel: "Testbeleg D" }] });
  abstaende.zubehoer[1]!.abstand_wand_mm = { min: 4, max: 9 };
  const ab = vorgabenAusRegel(abstaende, null, { dicke_mm: 30 });
  for (const k of ["randabstand_mm", "leistenWandabstand_mm"] as const) {
    assert.ok(ab.leer.includes(k), k);
    assert.equal(ab.herkunft[k], "ohne Vorgabe");
    assert.equal(ab.parameter[k], 0);
    assert.equal(bereichHerkunftText(ab, k), "Hersteller: 4 bis 9 mm (Beleg 1)");
  }
  assert.ok(ab.hinweise.includes("Randabstand ist leer – der Hersteller nennt 4 bis 9 mm (Beleg 1); bitte einen Wert wählen. Bis dahin wird mit 0 mm gerechnet."), ab.hinweise.join(" | "));
  assert.deepEqual(ab.grenzen?.randabstand_mm, [4, 9]);
  assert.equal(ab.grenzen?.leistenWandabstandMin_mm, 4);
  assert.equal(ab.grenzen?.quellen?.randabstand_mm, "Hersteller (Beleg 1)");
  // Eine einzelne Zahl wird weiter vorbelegt.
  assert.equal(vorgabenAusRegel(regel({ randabstand_mm: 6 }), null, { dicke_mm: 30 }).parameter.randabstand_mm, 6);

  // Bereich als Liste [min, max] und ohne Beleg.
  const liste = regel({ belege: [] });
  liste.zubehoer[1]!.stossfuge_mm = [1, 4];
  const ohneBeleg = vorgabenAusRegel(liste, null, { dicke_mm: 30 });
  assert.ok(ohneBeleg.leer.includes("leistenStossfuge_mm"));
  assert.equal(bereichHerkunftText(ohneBeleg, "leistenStossfuge_mm"), "Hersteller: 1 bis 4 mm (ohne Beleg – bitte in der Verarbeitungsanleitung prüfen)");
});

test("Zubehör: dieselbe Leiste wie der Plan; die andere nennt ihre Plattendicke als Grund", () => {
  const schicht = (dicke_mm: number | null): ZubehoerSchicht => ({
    flaecheId: "g|r1|boden",
    raumName: "Raum A",
    flaechenName: "Boden",
    netto_m2: 12,
    umfang_m: 14,
    schichtIndex: 0,
    dicke_mm,
    materialId: "t-platte",
    materialName: "Testplatte",
    regel: regel(),
    plan: { verfahren: "system", platten_stueck: 25, leisten: { stueck: 12, laenge_m: 21.5, lieferlaenge_mm: 2200 } },
    leistenInMaterialliste: true,
  });
  for (const dicke of [30, 50, 40, null]) {
    const p = berechneZubehoer([schicht(dicke)]);
    const plan = leisteAusRegel(regel(), dicke)!.index;
    const andere = plan === 1 ? 2 : 1;
    assert.deepEqual(p[plan]!.mengen, [
      { wert: 12, einheit: "Stück" },
      { wert: 21.5, einheit: "m" },
    ]);
    assert.equal(p[plan]!.inMaterialliste, true);
    assert.deepEqual(p[andere]!.mengen, []);
    assert.equal(p[andere]!.inMaterialliste, false);
    assert.match(p[andere]!.grund ?? "", new RegExp(`^gehört zu Plattendicke ${andere === 1 ? 30 : 50} mm`));
  }
  // 50 mm: die zweite Leiste ist die des Plans, die erste nennt Dicke und Schichtdicke.
  const p50 = berechneZubehoer([schicht(50)]);
  assert.equal(p50[2]!.name, "Testleiste dick");
  assert.equal(p50[2]!.zugeordnetesMaterialId, "t-leiste-dick");
  assert.match(p50[1]!.grund ?? "", /^gehört zu Plattendicke 30 mm \(diese Schicht: 50 mm\) – gerechnet wird nur die Leiste des Verlegeplans/);
});

test("Einlesen erhält fuer_dicke_mm und eine Stoßfuge als Bereich; Anzeige \"1 bis 5 mm\"", () => {
  const roh = {
    produkt: "Testplatte",
    hersteller: "Testhersteller",
    anwendung: "boden",
    zubehoer: [
      { name: "Testleiste", art: "leiste", fuer_dicke_mm: 30, stossfuge_mm: { min: 1, max: 5 }, mindestversatz_mm: 333 },
      { name: "Testleiste 2", art: "leiste", fuer_dicke_mm: 50, stossfuge_mm: 3 },
    ],
  };
  const r = leseVerlegeregel(JSON.parse(JSON.stringify(roh)));
  assert.deepEqual(r.zubehoer, roh.zubehoer);
  assert.equal(r.zubehoer[0]!.fuer_dicke_mm, 30);
  assert.deepEqual(r.zubehoer[0]!.stossfuge_mm, { min: 1, max: 5 });
  // Benannte Felder: bekannt (kein Zusatzfeld) und mit Beschriftung für die Anzeige.
  assert.ok(ZUBEHOER_BEKANNTE_FELDER.includes("fuer_dicke_mm"));
  assert.ok(ZUBEHOER_ZUSATZ_FELDER.some((f) => f.feld === "fuer_dicke_mm"));
  assert.equal(bereichText(r.zubehoer[0]!.stossfuge_mm, "mm"), "1 bis 5 mm");
  assert.equal(bereichText(r.zubehoer[1]!.stossfuge_mm, "mm"), "3 mm");
  assert.equal(bereichText({ min: 2 }, "mm"), "ab 2 mm");
  assert.equal(bereichText({ max: 5 }, "mm"), "bis 5 mm");
  assert.equal(bereichText("etwa 3", "mm"), null);
  assert.equal(wertText(r.zubehoer[0]!.fuer_dicke_mm, "mm"), "30 mm");
});
