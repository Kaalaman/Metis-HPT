import type { FastifyInstance } from "fastify";
import { BIB_KANAL, type ServerMessage } from "../../../shared/protocol.ts";
import type { AppContext } from "../context.ts";
import { isSyncHub, type Connection } from "../sync/hub.ts";

/** Abstand der Lebenszeichen. Wer bis zum nächsten nicht mit `pong` antwortet, wird getrennt. */
const HEARTBEAT_MS = 30_000;

const OPEN = 1;

/**
 * Der Teil des Sockets aus dem Paket `ws`, den diese Datei benutzt.
 * (Für `ws` sind keine Typen installiert; so bleibt die Stelle trotzdem geprüft.)
 */
interface WsSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
  ping(): void;
  on(event: "message", listener: (data: Buffer | ArrayBuffer | Buffer[], isBinary: boolean) => void): void;
  on(event: "close" | "pong", listener: () => void): void;
  on(event: "error", listener: (error: Error) => void): void;
}

function firstString(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return undefined;
}

function toText(data: Buffer | ArrayBuffer | Buffer[]): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  return Buffer.from(data).toString("utf8");
}

/**
 * Live-Abgleich: ws://<host>/ws?save=<saveId>&name=<Name>
 * Bibliothek (für alle Projekte): ws://<host>/ws?kanal=bibliothek&name=<Name>
 */
export async function wsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  // ctx.hub ist nur als SyncHubHandle typisiert; der Typwächter gibt die volle Schnittstelle frei.
  const hub = ctx.hub;
  if (!isSyncHub(hub)) throw new Error("ctx.hub ist kein SyncHub (createSyncHub verwenden).");

  /** Offene Sockets mit der Angabe, ob seit dem letzten `ping` ein `pong` kam. */
  const alive = new Map<WsSocket, boolean>();

  const heartbeat = setInterval(() => {
    for (const [socket, answered] of alive) {
      if (!answered) {
        // Löst `close` aus; dort wird der Teilnehmer aus dem Kanal genommen.
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      try {
        socket.ping();
      } catch {
        socket.terminate();
      }
    }
  }, HEARTBEAT_MS);
  heartbeat.unref();

  app.addHook("onClose", async () => {
    clearInterval(heartbeat);
    alive.clear();
  });

  app.get("/ws", { websocket: true }, (rawSocket, request) => {
    const socket = rawSocket as unknown as WsSocket;
    const query = request.query as Record<string, unknown>;
    const saveId = firstString(query["save"]) ?? "";
    const name = firstString(query["name"]);

    const conn: Connection = {
      send(text) {
        if (socket.readyState !== OPEN) throw new Error("Verbindung ist nicht offen.");
        socket.send(text);
      },
      close(code, reason) {
        socket.close(code, reason);
      },
    };

    // Fehler-Handler zuerst, damit ein Fehler am Socket nie den Prozess beendet.
    socket.on("error", (error) => {
      request.log.debug(error, "WebSocket-Fehler");
      socket.terminate();
    });

    // join arbeitet synchron: alle Handler hängen, bevor eine Nachricht verloren gehen kann.
    const session =
      firstString(query["kanal"]) === BIB_KANAL ? hub.joinBibliothek(name, conn) : hub.join(saveId, name, conn);
    if (!session) return;

    alive.set(socket, true);
    socket.on("pong", () => {
      if (alive.has(socket)) alive.set(socket, true);
    });

    socket.on("message", (data, isBinary) => {
      if (isBinary) {
        const refusal: ServerMessage = {
          t: "error",
          cid: null,
          code: "bad_message",
          message: "Binärnachrichten werden nicht angenommen.",
        };
        try {
          conn.send(JSON.stringify(refusal));
        } catch {
          // Verbindung ist schon weg; `close` räumt auf.
        }
        return;
      }
      session.onMessage(toText(data));
    });

    socket.on("close", () => {
      alive.delete(socket);
      session.onClose();
    });
  });
}
