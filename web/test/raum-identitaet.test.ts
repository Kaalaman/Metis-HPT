import assert from "node:assert/strict";
import { test } from "node:test";
import type { ElementOp } from "../../shared/element.ts";
import type { WandStand } from "../../shared/raum/erben.ts";
import { raumIdentitaetOps, wendeOpsAn } from "../../shared/raum/identitaet.ts";
import type { FlaecheData } from "../../shared/raum/model.ts";
import { raumIdAusSchluessel } from "../../shared/sketch/rooms.ts";
import { fromElements, linieAnlegen, linieTeilen, loeschen, punktVerschieben } from "../../shared/sketch/sketch.ts";
import {
  berechneRaeume,
  berechneRaumStand,
  erbOps,
  flaecheElementId,
  merkeWandStaende,
  raumDatenElementId,
  raumElementOps,
  type RaumInfo,
} from "../src/modell/raumdaten.ts";
import { flaecheDatenMit, flaecheDatenOhnePruefmarke, raumDatenMit, verwaistText } from "../src/views/raeume/logik.ts";
import { alteAdresse, KEIN_ORT } from "../src/views/raeume/pfad.ts";

// Nur künstliche Testwerte.

type El = { id: string; type: string; data: unknown };
const G = "g1";
const ALT = "w1|w2|w3|w4";

/** Rechteckraum 400 × 300, Höhe 250, im Uhrzeigersinn: w1 oben, w2 rechts, w3 unten, w4 links. */
function rechteckraum(): El[] {
  const ecken = [
    [0, 0],
    [400, 0],
    [400, 300],
    [0, 300],
  ] as const;
  const els: El[] = [{ id: G, type: "geschoss", data: { name: "Testgeschoss", kuerzel: "T", reihenfolge: 0, hoehe_cm: 250 } }];
  ecken.forEach(([x, y], i) => els.push({ id: `p${i + 1}`, type: "punkt", data: { geschossId: G, x, y } }));
  for (let i = 0; i < 4; i++) {
    els.push({
      id: `w${i + 1}`,
      type: "linie",
      data: { geschossId: G, a: `p${i + 1}`, b: `p${((i + 1) % 4) + 1}`, art: "wand", wand: { dicke_cm: 20, hoehe_cm: null, bezug: "innen", seite: -1 } },
    });
  }
  return els;
}

const rechteckA = (x0: number, y0: number, b: number, h: number): { x: number; y: number }[] => [
  { x: x0, y: y0 },
  { x: x0 + b, y: y0 },
  { x: x0 + b, y: y0 + h },
  { x: x0, y: y0 + h },
];

/** Ein Lauf der Raumpflege wie in raumdaten.ts: Übernahme + Nachführen, dann Erben gegen den gemerkten Stand. */
function pflege(els: readonly El[], merk: Map<string, readonly WandStand[]>): { els: El[]; ops: ElementOp[] } {
  const ops = raumIdentitaetOps(els);
  const raeume = berechneRaeume(els);
  ops.push(...erbOps(merk, raeume));
  merkeWandStaende(merk, raeume);
  return { els: wendeOpsAn(els, ops), ops };
}

/** Pflege laufen lassen, bis nichts mehr zu tun ist (höchstens drei Läufe). */
function beruhige(els: readonly El[], merk: Map<string, readonly WandStand[]>): El[] {
  let stand = [...els];
  for (let i = 0; i < 3; i++) {
    const r = pflege(stand, merk);
    stand = r.els;
    if (r.ops.length === 0) return stand;
  }
  assert.fail("Die Raumpflege kommt nicht zur Ruhe.");
}

/** Wie die Räume-Ansicht speichert: Raum-Element (falls nötig) und die Festlegung in einem Schritt. */
function mitAufbau(els: readonly El[], r: RaumInfo, flaecheKey: string, teil: Partial<Pick<FlaecheData, "aufbauId" | "aussparungen" | "verlegeplaene">>): El[] {
  const f = r.flaechen.find((x) => x.flaecheKey === flaecheKey)!;
  return wendeOpsAn(els, [...raumElementOps(r), { op: "put", id: f.element?.id ?? flaecheElementId(G, r.raumKey, flaecheKey), type: "flaeche", data: flaecheDatenMit(f, teil) }]);
}

