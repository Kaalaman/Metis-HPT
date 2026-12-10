import { test } from "node:test";
import assert from "node:assert/strict";
import { auswerten } from "./auswertung.ts";
import { ARTEN, artenVon, artVon, GEWERKE, leereEigenschaften, SYMBOLE } from "./katalog.ts";
import type { InstElement, InstHeizkreisData, InstLeitungData, InstPunktData, RaumFlaeche } from "./model.ts";
import { GEWERK_REIHENFOLGE, instElemente } from "./model.ts";

/* ---------- Katalog ---------- */

test("Katalog: eindeutige Kennungen, Symbol vorhanden, genau ein Gewerk", () => {
  const kennungen = new Set(ARTEN.map((a) => a.kennung));
  assert.equal(kennungen.size, ARTEN.length);
  for (const a of ARTEN) {
    assert.ok(a.name.length > 0);
    assert.ok((SYMBOLE[a.symbol]?.length ?? 0) > 0, `Symbol fehlt: ${a.kennung}`);
    assert.ok(a.kennung.startsWith(a.gewerk + "_"));
    assert.equal(GEWERK_REIHENFOLGE.filter((g) => artenVon(g).includes(a)).length, 1);
    assert.equal(artVon(a.kennung), a);
    const keys = a.felder.map((f) => f.key);
    assert.equal(new Set(keys).size, keys.length, `doppeltes Feld: ${a.kennung}`);
    for (const f of a.felder) assert.equal(f.art === "auswahl", (f.optionen?.length ?? 0) > 0, `${a.kennung}.${f.key}`);
    for (const u of a.unterscheidend) assert.ok(keys.includes(u));
    assert.equal(a.gestrichelt && a.form !== "leitung", false);
    // Felder starten leer.
    for (const v of Object.values(leereEigenschaften(a.kennung))) assert.equal(v, null);
  }
  assert.equal(ARTEN.length, GEWERK_REIHENFOLGE.reduce((s, g) => s + artenVon(g).length, 0));
});

test("Katalog: Punkt-Symbole sind unterscheidbar, Symbole bleiben im Feld 40×40", () => {
  const punkte = ARTEN.filter((a) => a.form === "punkt");
  assert.equal(new Set(punkte.map((a) => a.symbol)).size, punkte.length);
  const formen = punkte.map((a) => JSON.stringify(SYMBOLE[a.symbol]));
  assert.equal(new Set(formen).size, formen.length);
  for (const [name, liste] of Object.entries(SYMBOLE)) {
    for (const f of liste) {
      const werte =
        f.form === "kreis" ? [f.cx - f.r, f.cx + f.r, f.cy - f.r, f.cy + f.r] : f.form === "rechteck" ? [f.x, f.x + f.b, f.y, f.y + f.h] : f.form === "linie" ? [f.x1, f.x2, f.y1, f.y2] : (f.d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      for (const w of werte) assert.ok(Math.abs(w) <= 20, `${name}: ${w}`);
    }
  }
});

test("Katalog: geforderte Arten und Farben vorhanden", () => {
  const soll: Record<string, string[]> = {
    el: ["Steckdose", "Schalter", "Leuchte / Deckenauslass", "Wandauslass", "Unterverteilung", "Zählerschrank", "Netzwerkdose", "Rauchmelder", "Herdanschluss", "Leitung", "Leerrohr"],
    wa: ["Hausanschluss", "Entnahmestelle", "WC", "Waschtisch", "Dusche", "Badewanne", "Spüle", "Waschmaschine", "Außenzapfstelle", "Warmwasserbereiter", "Leitung Kaltwasser", "Leitung Warmwasser", "Zirkulation", "Abwasserleitung", "Fallrohr"],
    fb: ["Heizkreisverteiler", "Heizkreis", "Raumthermostat", "Zuleitung"],
    lu: ["Lüftungsgerät", "Zuluftventil", "Abluftventil", "Außenluft-/Fortluftdurchlass", "Verteiler", "Kanal Zuluft", "Kanal Abluft", "Kanal Außenluft", "Kanal Fortluft"],
  };
  for (const g of GEWERK_REIHENFOLGE) {
    assert.deepEqual(artenVon(g).map((a) => a.name), soll[g]);
    assert.equal(GEWERKE[g].farbe, `--g-${g}`);
  }
  assert.deepEqual(artVon("el_steckdose")?.felder[0]?.optionen, ["einfach", "doppelt", "dreifach"]);
  assert.deepEqual(artVon("el_schalter")?.felder[0]?.optionen, ["Aus", "Wechsel", "Kreuz", "Taster", "Dimmer"]);
  assert.equal(artenVon("fb", "heizkreis").length, 1);
});

/* ---------- Auswertung ---------- */

const RAEUME: RaumFlaeche[] = [
  { key: "r1", name: "Testraum 1", punkte: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] },
  { key: "r2", name: "Testraum 2", punkte: [{ x: 400, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 300 }, { x: 400, y: 300 }] },
];

