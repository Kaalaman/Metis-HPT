import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { LIMITS, PEER_COLORS, type ServerMessage } from "../../shared/protocol.ts";
import { now, openDb, type Db } from "../src/db.ts";
import { listElements } from "../src/store/elements.ts";
import { createSyncHub, isSyncHub, type Connection, type Session, type SyncHub } from "../src/sync/hub.ts";

type Of<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

/** Attrappe einer Verbindung: sammelt, was der Server schickt. */
class FakeConn implements Connection {
  readonly sent: ServerMessage[] = [];
  closed: { code: number | undefined; reason: string | undefined } | null = null;
  /** true = send wirft, als wäre die Verbindung tot. */
  broken = false;

  send(text: string): void {
    if (this.broken) throw new Error("Verbindung tot");
    this.sent.push(JSON.parse(text) as ServerMessage);
  }

  close(code?: number, reason?: string): void {
    this.closed = { code, reason };
  }

  of<T extends ServerMessage["t"]>(t: T): Of<T>[] {
    return this.sent.filter((m): m is Of<T> => m.t === t);
  }

  last<T extends ServerMessage["t"]>(t: T): Of<T> {
    const message = this.of(t).at(-1);
    assert.ok(message, `Nachricht "${t}" erwartet`);
    return message;
  }

  clear(): void {
    this.sent.length = 0;
  }
}

