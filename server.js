import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import { WebSocket, WebSocketServer } from 'ws';
import { Game, check, RuleError } from './game.js';
import { avatars, memes, picture } from './public/rules.js';

// The only pictures there are, so no path from a visitor reaches the disk.
const pictures = new Set([...avatars.map(id => picture(id)), ...Object.keys(memes).map(id => picture(id, true))]);

// All that people outside the Wi-Fi can do. Anything not listed here is refused.
const outsideFiles = new Set(['/', '/index.html', '/style.css', '/main.js', '/views.js', '/music.js', '/rules.js',
  '/avatars.svg', '/icon.svg', '/logo.svg', '/archivo.woff2', ...pictures]);
const outsideActions = new Set(['lookup', 'join', 'resume', 'answer', 'leave']);

// How long a phone may be asleep before its player is taken out of the lobby.
const patience = 900000;

// How long the results stay up when rounds advance by themselves.
const pause = 10000;

const fonts = {
  '/archivo.woff2': './node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2',
};
const mime = {
  html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript',
  svg: 'image/svg+xml', woff2: 'font/woff2', webp: 'image/webp',
};

function joinOrigin(origin) {
  const url = new URL(origin);
  // Names only this computer or my own devices know: guests' phones need the Wi-Fi address instead.
  if (/^([\w-]+|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|100\.[\d.]+|.+\.(local|ts\.net))$/.test(url.hostname)) {
    const lan = Object.values(networkInterfaces()).flat().find(entry =>
      entry.family === 'IPv4' && !entry.internal &&
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address));
    if (lan) url.hostname = lan.address;
  }
  return url.origin;
}

async function serve(req, res, rooms) {
  const path = req.url.split('?')[0];
  const code = path.match(/^\/qr\/(\d{6}|home)$/)?.[1];
  const link = code === 'home' ? joinOrigin(`http://${req.headers.host}`) : rooms.get(code)?.link;
  if (link) {
    const svg = await QRCode.toString(link, {
      type: 'svg', margin: 0, color: { dark: '#0d2b3a' },
    });
    res.writeHead(200, { 'Content-Type': mime.svg, 'Cache-Control': 'no-store' });
    res.end(svg);
    return;
  }
  const file = path === '/' ? '/index.html' : path === '/admin' ? '/admin.html' : path;
  if (!Object.hasOwn(fonts, file) && !pictures.has(file) && !/^\/[\w-]+\.(css|js|html|svg)$/.test(file)) {
    res.writeHead(404).end('Not found');
    return;
  }
  const data = await readFile(new URL(fonts[file] ?? `./public${file}`, import.meta.url));
  res.writeHead(200, {
    'Content-Type': mime[file.split('.').pop()],
    // A hundred phones show the same pictures all night.
    'Cache-Control': pictures.has(file) ? 'public, max-age=86400' : 'no-cache',
  });
  res.end(data);
}

function publicOrigin(address) {
  if (!address) return null;
  if (URL.canParse(address) && new URL(address).protocol === 'https:') return new URL(address).origin;
  console.error('PUBLIC_URL has to be an https address. Joining from outside is off.');
  return null;
}

function isAdminKey(key) {
  const digest = text => createHash('sha256').update(text).digest();
  const { ADMIN_KEY } = process.env;
  return !!ADMIN_KEY && typeof key === 'string' && timingSafeEqual(digest(key), digest(ADMIN_KEY));
}

function send(socket, message) {
  if (socket?.readyState !== WebSocket.OPEN) return;
  // Someone who has stopped reading would fill up the memory.
  if (socket.bufferedAmount > 1e6) return socket.terminate();
  socket.send(JSON.stringify(message));
}

// The shared screen. It shows one room at a time, or how to join when there is none.
class Tv {
  screens = new Map();
  admins = new Set();
  // Questions the party has had, so that the next game brings new ones, in whichever room it is.
  used = new Set();
  room = null;
  lastPlayed = 0;
  casting = false;
  volume = 0.3;
  banner = '';

  constructor(address, publicUrl) {
    this.address = address;
    this.publicUrl = publicUrl;
    // Whether people can join from outside the Wi-Fi. null: not set up.
    this.outside = publicUrl ? true : null;
  }

