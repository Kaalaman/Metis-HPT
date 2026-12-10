import assert from "node:assert/strict";
import { test } from "node:test";
import { bereichAusIds, browserMenueLassen, rahmenMenue, type RahmenLage } from "../src/shell/rahmenkontext.ts";
import { mitWert, verbinde, type MenueEintrag } from "../src/ui/menue.ts";
import { bibliothekKontext, eintragKontext } from "../src/views/bibliothek/kontext.ts";
import { auswahlBeiRechtsklick, ebenenKontext, installationKontext, type InstKontextLage } from "../src/views/installation/kontext.ts";
import { materialKontext } from "../src/views/material/kontext.ts";
import { flaecheEintragKontext, raeumeKontext, raumEintragKontext, type RmKontextLage } from "../src/views/raeume/kontext.ts";
import { pvKontext, raumKontext, technikKontext } from "../src/views/technik/kontext.ts";

const texte = <T>(l: readonly MenueEintrag<T>[]): string[] => l.flatMap((e) => (e.art === "punkt" ? [e.text] : e.art === "titel" ? [`# ${e.text}`] : ["—"]));
const punkt = <T>(l: readonly MenueEintrag<T>[], text: string) => {
  const e = l.find((x) => x.art === "punkt" && x.text === text);
  assert.ok(e && e.art === "punkt", `Eintrag „${text}“ fehlt in ${JSON.stringify(texte(l))}`);
  return e;
};

// ---------------------------------------------------------------- gemeinsam

test("verbinde: Teile mit Trennern, leere Teile und doppelte Trenner fallen weg", () => {
  const a: MenueEintrag<number>[] = [{ art: "punkt", text: "A", wert: 1 }];
  const b: MenueEintrag<number>[] = [{ art: "trenner" }, { art: "punkt", text: "B", wert: 2 }, { art: "trenner" }];
  assert.deepEqual(texte(verbinde([a, [], b])), ["A", "—", "B"]);
  assert.deepEqual(texte(verbinde<number>([[], []])), []);
});

test("mitWert setzt nur die Werte der Punkte um", () => {
  const l: MenueEintrag<number>[] = [{ art: "titel", text: "T" }, { art: "punkt", text: "A", wert: 2, haken: true }];
  const m = mitWert(l, (n) => n * 10);
  assert.deepEqual(m, [{ art: "titel", text: "T" }, { art: "punkt", text: "A", wert: 20, haken: true }]);
});

test("Bereich aus den Kennungen der Vorfahren, innen zuerst", () => {
  assert.equal(bereichAusIds(["x", "left", "app"]), "links");
  assert.equal(bereichAusIds(["right"]), "rechts");
  assert.equal(bereichAusIds(["center"]), "mitte");
  assert.equal(bereichAusIds(["top"]), "kopf");
  assert.equal(bereichAusIds(["app"]), null);
});

test("Browser-Menü bleibt in Eingabefeldern, über markiertem Text und mit Umschalt", () => {
  const z = { tippfeld: false, textMarkiert: false, umschalt: false, maus: true };
  assert.equal(browserMenueLassen(z), false);
  assert.equal(browserMenueLassen({ ...z, tippfeld: true }), true);
  assert.equal(browserMenueLassen({ ...z, textMarkiert: true }), true);
  assert.equal(browserMenueLassen({ ...z, umschalt: true }), true);
  // Umschalt+F10 (Tastatur) öffnet unser Menü.
  assert.equal(browserMenueLassen({ ...z, umschalt: true, maus: false }), false);
});

const RAHMEN: RahmenLage = {
  bereich: "kopf",
  imProjekt: true,
  ansicht: "grundriss",
  reiter: [
    { id: "grundriss", titel: "Grundriss" },
    { id: "raum", titel: "Räume" },
  ],
  linksOffen: true,
  rechtsOffen: false,
};

