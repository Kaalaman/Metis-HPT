import assert from "node:assert/strict";
import { test } from "node:test";
import { abstandZumRand, punktInPolygon, type Vec } from "../../shared/sketch/geometry.ts";
import type { WandBezug } from "../../shared/sketch/model.ts";
import { erkenneRaeume, seiteFuerInnenraum } from "../../shared/sketch/rooms.ts";
import { applyOps, fromElements, linieAnlegen, linieTeilen, oeffnungSetzen, raumBenennen, wandKetteAnlegen, type OeffnungEingabe, type Sketch } from "../../shared/sketch/sketch.ts";
import { wandKoerper } from "../../shared/sketch/walls.ts";
import { waehle } from "../src/drei/auswahl.ts";
import { flaecheninhalt } from "../src/drei/bau.ts";
import { passeEin } from "../src/drei/kamera.ts";
import { baueNetz, strahlTreffer, verdeckt } from "../src/drei/netz.ts";
import { projiziere, sichtVon } from "../src/drei/projektion.ts";
import type { V3 } from "../src/drei/typen.ts";
import { baueGrundrissSzene } from "../src/views/grundriss/drei.ts";

// Nur künstliche Testwerte.

const G = "g1";
const BILD = { b: 900, h: 600 };
const GESCHOSS = { id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } };

/**
 * Rechteckhaus 10 × 8 m (lichte Maße, Außenwände 30 cm nach außen) mit Innenwänden (12 cm):
 * senkrecht bei x = 600 (drei Stücke), waagrecht links bei y = 450, rechts bei y = 300.
 * Vier Räume, drei Innentüren, eine Haustür in der vorderen Wand (y = 800), zwei Fenster.
 */
function haus() {
  let s: Sketch = fromElements([GESCHOSS], G);
  const tu = <T extends { ops: Parameters<typeof applyOps>[1] }>(r: T | undefined): T => {
    assert.ok(r);
    s = applyOps(s, r.ops);
    return r;
  };
  const ecken = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }];
  const kette = tu(wandKetteAnlegen(s, ecken, { dicke_cm: 30, bezug: "innen", seite: seiteFuerInnenraum(ecken) }, { schliessen: true }));
  const [oben, rechts, vorn, links] = kette.linieIds as [string, string, string, string];
  const innen = { dicke_cm: 12, bezug: "achse", seite: 1 } as const;
  const t1 = tu(linieTeilen(s, oben, { x: 600, y: 0 }));
  const t2 = tu(linieTeilen(s, vorn, { x: 600, y: 800 }));
  const v = tu(linieAnlegen(s, { a: { id: t1.punktId }, b: { id: t2.punktId }, art: "wand", wand: innen }));
  const v1 = tu(linieTeilen(s, v.linieId, { x: 600, y: 300 }));
  const v2 = tu(linieTeilen(s, v1.neueLinieId, { x: 600, y: 450 }));
  const t3 = tu(linieTeilen(s, links, { x: 0, y: 450 }));
  const hl = tu(linieAnlegen(s, { a: { id: t3.punktId }, b: { id: v2.punktId }, art: "wand", wand: innen }));
  const t4 = tu(linieTeilen(s, rechts, { x: 1000, y: 300 }));
  const hr = tu(linieAnlegen(s, { a: { id: v1.punktId }, b: { id: t4.punktId }, art: "wand", wand: innen }));
  const setze = (e: OeffnungEingabe): string => tu(oeffnungSetzen(s, e)).id;
  // `vorn` läuft von (1000,800) nach (600,800): Haustür von x = 850 bis 750.
  const haustuer = setze({ wandId: vorn, art: "tuer", abstand_cm: 150, breite_cm: 100, hoehe_cm: 210, bruestung_cm: null });
  // Innentür in der waagrechten Wand links (y = 450): x = 250 … 340
  const tuerInnen = setze({ wandId: hl.linieId, art: "tuer", abstand_cm: 250, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null });
  setze({ wandId: v2.neueLinieId, art: "tuer", abstand_cm: 120, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null });
  setze({ wandId: v.linieId, art: "tuer", abstand_cm: 100, breite_cm: 90, hoehe_cm: 200, bruestung_cm: null });
  setze({ wandId: oben, art: "fenster", abstand_cm: 200, breite_cm: 160, hoehe_cm: 120, bruestung_cm: 90, aufschlag: 0 });
  for (const r of erkenneRaeume(s)) {
    const p = r.labelPunkt;
    const name = p.x < 600 ? (p.y < 450 ? "Wohnzimmer" : "Esszimmer") : p.y < 300 ? "Arbeitszimmer" : "Schlafzimmer";
    tu(raumBenennen(s, { wandIds: r.wandIds, anker: p }, name));
  }
  // Wand-ids nach Lage: vordere Außenwand links/rechts der Teilung, Innenwände
  return { skizze: s as Sketch, vornRechts: vorn, vornLinks: t2.neueLinieId, innenLinks: hl.linieId, innenRechts: hr.linieId, haustuer, tuerInnen };
}

