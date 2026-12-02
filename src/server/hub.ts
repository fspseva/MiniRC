// WebSocket hub: connected screens, broadcasts, and the command table.
// Every module registers the commands it handles; a command name can only be taken once.
// Each connection has an access level (see access.ts): commands, broadcasts and greetings are for
// operators unless they say 'public'.

import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { allows, type Level } from './access.ts';

/** A command handler. Throwing sends { type: 'error', message } back to that client. */
export type Command = (msg: any, ws: WebSocket) => void | Promise<void>;
type Greeter = (send: (msg: object) => void) => void;

export class Hub {
  private clients = new Map<WebSocket, Level>();
  private commands = new Map<string, { fn: Command; level: Level }>();
  private greeters: { fn: Greeter; level: Level }[] = [];

  /** Registers a command handler by message type. level 'public': screens without operator access may send it too. */
  command(type: string, fn: Command, level: Level = 'operator') {
    if (this.commands.has(type)) throw new Error(`command "${type}" is already registered`);
    this.commands.set(type, { fn, level });
  }

  /** What a new client gets right after connecting. Called in registration order. */
  onConnect(fn: Greeter, level: Level = 'operator') { this.greeters.push({ fn, level }); }

  /** Sends to every screen allowed to see it. level 'public': the big screen and kiosks get it too. */
  broadcast(msg: object, level: Level = 'operator') {
    const text = JSON.stringify(msg);
    for (const [ws, have] of this.clients) if (ws.readyState === ws.OPEN && allows(have, level)) ws.send(text);
  }

  /** refuse(req) → a reason to turn the connection away (e.g. it comes from another website), or null.
   *  levelOf(req) → what this connection may do. */
  attach(server: Server, refuse: (req: IncomingMessage) => string | null = () => null, levelOf: (req: IncomingMessage) => Level = () => 'operator') {
    const wss = new WebSocketServer({ server, path: '/ws', verifyClient: ({ req }: { req: IncomingMessage }) => refuse(req) === null });
    wss.on('connection', (ws, req) => {
      const level = levelOf(req);
      this.clients.set(ws, level);
      const send = (msg: object) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
      send({ type: 'access', level });
      for (const g of this.greeters) if (allows(level, g.level)) g.fn(send);
      ws.on('message', async (data) => {
        try {
          const msg = JSON.parse(String(data));
          const cmd = this.commands.get(msg?.type);
          if (!cmd) throw new Error(`unknown command: ${msg?.type}`);
          if (!allows(level, cmd.level)) throw new Error('This screen has no operator access. Type the operator PIN at /login.');
          await cmd.fn(msg, ws);
        } catch (e) {
          send({ type: 'error', message: (e as Error).message });
        }
      });
      ws.on('close', () => this.clients.delete(ws));
    });
  }
}