/** Raum mit Höhe 230, Boden- und Wandaufbau (an w1 mit Aussparung und Plan), gespeichert im neuen Modell. */
function eingerichtet(): { els: El[]; id: string; merk: Map<string, readonly WandStand[]> } {
  let els = rechteckraum();
  let r = berechneRaeume(els)[0]!;
  const id = r.raumKey;
  assert.equal(id, raumIdAusSchluessel(G, ALT));
  els = wendeOpsAn(els, [...raumElementOps(r), { op: "put", id: raumDatenElementId(G, id), type: "raum_daten", data: raumDatenMit(r, { hoehe_cm: 230 }) }]);
  r = berechneRaeume(els)[0]!;
  els = mitAufbau(els, r, "boden", { aufbauId: "a-boden" });
  r = berechneRaeume(els)[0]!;
  els = mitAufbau(els, r, "wand:w1", {
    aufbauId: "a-wand",
    aussparungen: [
      { id: "li", name: "Nische links", punkte: rechteckA(20, 100, 60, 50) },
      { id: "re", name: "Nische rechts", punkte: rechteckA(300, 100, 50, 50) },
    ],
    verlegeplaene: { "0": { art: "platten", materialId: "m1", formatQuelle: "eigen", einstellungen: { l_mm: 600, b_mm: 300, start: { x: 250, y: 30 } } } },
  });
  const merk = new Map<string, readonly WandStand[]>();
  els = beruhige(els, merk);
  return { els, id, merk };
}

const flaecheVon = (r: RaumInfo, key: string) => {
  const f = r.flaechen.find((x) => x.flaecheKey === key);
  assert.ok(f, `Fläche ${key} fehlt`);
  return f;
};
const zaehler = (): (() => string) => {
  let n = 0;
  return () => `n${++n}`;
};
const zaehler2 = (): (() => string) => {
  let n = 0;
  return () => `z${++n}`;
};

test("erste Festlegung legt das Raum-Element mit der Raum-id an; die id bleibt dabei gleich", () => {
  const { els, id } = eingerichtet();
  const r = berechneRaeume(els)[0]!;
  assert.equal(r.raumKey, id);
  assert.equal(r.raumElementId, id);
  assert.equal(r.hoehe_cm, 230);
  assert.equal(flaecheVon(r, "boden").aufbauId, "a-boden");
  assert.equal(flaecheVon(r, "wand:w1").aufbauId, "a-wand");
  // Ein zweiter Client, der gleichzeitig dasselbe anlegt, erzeugt dieselben Element-ids.
  assert.equal(flaecheVon(r, "boden").element?.id, flaecheElementId(G, id, "boden"));
  assert.equal(r.daten?.id, raumDatenElementId(G, id));
  assert.deepEqual(raumElementOps(r), []);
});

test("Wand geteilt: Raum behält Höhe und Aufbauten; beide Wandstücke erben und sind zu prüfen", () => {
  const { els: start, id, merk } = eingerichtet();
  const t = linieTeilen(fromElements(start, G), "w1", 0.5, { neueId: zaehler() })!;
  const els = beruhige(wendeOpsAn(start, t.ops), merk);
  const stand = berechneRaumStand(els);
  assert.equal(stand.raeume.length, 1);
  assert.deepEqual(stand.verwaist, []);
  const r = stand.raeume[0]!;
  assert.equal(r.raumKey, id);
  assert.equal(r.hoehe_cm, 230);
  assert.equal(flaecheVon(r, "boden").aufbauId, "a-boden");
  assert.equal(flaecheVon(r, "boden").neuPruefen, false);
  const a = flaecheVon(r, "wand:w1");
  const b = flaecheVon(r, `wand:${t.neueLinieId}`);
  for (const f of [a, b]) {
    assert.equal(f.aufbauId, "a-wand");
    assert.equal(f.neuPruefen, true);
    assert.ok(f.element?.data.verlegeplaene?.["0"]);
  }
  // Linkes Stück 0…200: Nische links; rechtes Stück 200…400: Nische rechts um 200 gerückt, Startpunkt 250 → 50.
  assert.deepEqual(a.element!.data.aussparungen.map((x) => x.id), ["li"]);
  assert.deepEqual(b.element!.data.aussparungen.map((x) => x.id), ["re"]);
  assert.deepEqual(b.element!.data.aussparungen[0]!.punkte, rechteckA(100, 100, 50, 50));
  assert.deepEqual((b.element!.data.verlegeplaene!["0"] as { einstellungen: { start: unknown } }).einstellungen.start, { x: 50, y: 30 });
  assert.deepEqual((a.element!.data.verlegeplaene!["0"] as { einstellungen: { start: unknown } }).einstellungen.start, { x: 0, y: 0 });
  assert.equal(b.element!.id, flaecheElementId(G, id, `wand:${t.neueLinieId}`));
  // Nettofläche des rechten Stücks: 2,00 × 2,30 − 0,50 × 0,50.
  assert.ok(Math.abs(b.netto_m2 - (2 * 2.3 - 0.25)) < 1e-6);
  // "geprüft" nimmt nur die Marke weg.
  const ohne = flaecheDatenOhnePruefmarke(b.element!.data);
  assert.equal("neuPruefen" in ohne, false);
  assert.equal(ohne.aufbauId, "a-wand");
  // Noch ein Lauf: nichts mehr zu tun.
  assert.deepEqual(pflege(els, merk).ops, []);
});

