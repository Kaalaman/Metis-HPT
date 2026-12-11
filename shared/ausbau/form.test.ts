import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { leseEinrichtungen } from "../einrichtung.ts";
import { formTeile, kappeTeil, leseForm, VORLAGEN, vorlagenParam, type Teil } from "./form.ts";
import { ARTEN, artenDerKlasse } from "./katalog.ts";

const inHuelle = (teile: readonly Teil[], b: number, t: number, h: number): boolean =>
  teile.every((x) => x.x0 >= -b / 2 - 1e-9 && x.x1 <= b / 2 + 1e-9 && x.y0 >= -t / 2 - 1e-9 && x.y1 <= t / 2 + 1e-9 && x.z0 >= -1e-9 && x.z1 <= h + 1e-9 && x.x1 > x.x0 && x.y1 > x.y0 && x.z1 > x.z0);

test("Tisch: Platte oben und vier Beine darunter", () => {
  const teile = formTeile({ vorlage: "tisch" }, 140, 90, 75);
  assert.equal(teile.length, 5);
  const platte = teile[0]!;
  assert.deepEqual([platte.z0, platte.z1, platte.x0, platte.x1], [72, 75, -70, 70]);
  for (const bein of teile.slice(1)) {
    assert.equal(bein.z0, 0);
    assert.equal(bein.z1, 72);
    assert.equal(bein.x1 - bein.x0, 6);
  }
});

test("Alle Vorlagen bleiben in der Hülle, auch bei kleinen und großen Maßen", () => {
  for (const name of Object.keys(VORLAGEN)) {
    for (const [b, t, h] of [
      [10, 10, 5],
      [60, 60, 90],
      [300, 200, 250],
    ] as const) {
      const teile = formTeile({ vorlage: name }, b, t, h);
      assert.ok(teile.length > 0, name);
      assert.ok(inHuelle(teile, b, t, h), `${name} ${b}×${t}×${h}`);
    }
  }
});

test("Ohne Form ein Block; Teile werden auf die Hülle gekappt", () => {
  assert.deepEqual(formTeile(null, 100, 50, 80), [{ k: "quader", x0: -50, x1: 50, y0: -25, y1: 25, z0: 0, z1: 80 }]);
  assert.deepEqual(kappeTeil({ k: "quader", x0: -80, x1: 0, y0: 0, y1: 10, z0: 70, z1: 120 }, 100, 50, 80), { k: "quader", x0: -50, x1: 0, y0: 0, y1: 10, z0: 70, z1: 80 });
  assert.equal(kappeTeil({ k: "quader", x0: 60, x1: 70, y0: 0, y1: 10, z0: 0, z1: 10 }, 100, 50, 80), null);
});

test("Parameter: Vorgaben, Grenzen und Prüfung beim Lesen", () => {
  assert.equal(vorlagenParam("tisch").platte, 3);
  assert.equal(vorlagenParam("tisch", { platte: 999 }).platte, 20);
  assert.deepEqual(leseForm({ vorlage: "tisch", param: { platte: 4 } }), { vorlage: "tisch", param: { platte: 4 } });
  assert.equal(leseForm(null), null);
  assert.throws(() => leseForm({ vorlage: "gibtsnicht" }), /unbekannt/);
  assert.throws(() => leseForm({ vorlage: "tisch", param: { farbe: 1 } }), /gibt es bei der Vorlage/);
  assert.throws(() => leseForm({ vorlage: "tisch", param: { platte: 50 } }), /zwischen/);
  assert.deepEqual(leseForm({ teile: [{ k: "zylinder_z", x0: -1, x1: 1, y0: -1, y1: 1, z0: 0, z1: 2, ton: "glas" }] }), {
    teile: [{ k: "zylinder_z", x0: -1, x1: 1, y0: -1, y1: 1, z0: 0, z1: 2, ton: "glas" }],
  });
  assert.throws(() => leseForm({ teile: [{ k: "kugel", x0: 0, x1: 1, y0: 0, y1: 1, z0: 0, z1: 1 }] }), /k/);
});

test("Treppe: Stufen steigen von vorn nach hinten bis zur vollen Höhe", () => {
  const teile = formTeile({ vorlage: "treppe" }, 100, 300, 252);
  assert.equal(teile.length, 14);
  assert.equal(teile[0]!.y1, 150);
  assert.equal(teile[13]!.z1, 252);
  assert.equal(teile[13]!.y0, -150);
});

test("Katalog: jede Klasse hat Arten, nur Bauteile sparen aus", () => {
  assert.ok(artenDerKlasse("einrichtung").includes("moebel"));
  assert.ok(artenDerKlasse("bauteil").includes("balken"));
  assert.ok(artenDerKlasse("stoerkontur").includes("ofen"));
  for (const d of Object.values(ARTEN)) assert.equal(d.spartAus, d.klasse === "bauteil");
});

test("Seed der Bibliothek: lesbar, jede Vorlage mit Form, Teile in der Hülle, oberstes Teil auf voller Höhe", () => {
  const roh = JSON.parse(readFileSync(new URL("../../server/seed/einrichtung.json", import.meta.url), "utf8")) as unknown;
  const { eintraege, fehler } = leseEinrichtungen(roh);
  assert.deepEqual(fehler, []);
  assert.ok(eintraege.length >= 60);
  for (const e of eintraege) {
    assert.ok(e.form, `${e.id}: Form fehlt`);
    assert.ok(e.hoehe_cm != null, `${e.id}: Höhe fehlt`);
    assert.ok(e.richtwert, `${e.id}: nicht als Richtwert gekennzeichnet`);
    const teile = formTeile(e.form, e.breite_cm, e.tiefe_cm, e.hoehe_cm!);
    assert.ok(inHuelle(teile, e.breite_cm, e.tiefe_cm, e.hoehe_cm!), e.id);
    assert.ok(Math.abs(Math.max(...teile.map((x) => x.z1)) - e.hoehe_cm!) < 1e-6, `${e.id}: Höhe der Form ≠ Hülle`);
  }
  // Alle drei Klassen sind vertreten.
  const arten = new Set(eintraege.map((e) => ARTEN[e.art]!.klasse));
  assert.deepEqual([...arten].sort(), ["bauteil", "einrichtung", "stoerkontur"]);
});