  // Keeps the room it has until that ends, so a guest who presses "Host a game" can't take the screen by accident.
  show(room) {
    this.room = room;
    this.publish();
  }

  publish() {
    // By this computer's clock and time zone, so the TV's own don't matter. Midnight still counts two minutes later.
    const year = new Date(Date.now() - 120000).getFullYear() + 1;
    const extras = {
      now: Date.now(), newYear: { year, at: new Date(year, 0, 1).getTime() },
      banner: this.banner, volume: this.volume,
    };
    for (const [socket, origin] of this.screens) {
      send(socket, this.room ? { ...this.room.view(), ...extras, tv: true, link: this.room.link }
        : { type: 'idle', ...extras, link: origin });
    }
    this.tellAdmins();
  }

  // One message for everything that changed in the same go.
  tellAdmins() {
    clearImmediate(this.telling);
    this.telling = setImmediate(() => {
      if (!this.admins.size) return;
      const message = this.adminView();
      for (const socket of this.admins) send(socket, message);
    });
  }

  adminView() {
    const { room } = this;
    const {
      phase = null, turn = 0, number = 0, rounds = 0, prompt = null, unit, endsAt = null, locked = 0, size = 0,
    } = room?.game.view() ?? {};
    const players = (room?.game.players ?? []).toSorted((a, b) => b.score - a.score || a.time - b.time);
    return {
      type: 'admin', adminRun: room?.adminRun ?? null, pin: room?.pin ?? null, link: room?.link ?? null,
      phase, turn, number, rounds, prompt, unit, endsAt, now: Date.now(), locked, size, solo: false, auto: room?.auto ?? null,
      players: players.map(({ id, name, avatar, bot, online, score, pick }) =>
        ({ id, name, avatar, bot, online, score, locked: !!pick })),
      tv: { connected: this.screens.size > 0, casting: this.casting, volume: this.volume, banner: this.banner },
      refused: room?.game.refused ?? [],
      outside: this.outside,
      home: this.address(),
    };
  }

  // Runs pi/cast.py. The last line it prints on failure is written for the host.
  async runCast(...args) {
    check(process.env.CAST_PYTHON, 'Casting is not set up. Open this address with ?tv on the TV instead.');
    check(!this.casting, 'Still connecting to the TV. Try again in a moment.');
    this.casting = true;
    this.tellAdmins();
    const script = fileURLToPath(new URL('./pi/cast.py', import.meta.url));
    try {
      await promisify(execFile)(process.env.CAST_PYTHON, [script, ...args], { timeout: 60000 });
      // Give the page time to connect here, or to go away.
      await new Promise(resolve => setTimeout(resolve, 10000));
    } catch (error) {
      console.error('Casting:', error.stderr || error.message);
      throw new RuleError(error.stderr?.trim().split('\n').at(-1) || "Couldn't reach the TV.");
    } finally {
      this.casting = false;
      this.tellAdmins();
    }
  }

  // Opens /?tv on the Chromecast. That page then connects here as a screen.
  // Uses this computer's own address, never one a player sent.
  async cast(...options) {
    await this.runCast(...options, `${this.address()}/?tv`);
    check(this.screens.size, "The TV didn't open the game. Try again.");
    // Putting it back by itself doesn't count: the admin may have taken it off in the meantime.
    if (!options.length) this.isCast = true;
  }

  async uncast() {
    // First, or losing the page would put it straight back.
    this.isCast = false;
    clearTimeout(this.retry);
    await this.runCast('--stop');
  }

  // Chromecasts tend to close a page after ten minutes or so. Put it back, but only if people played in the
  // last hour, and only if nobody has put something else on (cast.py checks that).
  lost() {
    this.room?.publish();
    this.tellAdmins();
    this.putBack(5000);
  }

  putBack(delay, again = false) {
    clearTimeout(this.retry);
    this.retry = setTimeout(async () => {
      // Trying again is only for as long as there is a game to show.
      if (again && !this.room) return;
      if (!this.isCast || this.screens.size || Date.now() - this.lastPlayed > 3600000) return;
      try {
        await this.cast('--if-idle');
      } catch {
        this.putBack(30000, true);
      }
    }, delay);
  }
}

