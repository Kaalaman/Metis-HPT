import assert from "node:assert/strict";
import { test } from "node:test";
import type { Treffer } from "../src/views/installation/logik.ts";
import {
  istKettenWerkzeug,
  kettenLaenge,
  kettenStart,
  schritt,
  START,
  zugZiel,
  type Aktion,
  type Ereignis,
  type Werkzeug,
  type WzZustand,
} from "../src/views/installation/werkzeug.ts";

type P = { x: number; y: number };
const p = (x: number, y: number): P => ({ x, y });

/** Ereignisse der Reihe nach anwenden; sammelt alle Aktionen. */
function lauf(start: WzZustand, ...ereignisse: Ereignis[]): { z: WzZustand; a: Aktion[] } {
  let z = start;
  const a: Aktion[] = [];
  for (const e of ereignisse) {
    const r = schritt(z, e);
    z = r.zustand;
    a.push(...r.aktionen);
  }
  return { z, a };
}
const mit = (werkzeug: Werkzeug): WzZustand => schritt(START, { art: "werkzeug", werkzeug }).zustand;
function ab(punkt: P, mehr: Partial<Extract<Ereignis, { art: "ab" }>> = {}): Ereignis {
  return { art: "ab", roh: punkt, punkt, treffer: null, umschalt: false, auswahl: [], schwelle_cm: 4, ...mehr };
}
const bewegt = (punkt: P, roh: P = punkt): Ereignis => ({ art: "bewegt", roh, punkt, schwelle_cm: 4 });
const symbol = (id: string): Treffer => ({ id, art: "punkt" });

test("Auswahl: Klick wählt, Klick ins Leere leert, Umschalt nimmt hinzu und heraus", () => {
  assert.deepEqual(lauf(START, ab(p(0, 0), { treffer: symbol("a"), anker: p(0, 0) }), { art: "auf" }).a, [{ art: "auswahl", ids: ["a"] }]);
  assert.deepEqual(lauf(START, ab(p(0, 0), { auswahl: ["a"] })).a, [{ art: "auswahl", ids: [] }]);
  assert.deepEqual(lauf(START, ab(p(0, 0))).a, []);
  assert.deepEqual(lauf(START, ab(p(0, 0), { treffer: symbol("b"), umschalt: true, auswahl: ["a"] })).a, [{ art: "auswahl", ids: ["a", "b"] }]);
  assert.deepEqual(lauf(START, ab(p(0, 0), { treffer: symbol("a"), umschalt: true, auswahl: ["a", "b"] })).a, [{ art: "auswahl", ids: ["b"] }]);
  // Umschalt ins Leere lässt die Auswahl stehen.
  assert.deepEqual(lauf(START, ab(p(0, 0), { umschalt: true, auswahl: ["a"] })).a, []);
  // Klick auf eines von mehreren ausgewählten: erst beim Loslassen ohne Ziehen verkleinern.
  const r = lauf(START, ab(p(0, 0), { treffer: symbol("a"), anker: p(0, 0), auswahl: ["a", "b"] }));
  assert.deepEqual(r.a, []);
  assert.deepEqual(schritt(r.z, { art: "auf" }).aktionen, [{ art: "auswahl", ids: ["a"] }]);
});

test("Auswahl: Symbol ziehen – unter der Schwelle nichts, darüber verschieben mit erhaltenem Griffversatz", () => {
  // Symbol bei (100,100), angefasst bei (103,98).
  const start = lauf(START, ab(p(103, 98), { treffer: symbol("a"), anker: p(100, 100) }));
  assert.deepEqual(start.a, [{ art: "auswahl", ids: ["a"] }]);
  assert.deepEqual(zugZiel(start.z, p(113, 98)), p(110, 100));
  const wackler = lauf(start.z, bewegt(p(101, 100), p(104, 99)), { art: "auf" });
  assert.deepEqual(wackler.a, []);
  assert.equal(wackler.z.zug, null);
  // Die Fläche fängt zugZiel und meldet den gefangenen Punkt.
  const gezogen = lauf(start.z, bewegt(p(150, 120), p(153, 118)));
  assert.equal(gezogen.z.zug?.bewegt, true);
  assert.deepEqual(schritt(gezogen.z, { art: "auf" }).aktionen, [{ art: "verschieben", ids: ["a"], dx: 50, dy: 20 }]);
  // Mehrere ausgewählt und eines davon gezogen: alle wandern mit.
  const mehrere = lauf(START, ab(p(0, 0), { treffer: symbol("a"), anker: p(0, 0), auswahl: ["a", "b"] }), bewegt(p(30, 0)), { art: "auf" });
  assert.deepEqual(mehrere.a, [{ art: "verschieben", ids: ["a", "b"], dx: 30, dy: 0 }]);
  // Esc bricht das Ziehen ab.
  const abbruch = lauf(start.z, bewegt(p(150, 120), p(153, 118)), { art: "esc" }, { art: "auf" });
  assert.deepEqual(abbruch.a, []);
});

