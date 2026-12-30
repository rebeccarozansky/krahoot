import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { Game, check, RuleError } from './game.js';
import { avatars } from './public/rules.js';

const fonts = {
  '/archivo.woff2': './node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2',
};
const mime = {
  html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript',
  svg: 'image/svg+xml', woff2: 'font/woff2',
};

function joinOrigin(origin) {
  const url = new URL(origin);
  if (['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname)) {
    const lan = Object.values(networkInterfaces()).flat().find(entry =>
      entry.family === 'IPv4' && !entry.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address));
    if (lan) url.hostname = lan.address;
  }
  return url.origin;
}

async function serve(req, res, rooms) {
  const path = req.url.split('?')[0];
  const pin = path.match(/^\/qr\/(\d{6})$/)?.[1];
  if (pin && rooms.has(pin)) {
    const svg = await QRCode.toString(rooms.get(pin).link, {
      type: 'svg', margin: 0, color: { dark: '#0d2b3a' },
    });
    res.writeHead(200, { 'Content-Type': mime.svg, 'Cache-Control': 'no-store' });
    res.end(svg);
    return;
  }
  const file = path === '/' ? '/index.html' : path;
  if (!Object.hasOwn(fonts, file) && !/^\/[\w-]+\.(css|js|html|svg)$/.test(file)) {
    res.writeHead(404).end('Not found');
    return;
  }
  const data = await readFile(new URL(fonts[file] ?? `./public${file}`, import.meta.url));
  res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()], 'Cache-Control': 'no-cache' });
  res.end(data);
}