test("Haus: Böden sind ganze Raumflächen auf z = 0, Namen stehen im Raum", () => {
  const h = haus();
  const sz = baueGrundrissSzene({ skizze: h.skizze, geschosshoehe_cm: 250 });
  const raeume = erkenneRaeume(h.skizze);
  assert.equal(raeume.length, 4);
  const namen = sz.marken.filter((m) => m.radius_px === 0);
  assert.deepEqual(namen.map((m) => m.text).sort(), ["Arbeitszimmer", "Esszimmer", "Schlafzimmer", "Wohnzimmer"]);
  for (const m of namen) {
    const boden = sz.flaechen.filter((f) => f.id === m.id);
    assert.equal(boden.length, 1, `ein Boden für ${m.text}`);
    const f = boden[0]!;
    assert.ok(f.punkte.every((p) => p.z === 0));
    assert.equal(f.deckkraft, undefined);
    const raum = raeume.find((r) => punktInPolygon({ x: m.ort.x, y: m.ort.y }, r.innenPolygon))!;
    assert.ok(raum, `${m.text} steht in einem Raum`);
    assert.ok(Math.abs(flaecheninhalt(f) - raum.flaeche_m2 * 10_000) < 1, `Boden ${m.text}: ${flaecheninhalt(f)} cm²`);
    // Der Name steht mittig: mindestens 1 m von jeder Wand entfernt (alle Räume sind über 2,8 m breit).
    assert.ok(abstandZumRand({ x: m.ort.x, y: m.ort.y }, raum.innenPolygon) > 100, `${m.text} steht am Rand`);
    assert.equal(m.ort.z, 0);
  }
  // Das Netz enthält jeden Boden vollständig (Dreiecke decken die ganze Fläche).
  const netz = baueNetz(sz);
  for (const nf of netz.flaechen) {
    let a = 0;
    const o = netz.orte;
    for (let i = nf.ab * 9; i < (nf.ab + nf.anzahl) * 9; i += 9) {
      const ux = o[i + 3]! - o[i]!;
      const uy = o[i + 4]! - o[i + 1]!;
      const uz = o[i + 5]! - o[i + 2]!;
      const vx = o[i + 6]! - o[i]!;
      const vy = o[i + 7]! - o[i + 1]!;
      const vz = o[i + 8]! - o[i + 2]!;
      a += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    }
    assert.ok(Math.abs(a - flaecheninhalt(nf.f)) < 1e-6 * Math.max(1, a), `Fläche ${nf.id}: Dreiecke ${a}, Vieleck ${flaecheninhalt(nf.f)}`);
  }
});