test("Rahmen: Kopfzeile wechselt die Reiter, der offene ist abgehakt und gesperrt", () => {
  const m = rahmenMenue(RAHMEN);
  assert.deepEqual(texte(m), ["# Wechseln zu", "Grundriss", "Räume", "—", "Zur Startseite", "Einstellungen"]);
  const g = punkt(m, "Grundriss");
  assert.equal(g.haken, true);
  assert.equal(g.aus, true);
  assert.deepEqual(punkt(m, "Räume").wert, { art: "reiter", id: "raum" });
  // Ohne Projekt auf der Startseite: Bibliothek und Einstellungen.
  assert.deepEqual(texte(rahmenMenue({ ...RAHMEN, imProjekt: false, ansicht: "start" })), ["Materialbibliothek", "Einstellungen"]);
});

test("Rahmen: Spalten ein- und ausklappen", () => {
  assert.deepEqual(punkt(rahmenMenue({ ...RAHMEN, bereich: "links" }), "Spalte „Auswahl“ einklappen").wert, { art: "spalte", seite: "l", offen: false });
  assert.deepEqual(punkt(rahmenMenue({ ...RAHMEN, bereich: "rechts" }), "Spalte „Eigenschaften“ ausklappen").wert, { art: "spalte", seite: "r", offen: true });
  const mitte = rahmenMenue({ ...RAHMEN, bereich: "mitte" });
  assert.equal(punkt(mitte, "Spalte „Auswahl“ zeigen").haken, true);
  assert.equal(punkt(mitte, "Spalte „Eigenschaften“ zeigen").haken, false);
});

// ---------------------------------------------------------------- Installation

const GEWERKE = [
  { id: "el", name: "Elektro", sichtbar: true },
  { id: "wa", name: "Wasser", sichtbar: true },
  { id: "fb", name: "Fußbodenheizung", sichtbar: false },
  { id: "lu", name: "Lüftung", sichtbar: true },
] as const;

const INST: InstKontextLage = {
  auswahlWerkzeug: true,
  kettenWerkzeug: false,
  kette: 0,
  ketteMin: 2,
  auswahl: [],
  griff: null,
  gewerk: "el",
  gewerke: GEWERKE,
  verlauf: { undo: "Steckdose setzen", redo: null },
  drei: false,
};

test("Installation: ins Leere – Ebenen, Verlauf, Alles zeigen", () => {
  const m = installationKontext(INST);
  assert.equal(punkt(m, "Elektro").haken, true);
  assert.ok(texte(m).includes("Alle Ebenen zeigen"));
  assert.equal(punkt(m, "Rückgängig: Steckdose setzen").aus, false);
  assert.equal(punkt(m, "Wiederholen").aus, true);
  assert.ok(texte(m).includes("Alles zeigen"));
  assert.equal(texte(m).includes("Löschen"), false);
});

test("Installation: Auswahl mit Griff – Stützpunkt, Duplizieren, Löschen", () => {
  const m = installationKontext({ ...INST, auswahl: [{ id: "l1", name: "Kaltwasser 1" }], griff: { id: "l1", teil: "punkte", index: 2 } });
  assert.deepEqual(texte(m).slice(0, 5), ["# Kaltwasser 1", "Stützpunkt entfernen", "Duplizieren", "Löschen", "Auswahl aufheben"]);
  assert.deepEqual(punkt(m, "Löschen").wert, { art: "loeschen", ids: ["l1"] });
  // Mehrere: kein Duplizieren; in 3D auch kein Stützpunkt und kein „Alles zeigen“.
  const zwei = installationKontext({ ...INST, auswahl: [{ id: "a", name: "A" }, { id: "b", name: "B" }], drei: true, griff: { id: "a", teil: "punkte", index: 0 } });
  assert.equal(texte(zwei)[0], "# 2 Elemente");
  assert.equal(texte(zwei).includes("Duplizieren"), false);
  assert.equal(texte(zwei).includes("Stützpunkt entfernen"), false);
  assert.equal(texte(zwei).includes("Alles zeigen"), false);
});

test("Installation: beim Zeichnen einer Kette nur Fertig, zurück, abbrechen", () => {
  const m = installationKontext({ ...INST, auswahlWerkzeug: false, kettenWerkzeug: true, kette: 1 });
  assert.deepEqual(texte(m), ["Fertig", "Letzten Punkt zurück", "Abbrechen", "Werkzeug beenden"]);
  assert.equal(punkt(m, "Fertig").aus, true);
  assert.equal(punkt(installationKontext({ ...INST, auswahlWerkzeug: false, kettenWerkzeug: true, kette: 2 }), "Fertig").aus, false);
});