let nr = 0;
const punkt = (art: string, x: number, y: number, eigenschaften: InstPunktData["eigenschaften"] = {}, teil: Partial<InstPunktData> = {}): InstElement => ({
  id: `p${++nr}`,
  type: "inst_punkt",
  data: { geschossId: "g1", gewerk: art.slice(0, 2) as InstPunktData["gewerk"], art, name: "Testpunkt", x, y, eigenschaften, ...teil },
});
const leitung = (art: string, punkte: InstLeitungData["punkte"], teil: Partial<InstLeitungData> = {}): InstElement => ({
  id: `l${++nr}`,
  type: "inst_leitung",
  data: { geschossId: "g1", gewerk: art.slice(0, 2) as InstLeitungData["gewerk"], art, name: "Testleitung", punkte, eigenschaften: {}, ...teil },
});
const heizkreis = (name: string, teil: Partial<InstHeizkreisData> = {}): InstElement => ({
  id: `h${++nr}`,
  type: "inst_heizkreis",
  data: {
    geschossId: "g1",
    gewerk: "fb",
    name,
    flaeche: RAEUME[0]!.punkte,
    verlegeabstand_cm: 15,
    randabstand_cm: 10,
    muster: "maeander",
    winkel_grad: 0,
    anschluss: null,
    zuleitung: [],
    eigenschaften: {},
    ...teil,
  },
});

const ELEMENTE: InstElement[] = [
  punkt("el_steckdose", 50, 50, { ausfuehrung: "doppelt" }),
  punkt("el_steckdose", 60, 50, { ausfuehrung: "doppelt" }),
  punkt("el_steckdose", 500, 50, { ausfuehrung: "einfach" }),
  punkt("el_steckdose", 70, 50, { ausfuehrung: "doppelt" }, { materialId: "mat-test" }),
  punkt("el_steckdose", 80, 50, {}, { geschossId: "g2" }),
  // Liegt in Raum 1, ist aber fest Raum 2 zugeordnet.
  punkt("el_schalter", 100, 100, { schalterart: "Wechsel" }, { raumKey: "r2" }),
  punkt("wa_wc", 600, 200),
  // 600 cm im Plan = 6 m; davon 300 cm in Raum 1 und 300 cm in Raum 2.
  leitung("el_leitung", [{ x: 100, y: 100 }, { x: 700, y: 100 }], { dimension: "Testmaß A" }),
  // 200 cm im Plan + 100 cm senkrecht = 3 m, ganz in Raum 1.
  leitung("el_leitung", [{ x: 10, y: 200 }, { x: 210, y: 200 }], { dimension: "Testmaß A", senkrecht_cm: 100 }),
  // 300 cm im Plan + 10 % = 3,3 m, in Raum 1.
  leitung("el_leitung", [{ x: 20, y: 0 }, { x: 20, y: 300 }], { zuschlag_prozent: 10 }),
  // Rechteck 400×300, Abstand 15, Rand 10 → 74,9 m (nachgerechnet in rechnen.test.ts).
  heizkreis("Testkreis 1"),
  heizkreis("Testkreis 2", { verlegeabstand_cm: null, flaeche: RAEUME[1]!.punkte }),
];

const zeile = (zeilen: ReturnType<typeof auswerten>, bezeichnung: string, materialId: string | null = null) => {
  const z = zeilen.filter((x) => x.bezeichnung === bezeichnung && x.materialId === materialId);
  assert.equal(z.length, 1, `Zeile "${bezeichnung}" ${z.length}-mal`);
  return z[0]!;
};

test("Auswertung: Gruppierung nach Art, Ausführung, Dimension und Material", () => {
  const z = auswerten(ELEMENTE);
  assert.equal(zeile(z, "Steckdose, doppelt").menge, 2);
  assert.equal(zeile(z, "Steckdose, doppelt", "mat-test").menge, 1);
  assert.equal(zeile(z, "Steckdose, einfach").menge, 1);
  assert.equal(zeile(z, "Steckdose, ohne Ausführung").menge, 1);
  assert.equal(zeile(z, "Schalter, Wechsel").einheit, "Stück");
  assert.equal(zeile(z, "WC").gewerk, "wa");
  // 6 m + 3 m = 9 m
  const a = zeile(z, "Leitung, Testmaß A");
  assert.equal(a.menge, 9);
  assert.equal(a.einheit, "m");
  assert.equal(a.gruppe, "Leitung");
  assert.equal(a.elementIds.length, 2);
  assert.match(a.details, /2 Leitungen, im Plan 8,00 m, senkrecht 1,00 m/);
  assert.equal(zeile(z, "Leitung, ohne Dimension").menge, 3.3);
  assert.equal(zeile(z, "Testkreis 1").menge, 74.9);
  assert.equal(zeile(z, "Testkreis 2").menge, null);
  const s = zeile(z, "Summe Heizkreise");
  assert.equal(s.menge, 74.9);
  assert.equal(s.istSumme, true);
  assert.equal(z.filter((x) => x.istSumme).length, 1);
  // Reihenfolge: Elektro, Wasser, Fußbodenheizung.
  assert.deepEqual([...new Set(z.map((x) => x.gewerk))], ["el", "wa", "fb"]);
});