function addSave(db: Db, saveId: string): void {
  const at = now();
  const projectId = `projekt-${saveId}`;
  db.sqlite
    .prepare(
      "INSERT INTO projects (id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)",
    )
    .run(projectId, "Testprojekt", at, at, "Test");
  db.sqlite
    .prepare(
      "INSERT INTO saves (id, project_id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .run(saveId, projectId, "Teststand", at, at, "Test");
}

function setup(t: TestContext): { db: Db; hub: SyncHub } {
  const dataDir = mkdtempSync(join(tmpdir(), "metis-hub-"));
  const db = openDb(dataDir);
  const hub = createSyncHub(db);
  t.after(() => {
    hub.closeAll();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  addSave(db, "s1");
  return { db, hub };
}

function connect(hub: SyncHub, saveId: string, name: string): { conn: FakeConn; session: Session } {
  const conn = new FakeConn();
  const session = hub.join(saveId, name, conn);
  assert.ok(session, "Beitritt muss gelingen");
  return { conn, session };
}

const send = (session: Session, message: unknown): void => session.onMessage(JSON.stringify(message));

test("init enthält eigenen Peer, andere Peers und alle Elemente; die anderen bekommen peers", (t) => {
  const { db, hub } = setup(t);
  db.sqlite
    .prepare(
      "INSERT INTO elements (save_id, id, type, data, version, updated_by, updated_at) VALUES ('s1', 'e1', 'punkt', ?, 3, 'Test', ?)",
    )
    .run(JSON.stringify({ x: 1 }), now());

  const a = connect(hub, "s1", "  Anna   Testerin ");
  const initA = a.conn.last("init");
  assert.equal(a.conn.sent.length, 1);
  assert.equal(initA.self.clientId, a.session.clientId);
  assert.equal(initA.self.name, "Anna Testerin");
  assert.deepEqual(initA.self.selection, []);
  assert.ok((PEER_COLORS as readonly string[]).includes(initA.self.color));
  assert.deepEqual(initA.peers, []);
  assert.equal(initA.elements.length, 1);
  assert.deepEqual(initA.elements[0]?.data, { x: 1 });
  assert.equal(initA.elements[0]?.version, 3);

  const b = connect(hub, "s1", "Bernd");
  const initB = b.conn.last("init");
  assert.deepEqual(initB.peers, [initA.self]);
  assert.notEqual(initB.self.color, initA.self.color);
  assert.notEqual(initB.self.clientId, initA.self.clientId);

  // A erfährt von B und sieht sich selbst nicht in der Liste.
  assert.deepEqual(a.conn.last("peers").peers, [initB.self]);
  assert.equal(b.conn.of("peers").length, 0);
  assert.deepEqual(hub.stats(), { saves: 1, connections: 2 });
  assert.equal(isSyncHub(hub), true);
});

test("Farben: erst freie Farben, frei gewordene werden wieder vergeben", (t) => {
  const { hub } = setup(t);
  const all = PEER_COLORS.map((_, i) => connect(hub, "s1", `Person ${i}`));
  const colors = all.map((c) => c.conn.last("init").self.color);
  assert.equal(new Set(colors).size, PEER_COLORS.length);

  all[2]!.session.onClose();
  const next = connect(hub, "s1", "Neu");
  assert.equal(next.conn.last("init").self.color, colors[2]);
  // Alle Farben belegt: trotzdem eine gültige Farbe.
  const extra = connect(hub, "s1", "Noch jemand");
  assert.ok((PEER_COLORS as readonly string[]).includes(extra.conn.last("init").self.color));
});

test("Verbinden trägt den Nutzer ein und aktualisiert last_seen_at", (t) => {
  const { db, hub } = setup(t);
  connect(hub, "s1", "Anna");
  const first = db.sqlite.prepare("SELECT * FROM users WHERE name = 'Anna'").get();
  assert.ok(first);
  db.sqlite.prepare("UPDATE users SET last_seen_at = 'alt', created_at = 'alt' WHERE name = 'Anna'").run();
  connect(hub, "s1", "Anna");
  const rows = db.sqlite.prepare("SELECT * FROM users WHERE name = 'Anna'").all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.["created_at"], "alt");
  assert.notEqual(rows[0]?.["last_seen_at"], "alt");

  connect(hub, "s1", "   ");
  assert.ok(db.sqlite.prepare("SELECT 1 FROM users WHERE name = 'unbekannt'").get());
});

test("put kommt bei A (mit cid) und B an und steht in der DB; zweites put zählt die Version hoch", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  a.conn.clear();
  b.conn.clear();

  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "w1", type: "wand", data: { l: 300 } }] });

  const atA = a.conn.last("ops");
  const atB = b.conn.last("ops");
  assert.equal(atA.cid, "c1");
  assert.equal(atB.cid, null);
  assert.deepEqual(atA.by, { clientId: a.session.clientId, name: "Anna" });
  assert.deepEqual(atB.by, atA.by);
  assert.deepEqual(atA.ops, atB.ops);
  const first = atA.ops[0];
  assert.ok(first && first.op === "put");
  assert.equal(first.el.version, 1);
  assert.equal(first.el.updatedBy, "Anna");
  assert.deepEqual(first.el.data, { l: 300 });

  let stored = listElements(db, "s1");
  assert.equal(stored.length, 1);
  assert.deepEqual(stored[0], first.el);

  send(b.session, { t: "ops", cid: "c2", ops: [{ op: "put", id: "w1", type: "wand", data: { l: 350 } }] });
  assert.equal(b.conn.last("ops").cid, "c2");
  assert.equal(a.conn.last("ops").cid, null);
  stored = listElements(db, "s1");
  assert.equal(stored[0]?.version, 2);
  assert.equal(stored[0]?.updatedBy, "Bernd");
  assert.deepEqual(stored[0]?.data, { l: 350 });
  assert.equal(a.conn.of("error").length + b.conn.of("error").length, 0);

  // Wer später dazukommt, bekommt den gespeicherten Stand.
  const c = connect(hub, "s1", "Clara");
  assert.deepEqual(c.conn.last("init").elements, stored);
});

test("del entfernt das Element bei allen und in der DB", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "p1", type: "punkt", data: null }] });
  send(b.session, { t: "ops", cid: "c2", ops: [{ op: "del", id: "p1" }] });

  assert.deepEqual(a.conn.last("ops").ops, [{ op: "del", id: "p1" }]);
  assert.deepEqual(b.conn.last("ops").ops, [{ op: "del", id: "p1" }]);
  assert.equal(b.conn.last("ops").cid, "c2");
  assert.deepEqual(listElements(db, "s1"), []);
});

