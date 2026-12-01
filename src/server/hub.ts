// WebSocket hub: connected screens, broadcasts, and the command table.
// Every module registers the commands it handles; a command name can only be taken once.

import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';

/** A command handler. Throwing sends { type: 'error', message } back to that client. */
export type Command = (msg: any, ws: WebSocket) => void | Promise<void>;
type Greeter = (send: (msg: object) => void) => void;

export class Hub {
  private clients = new Set<WebSocket>();
  private commands = new Map<string, Command>();
  private greeters: Greeter[] = [];

  /** Registers command handlers by message type. */
  command(type: string, fn: Command) {
    if (this.commands.has(type)) throw new Error(`command "${type}" is already registered`);
    this.commands.set(type, fn);
  }

  /** What a new client gets right after connecting. Called in registration order. */
  onConnect(fn: Greeter) { this.greeters.push(fn); }

  broadcast(msg: object) {
    const text = JSON.stringify(msg);
    for (const ws of this.clients) if (ws.readyState === ws.OPEN) ws.send(text);
  }

  /** refuse(req) → a reason to turn the connection away (e.g. it comes from another website), or null. */
  attach(server: Server, refuse: (req: IncomingMessage) => string | null = () => null) {
    const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }: { req: IncomingMessage }) => refuse(req) === null });
    wss.on('connection', (ws) => {
      this.clients.add(ws);
      const send = (msg: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
      for (const g of this.greeters) g(send);
      ws.on('message', async (data) => {
        try {
          const msg = JSON.parse(String(data));
          const fn = this.commands.get(msg?.type);
          if (!fn) throw new Error(`unknown command: ${msg?.type}`);
          await fn(msg, ws);
        } catch (e) {
          send({ type: 'error', message: (e as Error).message });
        }
      });
      ws.on('close', () => this.clients.delete(ws));
    });
  }
}