test("Installation: Rechtsklick wählt nur, was noch nicht gewählt ist", () => {
  assert.equal(auswahlBeiRechtsklick("a", ["a", "b"]), "behalten");
  assert.equal(auswahlBeiRechtsklick("c", ["a"]), "waehlen");
  assert.equal(auswahlBeiRechtsklick(null, ["a"]), "behalten");
});

test("Installation: Menü einer Ebene", () => {
  const m = ebenenKontext(GEWERKE[2], "el", GEWERKE);
  assert.deepEqual(texte(m), ["# Fußbodenheizung", "Diese Ebene bearbeiten", "Einblenden", "Nur diese Ebene zeigen", "Alle Ebenen zeigen"]);
  const nurEine = [{ sichtbar: true }, { sichtbar: false }];
  assert.equal(punkt(ebenenKontext({ id: "el", name: "Elektro", sichtbar: true }, "el", nurEine), "Nur diese Ebene zeigen").aus, true);
});

// ---------------------------------------------------------------- Räume

const WZ = [
  { id: "auswahl", name: "Auswahl", taste: "V" },
  { id: "aussparung", name: "Aussparung", taste: "A" },
  { id: "hilfslinie", name: "Hilfslinie", taste: "H" },
  { id: "mass", name: "Maß", taste: "D" },
];

const RM: RmKontextLage = {
  ebene: "flaeche",
  raumKey: "r1",
  edit: false,
  werkzeug: "auswahl",
  werkzeuge: WZ,
  offen: 0,
  offenMin: 3,
  auswahl: { anzahl: 0, name: null, umriss: false },
  griff: null,
  verlauf: { undo: null, redo: null },
  startpunkt: { moeglich: false, modus: false, hier: false },
  richtung: { moeglich: false, modus: false },
};

test("Räume: Fläche ansehen – bearbeiten, zeichnen, zurück", () => {
  assert.deepEqual(texte(raeumeKontext(RM)), ["Fläche bearbeiten", "Aussparung zeichnen", "Hilfslinie zeichnen", "—", "Alles zeigen", "Zur Raumübersicht"]);
});

test("Räume: Fläche bearbeiten mit gewählter Ecke", () => {
  const m = raeumeKontext({ ...RM, edit: true, auswahl: { anzahl: 1, name: "Schacht", umriss: false }, griff: { art: "ecke", ecke: 2 } });
  assert.deepEqual(texte(m).slice(0, 4), ["# Schacht", "Ecke löschen", "Löschen", "Auswahl aufheben"]);
  assert.deepEqual(punkt(m, "Ecke löschen").wert, { art: "ecke_loeschen", ecke: 2 });
  assert.equal(punkt(m, "Auswahl").haken, true);
  assert.ok(texte(m).includes("Bearbeiten beenden"));
  // Der Umriss wird nicht gelöscht, sondern das Aufmaß verworfen.
  const u = raeumeKontext({ ...RM, edit: true, auswahl: { anzahl: 1, name: "Umriss (Aufmaß)", umriss: true }, griff: { art: "kante", kante: 0 } });
  assert.ok(texte(u).includes("Aufmaß verwerfen"));
  assert.ok(texte(u).includes("Ecke hier einfügen"));
});

test("Räume: beim Zeichnen nur Fertig, letzte Ecke, Werkzeug beenden", () => {
  const m = raeumeKontext({ ...RM, edit: true, werkzeug: "aussparung", offen: 2 });
  assert.deepEqual(texte(m), ["Fertig", "Letzte Ecke zurück", "Werkzeug beenden"]);
  assert.equal(punkt(m, "Fertig").aus, true);
});

