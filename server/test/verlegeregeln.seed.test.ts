import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { berechneSystem } from "../../shared/verlegeplan/system/kern.ts";
import { PARAMETER_SCHLUESSEL } from "../../shared/verlegeplan/system/parameter.ts";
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

test("Seed STEICOfloor: Dehnungsfuge 5 bis 12 mm als Bereich (Randabstand, Wandabstand der Leisten), Beleg 2", () => {
  const r = lese().regeln.find((x) => x.material_ids.includes("steico-floor"));
  assert.ok(r);
  assert.deepEqual(r.randabstand_mm, { min: 5, max: 12 });
  for (const i of [0, 1]) assert.deepEqual(r.zubehoer[i]!.abstand_wand_mm, { min: 5, max: 12 });
  // Beleg 2 trägt alle drei Felder; sein Zitat nennt den Bereich.
  assert.match(String(r.belege[1]!.zitat), /5 bis 12mm Dehnungsfuge/);
  for (const feld of ["randabstand_mm", "zubehoer[0].abstand_wand_mm", "zubehoer[1].abstand_wand_mm"]) {
    assert.deepEqual(belegeFuerFeld(r, feld).map((t) => t.index), [1], feld);
  }

  // OHNE Voreinstellung: Randabstand und Wandabstand bleiben leer, der Bereich steht am Feld (nichts wird vorbelegt).
  const ohne = vorgabenAusRegel(r, null, { dicke_mm: 40 });
  for (const k of ["randabstand_mm", "leistenWandabstand_mm"] as const) {
    assert.ok(ohne.leer.includes(k), k);
    assert.equal(ohne.herkunft[k], "ohne Vorgabe");
    assert.equal(ohne.parameter[k], 0); // neutraler Rechenwert, keine Herstellerangabe
    assert.equal(bereichHerkunftText(ohne, k), "Hersteller: 5 bis 12 mm (Beleg 2)");
  }
  assert.ok(ohne.hinweise.includes("Randabstand ist leer – der Hersteller nennt 5 bis 12 mm (Beleg 2); bitte einen Wert wählen. Bis dahin wird mit 0 mm gerechnet."), ohne.hinweise.join(" | "));
  // Prüfgrenzen und Richtwert kommen auch ohne Voreinstellung aus der Regel, je mit Beleg.
  assert.deepEqual(ohne.grenzen?.randabstand_mm, [5, 12]);
  assert.deepEqual(ohne.grenzen?.leistenStossfuge_mm, [1, 5]);
  assert.equal(ohne.grenzen?.plattenVersatzMin_mm, 250);
  assert.equal(ohne.grenzen?.leistenVersatzMin_mm, 500);
  assert.equal(ohne.grenzen?.leistenWandabstandMin_mm, 5);
  assert.equal(ohne.grenzen?.leistenJeM2, 1.3);
  assert.deepEqual(ohne.grenzen?.quellen, {
    plattenVersatzMin_mm: "Hersteller (Beleg 1)",
    randabstand_mm: "Hersteller (Beleg 2)",
    leistenVersatzMin_mm: "Hersteller (Beleg 8)",
    leistenWandabstandMin_mm: "Hersteller (Beleg 2)",
    leistenStossfuge_mm: "Verlegeregel STEICOfloor, ohne Beleg",
    leistenJeM2: "Hersteller (Beleg 6)",
  });
  // Richtwert Leisten: 1,3 Stück/m² aus Beleg 6; der Widerspruch aus Beleg 7 wird mitgeführt.
  assert.equal(ohne.richtwert?.jeM2, 1.3);
  assert.equal(ohne.richtwert?.quelle, "Hersteller (Beleg 6)");
  assert.deepEqual(ohne.richtwert?.abweichend, ["Beleg 7: „Bedarf Verlegeleisten: ca. 2,45m/m2 Bodenfläche“"]);
  assert.deepEqual(ohne.meldungen, []);
});

