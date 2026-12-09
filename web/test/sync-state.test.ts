import assert from "node:assert/strict";
import { test } from "node:test";
import type { ElementRecord } from "../../shared/element.ts";
import type { Peer } from "../../shared/protocol.ts";
import {
  auswaehlende,
  elementeVomTyp,
  leererZustand,
  offeneNachrichten,
  wendeLokalAn,
  wendeNachrichtAn,
  wirksameOps,
} from "../src/sync-state.ts";

const ICH: Peer = { clientId: "c-ich", name: "Testperson A", color: "#111111", selection: [] };
const DU: Peer = { clientId: "c-du", name: "Testperson B", color: "#222222", selection: ["e1"] };

function el(id: string, data: unknown, version = 1, type = "testtyp"): ElementRecord {
  return { id, type, data, version, updatedBy: "Testperson B", updatedAt: "2026-01-01T00:00:00.000Z" };
}

function geladen(elements: ElementRecord[] = []) {
  return wendeNachrichtAn(leererZustand(), { t: "init", self: ICH, peers: [DU], elements }).zustand;
}

test("init übernimmt den kompletten Stand und die Anwesenden", () => {
  const z = geladen([el("e1", { a: 1 }), el("e2", { a: 2 })]);
  assert.equal(z.geladen, true);
  assert.equal(z.elements.size, 2);
  assert.deepEqual(z.self, ICH);
  assert.deepEqual(z.peers, [DU]);
  assert.deepEqual(z.elements.get("e1")?.data, { a: 1 });
});

test("eigene Änderung ist sofort sichtbar und wird durch die Bestätigung ersetzt", () => {
  let z = geladen([el("e1", { a: 1 })]);
  z = wendeLokalAn(z, "cid-1", [{ op: "put", id: "e1", type: "testtyp", data: { a: 5 } }], "Testperson A", "2026-01-02T00:00:00.000Z");
  assert.deepEqual(z.elements.get("e1")?.data, { a: 5 });
  assert.equal(z.elements.get("e1")?.version, 2);
  assert.equal(z.elements.get("e1")?.updatedBy, "Testperson A");
  assert.deepEqual(z.server.get("e1")?.data, { a: 1 });
  assert.equal(z.pending.length, 1);

  const bestaetigt = el("e1", { a: 5 }, 2);
  z = wendeNachrichtAn(z, {
    t: "ops",
    by: { clientId: ICH.clientId, name: ICH.name },
    cid: "cid-1",
    ops: [{ op: "put", el: bestaetigt }],
  }).zustand;
  assert.equal(z.pending.length, 0);
  assert.equal(z.elements.get("e1"), bestaetigt);
  assert.equal(z.elements, z.server);
});

test("fremde Änderung kommt an; eigene offene Änderung bleibt darüber sichtbar", () => {
  let z = geladen([el("e1", { a: 1 }), el("e2", { b: 1 })]);
  z = wendeLokalAn(z, "cid-1", [{ op: "put", id: "e1", type: "testtyp", data: { a: 9 } }], "Testperson A", "t1");
  z = wendeNachrichtAn(z, {
    t: "ops",
    by: { clientId: DU.clientId, name: DU.name },
    cid: null,
    ops: [
      { op: "put", el: el("e1", { a: 3 }, 2) },
      { op: "put", el: el("e2", { b: 7 }, 2) },
      { op: "put", el: el("e3", { c: 1 }) },
    ],
  }).zustand;
  assert.deepEqual(z.elements.get("e1")?.data, { a: 9 }, "eigene offene Änderung liegt oben");
  assert.deepEqual(z.server.get("e1")?.data, { a: 3 });
  assert.deepEqual(z.elements.get("e2")?.data, { b: 7 });
  assert.ok(z.elements.has("e3"));
  assert.equal(z.pending.length, 1);
});

test("Server-Stand gewinnt: Bestätigung mit anderem Inhalt ersetzt die eigene Fassung", () => {
  let z = geladen([el("e1", { a: 1 })]);
  z = wendeLokalAn(z, "cid-1", [{ op: "put", id: "e1", type: "testtyp", data: { a: 2 } }], "Testperson A", "t1");
  z = wendeNachrichtAn(z, {
    t: "ops",
    by: { clientId: ICH.clientId, name: ICH.name },
    cid: "cid-1",
    ops: [{ op: "put", el: el("e1", { a: 2, vomServer: true }, 2) }],
  }).zustand;
  assert.deepEqual(z.elements.get("e1")?.data, { a: 2, vomServer: true });
});

test("Löschen: lokal sofort weg, vom Server gelöscht bleibt weg", () => {
  let z = geladen([el("e1", 1), el("e2", 2)]);
  z = wendeLokalAn(z, "cid-1", [{ op: "del", id: "e1" }], "Testperson A", "t1");
  assert.equal(z.elements.has("e1"), false);
  assert.equal(z.server.has("e1"), true);
  z = wendeNachrichtAn(z, { t: "ops", by: { clientId: ICH.clientId, name: ICH.name }, cid: "cid-1", ops: [{ op: "del", id: "e1" }] }).zustand;
  assert.equal(z.server.has("e1"), false);
  z = wendeNachrichtAn(z, { t: "ops", by: { clientId: DU.clientId, name: DU.name }, cid: null, ops: [{ op: "del", id: "e2" }] }).zustand;
  assert.equal(z.elements.size, 0);
});