test("Ecke verschoben und Punkt eingefügt ohne Formänderung: gleiche Raum-id, nichts wird markiert", () => {
  const { els: start, id, merk } = eingerichtet();
  let els = wendeOpsAn(start, punktVerschieben(fromElements(start, G), "p3", 500, 350));
  els = beruhige(els, merk);
  const r = berechneRaeume(els)[0]!;
  assert.equal(r.raumKey, id);
  assert.equal(flaecheVon(r, "wand:w1").aufbauId, "a-wand");
  assert.equal(r.flaechen.some((f) => f.neuPruefen), false);
  assert.equal(flaecheVon(r, "wand:w1").element!.data.aussparungen.length, 2);
});

test("Raum durch neue Wand geteilt: der Teil mit dem Anker behält die Daten, der andere ist neu", () => {
  const { els: start, id, merk } = eingerichtet();
  // Trennwand bei x = 100: links 100 breit (neu), rechts 300 breit (dort liegt der Anker bei x ≈ 200).
  const l = linieAnlegen(fromElements(start, G), { a: { x: 100, y: 0 }, b: { x: 100, y: 300 }, art: "wand", wand: { dicke_cm: 10, bezug: "achse" } }, { neueId: zaehler() });
  const els = beruhige(wendeOpsAn(start, l.ops), merk);
  const stand = berechneRaumStand(els);
  assert.equal(stand.raeume.length, 2);
  assert.deepEqual(stand.verwaist, []);
  const alt = stand.raeume.find((r) => r.raumKey === id)!;
  const neu = stand.raeume.find((r) => r.raumKey !== id)!;
  assert.ok(alt && neu);
  assert.ok(alt.flaeche_m2 > neu.flaeche_m2);
  assert.equal(alt.hoehe_cm, 230);
  assert.equal(flaecheVon(alt, "boden").aufbauId, "a-boden");
  // Der neue Raum hat nichts: Geschosshöhe, kein Aufbau, kein Raum-Element.
  assert.equal(neu.raumElementId, null);
  assert.equal(neu.hoehe_cm, 250);
  assert.equal(neu.flaechen.every((f) => f.aufbauId == null && f.element == null), true);
  // Die obere Wand des alten Raums ist kürzer geworden (ab 105 statt 0): umgerechnet und zu prüfen.
  const w1 = flaecheVon(alt, "wand:w1");
  assert.equal(w1.aufbauId, "a-wand");
  assert.equal(w1.neuPruefen, true);
  // Nische rechts 300…350 → 195…245; die Nische links (20…80) liegt jetzt im anderen Raum.
  assert.deepEqual(w1.element!.data.aussparungen.map((x) => x.id), ["re"]);
  assert.deepEqual(w1.element!.data.aussparungen[0]!.punkte, rechteckA(195, 100, 50, 50));
});