test("Stapel ist atomar: eine ungültige Op → nichts gespeichert, Fehler nur an den Absender", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  a.conn.clear();
  b.conn.clear();

  const ungueltig: unknown[] = [
    { op: "put", id: "", type: "wand", data: {} },
    { op: "put", id: "x", data: {} },
    { op: "put", id: "x".repeat(1000), type: "wand", data: {} },
    { op: "move", id: "x" },
    { op: "del" },
    null,
    "del",
  ];
  for (const [i, bad] of ungueltig.entries()) {
    send(a.session, {
      t: "ops",
      cid: `c${i}`,
      ops: [{ op: "put", id: "gut1", type: "wand", data: {} }, bad, { op: "del", id: "gut1" }],
    });
    const error = a.conn.last("error");
    assert.equal(error.code, "bad_message");
    assert.equal(error.cid, `c${i}`);
  }
  assert.equal(a.conn.of("error").length, ungueltig.length);
  assert.equal(a.conn.of("ops").length, 0);
  assert.equal(b.conn.sent.length, 0);
  assert.deepEqual(listElements(db, "s1"), []);

  // Ein gültiger Stapel wird als Ganzes gespeichert und verteilt.
  send(a.session, {
    t: "ops",
    cid: "ok",
    ops: [
      { op: "put", id: "e1", type: "punkt", data: 1 },
      { op: "put", id: "e2", type: "punkt", data: 2 },
      { op: "put", id: "e1", type: "punkt", data: 3 },
      { op: "del", id: "e2" },
    ],
  });
  assert.equal(b.conn.last("ops").ops.length, 4);
  const stored = listElements(db, "s1");
  assert.equal(stored.length, 1);
  assert.equal(stored[0]?.version, 2);
  assert.equal(stored[0]?.data, 3);
});

test("ops: fehlende cid, keine Liste, zu viele Änderungen", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const op = { op: "put", id: "e", type: "punkt", data: 0 };

  send(a.session, { t: "ops", ops: [op] });
  assert.equal(a.conn.last("error").code, "bad_message");
  assert.equal(a.conn.last("error").cid, null);

  send(a.session, { t: "ops", cid: "c", ops: "nein" });
  assert.equal(a.conn.last("error").code, "bad_message");
  assert.equal(a.conn.last("error").cid, "c");

  send(a.session, { t: "ops", cid: "viel", ops: new Array(LIMITS.opsPerMessage + 1).fill(op) });
  assert.equal(a.conn.last("error").code, "too_large");
  assert.equal(a.conn.last("error").cid, "viel");

  assert.equal(a.conn.of("ops").length, 0);
  assert.deepEqual(listElements(db, "s1"), []);
  assert.equal(a.conn.closed, null);
});

test("A und B ändern dasselbe Element: letzte Änderung gewinnt, beide sehen denselben Endstand", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  send(a.session, { t: "ops", cid: "a0", ops: [{ op: "put", id: "w", type: "wand", data: { l: 1 } }] });
  a.conn.clear();
  b.conn.clear();

  // Beide schicken auf Grundlage von Version 1.
  send(a.session, { t: "ops", cid: "a1", ops: [{ op: "put", id: "w", type: "wand", data: { l: 100 } }] });
  send(b.session, { t: "ops", cid: "b1", ops: [{ op: "put", id: "w", type: "wand", data: { l: 200 } }] });

  const seenA = a.conn.of("ops").flatMap((m) => m.ops);
  const seenB = b.conn.of("ops").flatMap((m) => m.ops);
  assert.deepEqual(seenA, seenB);
  assert.equal(seenA.length, 2);
  const last = seenA.at(-1);
  assert.ok(last && last.op === "put");
  assert.equal(last.el.version, 3);
  assert.equal(last.el.updatedBy, "Bernd");
  assert.deepEqual(last.el.data, { l: 200 });
  assert.deepEqual(listElements(db, "s1"), [last.el]);
  // Jeder bekommt genau seine eigene Bestätigung.
  assert.deepEqual(a.conn.of("ops").map((m) => m.cid), ["a1", null]);
  assert.deepEqual(b.conn.of("ops").map((m) => m.cid), [null, "b1"]);
});