test("Räume: Verlegeplan – Startpunkt und Richtung", () => {
  const m = raeumeKontext({ ...RM, ebene: "schicht", startpunkt: { moeglich: true, modus: false, hier: true }, richtung: { moeglich: true, modus: true } });
  assert.deepEqual(texte(m), ["Startpunkt hier setzen", "Startpunkt in der Fläche klicken", "Verlegerichtung an einer Linie ausrichten", "—", "Alles zeigen", "Zur Fläche"]);
  assert.equal(punkt(m, "Verlegerichtung an einer Linie ausrichten").haken, true);
  assert.deepEqual(punkt(m, "Verlegerichtung an einer Linie ausrichten").wert, { art: "richtung_modus", an: false });
  // Mit der Tastatur geöffnet: kein „hier“.
  assert.equal(texte(raeumeKontext({ ...RM, ebene: "schicht", startpunkt: { moeglich: true, modus: false, hier: false } })).includes("Startpunkt hier setzen"), false);
});

test("Räume: Einträge der Liste links", () => {
  assert.deepEqual(texte(raumEintragKontext({ raumKey: "r", name: "Bad", offen: false, zuPruefen: 2 })), ["# Bad", "Öffnen", "Im Grundriss zeigen", "2 neue Flächen als geprüft markieren"]);
  assert.deepEqual(texte(raumEintragKontext({ raumKey: "r", name: "Bad", offen: true, zuPruefen: 0 })), ["# Bad", "Im Grundriss zeigen"]);
  const f = flaecheEintragKontext({ raumKey: "r", flaecheKey: "boden", name: "Boden", offen: false, neuPruefen: true });
  assert.deepEqual(texte(f), ["# Boden", "Öffnen", "Fläche bearbeiten", "Als geprüft markieren"]);
  assert.deepEqual(punkt(f, "Fläche bearbeiten").wert, { art: "flaeche_oeffnen", raumKey: "r", flaecheKey: "boden", bearbeiten: true });
});

// ---------------------------------------------------------------- Technik, Material, Bibliothek

test("Technik: Teilbereich wechseln, PV anlegen, Einträge der Listen", () => {
  const bereiche = [
    { id: "heizlast", titel: "Heizlast" },
    { id: "pv", titel: "PV-Anlage" },
  ];
  assert.deepEqual(texte(technikKontext({ bereich: "heizlast", bereiche })), ["# Teilbereich", "Heizlast", "PV-Anlage"]);
  assert.deepEqual(texte(technikKontext({ bereich: "pv", bereiche })), ["# Teilbereich", "Heizlast", "PV-Anlage", "—", "Dachfläche anlegen"]);
  const r = raumKontext({ id: "g|r", name: "Bad", geschossId: "g", raumKey: "r", gewaehlt: true });
  assert.deepEqual(texte(r), ["# Bad", "Auswahl aufheben", "In „Räume“ öffnen", "Im Grundriss zeigen"]);
  assert.deepEqual(punkt(r, "Auswahl aufheben").wert, { art: "waehlen", was: "raum", id: null });
  assert.equal(punkt(pvKontext({ id: "p", name: "Süd", gewaehlt: false }), "Löschen …").gefahr, true);
});

test("Material: Summe, Export, ein Raum", () => {
  assert.deepEqual(texte(materialKontext({ exportMoeglich: false, raum: null })), ["# In der Summe", "Alle Räume und Flächen", "Keine", "—", "Als CSV exportieren", "Als JSON exportieren"]);
  assert.equal(punkt(materialKontext({ exportMoeglich: false, raum: null }), "Als CSV exportieren").aus, true);
  const m = materialKontext({ exportMoeglich: true, raum: { geschossId: "g", raumKey: "r", name: "Küche" } });
  assert.deepEqual(texte(m).slice(0, 2), ["# Küche", "Nur diesen Raum zählen"]);
});

test("Bibliothek: Bereich, Neu, Export; Einträge mit Duplizieren und Löschen", () => {
  const alle = [
    ["mat", "Materialien"],
    ["auf", "Aufbauten"],
  ] as const;
  assert.deepEqual(texte(bibliothekKontext({ reiter: "auf", alle })), ["# Bereich", "Materialien", "Aufbauten", "—", "Neuer Aufbau", "Bibliothek exportieren"]);
  assert.deepEqual(texte(eintragKontext({ was: "material", id: "m", name: "Eiche", offen: true })), ["# Eiche", "Duplizieren", "Löschen …"]);
  assert.deepEqual(texte(eintragKontext({ was: "aufbau", id: "a", name: "Estrich", offen: false })), ["# Estrich", "Öffnen", "Duplizieren", "Löschen …"]);
});