test("Auswahl: Griff ziehen setzt den Stützpunkt; Leitung als Ganzes wird nicht gezogen", () => {
  const griff: Treffer = { id: "l", art: "leitung", stuetz: { teil: "punkte", index: 2 } };
  const r = lauf(START, ab(p(50, 50), { treffer: griff, anker: p(50, 50), auswahl: ["l"] }), bewegt(p(80, 60)), { art: "auf" });
  assert.deepEqual(r.a, [{ art: "stuetz_setzen", id: "l", teil: "punkte", index: 2, punkt: p(80, 60) }]);
  const linie = lauf(START, ab(p(50, 50), { treffer: { id: "l", art: "leitung" }, anker: null }), bewegt(p(90, 90)), { art: "auf" });
  assert.deepEqual(linie.a, [{ art: "auswahl", ids: ["l"] }]);
});

test("Entf löscht die Auswahl, aber nicht mitten in einer Kette", () => {
  assert.deepEqual(lauf(START, { art: "entf", auswahl: ["a", "b"] }).a, [{ art: "loeschen", ids: ["a", "b"] }]);
  assert.deepEqual(lauf(START, { art: "entf", auswahl: [] }).a, []);
  const kette = lauf(mit({ art: "leitung", kennung: "el_leitung" }), ab(p(0, 0)));
  assert.deepEqual(schritt(kette.z, { art: "entf", auswahl: ["a"] }).aktionen, []);
});

test("Symbol setzen: jeder Klick setzt, das Werkzeug bleibt; Esc zurück zur Auswahl", () => {
  const w = mit({ art: "punkt", kennung: "el_steckdose" });
  const r = lauf(w, ab(p(10, 20)), ab(p(30, 40)));
  assert.deepEqual(r.a, [
    { art: "punkt_setzen", kennung: "el_steckdose", punkt: p(10, 20) },
    { art: "punkt_setzen", kennung: "el_steckdose", punkt: p(30, 40) },
  ]);
  assert.equal(r.z.werkzeug.art, "punkt");
  assert.equal(schritt(r.z, { art: "esc" }).zustand.werkzeug.art, "auswahl");
});

test("Leitung: Klick-Kette, Doppelklick beendet (zweiter Druck zählt nicht doppelt)", () => {
  const w = mit({ art: "leitung", kennung: "wa_kaltwasser" });
  assert.equal(istKettenWerkzeug(w.werkzeug), true);
  const r = lauf(w, ab(p(0, 0)), ab(p(100, 0)), ab(p(100, 50)), ab(p(100, 50)), { art: "doppelklick" });
  assert.deepEqual(r.a, [{ art: "leitung_anlegen", kennung: "wa_kaltwasser", punkte: [p(0, 0), p(100, 0), p(100, 50)] }]);
  assert.deepEqual(r.z.kette, []);
  assert.equal(r.z.werkzeug.art, "leitung"); // gleich die nächste zeichnen
});