test("Auswahl von A erscheint bei B und nicht bei A", (t) => {
  const { hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  const c = connect(hub, "s1", "Clara");
  a.conn.clear();
  b.conn.clear();
  c.conn.clear();

  send(a.session, { t: "sel", ids: ["w1", 7, "w2", null, "w1", ""] });

  assert.equal(a.conn.sent.length, 0);
  for (const other of [b, c]) {
    const peers = other.conn.last("peers").peers;
    assert.equal(peers.length, 2);
    assert.ok(!peers.some((p) => p.clientId === other.session.clientId));
    assert.deepEqual(peers.find((p) => p.clientId === a.session.clientId)?.selection, ["w1", "w2"]);
  }

  // Begrenzung auf 500 Einträge.
  send(a.session, { t: "sel", ids: Array.from({ length: 800 }, (_, i) => `e${i}`) });
  const big = b.conn.last("peers").peers.find((p) => p.clientId === a.session.clientId);
  assert.equal(big?.selection.length, 500);

  // Wer neu dazukommt, sieht die Auswahl im init.
  send(a.session, { t: "sel", ids: ["w9"] });
  const d = connect(hub, "s1", "Dora");
  assert.deepEqual(
    d.conn.last("init").peers.find((p) => p.clientId === a.session.clientId)?.selection,
    ["w9"],
  );

  send(a.session, { t: "sel", ids: "w1" });
  assert.equal(a.conn.last("error").code, "bad_message");
});

test("Verlassen aktualisiert peers; leere Kanäle werden freigegeben", (t) => {
  const { hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  a.conn.clear();
  b.conn.clear();

  b.session.onClose();
  b.session.onClose(); // doppelt ist harmlos
  assert.deepEqual(a.conn.last("peers").peers, []);
  assert.equal(a.conn.of("peers").length, 1);
  assert.equal(b.conn.sent.length, 0);
  assert.deepEqual(hub.stats(), { saves: 1, connections: 1 });

  // Nachrichten einer geschlossenen Sitzung werden nicht mehr verarbeitet.
  send(b.session, { t: "ops", cid: "x", ops: [{ op: "put", id: "e", type: "punkt", data: 0 }] });
  assert.equal(a.conn.of("ops").length, 0);

  a.session.onClose();
  assert.deepEqual(hub.stats(), { saves: 0, connections: 0 });
});

test("unbekannter Speicherstand: Fehler, Verbindung zu, null", (t) => {
  const { db, hub } = setup(t);
  const conn = new FakeConn();
  assert.equal(hub.join("gibt-es-nicht", "Anna", conn), null);
  assert.equal(conn.sent.length, 1);
  assert.equal(conn.last("error").code, "save_not_found");
  assert.ok(conn.closed);
  assert.deepEqual(hub.stats(), { saves: 0, connections: 0 });
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM users").get()?.["n"], 0);
});

test("kaputtes JSON, unbekannte und zu große Nachricht: Fehler an den Absender, Verbindung bleibt", (t) => {
  const { hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  a.conn.clear();
  b.conn.clear();

  for (const text of ["{kaputt", "", "42", "null", "[]", '{"t":"hallo"}', '{"ops":[]}']) {
    a.session.onMessage(text);
    const error = a.conn.last("error");
    assert.equal(error.code, "bad_message", text);
    assert.equal(error.cid, null);
  }
  assert.equal(a.conn.of("error").length, 7);

  a.session.onMessage(JSON.stringify({ t: "sel", ids: ["x".repeat(LIMITS.messageBytes)] }));
  assert.equal(a.conn.last("error").code, "too_large");
  // Umlaute zählen in UTF-8 doppelt: unter der Zeichen-, aber über der Bytegrenze.
  a.session.onMessage(JSON.stringify({ t: "sel", ids: ["ä".repeat(LIMITS.messageBytes / 2)] }));
  assert.equal(a.conn.of("error").length, 9);
  assert.equal(a.conn.last("error").code, "too_large");

  assert.equal(a.conn.closed, null);
  assert.equal(b.conn.sent.length, 0);

  // Danach geht es normal weiter.
  send(a.session, { t: "ops", cid: "c", ops: [{ op: "put", id: "e", type: "punkt", data: 0 }] });
  assert.equal(b.conn.of("ops").length, 1);
});

test("closeSave schließt alle Verbindungen des Kanals mit 4404", (t) => {
  const { db, hub } = setup(t);
  addSave(db, "s2");
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  const c = connect(hub, "s2", "Clara");

  hub.closeSave("s1");
  hub.closeSave("unbekannt"); // harmlos

  assert.deepEqual(a.conn.closed, { code: 4404, reason: "Speicherstand gelöscht" });
  assert.deepEqual(b.conn.closed, { code: 4404, reason: "Speicherstand gelöscht" });
  assert.equal(c.conn.closed, null);
  assert.deepEqual(hub.stats(), { saves: 1, connections: 1 });

  // Das spätere close-Ereignis der Sockets ändert nichts mehr.
  a.session.onClose();
  b.session.onClose();
  assert.deepEqual(hub.stats(), { saves: 1, connections: 1 });

  hub.closeAll();
  assert.ok(c.conn.closed);
  assert.deepEqual(hub.stats(), { saves: 0, connections: 0 });
});

test("Speicherstand während der Sitzung gelöscht: save_not_found und Kanal zu", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  db.sqlite.prepare("DELETE FROM saves WHERE id = 's1'").run();

  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "e", type: "punkt", data: 0 }] });

  assert.equal(a.conn.last("error").code, "save_not_found");
  assert.equal(a.conn.last("error").cid, "c1");
  assert.equal(b.conn.last("error").code, "save_not_found");
  assert.equal(a.conn.closed?.code, 4404);
  assert.equal(b.conn.closed?.code, 4404);
  assert.equal(a.conn.of("ops").length + b.conn.of("ops").length, 0);
  assert.deepEqual(hub.stats(), { saves: 0, connections: 0 });
});