function send(socket, message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

class Room {
  game = new Game();
  members = new Map();
  timers = [];

  constructor(rooms, socket, solo, origin) {
    this.rooms = rooms;
    this.solo = solo;
    do {
      this.pin = String(randomInt(100000, 1000000));
    } while (rooms.has(this.pin));
    this.link = `${joinOrigin(origin)}/?pin=${this.pin}`;
    this.host = this.attach(socket);
    if (solo) {
      this.host.player = this.game.add('You', avatars[0]);
      for (let i = 0; i < 5; i++) this.game.addBot();
    }
    rooms.set(this.pin, this);
  }

  attach(socket, player) {
    const token = randomUUID();
    const member = { token, room: this, player, socket };
    this.members.set(token, member);
    socket.member = member;
    send(socket, { type: 'session', pin: this.pin, token });
    return member;
  }

  resume(socket, token) {
    const member = this.members.get(token);
    check(member && !member.socket, 'This session has ended or is open in another tab.');
    clearTimeout(member.cleanup);
    socket.member = member;
    member.socket = socket;
    if (member.player) member.player.online = true;
  }

  publish() {
    for (const member of this.members.values()) {
      if (!member.socket) continue;
      const host = member === this.host;
      send(member.socket, {
        type: 'state', ...this.game.view(member.player), now: Date.now(),
        pin: this.pin, solo: this.solo, host, hostOnline: !!this.host.socket,
        link: host && !this.solo && this.game.phase === 'lobby' ? this.link : undefined,
      });
    }
  }

  disconnect(member) {
    member.socket = null;
    if (member.player) member.player.online = false;
    // Keep the seat across a refresh, or while a phone is briefly asleep.
    if (member === this.host) {
      member.cleanup = setTimeout(() => this.end('The host disconnected.'), 180000);
    } else {
      member.cleanup = setTimeout(() => {
        if (this.game.phase === 'lobby') this.leave(member);
      }, 30000);
    }
    this.publish();
  }

  leave(member) {
    if (member === this.host) return this.end('The host ended the game.');
    this.members.delete(member.token);
    clearTimeout(member.cleanup);
    if (member.socket) {
      send(member.socket, { type: 'left' });
      member.socket.member = null;
    }
    member.player.online = false;
    if (this.game.phase === 'lobby') {
      this.game.players = this.game.players.filter(p => p !== member.player);
    } else if (this.game.phase === 'question' && this.game.allLocked) {
      this.finishRound();
      return;
    }
    this.publish();
  }

  end(message) {
    this.clearTimers();
    this.rooms.delete(this.pin);
    for (const member of this.members.values()) {
      clearTimeout(member.cleanup);
      if (member.socket) {
        send(member.socket, { type: 'left', message: member !== this.host ? message : undefined });
        member.socket.member = null;
      }
    }
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  timeRound() {
    const game = this.game;
    this.timers.push(setTimeout(() => this.finishRound(), game.endsAt - Date.now()));
    for (const player of game.players.filter(p => p.bot)) {
      const roll = Math.random();
      const tier = [0.33, 0.62, 0.84, 0.96, 1].findIndex(limit => roll < limit);
      const options = game.question.groups[tier];
      const pick = options[Math.floor(Math.random() * options.length)];
      this.timers.push(setTimeout(() => {
        const now = Date.now();
        if (now >= game.endsAt) return this.finishRound();
        game.lock(player, pick.text, now);
        if (game.allLocked) this.finishRound();
        else this.publish();
      }, 1300 + Math.random() * 5500));
    }
  }

  finishRound() {
    this.clearTimers();
    this.game.reveal();
    this.publish();
  }

  act(member, msg) {
    const game = this.game;
    if (msg.type === 'leave') return this.leave(member);
    if (['answer', 'reveal', 'next'].includes(msg.type)) {
      check(msg.turn === game.turn, 'That question has ended.');
    }
    if (msg.type === 'answer') {
      game.lock(member.player, msg.text, Date.now());
      if (game.allLocked) return this.finishRound();
    } else {
      check(member === this.host, 'Only the host can do that.');
      switch (msg.type) {
        case 'playToo':
          check(!member.player, 'You are already playing.');
          member.player = game.add(msg.name, msg.avatar);
          break;
        case 'watch':
          check(!this.solo && game.phase === 'lobby', 'Only available in the multiplayer lobby.');
          game.players = game.players.filter(p => p !== member.player);
          member.player = null;
          break;
        case 'addBot':
          game.addBot();
          break;
        case 'start':
          game.start(msg.length, msg.seconds, Date.now());
          this.timeRound();
          break;
        case 'reveal':
          return this.finishRound();
        case 'next':
          check(game.phase === 'results', 'Wait for the results.');
          game.next(Date.now());
          if (game.phase === 'question') this.timeRound();
          break;
        case 'again':
          game.replay();
          for (const [key, peer] of this.members) {
            if (!peer.socket) {
              clearTimeout(peer.cleanup);
              this.members.delete(key);
            }
          }
          break;
        default:
          throw new RuleError('Unknown game action.');
      }
    }
    this.publish();
  }
}

export function createGameServer() {
  const rooms = new Map();
  const server = createServer((req, res) => serve(req, res, rooms).catch(error => {
    if (error.code === 'ENOENT') return res.writeHead(404).end('Not found');
    console.error(error);
    res.writeHead(500).end('Could not load this resource.');
  }));
  const live = new WebSocketServer({ server, path: '/live', maxPayload: 2048 });
  live.on('connection', (socket, req) => {
    socket.on('message', data => {
      let msg;
      try {
        msg = JSON.parse(data);
        check(typeof msg?.type === 'string', 'Missing game action.');
        if (socket.member) return socket.member.room.act(socket.member, msg);
        if (msg.type === 'create') {
          const origin = req.headers.origin || `http://${req.headers.host}`;
          new Room(rooms, socket, msg.solo === true, origin).publish();
          return;
        }
        const room = rooms.get(msg.pin);
        check(room, 'No game found. Check the PIN and try again.');
        if (msg.type === 'resume') {
          room.resume(socket, msg.token);
        } else {
          check(!room.solo && room.game.phase === 'lobby', 'This game is not open for joining.');
          if (msg.type === 'lookup') return send(socket, { type: 'found', pin: msg.pin });
          check(msg.type === 'join', 'Join the game first.');
          room.attach(socket, room.game.add(msg.name, msg.avatar));
        }
        room.publish();
      } catch (error) {
        if (!(error instanceof RuleError)) console.error(error);
        send(socket, {
          type: 'error', action: msg?.type,
          message: error instanceof RuleError ? error.message : "That didn't go through. Try again.",
        });
      }
    });
    socket.on('error', error => console.error('Player connection:', error.message));
    socket.on('close', () => {
      if (socket.member) socket.member.room.disconnect(socket.member);
    });
  });
  server.on('close', () => {
    for (const room of rooms.values()) room.end('Server stopped.');
    live.close();
  });
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const portIndex = process.argv.indexOf('--port');
  const port = Number(portIndex >= 0 ? process.argv[portIndex + 1] : process.env.PORT || 4317);
  createGameServer().listen(port, '0.0.0.0', () => {
    console.log(`Krahoot http://localhost:${port}`);
  });
}
