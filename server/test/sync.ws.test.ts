import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { ClientMessage, ServerMessage } from "../../shared/protocol.ts";
import { buildApp } from "../src/app.ts";
import { now, openDb } from "../src/db.ts";

type Of<T extends ServerMessage["t"]> = Extract<ServerMessage, { t: T }>;

const TIMEOUT_MS = 5000;

/** Client mit dem in Node eingebauten WebSocket; sammelt alle Nachrichten des Servers. */
class TestClient {
  readonly socket: WebSocket;
  readonly received: ServerMessage[] = [];
  closeCode: number | null = null;
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.socket = new WebSocket(url);
    this.socket.addEventListener("message", (event) => {
      this.received.push(JSON.parse(String(event.data)) as ServerMessage);
      this.wake();
    });
    this.socket.addEventListener("close", (event) => {
      this.closeCode = event.code;
      this.wake();
    });
    this.socket.addEventListener("error", () => this.wake());
  }

  private wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const waiter of waiters) waiter();
  }

  /** Wartet, bis die Bedingung etwas liefert (oder bricht nach TIMEOUT_MS ab). */
  async until<T>(what: string, check: () => T | undefined | null | false): Promise<T> {
    const deadline = Date.now() + TIMEOUT_MS;
    for (;;) {
      const result = check();
      if (result) return result;
      const rest = deadline - Date.now();
      if (rest <= 0) {
        throw new Error(`Zeit abgelaufen beim Warten auf: ${what}. Bisher: ${JSON.stringify(this.received)}`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, rest);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  next<T extends ServerMessage["t"]>(t: T, match: (m: Of<T>) => boolean = () => true): Promise<Of<T>> {
    return this.until(`Nachricht "${t}"`, () =>
      this.received.find((m): m is Of<T> => m.t === t && match(m as Of<T>)),
    );
  }

  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }

  async close(): Promise<void> {
    if (this.closeCode !== null) return;
    this.socket.close();
    await this.until("Schließen", () => this.closeCode !== null);
  }
}

test("Live-Abgleich über echten Server: init, ops-Verteilung, peers", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "metis-ws-"));
  const app = await buildApp({ dataDir, seedDir: false });
  const clients: TestClient[] = [];
  t.after(async () => {
    for (const client of clients) await client.close().catch(() => {});
    await app.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  // Speicherstand über eine zweite Verbindung auf dieselbe Datei anlegen.
  const db = openDb(dataDir);
  try {
    const at = now();
    db.sqlite
      .prepare("INSERT INTO projects (id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)")
      .run("p1", "Testprojekt", at, at, "Test");
    db.sqlite
      .prepare(
        "INSERT INTO saves (id, project_id, name, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("s1", "p1", "Teststand", at, at, "Test");
    db.sqlite
      .prepare(
        "INSERT INTO elements (save_id, id, type, data, version, updated_by, updated_at) VALUES ('s1', 'g1', 'geschoss', ?, 1, 'Test', ?)",
      )
      .run(JSON.stringify({ name: "Testgeschoss" }), at);
  } finally {
    db.close();
  }

  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  const base = `ws://127.0.0.1:${port}/ws`;
  const open = (query: string): TestClient => {
    const client = new TestClient(`${base}?${query}`);
    clients.push(client);
    return client;
  };

  // --- init ---
  const a = open(`save=s1&name=${encodeURIComponent("Änne Testerin")}`);
  const initA = await a.next("init");
  assert.equal(initA.self.name, "Änne Testerin");
  assert.deepEqual(initA.peers, []);
  assert.equal(initA.elements.length, 1);
  assert.deepEqual(initA.elements[0]?.data, { name: "Testgeschoss" });

  const b = open("save=s1&name=Bernd");
  const initB = await b.next("init");
  assert.deepEqual(initB.peers, [initA.self]);
  assert.notEqual(initB.self.color, initA.self.color);

  // --- peers: A erfährt von B ---
  const peersA = await a.next("peers", (m) => m.peers.length === 1);
  assert.deepEqual(peersA.peers, [initB.self]);

  // --- ops: an beide, Absender mit cid ---
  a.send({ t: "ops", cid: "c1", ops: [{ op: "put", id: "w1", type: "wand", data: { l: 300 } }] });
  const opsA = await a.next("ops");
  const opsB = await b.next("ops");
  assert.equal(opsA.cid, "c1");
  assert.equal(opsB.cid, null);
  assert.deepEqual(opsB.by, { clientId: initA.self.clientId, name: "Änne Testerin" });
  assert.deepEqual(opsA.ops, opsB.ops);
  const applied = opsB.ops[0];
  assert.ok(applied && applied.op === "put");
  assert.equal(applied.el.version, 1);
  assert.equal(applied.el.updatedBy, "Änne Testerin");

  // --- Auswahl von B erscheint bei A ---
  b.send({ t: "sel", ids: ["w1"] });
  const sel = await a.next("peers", (m) => m.peers[0]?.selection.length === 1);
  assert.deepEqual(sel.peers[0]?.selection, ["w1"]);

  // --- kaputte und binäre Nachricht: Fehler, Verbindung bleibt offen ---
  b.socket.send("{kaputt");
  assert.equal((await b.next("error")).code, "bad_message");
  b.socket.send(new Uint8Array([1, 2, 3]));
  await b.until("zweiter Fehler", () => b.received.filter((m) => m.t === "error").length === 2);
  assert.equal(b.socket.readyState, WebSocket.OPEN);

  // --- gespeichert: ein dritter Client bekommt den Stand im init ---
  const c = open("save=s1");
  const initC = await c.next("init");
  assert.equal(initC.self.name, "unbekannt");
  assert.deepEqual(initC.elements.map((e) => e.id), ["g1", "w1"]);
  assert.equal(initC.peers.length, 2);
  await c.close();

  // --- Verlassen: A sieht, dass B weg ist ---
  await b.close();
  await a.until("peers ohne B und C", () => a.received.findLast((m) => m.t === "peers")?.peers.length === 0);

  // --- unbekannter Speicherstand ---
  const x = open("save=gibt-es-nicht&name=Xaver");
  assert.equal((await x.next("error")).code, "save_not_found");
  await x.until("Schließen", () => x.closeCode !== null);
  assert.equal(x.closeCode, 4404);
});