test("Auswertung: Heizkreis als Schnecke", () => {
  // Rechteck 400×300, Abstand 15, Rand 10 → 75,3 m (nachgerechnet in rechnen.test.ts).
  const z = auswerten([heizkreis("Testkreis S", { muster: "schnecke" }), heizkreis("Testkreis L", { muster: "schnecke", flaeche: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 200, y: 200 }, { x: 200, y: 400 }, { x: 0, y: 400 }] })]);
  const s = zeile(z, "Testkreis S");
  assert.equal(s.menge, 75.3);
  assert.match(s.details, /Rohr im Feld 75,30 m, .*Schnecke mit 9 Umläufen, .*Überschlag Fläche\/Abstand 80,00 m/);
  // Einspringende Ecke: nicht gerechnet, Meldung und Überschlag in den Details.
  const l = zeile(z, "Testkreis L");
  assert.equal(l.menge, null);
  assert.match(l.details, /einspringende Ecken.*Überschlag Fläche\/Abstand 80,00 m/);
  assert.equal(zeile(z, "Summe Heizkreise").menge, 75.3);
});

test("Auswertung: Filter nach Geschoss und Gewerk", () => {
  const g2 = auswerten(ELEMENTE, { geschossId: "g2" });
  assert.equal(g2.length, 1);
  assert.equal(g2[0]!.bezeichnung, "Steckdose, ohne Ausführung");
  const g1 = auswerten(ELEMENTE, { geschossId: "g1" });
  assert.equal(g1.some((x) => x.bezeichnung === "Steckdose, ohne Ausführung"), false);
  const wa = auswerten(ELEMENTE, { gewerke: ["wa"] });
  assert.deepEqual(wa.map((x) => x.bezeichnung), ["WC"]);
});

test("Auswertung: Filter nach Räumen", () => {
  const r1 = auswerten(ELEMENTE, { geschossId: "g1", raumKeys: ["r1"], raeume: RAEUME });
  assert.equal(zeile(r1, "Steckdose, doppelt").menge, 2);
  assert.equal(r1.some((x) => x.bezeichnung === "Steckdose, einfach"), false);
  assert.equal(r1.some((x) => x.bezeichnung === "Schalter, Wechsel"), false); // fest Raum 2
  // 3 m (Anteil der langen Leitung in Raum 1) + 2 m + 1 m senkrecht = 6 m
  assert.equal(zeile(r1, "Leitung, Testmaß A").menge, 6);
  assert.equal(zeile(r1, "Leitung, ohne Dimension").menge, 3.3);
  assert.equal(zeile(r1, "Summe Heizkreise").menge, 74.9);
  assert.equal(r1.some((x) => x.bezeichnung === "Testkreis 2"), false);

  const r2 = auswerten(ELEMENTE, { geschossId: "g1", raumKeys: ["r2"], raeume: RAEUME });
  assert.equal(zeile(r2, "Steckdose, einfach").menge, 1);
  assert.equal(zeile(r2, "Schalter, Wechsel").menge, 1);
  assert.equal(zeile(r2, "WC").menge, 1);
  // Nur der Anteil der langen Leitung in Raum 2: 3 m, ohne senkrechten Anteil.
  assert.equal(zeile(r2, "Leitung, Testmaß A").menge, 3);
  assert.equal(zeile(r2, "Leitung, Testmaß A").elementIds.length, 1);
  assert.equal(r2.some((x) => x.bezeichnung === "Leitung, ohne Dimension"), false);
  assert.equal(zeile(r2, "Testkreis 2").menge, null);
  assert.equal(zeile(r2, "Summe Heizkreise").menge, 0);

  // Beide Räume zusammen ergeben wieder die volle Länge.
  const beide = auswerten(ELEMENTE, { geschossId: "g1", raumKeys: ["r1", "r2"], raeume: RAEUME });
  assert.equal(zeile(beide, "Leitung, Testmaß A").menge, 9);
});

test("instElemente filtert fremde Elementtypen heraus", () => {
  const alle = [...ELEMENTE, { id: "x", type: "geschoss", data: {} }];
  assert.equal(instElemente(alle).length, ELEMENTE.length);
});