test("zwei Räume verschmelzen: einer bleibt, die Daten des anderen bleiben verwaist erhalten und werden gemeldet", () => {
  // Zwei eingerichtete Räume: erst teilen, dann dem neuen Teil einen Namen und einen Aufbau geben.
  const { els: start, id, merk } = eingerichtet();
  const l = linieAnlegen(fromElements(start, G), { a: { x: 100, y: 0 }, b: { x: 100, y: 300 }, art: "wand" }, { neueId: zaehler() });
  let els = beruhige(wendeOpsAn(start, l.ops), merk);
  let neu = berechneRaeume(els).find((r) => r.raumKey !== id)!;
  const neuId = neu.raumKey;
  els = wendeOpsAn(els, [{ op: "put", id: neuId, type: "raum", data: { geschossId: G, name: "Abstellraum", wandIds: [...neu.wandIds], anker: neu.anker } }]);
  neu = berechneRaeume(els).find((r) => r.raumKey === neuId)!;
  assert.equal(neu.name, "Abstellraum");
  els = beruhige(mitAufbau(els, neu, "boden", { aufbauId: "a-abstell" }), merk);
  const vorher = els.length;
  // Trennwand löschen.
  els = beruhige(wendeOpsAn(els, loeschen(fromElements(els, G), [l.linieId])), merk);
  const stand = berechneRaumStand(els);
  assert.equal(stand.raeume.length, 1);
  assert.equal(stand.verwaist.length, 1);
  const bleibt = stand.raeume[0]!;
  const weg = stand.verwaist[0]!;
  // Beide Anker liegen im Raum, beide haben 3 von 5 Wänden gemeinsam: Gleichstand → der benannte Raum bleibt.
  assert.equal(bleibt.raumKey, neuId);
  assert.equal(bleibt.name, "Abstellraum");
  assert.equal(flaecheVon(bleibt, "boden").aufbauId, "a-abstell");
  // Der andere ist verwaist: gemeldet mit allem, was an ihm hängt.
  assert.equal(weg.raumKey, id);
  assert.equal(weg.hatRaumDaten, true);
  assert.equal(weg.flaechen, 2);
  assert.equal(weg.mitAufbau, 2);
  assert.equal(weg.plaene, 1);
  assert.equal(verwaistText(weg), "Höhe/Decke, 2 Flächen (2 mit Aufbau), 1 Verlegeplan");
  // Nichts gelöscht: alle Elemente des verwaisten Raums sind noch da, unverändert.
  for (const eid of weg.elementIds) assert.ok(els.some((e) => e.id === eid), `Element ${eid} fehlt`);
  assert.equal(weg.elementIds.length, 4);
  assert.ok(els.length >= vorher - 3); // nur die Trennwand (und ggf. ihre zwei Punkte) fehlt
  // Trennwand wieder zeichnen: beide Räume haben ihre Daten zurück.
  const l2 = linieAnlegen(fromElements(els, G), { a: { x: 100, y: 0 }, b: { x: 100, y: 300 }, art: "wand" }, { neueId: zaehler2() });
  els = beruhige(wendeOpsAn(els, l2.ops), merk);
  const wieder = berechneRaumStand(els);
  assert.deepEqual(wieder.verwaist, []);
  const abstell = wieder.raeume.find((r) => r.raumKey === neuId)!;
  assert.equal(abstell.name, "Abstellraum");
  assert.equal(flaecheVon(abstell, "boden").aufbauId, "a-abstell");
  assert.ok(abstell.flaeche_m2 < 4);
  const gross = wieder.raeume.find((r) => r.raumKey === id)!;
  assert.equal(gross.hoehe_cm, 230);
  assert.equal(flaecheVon(gross, "boden").aufbauId, "a-boden");
  assert.equal(flaecheVon(gross, "wand:w1").aufbauId, "a-wand");
});

test("Raum verschwindet vorübergehend: Daten verwaist gemeldet, nach dem Schließen wieder da", () => {
  const { els: start, id, merk } = eingerichtet();
  let els = beruhige(wendeOpsAn(start, loeschen(fromElements(start, G), ["w2"])), merk);
  const offen = berechneRaumStand(els);
  assert.deepEqual(offen.raeume, []);
  assert.equal(offen.verwaist.length, 1);
  assert.equal(offen.verwaist[0]!.raumKey, id);
  assert.equal(offen.verwaist[0]!.hatRaumDaten, true);
  assert.equal(offen.verwaist[0]!.flaechen, 2);
  assert.equal(offen.verwaist[0]!.plaene, 1);
  // Wand neu zeichnen (neue id, neue Punkte an denselben Stellen).
  const l = linieAnlegen(fromElements(els, G), { a: { x: 400, y: 0 }, b: { x: 400, y: 300 }, art: "wand" }, { neueId: zaehler() });
  els = beruhige(wendeOpsAn(els, l.ops), merk);
  const zu = berechneRaumStand(els);
  assert.deepEqual(zu.verwaist, []);
  const r = zu.raeume[0]!;
  assert.equal(r.raumKey, id);
  assert.equal(r.hoehe_cm, 230);
  assert.equal(flaecheVon(r, "boden").aufbauId, "a-boden");
  assert.equal(flaecheVon(r, "wand:w1").aufbauId, "a-wand");
  assert.equal(flaecheVon(r, "wand:w1").element!.data.aussparungen.length, 2);
});

