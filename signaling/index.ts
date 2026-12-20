import { DurableObject } from "cloudflare:workers";

// Relays the y-webrtc signaling protocol so peers can find each other and
// trade WebRTC offers. Game state, chat and voice then flow peer to peer.
// Each game room gets its own Durable Object, created near its first player.

interface Env {
  SIGNALING: DurableObjectNamespace<SignalingRoom>;
}

interface SignalMessage {
  type?: unknown;
  topics?: unknown;
  topic?: unknown;
  clients?: number;
}

const ROUTE = /^\/signaling\/([^/]+)$/;
const MAX_ROOM_LENGTH = 128;
// Topics live in each socket's attachment so they survive hibernation.
// These limits keep an attachment well under its 2 KiB cap.
const MAX_TOPICS = 8;
const MAX_TOPIC_LENGTH = 160;
// lib0's websocket client sends this exact keepalive every 15 seconds.
const PING = JSON.stringify({ type: "ping" });
const PONG = JSON.stringify({ type: "pong" });
// Codes that describe a missing or failed handshake and may not be sent.
const RESERVED_CLOSE_CODES = new Set([1004, 1005, 1006, 1015]);

export class SignalingRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer keepalives without waking a hibernating room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  fetch(): Response {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment([]);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): void {
    const message = parse(raw);
    if (!message) return;
    switch (message.type) {
      case "subscribe": {
        const topics = new Set(topicsOf(ws));
        for (const topic of validTopics(message.topics)) {
          if (topics.size >= MAX_TOPICS) break;
          topics.add(topic);
        }
        ws.serializeAttachment([...topics]);
        break;
      }
      case "unsubscribe": {
        const leaving = new Set(validTopics(message.topics));
        ws.serializeAttachment(topicsOf(ws).filter((t) => !leaving.has(t)));
        break;
      }
      case "publish": {
        const { topic } = message;
        if (typeof topic !== "string") return;
        const receivers = this.ctx
          .getWebSockets()
          .filter((socket) => topicsOf(socket).includes(topic));
        message.clients = receivers.length;
        const payload = JSON.stringify(message);
        for (const receiver of receivers) {
          try {
            receiver.send(payload);
          } catch {
            // The socket is closing; its close handler cleans up.
          }
        }
        break;
      }
      case "ping":
        ws.send(PONG);
        break;
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string): void {
    try {
      // close() throws on reserved codes such as 1005, which a peer reports
      // by closing without a code. Answer those with a bare close frame so
      // the peer's handshake still completes.
      if (code < 1000 || code > 4999 || RESERVED_CLOSE_CODES.has(code)) {
        ws.close();
      } else {
        ws.close(code, reason);
      }
    } catch {
      // Already closed.
    }
  }
}

function parse(raw: string | ArrayBuffer): SignalMessage | null {
  try {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null
      ? (value as SignalMessage)
      : null;
  } catch {
    return null;
  }
}

function validTopics(topics: unknown): string[] {
  if (!Array.isArray(topics)) return [];
  return topics.filter(
    (topic): topic is string =>
      typeof topic === "string" &&
      topic.length > 0 &&
      topic.length <= MAX_TOPIC_LENGTH,
  );
}

function topicsOf(ws: WebSocket): string[] {
  const topics: unknown = ws.deserializeAttachment();
  return Array.isArray(topics) ? (topics as string[]) : [];
}

export default {
  fetch(request, env) {
    const match = ROUTE.exec(new URL(request.url).pathname);
    if (!match) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    let room: string;
    try {
      room = decodeURIComponent(match[1]);
    } catch {
      return new Response("Invalid room", { status: 400 });
    }
    if (room.length === 0 || room.length > MAX_ROOM_LENGTH) {
      return new Response("Invalid room", { status: 400 });
    }
    return env.SIGNALING.getByName(room).fetch(request);
  },
} satisfies ExportedHandler<Env>;
