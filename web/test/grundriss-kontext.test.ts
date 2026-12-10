import assert from "node:assert/strict";
import { test } from "node:test";
import { applyOps, bedingungAnlegen, fromElements, massAnlegen, objektSetzen, oeffnungSetzen, wandKetteAnlegen, type Sketch } from "../../shared/sketch/index.ts";
import { aufraeumen, menueLage, naechsterPunkt, titel, trenner, type MenueEintrag } from "../src/ui/menue.ts";
import { auswahlBeiRechtsklick, grundrissKontext, trefferFuerMenue, type GrAktion, type GrEintrag, type KontextLage } from "../src/views/grundriss/kontext.ts";

/** L-förmige Wandkette p1 (0,0) → p2 (400,0) → p3 (400,300), dazu ein Möbel, eine Tür und ein Längenmaß. */
function skizze(): { s: Sketch; p: string[]; l: string[]; objekt: string; tuer: string; mass: string } {
  let n = 0;
  const neueId = () => "e" + ++n;
  let s = fromElements([], "g1");
  const kette = wandKetteAnlegen(s, [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }], { seite: -1 }, { neueId });
  s = applyOps(s, kette.ops);
  const o = objektSetzen(s, { art: "moebel", name: "Tisch", x: 100, y: 100, breite_cm: 50, tiefe_cm: 50, winkel_grad: 0 }, { neueId });
  s = applyOps(s, o.ops);
  const t = oeffnungSetzen(s, { wandId: kette.linieIds[0]!, art: "tuer", abstand_cm: 50, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null, aufschlag: 1 }, { neueId })!;
  s = applyOps(s, t.ops);
  const m = massAnlegen(s, { art: "laenge", refs: [kette.linieIds[1]!], wert: 300, treibend: true }, { neueId });
  s = applyOps(s, m.ops);
  return { s, p: kette.punktIds, l: kette.linieIds, objekt: o.id, tuer: t.id, mass: m.id };
}

function lage(s: Sketch, teil: Partial<KontextLage> = {}): KontextLage {
  return {
    s,
    werkzeug: "auswahl",
    zeichnet: false,
    kettenLinien: 0,
    massAnfang: false,
    auswahl: [],
    raum: null,
    treffer: null,
    tastatur: false,
    punkt: { x: 200, y: 0 },
    verlauf: { undo: "Wand zeichnen", redo: null },
    laenge: (cm) => `${cm} cm`,
    ...teil,
  };
}

/** Nur die wählbaren Punkte, aufgeräumt wie im Menü. */
const punkte = (e: GrEintrag[]) => aufraeumen(e).filter((x): x is Extract<GrEintrag, { art: "punkt" }> => x.art === "punkt");
const texte = (e: GrEintrag[]) => punkte(e).map((x) => x.text);
const aktionen = (e: GrEintrag[]): GrAktion["art"][] => punkte(e).map((x) => x.wert.art);

test("Menü aufräumen: keine Trenner am Rand oder doppelt, keine leeren Titel", () => {
  const p = (text: string): MenueEintrag<number> => ({ art: "punkt", text, wert: 0 });
  const roh: MenueEintrag<number>[] = [trenner(), titel("leer"), trenner(), p("a"), trenner(), trenner(), titel("B"), p("b"), titel("leer am Ende"), trenner()];
  assert.deepEqual(
    aufraeumen(roh).map((e) => (e.art === "punkt" ? e.text : e.art === "titel" ? `#${e.text}` : "-")),
    ["a", "-", "#B", "b"],
  );
});