test("Haus, Tiefe je Bildpunkt: Raummitte zeigt den Boden, vordere Außenwand verdeckt die Innenwand, durch die Tür geht der Blick", () => {
  const h = haus();
  const sz = baueGrundrissSzene({ skizze: h.skizze, geschosshoehe_cm: 250 });
  const netz = baueNetz(sz);
  const strahl = (auge: V3, ziel: V3) => strahlTreffer(netz, auge, { x: ziel.x - auge.x, y: ziel.y - auge.y, z: ziel.z - auge.z });

  // 1. Schräg von oben (steil genug, dass keine Wand die Raummitte verdeckt): Der Strahl durch die
  //    projizierte Raummitte trifft zuerst den Boden dieses Raums – aus allen vier Schrägrichtungen.
  for (const az of [120, 60, 300, 240]) {
    const sicht = sichtVon(passeEin(netz.box, BILD, az, 70), BILD);
    for (const m of sz.marken.filter((x) => x.radius_px === 0)) {
      const p = projiziere(sicht, m.ort)!;
      // Ohne die Namensmarken (die an dieser Stelle selbst zu fassen wären): vorn liegt der Boden.
      const t = waehle({ ...netz, marken: [] }, sicht, p.x, p.y);
      assert.equal(t?.art, "flaeche");
      assert.equal(t?.id, m.id, `${m.text} bei Azimut ${az}: vorn liegt ${t?.id}`);
      assert.equal(waehle(netz, sicht, p.x, p.y)?.id, m.id);
      const s = strahl(sicht.auge, m.ort)!;
      assert.equal(s.flaeche.id, m.id);
      assert.ok(Math.abs(s.t - 1) < 1e-9 && Math.abs(s.flaeche.nz) === 1, "Treffer auf dem Boden (z = 0)");
      assert.equal(verdeckt(netz, sicht.auge, m.ort), false, `Name ${m.text} ist sichtbar`);
    }
  }

  // 2. Flacher Blick von vorn links (Startansicht): Ein Strahl auf die vordere Außenwand trifft
  //    diese – nicht die Innenwand dahinter und nicht den Boden.
  const sicht = sichtVon(passeEin(netz.box, BILD), BILD);
  const aussen: V3 = { x: 300, y: 830, z: 125 };
  const s2 = strahl(sicht.auge, aussen)!;
  assert.equal(s2.flaeche.id, h.vornLinks);
  assert.ok(Math.abs(s2.t - 1) < 1e-9);
  const b2 = projiziere(sicht, aussen)!;
  assert.equal(waehle(netz, sicht, b2.x, b2.y)?.id, h.vornLinks);
  // Flach von vorn: Hinter der Außenwand läge auf demselben Strahl die Innenwand (y = 450).
  const flach: V3 = { x: 150, y: 2000, z: 200 };
  const ziel: V3 = { x: 150, y: 830, z: 125 };
  assert.equal(strahl(flach, ziel)?.flaeche.id, h.vornLinks);
  const dahinter = strahlTreffer(netz, flach, { x: 0, y: ziel.y - flach.y, z: ziel.z - flach.z }, (f) => f.id === h.innenLinks);
  assert.ok(dahinter && dahinter.t > 1, "die Innenwand liegt auf demselben Strahl weiter hinten");
  // Der Boden des Esszimmers ist von dort aus an dieser Stelle verdeckt.
  assert.equal(verdeckt(netz, sicht.auge, { x: 300, y: 700, z: 0 }), true);

  // 3. Waagrecht von vorn durch die Haustür (x = 750 … 850, bis 210 cm): Der Strahl trifft die Wand nicht.
  const vorHaus: V3 = { x: 800, y: 1500, z: 100 };
  const durch = strahl(vorHaus, { x: 800, y: 815, z: 100 })!;
  assert.notEqual(durch.flaeche.id, h.vornRechts, "die Öffnung ist ausgespart");
  assert.ok(durch.t > 1, "erster Treffer liegt hinter der Wand");
  // … neben der Tür und über dem Sturz dagegen schon.
  assert.equal(strahl({ ...vorHaus, x: 900 }, { x: 900, y: 815, z: 100 })?.flaeche.id, h.vornRechts);
  assert.equal(strahl({ ...vorHaus, z: 230 }, { x: 800, y: 815, z: 230 })?.flaeche.id, h.vornRechts);
  // Schräg von oben in die Türöffnung: zuerst die Schwelle (Fläche der Tür auf z = 0), nicht die Wand.
  const schwelle = strahl({ x: 800, y: 1000, z: 150 }, { x: 800, y: 815, z: 0 })!;
  assert.equal(schwelle.flaeche.id, h.haustuer);
  assert.ok(Math.abs(schwelle.t - 1) < 1e-9);
  // Innentür (x = 250 … 340 in der Wand y = 450): Blick vom Esszimmer ins Wohnzimmer
  const innen = strahl({ x: 295, y: 700, z: 100 }, { x: 295, y: 450, z: 100 })!;
  assert.notEqual(innen.flaeche.id, h.innenLinks);
  assert.ok(innen.t > 1);
  assert.equal(strahl({ x: 100, y: 700, z: 100 }, { x: 100, y: 450, z: 100 })?.flaeche.id, h.innenLinks);
});

