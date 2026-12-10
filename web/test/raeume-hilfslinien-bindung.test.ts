import assert from "node:assert/strict";
import { test } from "node:test";
import { bezugAusFang, gebundeneLinien, hilfslinienAus, linieMitEnden, linieMitLaenge, UMRISS } from "../src/views/raeume/logik.ts";

const umriss = [
  { x: 0, y: 0 },
  { x: 400, y: 0 },
  { x: 400, y: 300 },
  { x: 0, y: 300 },
];

test("bezugAusFang: Umriss heißt im Fang „rand“, die eigene Kette gibt keinen Bezug", () => {
  assert.deepEqual(bezugAusFang("rand:e2"), { form: UMRISS, ecke: 2 });
  assert.deepEqual(bezugAusFang("abc:e0"), { form: "abc", ecke: 0 });
  assert.deepEqual(bezugAusFang("hl:x1:e1"), { form: "hl:x1", ecke: 1 });
  assert.equal(bezugAusFang("neu:e0"), null);
  assert.equal(bezugAusFang(undefined), null);
  assert.equal(bezugAusFang("kaputt"), null);
});

test("gebundeneLinien: Enden folgen Umriss, Aussparung und anderer Hilfslinie", () => {
  const verschoben = umriss.map((p, i) => (i === 2 ? { x: 450, y: 320 } : p));
  const linien = [
    { id: "1", a: { x: 400, y: 300 }, b: { x: 100, y: 100 }, anA: { form: UMRISS, ecke: 2 } },
    { id: "2", a: { x: 100, y: 100 }, b: { x: 50, y: 50 }, anA: { form: "hl:1", ecke: 1 }, anB: { form: "aus", ecke: 1 } },
  ];
  const aus = gebundeneLinien(linien, verschoben, [{ id: "aus", punkte: [{ x: 10, y: 10 }, { x: 60, y: 70 }, { x: 10, y: 70 }] }]);
  assert.deepEqual(aus[0]!.a, { x: 450, y: 320 });
  assert.deepEqual(aus[0]!.b, { x: 100, y: 100 });
  assert.deepEqual(aus[1]!.a, { x: 100, y: 100 });
  assert.deepEqual(aus[1]!.b, { x: 60, y: 70 });
});

test("gebundeneLinien: Kette folgt durch, Kreis und fehlende Ecke behalten die gespeicherte Lage", () => {
  const kette = [
    { id: "1", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, anB: { form: UMRISS, ecke: 1 } },
    { id: "2", a: { x: 1, y: 1 }, b: { x: 5, y: 5 }, anA: { form: "hl:1", ecke: 1 } },
  ];
  assert.deepEqual(gebundeneLinien(kette, umriss, [])[1]!.a, { x: 400, y: 0 });
  const kreis = [
    { id: "1", a: { x: 7, y: 7 }, b: { x: 1, y: 1 }, anA: { form: "hl:2", ecke: 0 } },
    { id: "2", a: { x: 8, y: 8 }, b: { x: 5, y: 5 }, anA: { form: "hl:1", ecke: 0 } },
  ];
  const k = gebundeneLinien(kreis, umriss, []);
  assert.ok(Number.isFinite(k[0]!.a.x) && Number.isFinite(k[1]!.a.x));
  const fehlt = [{ id: "1", a: { x: 3, y: 4 }, b: { x: 9, y: 9 }, anA: { form: "weg", ecke: 0 } }];
  assert.deepEqual(gebundeneLinien(fehlt, umriss, [])[0]!.a, { x: 3, y: 4 });
});

test("linieMitEnden: bewegtes Ende verliert die Bindung, neues Einrasten setzt sie, nie an sich selbst", () => {
  const l = { id: "1", a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, anA: { form: UMRISS, ecke: 0 }, anB: { form: UMRISS, ecke: 1 } };
  const b = linieMitEnden(l, { x: 0, y: 0 }, { x: 20, y: 0 });
  assert.deepEqual(b.anA, { form: UMRISS, ecke: 0 });
  assert.equal(b.anB, undefined);
  const c = linieMitEnden(l, { x: 0, y: 0 }, { x: 20, y: 0 }, { anB: { form: "aus", ecke: 3 } });
  assert.deepEqual(c.anB, { form: "aus", ecke: 3 });
  const d = linieMitEnden(l, { x: 5, y: 5 }, { x: 15, y: 5 });
  assert.equal(d.anA, undefined);
  assert.equal(d.anB, undefined);
  const e = linieMitEnden(l, { x: 0, y: 0 }, { x: 20, y: 0 }, { anB: { form: "hl:1", ecke: 0 } });
  assert.equal(e.anB, undefined);
  assert.equal(linieMitLaenge(l, 50).anB, undefined);
  assert.deepEqual(linieMitLaenge(l, 50).anA, { form: UMRISS, ecke: 0 });
});

test("hilfslinienAus: ungültige Bezüge fallen weg", () => {
  const aus = hilfslinienAus({
    hilfslinien: [{ id: "1", a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, anA: { form: UMRISS, ecke: -1 }, anB: { form: "x", ecke: 2 } }],
  } as never);
  assert.equal(aus[0]!.anA, undefined);
  assert.deepEqual(aus[0]!.anB, { form: "x", ecke: 2 });
});

test("linienNachEckenAenderung: Einfügen rückt Nummern auf, Löschen nach vorn, gelöschte Ecke löst die Bindung", async () => {
  const { linienNachEckenAenderung } = await import("../src/views/raeume/logik.ts");
  const l = [{ id: "1", a: { x: 0, y: 0 }, b: { x: 5, y: 5 }, anA: { form: UMRISS, ecke: 1 }, anB: { form: UMRISS, ecke: 3 } }];
  const ein = linienNachEckenAenderung(l, UMRISS, { art: "einfuegen", ecke: 2 });
  assert.deepEqual([ein[0]!.anA?.ecke, ein[0]!.anB?.ecke], [1, 4]);
  const ein1 = linienNachEckenAenderung(l, UMRISS, { art: "einfuegen", ecke: 1 });
  assert.deepEqual([ein1[0]!.anA?.ecke, ein1[0]!.anB?.ecke], [2, 4]);
  const weg = linienNachEckenAenderung(l, UMRISS, { art: "loeschen", ecke: 1 });
  assert.equal(weg[0]!.anA, undefined);
  assert.equal(weg[0]!.anB?.ecke, 2);
  assert.deepEqual(weg[0]!.a, { x: 0, y: 0 });
  assert.strictEqual(linienNachEckenAenderung(l, "andere", { art: "loeschen", ecke: 0 })[0], l[0]);
});