// 1.2 to 4 times too much or too little, in round numbers, as people guess.
function botGuess(value) {
  const factor = 1.2 * (4 / 1.2) ** Math.random();
  const guess = Number((Math.random() < 0.5 ? value * factor : value / factor).toPrecision(2));
  // Never more than parseNumber() takes.
  return String(Math.min(1e15, Number.isInteger(value) ? Math.round(guess) : guess));
}

function botAnswer({ value, groups }) {
  if (value !== undefined) return botGuess(value);
  const roll = Math.random();
  const options = groups[[0.33, 0.62, 0.84, 0.96, 1].findIndex(limit => roll < limit)];
  return options[Math.floor(Math.random() * options.length)].text;
}

class Room {
  members = new Map();
  timers = [];

  // The admin's room has a host seat that nobody sits in, so no socket.
  constructor(rooms, tv, socket, solo, origin) {
    this.rooms = rooms;
    this.tv = tv;
    this.solo = solo;
    this.game = new Game(solo ? undefined : tv.used);
    this.auto = !solo;
    this.adminRun = !socket;
    do {
      this.pin = String(randomInt(100000, 1000000));
    } while (rooms.has(this.pin));
    this.origin = joinOrigin(origin);
    this.host = this.attach(socket);
    if (solo) {
      this.host.player = this.game.add('You', avatars[0]);
      for (let i = 0; i < 5; i++) this.game.addBot();
    }
    rooms.set(this.pin, this);
    if (!solo && !tv.room) tv.room = this;
  }

  get link() {
    return `${this.tv.outside ? this.tv.publicUrl : this.origin}/?pin=${this.pin}`;
  }

  attach(socket, player) {
    const token = randomUUID();
    const member = { token, room: this, player, socket };
    this.members.set(token, member);
    if (socket) socket.member = member;
    send(socket, { type: 'session', pin: this.pin, token });
    return member;
  }

  resume(socket, member) {
    clearTimeout(member.cleanup);
    // After a Wi-Fi drop the old connection can look alive for minutes. The newest one always wins.
    if (member.socket) {
      member.socket.member = null;
      member.socket.close(4000);
    }
    socket.member = member;
    member.socket = socket;
    if (member.player) member.player.online = true;
  }

  view(player) {
    return {
      type: 'state', ...this.game.view(player), now: Date.now(),
      pin: this.pin, solo: this.solo, auto: this.auto, hostOnline: this.adminRun || !!this.host.socket,
    };
  }

  publish() {
    const onTv = this.tv.room === this && this.tv.screens.size > 0;
    for (const member of this.members.values()) {
      if (!member.socket) continue;
      const host = member === this.host;
      send(member.socket, {
        ...this.view(member.player), host, onTv,
        link: host && !this.solo && this.game.phase === 'lobby' ? this.link : undefined,
      });
    }
    if (this.tv.room === this) this.tv.publish();
  }

  disconnect(member) {
    member.socket = null;
    member.goneAt = Date.now();
    if (member.player) member.player.online = false;
    // Keep the seat across a refresh, or while a phone is asleep in a pocket.
    if (member === this.host) {
      member.cleanup = setTimeout(() => this.end('The host disconnected.'), 3600000);
    } else {
      member.cleanup = setTimeout(() => {
        this.sweep();
        this.publish();
      }, patience);
    }
    this.publish();
  }

  // In the lobby, people who have been gone for too long lose their seat. During a game they keep it.
  sweep() {
    if (this.game.phase !== 'lobby') return;
    for (const member of this.members.values()) {
      // Timers can be a moment early.
      if (member === this.host || member.socket || Date.now() - member.goneAt < patience - 1000) continue;
      this.dismiss(member);
      this.game.remove(member.player);
    }
  }

  leave(member) {
    if (member === this.host) return this.end('The host ended the game.', member);
    this.dismiss(member);
    this.game.leave(member.player);
    this.vacate(member.player);
    this.settle();
  }

  // When the last person who was really there goes, back to the lobby instead of on to the podium, where nobody can join.
  vacate(gone) {
    if (!['question', 'results'].includes(this.game.phase)) return;
    if (this.game.players.some(p => !p.bot && (p.online || !gone.online))) return;
    this.clearTimers();
    this.game.reset();
    this.sweep();
  }