test("alter Datenstand (raumKey = Wandmenge): sofort lesbar, die Pflege überführt ihn, danach übersteht er das Teilen", () => {
  const alt: El[] = [
    ...rechteckraum(),
    { id: "r-alt", type: "raum", data: { geschossId: G, name: "Wohnen", wandIds: ["w1", "w2", "w3", "w4"] } },
    { id: "d1", type: "raum_daten", data: { geschossId: G, raumKey: ALT, deckenprofil: null, hoehe_cm: 230 } },
    { id: "f1", type: "flaeche", data: { geschossId: G, raumKey: ALT, flaecheKey: "boden", aufbauId: "a-boden", aussparungen: [] } },
    { id: "f2", type: "flaeche", data: { geschossId: G, raumKey: ALT, flaecheKey: "wand:w1", aufbauId: "a-wand", aussparungen: [] } },
  ];
  // Ohne etwas zu speichern stimmt die Anzeige schon.
  const r0 = berechneRaeume(alt)[0]!;
  assert.equal(r0.raumKey, "r-alt");
  assert.equal(r0.name, "Wohnen");
  assert.equal(r0.hoehe_cm, 230);
  assert.equal(flaecheVon(r0, "boden").aufbauId, "a-boden");
  // Pflege speichert die Übernahme.
  const merk = new Map<string, readonly WandStand[]>();
  const neu = beruhige(alt, merk);
  assert.equal((neu.find((e) => e.id === "f1")!.data as FlaecheData).raumKey, "r-alt");
  assert.equal((neu.find((e) => e.id === "d1")!.data as { raumKey: string }).raumKey, "r-alt");
  assert.ok((neu.find((e) => e.id === "r-alt")!.data as { anker?: unknown }).anker);
  assert.equal(neu.length, alt.length);
  // Jetzt eine Wand teilen: nichts geht verloren.
  const t = linieTeilen(fromElements(neu, G), "w3", 0.3, { neueId: zaehler() })!;
  const geteilt = beruhige(wendeOpsAn(neu, t.ops), merk);
  const r = berechneRaeume(geteilt)[0]!;
  assert.equal(r.raumKey, "r-alt");
  assert.equal(r.name, "Wohnen");
  assert.equal(r.hoehe_cm, 230);
  assert.equal(flaecheVon(r, "boden").aufbauId, "a-boden");
  assert.equal(flaecheVon(r, "wand:w1").aufbauId, "a-wand");
});

test("alte Adresse mit Wandmenge: auf die Raum-id, sonst auf die Raumliste; neue Adressen bleiben", () => {
  const raeume = [
    { raumKey: "rabc", schluessel: ALT },
    { raumKey: "rdef", schluessel: "w5|w6|w7" },
  ];
  // Reihenfolge der Wände in der Adresse egal; Fläche und Schicht bleiben.
  assert.deepEqual(alteAdresse({ geschossId: G, raumKey: "w4|w3|w2|w1", flaecheKey: "boden", schichtIndex: 1 }, raeume), { geschossId: G, raumKey: "rabc", flaecheKey: "boden", schichtIndex: 1 });
  // Wandmenge, die es nicht mehr gibt (Wand geteilt): Raumliste des Geschosses.
  assert.deepEqual(alteAdresse({ geschossId: G, raumKey: "w1|w2|w3|w9", flaecheKey: "boden", schichtIndex: null }, raeume), { ...KEIN_ORT, geschossId: G });
  // Raum-id (auch eine unbekannte) und Adresse ohne Raum: nichts zu tun.
  assert.equal(alteAdresse({ ...KEIN_ORT, geschossId: G, raumKey: "rabc" }, raeume), null);
  assert.equal(alteAdresse({ ...KEIN_ORT, geschossId: G, raumKey: "gibtesnicht" }, raeume), null);
  assert.equal(alteAdresse({ ...KEIN_ORT, geschossId: G }, raeume), null);
  // Aus berechneRaeume: `schluessel` ist die aktuelle Wandmenge.
  const r = berechneRaeume(rechteckraum())[0]!;
  assert.equal(alteAdresse({ ...KEIN_ORT, geschossId: G, raumKey: ALT }, [r])?.raumKey, r.raumKey);
});
