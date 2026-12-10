import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { MaterialRecord } from "../../shared/library.ts";
import { bibSchluessel, CLIENT_HEADER, type BibAenderung, type ServerMessage } from "../../shared/protocol.ts";
import type { VerlegeregelRecord } from "../../shared/verlegeregeln.ts";
import { buildApp } from "../src/app.ts";
import { now, openDb, type Db } from "../src/db.ts";
import { bibliothekMelder, createSyncHub, type Connection, type Session, type SyncHub } from "../src/sync/hub.ts";

// KÜNSTLICHE TESTDATEN: alle Namen und Zahlen sind erfunden und ohne fachliche Bedeutung.

type Of<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

class FakeConn implements Connection {
  readonly sent: ServerMessage[] = [];
  closed: { code: number | undefined; reason: string | undefined } | null = null;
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
}

function addSave(db: Db, saveId: string): void {
  const at = now();
  db.sqlite
    .prepare("INSERT INTO projects (id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)")
    .run(`projekt-${saveId}`, "Testprojekt", at, at, "Test");
  db.sqlite
    .prepare("INSERT INTO saves (id, project_id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)")
    .run(saveId, `projekt-${saveId}`, "Teststand", at, at, "Test");
}

function setup(t: TestContext): { db: Db; hub: SyncHub } {
  const dataDir = mkdtempSync(join(tmpdir(), "metis-bibhub-"));
  const db = openDb(dataDir);
  const hub = createSyncHub(db);
  t.after(() => {
    hub.closeAll();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  return { db, hub };
}

function bib(hub: SyncHub, name: string): { conn: FakeConn; session: Session } {
  const conn = new FakeConn();
  const session = hub.joinBibliothek(name, conn);
  assert.ok(session, "Beitritt muss gelingen");
  return { conn, session };
}

function testMaterial(id: string, version: number): MaterialRecord {
  return {
    id,
    name: `Testmaterial ${id}`,
    kategorie: "Testkategorie",
    herkunft: "nutzer",
    geaendert: false,
    version,
    geaendertVon: "Test",
    geaendertAm: "2026-01-01T00:00:00.000Z",
  } as MaterialRecord;
}

const put = (id: string, version: number): BibAenderung => ({ art: "material", op: "put", datensatz: testMaterial(id, version) });

test("Bibliothek-Kanal: bib-init mit eigenem Peer und den anderen; die anderen bekommen peers", (t) => {
  const { hub } = setup(t);
  const a = bib(hub, "  Anna   Testerin ");
  const initA = a.conn.of("bib-init")[0];
  assert.ok(initA);
  assert.equal(initA.self.name, "Anna Testerin");
  assert.equal(initA.self.clientId, a.session.clientId);
  assert.deepEqual(initA.peers, []);

  const b = bib(hub, "Bert Tester");
  assert.deepEqual(b.conn.of("bib-init")[0]?.peers.map((p) => p.name), ["Anna Testerin"]);
  assert.deepEqual(a.conn.of("peers").at(-1)?.peers.map((p) => p.name), ["Bert Tester"]);
  assert.notEqual(b.conn.of("bib-init")[0]?.self.color, initA.self.color);
  assert.equal(hub.bibliothekVerbindungen(), 2);
  // Die Zählung der Speicherstände bleibt davon unberührt.
  assert.deepEqual(hub.stats(), { saves: 0, connections: 0 });
});

test("Bibliothek-Meldungen gehen an alle im Bibliothek-Kanal – egal welches Projekt offen ist – und an den Verursacher", (t) => {
  const { db, hub } = setup(t);
  addSave(db, "s1");
  addSave(db, "s2");
  // Zwei Personen in verschiedenen Projekten, eine ohne Projekt (Startseite). Jede hält den Bibliothek-Kanal.
  const projektA = new FakeConn();
  const projektB = new FakeConn();
  assert.ok(hub.join("s1", "Anna", projektA));
  assert.ok(hub.join("s2", "Bert", projektB));
  const a = bib(hub, "Anna");
  const b = bib(hub, "Bert");
  const c = bib(hub, "Cora");

  const by = { clientId: a.session.clientId, name: "Anna" };
  hub.meldeBibliothek(by, [put("m1", 2)]);

  for (const empfaenger of [a, b, c]) {
    const meldungen = empfaenger.conn.of("bib");
    assert.equal(meldungen.length, 1);
    assert.deepEqual(meldungen[0]?.by, by);
    assert.deepEqual(meldungen[0]?.aenderungen, [put("m1", 2)]);
  }
  // Die Kanäle der Speicherstände bekommen keine Bibliothek-Meldungen (dafür gibt es den eigenen Kanal).
  assert.equal(projektA.of("bib").length, 0);
  assert.equal(projektB.of("bib").length, 0);
});

test("Reihenfolge: Meldungen kommen in der Reihenfolge des Speicherns an; leere Meldung wird nicht verschickt", (t) => {
  const { hub } = setup(t);
  const a = bib(hub, "Anna");
  const b = bib(hub, "Bert");
  const by = { clientId: null, name: "Anna" };

  hub.meldeBibliothek(by, [put("m1", 2)]);
  hub.meldeBibliothek(by, [put("m1", 3), put("m2", 1)]);
  hub.meldeBibliothek(by, []);
  hub.meldeBibliothek(by, [{ art: "material", op: "del", id: "m1" }]);
  hub.meldeBibliothekNeu(by);

  for (const empfaenger of [a, b]) {
    const folge = empfaenger.conn.sent
      .filter((m) => m.t === "bib" || m.t === "bib-neu")
      .map((m) =>
        m.t === "bib"
          ? m.aenderungen.map((x) => (x.op === "put" ? `put ${x.datensatz.id} v${x.datensatz.version}` : `del ${x.id}`)).join(", ")
          : "neu",
      );
    assert.deepEqual(folge, ["put m1 v2", "put m1 v3, put m2 v1", "del m1", "neu"]);
  }
});

test("Auswahl im Bibliothek-Kanal: sel wird an die anderen verteilt; ops werden abgelehnt", (t) => {
  const { hub } = setup(t);
  const a = bib(hub, "Anna");
  const b = bib(hub, "Bert");

  a.session.onMessage(JSON.stringify({ t: "sel", ids: [bibSchluessel("material", "m1")] }));
  const peers = b.conn.of("peers").at(-1)?.peers;
  assert.deepEqual(peers?.map((p) => [p.name, p.selection]), [["Anna", ["material:m1"]]]);

  a.session.onMessage(JSON.stringify({ t: "ops", cid: "c1", ops: [{ op: "put", id: "e1", type: "testtyp", data: {} }] }));
  assert.equal(a.conn.of("error").at(-1)?.code, "bad_message");
  assert.equal(b.conn.of("ops").length, 0);

  // Verlässt Anna den Kanal, verschwindet ihre Auswahl bei Bert.
  a.session.onClose();
  assert.deepEqual(b.conn.of("peers").at(-1)?.peers, []);
  assert.equal(hub.bibliothekVerbindungen(), 1);
});

test("Tote Verbindung stört die anderen nicht und wird entfernt; closeAll schließt auch den Bibliothek-Kanal", (t) => {
  const { hub } = setup(t);
  const a = bib(hub, "Anna");
  const b = bib(hub, "Bert");
  a.conn.broken = true;

  hub.meldeBibliothek({ clientId: null, name: "Bert" }, [put("m1", 2)]);
  assert.equal(b.conn.of("bib").length, 1);
  assert.equal(hub.bibliothekVerbindungen(), 1);
  assert.ok(a.conn.closed);

  hub.closeAll();
  assert.ok(b.conn.closed);
  assert.equal(hub.bibliothekVerbindungen(), 0);
});

test("bibliothekMelder: ohne vollen Hub passiert nichts", () => {
  const melder = bibliothekMelder({ closeSave() {} });
  melder.meldeBibliothek({ clientId: null, name: "Test" }, [put("m1", 1)]);
  melder.meldeBibliothekNeu({ clientId: null, name: "Test" });
});

// ---------- über den echten Server ----------

const TIMEOUT_MS = 5000;

class TestClient {
  readonly socket: WebSocket;
  readonly received: ServerMessage[] = [];
  closed = false;
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.addEventListener("message", (event) => {
      this.received.push(JSON.parse(String(event.data)) as ServerMessage);
      this.wake();
    });
    this.socket.addEventListener("close", () => {
      this.closed = true;
      this.wake();
    });
    this.socket.addEventListener("error", () => this.wake());
  }

  private wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter();
  }

  async until<T>(what: string, check: () => T | undefined | null | false): Promise<T> {
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const result = check();
      if (result) return result;
      const rest = deadline - Date.now();
      if (rest <= 0) throw new Error(`Zeit abgelaufen beim Warten auf: ${what}. Bisher: ${JSON.stringify(this.received)}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, rest);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** Die Bibliothek-Meldungen in der Reihenfolge des Eintreffens. */
  bib(): Of<"bib">[] {
    return this.received.filter((m): m is Of<"bib"> => m.t === "bib");
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.socket.close();
    await this.until("Schließen", () => this.closed);
  }
}

test("Echter Server: REST-Änderungen an Material, Aufbau und Verlegeregel kommen im Bibliothek-Kanal an", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "metis-bibws-"));
  const app = await buildApp({ dataDir: join(dir, "data"), seedDir: false, webDir: join(dir, "kein-web") });
  const clients: TestClient[] = [];
  t.after(async () => {
    for (const client of clients) await client.close().catch(() => {});
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  const open = (name: string): TestClient => {
    const client = new TestClient(`ws://127.0.0.1:${port}/ws?kanal=bibliothek&name=${encodeURIComponent(name)}`);
    clients.push(client);
    return client;
  };

  const a = open("Änne Testerin");
  const initA = await a.until("bib-init", () => a.received.find((m): m is Of<"bib-init"> => m.t === "bib-init"));
  const b = open("Bert Tester");
  await b.until("bib-init", () => b.received.find((m) => m.t === "bib-init"));

  const kopf = { "x-metis-user": encodeURIComponent("Änne Testerin"), [CLIENT_HEADER]: initA.self.clientId };

  // Anlegen
  const neu = await app.inject({ method: "POST", url: "/api/materials", headers: kopf, payload: { name: "Testmaterial A", kategorie: "Testkategorie" } });
  assert.equal(neu.statusCode, 201);
  const material = neu.json() as MaterialRecord;
  // Ändern
  const geaendert = await app.inject({
    method: "PUT",
    url: `/api/materials/${material.id}`,
    headers: kopf,
    payload: { name: "Testmaterial A2", kategorie: "Testkategorie" },
  });
  assert.equal(geaendert.statusCode, 200);
  // Duplizieren (ohne Kennung im Kopf: clientId null)
  const kopie = await app.inject({ method: "POST", url: `/api/materials/${material.id}/duplicate`, headers: { "x-metis-user": "Bert" } });
  assert.equal(kopie.statusCode, 201);
  // Aufbau anlegen und löschen
  const aufbau = await app.inject({ method: "POST", url: "/api/assemblies", headers: kopf, payload: { name: "Testaufbau", flaechenart: "boden", schichten: [] } });
  assert.equal(aufbau.statusCode, 201);
  const aufbauId = (aufbau.json() as { id: string }).id;
  assert.equal((await app.inject({ method: "DELETE", url: `/api/assemblies/${aufbauId}`, headers: kopf })).statusCode, 204);
  // Verlegeregel anlegen
  const regel = await app.inject({
    method: "POST",
    url: "/api/verlegeregeln",
    headers: kopf,
    payload: { material_ids: [material.id], produkt: "Testplatte", hersteller: "Testhersteller", anwendung: "boden" },
  });
  assert.equal(regel.statusCode, 201, regel.body);
  const regelId = (regel.json() as VerlegeregelRecord).id;
  // Fehlgeschlagene Änderung meldet nichts.
  assert.equal((await app.inject({ method: "DELETE", url: "/api/materials/gibt-es-nicht", headers: kopf })).statusCode, 404);
  // Import: nur der Hinweis zum Neuladen.
  const imp = await app.inject({
    method: "POST",
    url: "/api/library/import?modus=neu",
    headers: kopf,
    payload: { format: "metis-hpt", art: "bibliothek", version: 1, exportiertAm: "2026-01-01T00:00:00.000Z", materialien: [], aufbauten: [] },
  });
  assert.equal(imp.statusCode, 200, imp.body);

  for (const client of [a, b]) {
    await client.until("bib-neu", () => client.received.some((m) => m.t === "bib-neu"));
    const folge = client.bib().map((m) => {
      const x = m.aenderungen[0];
      assert.ok(x);
      assert.equal(m.aenderungen.length, 1);
      return x.op === "put" ? `${x.art} put ${x.datensatz.id} v${x.datensatz.version}` : `${x.art} del ${x.id}`;
    });
    assert.deepEqual(folge, [
      `material put ${material.id} v1`,
      `material put ${material.id} v2`,
      `material put ${(kopie.json() as MaterialRecord).id} v1`,
      `aufbau put ${aufbauId} v1`,
      `aufbau del ${aufbauId}`,
      `verlegeregel put ${regelId} v1`,
    ]);
    const meldungen = client.bib();
    assert.deepEqual(meldungen[0]?.by, { clientId: initA.self.clientId, name: "Änne Testerin" });
    assert.deepEqual(meldungen[2]?.by, { clientId: null, name: "Bert" });
    const zweite = meldungen[1]?.aenderungen[0];
    assert.ok(zweite && zweite.op === "put" && zweite.art === "material");
    assert.equal(zweite.datensatz.name, "Testmaterial A2");
  }
});