  // The admin runs a guest's game from here on. The guest can keep playing, but no longer end it.
  takeOver() {
    if (this.adminRun) return;
    this.adminRun = true;
    const guest = this.host;
    this.host = this.attach();
    clearTimeout(guest.cleanup);
    if (!guest.player) this.dismiss(guest, `The party host runs this game now. Join with PIN ${this.pin} to play.`);
    else if (!guest.socket) return this.disconnect(guest);
    this.publish();
  }

  dismiss(member, message) {
    this.members.delete(member.token);
    clearTimeout(member.cleanup);
    if (member.socket) {
      send(member.socket, { type: 'left', message });
      member.socket.member = null;
    }
  }

  kick(id) {
    const player = this.game.find(id);
    this.game.remove(player);
    const member = [...this.members.values()].find(m => m.player === player);
    if (member === this.host) member.player = null;
    else if (member) this.dismiss(member, 'The host removed you from the game.');
    this.vacate(player);
    this.settle();
  }

  // After someone answered or went away: the round is over once nobody is left to wait for.
  settle() {
    if (this.game.phase === 'question' && this.game.allLocked) this.finishRound();
    else this.publish();
  }

  // Whoever ended it, if that was a player, doesn't need telling.
  end(message, by) {
    this.clearTimers();
    this.rooms.delete(this.pin);
    for (const member of this.members.values()) this.dismiss(member, member === by ? undefined : message);
    if (this.tv.room === this) this.tv.show([...this.rooms.values()].find(room => !room.solo) ?? null);
    this.tv.room?.publish();
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  timeRound() {
    const game = this.game;
    this.timers.push(setTimeout(() => this.finishRound(), game.endsAt - Date.now()));
    for (const player of game.players.filter(p => p.bot)) {
      const text = botAnswer(game.question);
      this.timers.push(setTimeout(() => {
        const now = Date.now();
        if (now >= game.endsAt) return this.finishRound();
        game.lock(player, text, now);
        this.settle();
      }, 1300 + Math.random() * 5500));
    }
  }

  finishRound() {
    // Throws if the round is over already, and then the timer for the next one has to stay.
    this.game.reveal();
    this.setAuto(this.auto);
  }

  setAuto(on) {
    this.auto = on;
    if (this.game.phase === 'results') {
      this.clearTimers();
      if (on) this.timers.push(setTimeout(() => this.advance(), pause));
    }
    this.publish();
  }

  advance() {
    this.clearTimers();
    this.game.next(Date.now());
    if (this.game.phase === 'question') this.timeRound();
    this.publish();
  }

  act(member, msg) {
    const game = this.game;
    this.tv.lastPlayed = Date.now();
    if (msg.type === 'leave') return this.leave(member);
    if (['answer', 'reveal', 'next'].includes(msg.type)) {
      check(msg.turn === game.turn, 'That question has ended.');
    }
    if (msg.type === 'answer') {
      try {
        game.lock(member.player, msg.text, Date.now());
      } finally {
        // They can see the refused ones.
        this.tv.tellAdmins();
      }
      return this.settle();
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
        case 'showOnTv': {
          check(!this.solo, 'Host a game to use the TV.');
          const before = this.tv.room;
          check(before === this || !before?.adminRun, 'The TV is busy with another game.');
          this.tv.show(this);
          if (before !== this) before?.publish();
          // Pressing it when the game should be on the TV already means that it isn't.
          if (!this.tv.screens.size || before === this) {
            this.tv.cast().catch(error =>
              send(member.socket, { type: 'error', action: msg.type, message: error.message }));
          }
          break;
        }
        case 'start':
          game.start(msg.length, msg.seconds, Date.now(), msg.pack);
          this.timeRound();
          break;
        case 'reveal':
          return this.finishRound();
        case 'next':
          check(game.phase === 'results', 'Wait for the results.');
          return this.advance();
        case 'again':
          game.replay();
          this.sweep();
          break;
        default:
          throw new RuleError('Unknown game action.');
      }
    }
    this.publish();
  }
}