test("Seed STEICOfloor mit eigener Voreinstellung: Vorrang gleich / Bereich; 40 mm rechnet weiter mit Randabstand 10 und Leisten-Wandabstand 10", () => {
  const r = lese().regeln.find((x) => x.material_ids.includes("steico-floor"));
  assert.ok(r);
  const v = vorgabenAusRegel(r, { voreinstellung: "steico40", eigene: {}, regelId: r.id }, { dicke_mm: 40 });
  // Bereich des Herstellers, eigener Wert darin: der eigene Wert bleibt.
  assert.equal(v.parameter.randabstand_mm, 10);
  assert.equal(herkunftText(v, "randabstand_mm"), "Eigene Voreinstellung, innerhalb der Herstellerangabe 5 bis 12 mm (Beleg 2)");
  assert.equal(v.parameter.leistenWandabstand_mm, 10);
  assert.equal(herkunftText(v, "leistenWandabstand_mm"), "Eigene Voreinstellung, innerhalb der Herstellerangabe 5 bis 12 mm (Beleg 2)");
  assert.equal(v.parameter.leistenStossfuge_mm, 3);
  assert.equal(herkunftText(v, "leistenStossfuge_mm"), "Eigene Voreinstellung, innerhalb der Herstellerangabe 1 bis 5 mm (ohne Beleg)");
  // Gleich und belegt: Hersteller (Beleg n).
  assert.equal(herkunftText(v, "plattenlaenge_mm"), "Hersteller (Beleg 3)");
  assert.equal(herkunftText(v, "plattenbreite_mm"), "Hersteller (Beleg 3)");
  assert.equal(herkunftText(v, "plattenVersatz_mm"), "Hersteller (Beleg 1)");
  assert.equal(herkunftText(v, "leistenbreite_mm"), "Hersteller (Beleg 5)");
  assert.equal(herkunftText(v, "leistenlaenge_mm"), "Hersteller (Beleg 5)");
  assert.equal(herkunftText(v, "leistenVersatz_mm"), "Hersteller (Beleg 8)");
  // Ohne Herstellerbeleg: eigene Voreinstellung bzw. Standard der App – nie "Hersteller".
  const eigen = ["kante", "mitLeisten", "plattenMindestlaenge_mm", "leistenMindestlaenge_mm", "reihenrichtung", "randreihenGleich", "ersteReihe_mm", "randreiheMindestbreite_mm"] as const;
  for (const k of eigen) assert.equal(herkunftText(v, k), "Eigene Voreinstellung", k);
  assert.equal(herkunftText(v, "saegeschnitt_mm"), "Standard der App");
  // Kein Widerspruch zur Regel, nichts leer, keine Meldung.
  assert.ok(!v.hinweise.some((h) => /gerechnet wird mit|weicht von der Verlegeregel ab|außerhalb/.test(h)), v.hinweise.join(" | "));
  assert.equal(v.leer.length, 0);
  assert.deepEqual(v.meldungen, []);
  // Richtwert und Prüfgrenzen kommen aus der Regel, nicht aus der Voreinstellung.
  assert.equal(v.richtwert?.quelle, "Hersteller (Beleg 6)");
  assert.equal(v.grenzen?.leistenWandabstandMin_mm, 5);
  assert.equal(v.grenzen?.quellen?.randabstand_mm, "Hersteller (Beleg 2)");
  // Nichts Sichtbares nennt die frühere Datei oder deren ungeprüften Vermerk.
  for (const t of [...v.hinweise, ...PARAMETER_SCHLUESSEL.map((k) => herkunftText(v, k)), v.grenzen?.quelle ?? "", ...Object.values(v.grenzen?.quellen ?? {})]) {
    assert.doesNotMatch(t, /planer|STEICO-Anleitung/i);
  }
  // Rechnet ohne Prüfhinweis zu Abständen, Fuge und Versatz; der Richtwert ist Fläche × 1,3.
  const e = berechneSystem(
    { punkte: [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }], hindernisse: [] },
    { ...v.parameter, optimieren: false, leistenOptimieren: false },
    v.grenzen,
  );
  assert.ok(e.ok);
  if (!e.ok) return;
  assert.ok(!e.hinweise.some((h) => /Randabstand|Stirnfuge|Wandabstand|Stoßversatz kleiner/.test(h)), e.hinweise.join(" | "));
  assert.equal(e.leistenRichtwert, 16); // ⌈12 m² × 1,3⌉

  // 60 mm mit der 60er-Voreinstellung: Deckmaß je Dicke gleich und belegt.
  const v60 = vorgabenAusRegel(r, "steico60", { dicke_mm: 60 });
  assert.equal(v60.parameter.plattenlaenge_mm, 1183);
  assert.match(herkunftText(v60, "plattenlaenge_mm"), /^Hersteller \(Beleg \d+\)$/);
  assert.equal(v60.parameter.randabstand_mm, 10);
  // Falsche Voreinstellung zur Dicke (40er auf 60 mm): Das belegte Deckmaß des Herstellers geht vor, die Abweichung steht da.
  const falsch = vorgabenAusRegel(r, "steico40", { dicke_mm: 60 });
  assert.equal(falsch.parameter.plattenlaenge_mm, 1183);
  assert.equal(falsch.parameter.plattenbreite_mm, 363);
  assert.ok(falsch.hinweise.some((h) => /^Plattenlänge \(Deckmaß\): eigene Voreinstellung 1186 mm, Hersteller 1183 mm \(Beleg \d+\) – gerechnet wird mit 1183 mm\.$/.test(h)), falsch.hinweise.join(" | "));
});
