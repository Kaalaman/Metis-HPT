import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bereichHerkunftText, herkunftText, leisteAusRegel, vorgabenAusRegel } from "../../shared/verlegeplan/system/vorgaben.ts";
import { belegeFuerFeld, bereichText, leseVerlegeregeln, type Verlegeregel } from "../../shared/verlegeregeln.ts";

// Liest die echte Datei server/seed/verlegeregeln.json. Geprüft wird nur, was dort steht – die
// Zahlen unten sind die Werte der Datei (Herstellerangaben mit Beleg), keine eigenen Annahmen.

const DATEI = join(dirname(fileURLToPath(import.meta.url)), "..", "seed", "verlegeregeln.json");

function lese(): { regeln: Verlegeregel[]; fehler: string[]; hinweise: string[] } {
  return leseVerlegeregeln(JSON.parse(readFileSync(DATEI, "utf8")));
}

test("Seed verlegeregeln.json: 17 Regelsätze, ohne Fehler und ohne doppelte Kennungen", () => {
  const { regeln, fehler, hinweise } = lese();
  assert.deepEqual(fehler, []);
  assert.deepEqual(hinweise, []);
  assert.equal(regeln.length, 17);
  assert.equal(new Set(regeln.map((r) => r.id)).size, 17);
});

test("Seed: Belege mit Nummer zeigen auf vorhandenes Zubehör und ein vorhandenes Feld", () => {
  for (const r of lese().regeln) {
    for (const b of r.belege) {
      for (const f of b.felder) {
        const m = /^zubehoer\[(\d+)\](?:\.([a-z_]+))?/.exec(f);
        if (!m) continue;
        const z = r.zubehoer[Number(m[1])];
        assert.ok(z, `${r.id}: Beleg nennt ${f}, das Zubehör gibt es nicht`);
        if (m[2]) assert.ok(z[m[2]] !== undefined && z[m[2]] !== null, `${r.id}: Beleg nennt ${f}, der Wert ist leer`);
      }
    }
  }
});

test("Seed STEICOfloor: Leisten mit fuer_dicke_mm, Mindestversatz und Stoßfuge als Bereich; Plan wählt Leiste und Deckmaß nach Dicke", () => {
  const r = lese().regeln.find((x) => x.material_ids.includes("steico-floor"));
  assert.ok(r);
  const leisten = r.zubehoer.filter((z) => z.art === "leiste");
  assert.equal(leisten.length, 2);
  assert.deepEqual(
    leisten.map((z) => z.fuer_dicke_mm),
    [40, 60],
  );
  for (const z of leisten) {
    assert.equal(z.mindestversatz_mm, 500);
    assert.deepEqual(z.stossfuge_mm, { min: 1, max: 5 });
    assert.equal(bereichText(z.stossfuge_mm, "mm"), "1 bis 5 mm");
  }
  // Die neuen Felder sind belegt, je Leiste.
  for (const i of [0, 1]) {
    assert.equal(belegeFuerFeld(r, `zubehoer[${i}].mindestversatz_mm`).length, 1);
    // Die Stoßfuge 1 bis 5 mm trägt kein Zitat: bewusst ohne Beleg.
    assert.equal(belegeFuerFeld(r, `zubehoer[${i}].stossfuge_mm`).length, 0);
    assert.ok(belegeFuerFeld(r, `zubehoer[${i}].querschnitt_mm`).length >= 1);
  }
  // Der Beleg der Leistenmaße gilt nicht mehr für den Randstreifen: Der hat nur seinen eigenen Beleg (mit Nummer).
  assert.equal(belegeFuerFeld(r, "zubehoer[2].querschnitt_mm").length, 1);
  assert.equal(belegeFuerFeld(r, "zubehoer[2]").length, 1);
  assert.equal(belegeFuerFeld(r, "zubehoer[3].hinweis").length, 1);

  const v40 = vorgabenAusRegel(r, null, { dicke_mm: 40 });
  assert.equal(leisteAusRegel(r, 40)?.index, 0);
  assert.equal(v40.leiste?.name, "STEICOfloor Verlegeleiste 35 mm (für Platte 40 mm)");
  assert.equal(v40.parameter.plattenlaenge_mm, 1186);
  assert.equal(v40.parameter.plattenbreite_mm, 366);
  assert.equal(v40.parameter.leistenbreite_mm, 50);
  assert.equal(v40.parameter.leistenlaenge_mm, 2000);
  assert.equal(v40.parameter.mitLeisten, true);
  assert.equal(v40.parameter.leistenVersatz_mm, 500);
  assert.match(herkunftText(v40, "leistenVersatz_mm"), /^Hersteller \(Beleg \d+\)$/);
  // Stoßfuge: Bereich → nicht vorbelegt, Bereich mit Beleg am Feld.
  assert.ok(v40.leer.includes("leistenStossfuge_mm"));
  assert.equal(v40.herkunft.leistenStossfuge_mm, "ohne Vorgabe");
  assert.match(bereichHerkunftText(v40, "leistenStossfuge_mm") ?? "", /^Hersteller: 1 bis 5 mm \(ohne Beleg – bitte in der Verarbeitungsanleitung prüfen\)$/);
  assert.ok(!v40.hinweise.some((h) => /gehört zur Schichtdicke/.test(h)));

  const v60 = vorgabenAusRegel(r, null, { dicke_mm: 60 });
  assert.equal(leisteAusRegel(r, 60)?.index, 1);
  assert.equal(v60.leiste?.name, "STEICOfloor Verlegeleiste 55 mm (für Platte 60 mm)");
  assert.equal(v60.parameter.plattenlaenge_mm, 1183);
  assert.equal(v60.parameter.plattenbreite_mm, 363);
  assert.equal(v60.parameter.leistenbreite_mm, 50);
  assert.equal(v60.parameter.leistenVersatz_mm, 500);
  assert.match(herkunftText(v60, "leistenbreite_mm"), /^Hersteller \(Beleg \d+\)$/);
  assert.ok(v60.leer.includes("leistenStossfuge_mm"));
  assert.ok(!v60.hinweise.some((h) => /gehört zur Schichtdicke/.test(h)));

  // Andere Dicke: erste Leiste, mit Hinweis.
  const v50 = vorgabenAusRegel(r, null, { dicke_mm: 50 });
  assert.equal(leisteAusRegel(r, 50)?.index, 0);
  assert.ok(v50.hinweise.some((h) => /Keine Leiste der Verlegeregel gehört zur Schichtdicke 50 mm \(Leisten hinterlegt für 40, 60 mm\)/.test(h)));
});