function runAdmin(rooms, tv, msg, origin) {
  const { room } = tv;
  tv.lastPlayed = Date.now();
  switch (msg.do) {
    case 'cast':
      room?.takeOver();
      return tv.cast();
    case 'uncast': return tv.uncast();
    case 'volume':
      check(typeof msg.value === 'number' && msg.value >= 0 && msg.value <= 1, 'Use a volume from 0 to 1.');
      tv.volume = msg.value;
      return tv.publish();
    case 'banner':
      check(typeof msg.text === 'string' && msg.text.trim().length <= 80, 'Use at most 80 characters.');
      tv.banner = msg.text.trim();
      return tv.publish();
    case 'outside':
      check(tv.outside !== null, 'Joining from outside is not set up.');
      check(typeof msg.on === 'boolean', 'Turn it on or off.');
      tv.outside = msg.on;
      // Their links have changed.
      for (const each of rooms.values()) each.publish();
      return tv.tellAdmins();
    case 'create':
      check(!room, 'A game is already on the TV. End it first.');
      return new Room(rooms, tv, null, false, origin).publish();
  }
  check(room, 'There is no game on the TV.');
  switch (msg.do) {
    case 'start': case 'reveal': case 'next': case 'again': case 'addBot':
      room.act(room.host, { ...msg, type: msg.do });
      return room.takeOver();
    case 'end': return room.end('The host ended the game.');
    case 'kick': return room.kick(msg.id);
    case 'accept':
      room.game.accept(msg.id, msg.text);
      return room.settle();
    case 'points':
      room.game.addPoints(room.game.find(msg.id), msg.by);
      return room.publish();
    case 'auto':
      check(typeof msg.on === 'boolean', 'Turn it on or off.');
      return room.setAuto(msg.on);
    default: throw new RuleError('Unknown admin action.');
  }
}