test("Haus: Wandkörper überlappen sich nicht, Seitenflächen folgen den Körperkanten, Oberkanten an Ecken gleich", () => {
  const h = haus();
  const koerper = [...wandKoerper(h.skizze).values()];
  let doppelt = 0;
  for (let x = -29; x < 1030; x += 3.7) {
    for (let y = -29; y < 830; y += 3.3) {
      const p = { x, y };
      if (koerper.filter((k) => punktInPolygon(p, k.polygon) && abstandZumRand(p, k.polygon) > 0.05).length > 1) doppelt++;
    }
  }
  assert.equal(doppelt, 0, "Rasterpunkte in mehr als einem Wandkörper");
  const sz = baueGrundrissSzene({ skizze: h.skizze, geschosshoehe_cm: 250 });
  for (const k of koerper) {
    const fs = sz.flaechen.filter((f) => f.id === k.id);
    assert.ok(fs.length >= 3);
    for (const f of fs) {
      for (const p of f.punkte) {
        assert.ok(abstandZumRand({ x: p.x, y: p.y }, k.polygon) < 1e-6, `Punkt ${p.x}/${p.y} der Wand ${k.id} liegt nicht auf dem Rand ihres Körpers`);
        assert.ok(p.z === 0 || p.z === 250, `Höhe ${p.z}`);
      }
    }
    // Zwei Seitenflächen über (fast) die ganze Wandlänge – auch wenn bei Bezug „innen“ eine
    // Körperecke mit dem Wandende zusammenfällt.
    const lang = Math.hypot(k.b.x - k.a.x, k.b.y - k.a.y);
    const seiten = fs.filter((f) => f.punkte.some((p) => p.z === 0) && Math.hypot(f.punkte[1]!.x - f.punkte[0]!.x, f.punkte[1]!.y - f.punkte[0]!.y) > lang - 40);
    assert.equal(seiten.length, 2, `Seitenflächen der Wand ${k.id}`);
    // Der Deckel hat genau den Grundriss des Körpers.
    const deckel = fs.filter((f) => f.punkte.every((p) => p.z === 250));
    assert.equal(deckel.length, 1);
    assert.deepEqual(deckel[0]!.punkte.map((p) => [p.x, p.y]), k.polygon.map((p) => [p.x, p.y]));
  }
});

// ---------------------------------------------------------------- Öffnungen in allen Lagen

type El = { id: string; type: string; data: unknown };

/** Rechteck 400 × 300 (Wände in alle vier Richtungen) mit einer Öffnung je Wand. */
function raumMitOeffnungen(seite: 1 | -1, bezug: WandBezug, umlauf: "im" | "gegen", abstand: number, art: "tuer" | "fenster"): El[] {
  const ecken: [number, number][] = [[0, 0], [400, 0], [400, 300], [0, 300]];
  if (umlauf === "gegen") ecken.reverse();
  const els: El[] = [GESCHOSS];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({ id: `w${i + 1}`, type: "linie", data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 24, bezug, hoehe_cm: null, seite } } });
    els.push({
      id: `o${i + 1}`,
      type: "oeffnung",
      data: { geschossId: G, wandId: `w${i + 1}`, art, abstand_cm: abstand, breite_cm: 90, hoehe_cm: art === "tuer" ? 200 : 120, bruestung_cm: art === "tuer" ? null : 90, aufschlag: art === "tuer" ? seite : 0 },
    });
  }
  return els;
}