test("abgelehnte eigene Änderung wird zurückgenommen und als Fehler gemeldet", () => {
  let z = geladen([el("e1", { a: 1 })]);
  z = wendeLokalAn(z, "cid-1", [{ op: "put", id: "e1", type: "testtyp", data: { a: 2 } }], "Testperson A", "t1");
  z = wendeLokalAn(z, "cid-2", [{ op: "put", id: "e9", type: "testtyp", data: {} }], "Testperson A", "t2");
  const r = wendeNachrichtAn(z, { t: "error", cid: "cid-1", code: "bad_message", message: "Testfehler" });
  assert.deepEqual(r.fehler, { cid: "cid-1", code: "bad_message", message: "Testfehler" });
  assert.deepEqual(r.zustand.elements.get("e1")?.data, { a: 1 });
  assert.ok(r.zustand.elements.has("e9"), "andere offene Änderung bleibt");
  assert.equal(r.zustand.pending.length, 1);
});

test("Neuabgleich nach Wiederverbinden: init ersetzt den Stand, offene Änderungen bleiben und werden erneut gesendet", () => {
  let z = geladen([el("e1", { a: 1 }), el("weg", 1)]);
  z = wendeLokalAn(z, "cid-1", [{ op: "put", id: "neu", type: "testtyp", data: { n: 1 } }], "Testperson A", "t1");
  const e1 = z.server.get("e1");
  z = wendeNachrichtAn(z, { t: "init", self: { ...ICH, clientId: "c-neu" }, peers: [], elements: [el("e1", { a: 1 }), el("e4", 4)] }).zustand;
  assert.equal(z.elements.has("weg"), false, "inzwischen gelöschtes Element verschwindet");
  assert.ok(z.elements.has("e4"));
  assert.ok(z.elements.has("neu"), "offene eigene Änderung bleibt sichtbar");
  assert.equal(z.server.get("e1"), e1, "unverändertes Element behält sein Objekt");
  assert.equal(z.self?.clientId, "c-neu");
  assert.deepEqual(offeneNachrichten(z), [
    { t: "ops", cid: "cid-1", ops: [{ op: "put", id: "neu", type: "testtyp", data: { n: 1 } }] },
  ]);
});

test("verspätete ältere Fassung überschreibt keine neuere", () => {
  let z = geladen([el("e1", { a: 3 }, 3)]);
  z = wendeNachrichtAn(z, { t: "ops", by: { clientId: DU.clientId, name: DU.name }, cid: null, ops: [{ op: "put", el: el("e1", { a: 2 }, 2) }] }).zustand;
  assert.deepEqual(z.elements.get("e1")?.data, { a: 3 });
});

test("peers ersetzt die Liste; auswaehlende findet, wer ein Element gewählt hat", () => {
  let z = geladen();
  const dritter: Peer = { clientId: "c-3", name: "Testperson C", color: "#333333", selection: ["e1", "e2"] };
  z = wendeNachrichtAn(z, { t: "peers", peers: [DU, dritter] }).zustand;
  assert.equal(z.peers.length, 2);
  assert.deepEqual(auswaehlende(z.peers, "e1").map((p) => p.name), ["Testperson B", "Testperson C"]);
  assert.deepEqual(auswaehlende(z.peers, "e2").map((p) => p.name), ["Testperson C"]);
  assert.deepEqual(auswaehlende(z.peers, "e3"), []);
});

test("wirksameOps lässt Änderungen ohne Wirkung weg", () => {
  const z = geladen([el("e1", { a: 1, b: [1, 2] })]);
  const ops = wirksameOps(z, [
    { op: "put", id: "e1", type: "testtyp", data: { a: 1, b: [1, 2] } },
    { op: "del", id: "gibt-es-nicht" },
    { op: "put", id: "e2", type: "testtyp", data: 1 },
    { op: "put", id: "e2", type: "testtyp", data: 1 },
    { op: "del", id: "e2" },
    { op: "put", id: "e1", type: "andererTyp", data: { a: 1, b: [1, 2] } },
  ]);
  assert.deepEqual(ops, [
    { op: "put", id: "e2", type: "testtyp", data: 1 },
    { op: "del", id: "e2" },
    { op: "put", id: "e1", type: "andererTyp", data: { a: 1, b: [1, 2] } },
  ]);
});

test("elementeVomTyp filtert und sortiert stabil", () => {
  const z = geladen([el("b", 1), el("a", 1), el("c", 1, 1, "anders")]);
  assert.deepEqual(elementeVomTyp(z.elements, "testtyp").map((e) => e.id), ["a", "b"]);
});

test("leere Änderung ändert nichts", () => {
  const z = geladen();
  assert.equal(wendeLokalAn(z, "cid-1", [], "Testperson A", "t1"), z);
});