test("anderer Fehler beim Speichern: internal nur an den Absender, nichts wird verteilt", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  a.conn.clear();
  b.conn.clear();
  db.sqlite.exec("ALTER TABLE elements RENAME TO elements_weg");

  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "e", type: "punkt", data: 0 }] });

  assert.equal(a.conn.sent.length, 1);
  assert.equal(a.conn.last("error").code, "internal");
  assert.equal(a.conn.last("error").cid, "c1");
  assert.equal(b.conn.sent.length, 0);
  assert.equal(a.conn.closed, null);
  assert.deepEqual(hub.stats(), { saves: 1, connections: 2 });
});

test("tote Verbindung stört die anderen nicht und wird entfernt", (t) => {
  const { db, hub } = setup(t);
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s1", "Bernd");
  const c = connect(hub, "s1", "Clara");
  a.conn.clear();
  c.conn.clear();
  b.conn.broken = true;

  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "e", type: "punkt", data: 0 }] });

  assert.equal(a.conn.last("ops").cid, "c1");
  assert.equal(c.conn.of("ops").length, 1);
  assert.equal(listElements(db, "s1").length, 1);
  assert.ok(b.conn.closed, "tote Verbindung wird geschlossen");
  assert.deepEqual(hub.stats(), { saves: 1, connections: 2 });
  // Die übrigen erfahren, dass B weg ist.
  assert.deepEqual(a.conn.last("peers").peers.map((p) => p.name), ["Clara"]);
  assert.deepEqual(c.conn.last("peers").peers.map((p) => p.name), ["Anna"]);

  // Tot schon beim Beitritt eines anderen.
  c.conn.broken = true;
  const d = connect(hub, "s1", "Dora");
  assert.deepEqual(a.conn.last("peers").peers.map((p) => p.name), ["Dora"]);
  assert.deepEqual(d.conn.last("peers").peers.map((p) => p.name), ["Anna"]);
  assert.deepEqual(hub.stats(), { saves: 1, connections: 2 });
});

test("zwei Kanäle sind getrennt", (t) => {
  const { db, hub } = setup(t);
  addSave(db, "s2");
  const a = connect(hub, "s1", "Anna");
  const b = connect(hub, "s2", "Bernd");
  assert.deepEqual(b.conn.last("init").peers, []);
  assert.equal(a.conn.of("peers").length, 0);
  a.conn.clear();
  b.conn.clear();

  send(a.session, { t: "ops", cid: "c1", ops: [{ op: "put", id: "e", type: "punkt", data: 1 }] });
  send(a.session, { t: "sel", ids: ["e"] });

  assert.equal(a.conn.of("ops").length, 1);
  assert.equal(b.conn.sent.length, 0);
  assert.equal(listElements(db, "s1").length, 1);
  assert.deepEqual(listElements(db, "s2"), []);
  assert.deepEqual(hub.stats(), { saves: 2, connections: 2 });
});