test("Öffnungen: alle Flächen liegen im Wandkörper – vier Richtungen, beide Seiten, alle Bezüge, auch am Wandende", () => {
  let geprueft = 0;
  for (const seite of [1, -1] as const) {
    for (const bezug of ["innen", "achse", "aussen"] as const) {
      for (const umlauf of ["im", "gegen"] as const) {
        // 0 = am Wandanfang (in der Gehrung), 100 = mittig, 1000 = wird ans Wandende geschoben
        for (const abstand of [0, 3, 100, 1000]) {
          for (const art of ["tuer", "fenster"] as const) {
            const els = raumMitOeffnungen(seite, bezug, umlauf, abstand, art);
            const skizze = fromElements(els, G);
            const koerper = wandKoerper(skizze);
            const sz = baueGrundrissSzene({ skizze, geschosshoehe_cm: 250 });
            const lage = `seite ${seite}, Bezug ${bezug}, Umlauf ${umlauf}, Abstand ${abstand}, ${art}`;
            assert.deepEqual(sz.oeffnungenOhneHoehe, [], lage);
            for (let i = 1; i <= 4; i++) {
              const poly = koerper.get(`w${i}`)!.polygon;
              const fs = sz.flaechen.filter((f) => f.id === `o${i}`);
              // zwei Laibungen, unten (Schwelle/Brüstung), Sturz, beim Fenster die Scheibe
              assert.equal(fs.length, art === "tuer" ? 4 : 5, `Flächen der Öffnung o${i}: ${lage}`);
              for (const f of fs) {
                for (const p of f.punkte) {
                  const q: Vec = { x: p.x, y: p.y };
                  assert.ok(punktInPolygon(q, poly) || abstandZumRand(q, poly) < 1e-6, `Punkt ${p.x}/${p.y} der Öffnung o${i} liegt außerhalb der Wand (${lage})`);
                  assert.ok(p.z >= (art === "tuer" ? 0 : 90) - 1e-9 && p.z <= (art === "tuer" ? 200 : 210) + 1e-9, `Höhe ${p.z} (${lage})`);
                  geprueft++;
                }
                // Jede Fläche steht senkrecht oder liegt waagrecht – nichts ist verdreht.
                const zs = f.punkte.map((p) => p.z);
                const waagrecht = Math.max(...zs) - Math.min(...zs) < 1e-9;
                const xs = f.punkte.map((p) => p.x);
                const ys = f.punkte.map((p) => p.y);
                const senkrecht = Math.max(...xs) - Math.min(...xs) < 1e-9 || Math.max(...ys) - Math.min(...ys) < 1e-9;
                assert.ok(waagrecht || senkrecht, `schiefe Fläche an o${i} (${lage})`);
              }
              // Die Aussparung in beiden Wandseiten deckt sich mit den Laibungen.
              const seiten = sz.flaechen.filter((f) => f.id === `w${i}` && f.loecher?.length);
              assert.equal(seiten.length, 2, `Aussparung in beiden Wandseiten von w${i} (${lage})`);
              const ecken = fs.flatMap((f) => f.punkte);
              for (const sf of seiten) {
                for (const p of sf.loecher![0]!) {
                  assert.ok(ecken.some((e) => Math.abs(e.x - p.x) < 1e-6 && Math.abs(e.y - p.y) < 1e-6 && Math.abs(e.z - p.z) < 1e-6), `Lochecke ${p.x}/${p.y}/${p.z} ohne Laibung (${lage})`);
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(geprueft > 3000);
});

test("Öffnung ohne Höhe am Wandende: auch der Markierungsstreifen bleibt an der Wand", () => {
  for (const bezug of ["innen", "achse", "aussen"] as const) {
    const els = raumMitOeffnungen(-1, bezug, "im", 0, "tuer").map((e) => (e.type === "oeffnung" ? { ...e, data: { ...(e.data as object), hoehe_cm: null } } : e));
    const skizze = fromElements(els, G);
    const koerper = wandKoerper(skizze);
    const sz = baueGrundrissSzene({ skizze, geschosshoehe_cm: 250 });
    assert.equal(sz.oeffnungenOhneHoehe.length, 4);
    for (let i = 1; i <= 4; i++) {
      const poly = koerper.get(`w${i}`)!.polygon;
      for (const f of sz.flaechen.filter((x) => x.id === `o${i}`)) {
        // 0,5 cm vor der Wandfläche, sonst innerhalb des Körpers
        for (const p of f.punkte) assert.ok(punktInPolygon({ x: p.x, y: p.y }, poly) || abstandZumRand({ x: p.x, y: p.y }, poly) < 0.5 + 1e-6, `Streifen bei ${p.x}/${p.y} (${bezug})`);
      }
    }
  }
});