export function createGameServer() {
  const rooms = new Map();
  const publicUrl = publicOrigin(process.env.PUBLIC_URL);
  const tv = new Tv(() => joinOrigin(`http://localhost:${server.address().port}`), publicUrl);
  // Loading a code and joining are counted apart, so that nobody can block joining by loading pages.
  const missedJoins = [];
  const missedCodes = [];

  // Where someone outside really is. Tailscale writes this header itself, over anything they send.
  // A home has a whole /64 of IPv6 addresses, so those count as one.
  function addressOf(req) {
    const address = String(req.headers['x-forwarded-for'] ?? '');
    return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
  }

  // For people outside: sixty wrong PINs a minute from one address, so one person can't block joining for the rest,
  // and six hundred between all of them, so nobody can try them all.
  function findFromOutside(pin, misses, address) {
    const now = Date.now();
    while (misses[0]?.at <= now - 60000) misses.shift();
    const theirs = misses.filter(miss => miss.address === address).length;
    check(theirs < 60 && misses.length < 600, 'Too many wrong PINs. Try again in a minute.');
    const room = rooms.get(pin);
    if (room && !room.solo) return room;
    misses.push({ at: now, address });
    throw new RuleError('No game found. Check the PIN and try again.');
  }

  function mayFetch(path, address) {
    const pin = path.match(/^\/qr\/(\d{6})$/)?.[1];
    if (!pin) return outsideFiles.has(path);
    try {
      return tv.outside && !!findFromOutside(pin, missedCodes, address);
    } catch {
      return false;
    }
  }

  // `outside` is about which listener they came in through. Nothing they send can change it.
  function listener(outside) {
    const http = createServer((req, res) => {
      if (outside && !mayFetch(req.url.split('?')[0], addressOf(req))) return res.writeHead(404).end('Not found');
      serve(req, res, rooms).catch(error => {
        if (error.code === 'ENOENT') return res.writeHead(404).end('Not found');
        console.error(error);
        res.writeHead(500).end('Could not load this resource.');
      });
    });
    const live = new WebSocketServer({
      server: http, path: '/live', maxPayload: 2048,
      verifyClient: ({ origin, req }) => {
        // Another website open on somebody's phone may not use the game behind their back.
        if (!outside) return !origin || (URL.canParse(origin) && new URL(origin).host === req.headers.host);
        const open = [...live.clients].filter(socket => socket.readyState === WebSocket.OPEN);
        if (open.length < 200) return true;
        // Someone who isn't in a game makes room.
        const idle = open.find(socket => !socket.member);
        idle?.terminate();
        return !!idle;
      },
    });
    // Notice phones and TVs that vanished without saying so.
    const heartbeat = setInterval(() => {
      for (const socket of live.clients) {
        if (socket.missed) socket.terminate();
        socket.missed = true;
        socket.ping();
      }
    }, 12000);
    live.on('connection', (socket, req) => connected(socket, req, outside));
    http.on('close', () => {
      clearInterval(heartbeat);
      live.close();
    });
    return http;
  }

  // The room someone wants to enter, and their seat if they had one. The same answer for a wrong PIN and a
  // wrong token, so resuming can't be used to look for PINs either.
  function find(msg, outside, address) {
    check(['lookup', 'join', 'resume'].includes(msg.type), 'Join the game first.');
    // Those who are already playing can always come back.
    if (outside && msg.type !== 'resume') check(tv.outside, 'Joining from outside is off. Connect to the Wi-Fi and scan the code again.');
    if (msg.type === 'resume') {
      const room = rooms.get(msg.pin);
      const member = room?.members.get(msg.token);
      check(member && !(outside && member === room.host), 'This game has ended.');
      return { room, member };
    }
    const room = outside ? findFromOutside(msg.pin, missedJoins, address) : rooms.get(msg.pin);
    check(room, 'No game found. Check the PIN and try again.');
    check(!room.solo, 'This game is not open for joining.');
    return { room };
  }

  function connected(socket, req, outside) {
    socket.on('pong', () => { socket.missed = false; });
    const origin = req.headers.origin || `http://${req.headers.host}`;
    socket.on('message', async data => {
      // Messages can still come in after we have hung up.
      if (socket.readyState !== WebSocket.OPEN) return;
      if (outside) {
        const second = Math.floor(Date.now() / 1000);
        if (socket.second !== second) Object.assign(socket, { second, count: 0 });
        if (++socket.count > 40) return socket.close(1008);
      }
      let msg, found;
      try {
        try {
          msg = JSON.parse(data);
        } catch {
          throw new RuleError("That didn't go through. Try again.");
        }
        check(typeof msg?.type === 'string', 'Missing game action.');
        if (outside) check(outsideActions.has(msg.type), 'That only works on the Wi-Fi.');
        if (msg.type === 'tv') {
          tv.screens.set(socket, joinOrigin(`http://${req.headers.host}`));
          tv.publish();
          tv.room?.publish();
          return;
        }
        if (msg.type === 'admin') {
          if (msg.do !== undefined) {
            check(tv.admins.has(socket), 'Open the admin link first.');
            return await runAdmin(rooms, tv, msg, origin);
          }
          check(isAdminKey(msg.key), 'This admin link is wrong.');
          tv.admins.add(socket);
          return tv.tellAdmins();
        }
        if (socket.member) return socket.member.room.act(socket.member, msg);
        if (msg.type === 'create') {
          new Room(rooms, tv, socket, msg.solo === true, origin).publish();
          return;
        }
        found = find(msg, outside, addressOf(req));
        const { room, member } = found;
        if (msg.type === 'lookup') return send(socket, { type: 'found', pin: msg.pin });
        if (member) room.resume(socket, member);
        else room.attach(socket, room.game.add(msg.name, msg.avatar));
        room.publish();
      } catch (error) {
        if (!(error instanceof RuleError)) console.error(error);
        send(socket, {
          type: 'error', action: msg?.type, do: msg?.do,
          message: error instanceof RuleError ? error.message : "That didn't go through. Try again.",
        });
        // Someone outside who isn't in a game and keeps getting it wrong is guessing.
        if (outside && !socket.member && !found) {
          socket.strikes = (socket.strikes ?? 0) + 1;
          if (socket.strikes >= 8) socket.close(1008);
        }
      }
    });
    socket.on('error', error => { if (!outside) console.error('Player connection:', error.message); });
    socket.on('close', () => {
      tv.admins.delete(socket);
      if (tv.screens.delete(socket)) tv.lost();
      if (socket.member) socket.member.room.disconnect(socket.member);
    });
  }

  const server = listener(false);
  if (publicUrl) {
    // Only for Tailscale Funnel on this same computer, which passes on what comes in at PUBLIC_URL.
    server.outside = listener(true).on('error', error => console.error('Joining from outside:', error.message));
    server.on('listening', () => server.outside.listen(Number(process.env.PUBLIC_PORT || 4318), '127.0.0.1'));
  }
  server.on('close', () => {
    server.outside?.close();
    tv.admins.clear();
    clearTimeout(tv.retry);
    for (const room of rooms.values()) room.end('Server stopped.');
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