test("Leitung: Enter beendet, Rücktaste nimmt den letzten Punkt, Esc bricht erst die Kette ab", () => {
  const w = mit({ art: "leitung", kennung: "el_leitung" });
  const zwei = lauf(w, ab(p(0, 0)), ab(p(100, 0)), ab(p(100, 80)), { art: "zurueck" }, { art: "enter" });
  assert.deepEqual(zwei.a, [{ art: "leitung_anlegen", kennung: "el_leitung", punkte: [p(0, 0), p(100, 0)] }]);
  const einer = lauf(w, ab(p(0, 0)), { art: "enter" });
  assert.equal(einer.a[0]?.art, "meldung");
  assert.equal(einer.z.kette.length, 1); // Kette bleibt, man kann weiterzeichnen
  const esc = lauf(w, ab(p(0, 0)), ab(p(100, 0)), { art: "esc" });
  assert.deepEqual(esc.a, []);
  assert.deepEqual(esc.z.kette, []);
  assert.equal(esc.z.werkzeug.art, "leitung");
  assert.equal(schritt(esc.z, { art: "esc" }).zustand.werkzeug.art, "auswahl");
  assert.deepEqual(lauf(w, { art: "enter" }).a, []); // leere Kette: nichts
});

test("Länge am Cursor: Stück und Gesamtlänge der Kette", () => {
  const w = mit({ art: "leitung", kennung: "el_leitung" });
  assert.equal(kettenLaenge(w), null);
  const r = lauf(w, ab(p(0, 0)), ab(p(300, 0)), bewegt(p(300, 400)));
  assert.deepEqual(kettenStart(r.z), p(300, 0));
  assert.deepEqual(kettenLaenge(r.z), { stueck_cm: 400, gesamt_cm: 700 });
  assert.equal(schritt(r.z, { art: "weg" }).zustand.cursor, null);
});

test("Heizkreis aus Raum: Klick im Raum übernimmt Vieleck und Schlüssel, sonst Meldung", () => {
  const w = mit({ art: "heizkreis", modus: "raum" });
  const vieleck = [p(0, 0), p(400, 0), p(400, 300), p(0, 300)];
  assert.deepEqual(lauf(w, ab(p(50, 50), { raum: { key: "raum-test", punkte: vieleck } })).a, [{ art: "heizkreis_anlegen", flaeche: vieleck, raumKey: "raum-test" }]);
  const daneben = lauf(w, ab(p(900, 900), { raum: null }));
  assert.equal(daneben.a.length, 1);
  assert.equal(daneben.a[0]?.art, "meldung");
});

test("Heizkreis als Vieleck: Klick auf den ersten Punkt oder Enter schließt; unter 3 Punkten Meldung", () => {
  const w = mit({ art: "heizkreis", modus: "vieleck" });
  const zu = lauf(w, ab(p(0, 0)), ab(p(300, 0)), ab(p(300, 200)), ab(p(2, 1)));
  assert.deepEqual(zu.a, [{ art: "heizkreis_anlegen", flaeche: [p(0, 0), p(300, 0), p(300, 200)], raumKey: null }]);
  assert.deepEqual(zu.z.kette, []);
  const enter = lauf(w, ab(p(0, 0)), ab(p(300, 0)), ab(p(300, 200)), ab(p(0, 200)), { art: "enter" });
  assert.equal(enter.a[0]?.art, "heizkreis_anlegen");
  assert.equal(lauf(w, ab(p(0, 0)), ab(p(300, 0)), { art: "doppelklick" }).a[0]?.art, "meldung");
});

test("Anschluss per Klick und Zuleitung zeichnen kehren zur Auswahl zurück", () => {
  const an = lauf(mit({ art: "anschluss", id: "hk" }), ab(p(500, 20)));
  assert.deepEqual(an.a, [{ art: "anschluss_setzen", id: "hk", punkt: p(500, 20) }]);
  assert.equal(an.z.werkzeug.art, "auswahl");
  const zu = lauf(mit({ art: "zuleitung", id: "hk" }), ab(p(0, 0)), ab(p(0, 200)), { art: "enter" });
  assert.deepEqual(zu.a, [{ art: "zuleitung_setzen", id: "hk", punkte: [p(0, 0), p(0, 200)] }]);
  assert.equal(zu.z.werkzeug.art, "auswahl");
});

test("Werkzeugwechsel verwirft Kette und Ziehen", () => {
  const r = lauf(mit({ art: "leitung", kennung: "el_leitung" }), ab(p(0, 0)), ab(p(50, 0)), { art: "werkzeug", werkzeug: { art: "auswahl" } });
  assert.deepEqual(r.z.kette, []);
  assert.equal(r.z.zug, null);
  assert.deepEqual(r.a, []);
});