test("Menülage bleibt im Fenster", () => {
  const fenster = { b: 1000, h: 800 };
  assert.deepEqual(menueLage({ x: 100, y: 100 }, { b: 200, h: 300 }, fenster), { x: 100, y: 100 });
  // Rechts zu wenig Platz: links vom Zeiger.
  assert.deepEqual(menueLage({ x: 900, y: 100 }, { b: 200, h: 300 }, fenster), { x: 700, y: 100 });
  // Unten zu wenig Platz: bündig am unteren Rand.
  assert.deepEqual(menueLage({ x: 100, y: 700 }, { b: 200, h: 300 }, fenster), { x: 100, y: 496 });
  // Höher als das Fenster: oben am Rand.
  assert.equal(menueLage({ x: 100, y: 700 }, { b: 200, h: 900 }, fenster).y, 4);
});

test("Pfeiltasten überspringen Titel, Trenner und gesperrte Punkte, ringsum", () => {
  const liste: MenueEintrag<number>[] = [titel("T"), { art: "punkt", text: "a", wert: 1 }, trenner(), { art: "punkt", text: "b", wert: 2, aus: true }, { art: "punkt", text: "c", wert: 3 }];
  assert.equal(naechsterPunkt(liste, -1, 1), 1);
  assert.equal(naechsterPunkt(liste, 1, 1), 4);
  assert.equal(naechsterPunkt(liste, 4, 1), 1);
  assert.equal(naechsterPunkt(liste, 1, -1), 4);
  assert.equal(naechsterPunkt([titel<number>("nur Titel")], -1, 1), -1);
});

test("Rechtsklick wählt ein nicht gewähltes Teil, behält die Auswahl sonst", () => {
  assert.equal(auswahlBeiRechtsklick(null, new Set(["a"])), "behalten");
  assert.equal(auswahlBeiRechtsklick({ id: "a", art: "wand" }, new Set(["a", "b"])), "behalten");
  assert.equal(auswahlBeiRechtsklick({ id: "c", art: "wand" }, new Set(["a", "b"])), "waehlen");
  assert.deepEqual(trefferFuerMenue({ id: "o1", art: "drehgriff" }), { id: "o1", art: "objekt" });
});

test("Wand: Seite, Hilfslinie, Tür/Fenster an der Klickstelle, Bedingungen, Länge, Löschen", () => {
  const { s, l } = skizze();
  const e = grundrissKontext(lage(s, { auswahl: [l[0]!], treffer: { id: l[0]!, art: "wand" } }));
  assert.deepEqual(texte(e), [
    "Wandseite umkehren",
    "Zur Hilfslinie machen",
    "Tür hier einsetzen",
    "Fenster hier einsetzen",
    "waagrecht",
    "senkrecht",
    "fest",
    "Länge 400 cm",
    "Löschen",
    "Auswahl aufheben",
  ]);
  const tuer = punkte(e).find((x) => x.text === "Tür hier einsetzen")!.wert;
  assert.deepEqual(tuer, { art: "oeffnung_hier", oeffnung: "tuer", wandId: l[0], punkt: { x: 200, y: 0 } });
});

test("Schon gesetzte Bedingung erscheint mit Haken und gesperrt", () => {
  const { s: s0, l } = skizze();
  const s = applyOps(s0, bedingungAnlegen(s0, { art: "waagrecht", refs: [l[0]!] }, { neueId: () => "b1" }).ops);
  const e = punkte(grundrissKontext(lage(s, { auswahl: [l[0]!], treffer: { id: l[0]!, art: "wand" } })));
  const w = e.find((x) => x.text === "waagrecht")!;
  assert.equal(w.haken, true);
  assert.equal(w.aus, true);
});

test("Über die Tastatur ohne Treffer: Menü zur Auswahl, aber ohne Tür an der Klickstelle", () => {
  const { s, l } = skizze();
  const t = texte(grundrissKontext(lage(s, { auswahl: [l[0]!], tastatur: true })));
  assert.ok(t.includes("Wandseite umkehren"));
  assert.ok(!t.includes("Tür hier einsetzen"));
});

test("Zwei Wände: beide Seiten umkehren, parallel/rechtwinklig/gleich lang, Winkel", () => {
  const { s, l } = skizze();
  const e = grundrissKontext(lage(s, { auswahl: [l[0]!, l[1]!], treffer: { id: l[1]!, art: "wand" } }));
  assert.deepEqual(aktionen(e).slice(0, 4), ["seite_umkehren", "bedingung", "bedingung", "bedingung"]);
  assert.equal(texte(e)[0], "Wandseiten umkehren (2)");
  assert.ok(texte(e).includes("2 Teile löschen"));
  assert.ok(texte(e).includes("Winkel 90°"));
});

test("Tür, Möbel und Maß haben ihre eigenen Einträge", () => {
  const { s, tuer, objekt, mass } = skizze();
  assert.deepEqual(texte(grundrissKontext(lage(s, { auswahl: [tuer], treffer: { id: tuer, art: "oeffnung" } }))), ["Aufschlag zur anderen Seite", "Zum Fenster machen", "Löschen", "Auswahl aufheben"]);
  assert.deepEqual(texte(grundrissKontext(lage(s, { auswahl: [objekt], treffer: { id: objekt, art: "objekt" } }))), ["Um 90° drehen ↻", "Um 90° drehen ↺", "Löschen", "Auswahl aufheben"]);
  const m = punkte(grundrissKontext(lage(s, { auswahl: [mass], treffer: { id: mass, art: "mass" } })));
  assert.deepEqual(
    m.map((x) => x.text),
    ["Wert ändern …", "Maß steuert die Geometrie", "Löschen", "Auswahl aufheben"],
  );
  assert.deepEqual(m[1]!.wert, { art: "mass_treibend", id: mass, treibend: false });
  assert.equal(m[1]!.haken, true);
});

test("Raum: in „Räume“ öffnen", () => {
  const { s } = skizze();
  const e = grundrissKontext(lage(s, { raum: { raumId: "r1", anzeigeName: "Küche" }, treffer: { id: "r1", art: "raum" } }));
  assert.deepEqual(aktionen(e), ["raum_oeffnen", "auswahl_aufheben"]);
});

test("Ins Leere: Zeichnen, Verlauf, Alles zeigen; Rückgängig nennt den Schritt, Wiederholen gesperrt", () => {
  const { s, l } = skizze();
  const e = grundrissKontext(lage(s, { auswahl: [l[0]!] }));
  assert.deepEqual(texte(e), ["Wand", "Hilfslinie", "Tür", "Fenster", "Maß", "Möbel", "Rückgängig: Wand zeichnen", "Wiederholen", "Alles zeigen", "Auswahl aufheben"]);
  assert.equal(punkte(e).find((x) => x.text === "Wiederholen")!.aus, true);
  assert.equal(punkte(e).find((x) => x.text === "Wand")!.kurz, "W");
});

test("Beim Zeichnen einer Wand: beenden, letzte Linie zurück, Seite umkehren, Werkzeug beenden", () => {
  const { s } = skizze();
  const e = grundrissKontext(lage(s, { werkzeug: "wand", zeichnet: true, kettenLinien: 0 }));
  assert.deepEqual(aktionen(e), ["kette_beenden", "letzte_linie", "kette_seite", "werkzeug"]);
  assert.equal(punkte(e)[1]!.aus, true);
  const h = grundrissKontext(lage(s, { werkzeug: "hilfslinie", zeichnet: true, kettenLinien: 2 }));
  assert.deepEqual(texte(h), ["Hilfslinie beenden", "Letzte Linie zurücknehmen", "Werkzeug beenden"]);
});

test("Anderes Werkzeug: kein Menü zum Teil unter dem Zeiger, sondern zum Werkzeug", () => {
  const { s, l } = skizze();
  const e = grundrissKontext(lage(s, { werkzeug: "mass", massAnfang: true, treffer: { id: l[0]!, art: "wand" } }));
  assert.deepEqual(texte(e).slice(0, 3), ["Maß abbrechen", "Werkzeug beenden", "Wand"]);
  assert.ok(!texte(e).includes("Maß"));
});
