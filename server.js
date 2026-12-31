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
import { startGame } from './modes.js';
import { avatars, memes, picture } from './public/rules.js';

// The only pictures there are, so no path from a visitor reaches the disk.
const pictures = new Set([...avatars.map(id => picture(id)), ...Object.keys(memes).map(id => picture(id, true))]);

// All that people outside the Wi-Fi can do. Anything not listed here is refused.
const outsideFiles = new Set(['/', '/index.html', '/style.css', '/main.js', '/views.js', '/music.js', '/rules.js', '/stream.js',
  '/order.js', '/order.css', '/match.js', '/match.css',
  '/avatars.svg', '/icon.svg', '/logo.svg', '/archivo.woff2', ...pictures]);
const outsideActions = new Set(['lookup', 'join', 'resume', 'peek', 'answer', 'survey', 'leave']);

const noGame = 'No game found. Check the PIN and try again.';

// How long a phone may be asleep before its player is taken out of the lobby.
const patience = 900000;

// How long a game waits when everybody's connection is gone.
const deserted = 120000;

// How long a phone has to come back before the others stop waiting for its answer.
const blink = 5000;

// How many people who are no longer on the list can still have their seat back.
const mostAbsent = 200;

// How long the results stay up when rounds advance by themselves.
const pause = 10000;

// How long votes, answers and arrivals are collected before everyone hears about them. Whoever did it hears at once.
const beat = 100;
// The real one, also in tests that have a clock of their own.
const later = setTimeout;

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

// The 11-character id in a YouTube link. The TV only ever gets this, never an address someone typed.
export function videoId(link) {
  check(typeof link === 'string' && link.trim() && link.length <= 500, 'Paste a YouTube link.');
  const text = link.trim();
  const url = URL.parse(/^https?:/i.test(text) ? text : `https://${text}`);
  const host = url?.hostname.replace(/^(www|m|music)\./, '');
  check(['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host), 'Only YouTube links work here.');
  const id = host === 'youtu.be' ? url.pathname.slice(1).replace(/\/$/, '')
    : url.pathname.replace(/\/$/, '') === '/watch' ? url.searchParams.get('v')
      : url.pathname.match(/^\/(?:live|embed|shorts)\/([^/]+)\/?$/)?.[1];
  check(/^[\w-]{11}$/.test(id ?? ''), "That link isn't to one video. Open the stream on YouTube, tap Share and copy that link.");
  return id;
}

// What the TV can report about the stream, as the host reads it.
const streamProblems = {
  refused: "YouTube won't play this one here. It is private or deleted, or its channel doesn't allow it on other pages. Use another link.",
  offline: "The TV couldn't reach YouTube. Check its internet, then choose Corner or Full screen again.",
  stuck: "The stream didn't play for a minute. It may not have started yet, or the internet is too slow. Try again later or use another link.",
  ended: 'The stream has ended. Paste another link.',
  player: "The TV couldn't play this stream. Choose Corner or Full screen to try again, or use another link.",
  sound: "The TV won't play this stream with sound, so it is playing without.",
};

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
  // A YouTube video in the corner of the TV or over all of it. The TV gets it from YouTube, not from here.
  stream = { id: null, show: 'off', sound: false };
  streamProblem = '';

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
    const extras = { now: Date.now(), banner: this.banner, volume: this.volume, stream: this.stream };
    for (const [socket, origin] of this.screens) {
      send(socket, this.room ? { ...this.room.view(), ...extras, tv: true, link: this.room.link }
        : { type: 'idle', ...extras, link: origin });
    }
    this.tellAdmins();
  }

  setStream({ url, show = this.stream.show, sound = this.stream.sound }) {
    const id = url === undefined ? this.stream.id : videoId(url);
    check(['off', 'corner', 'full'].includes(show), 'Choose Off, Corner or Full screen.');
    check(typeof sound === 'boolean', 'Turn it on or off.');
    check(id || show === 'off', 'Paste a YouTube link first.');
    this.stream = { id, show, sound };
    this.streamProblem = '';
    this.publish();
  }

  // The TV has closed the window by itself, or turned its sound off.
  streamFailed({ id, problem }) {
    if (id !== this.stream.id || this.stream.show === 'off' || !Object.hasOwn(streamProblems, problem)) return;
    this.stream = { ...this.stream, ...(problem === 'sound' ? { sound: false } : { show: 'off' }) };
    this.streamProblem = streamProblems[problem];
    this.publish();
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
    // What anyone can see, so never an answer to the survey.
    const {
      mode = 'classic', phase = null, turn = 0, number = 0, rounds = 0, prompt = null, unit, endsAt = null, locked = 0, size = 0,
      teams, worth, alive, started, people, notice,
    } = room?.game.view() ?? {};
    const players = (room?.game.players ?? []).toSorted(room?.game.compare);
    return {
      type: 'admin', adminRun: room?.adminRun ?? null, pin: room?.pin ?? null, link: room?.link ?? null,
      mode, teams, worth, alive, started, people, notice,
      phase, turn, number, rounds, prompt, unit, endsAt, now: Date.now(), locked, size, solo: false, auto: room?.auto ?? null,
      players: players.map(player => {
        const { id, name, avatar, bot, online, score, team, alive } = player;
        return { id, name, avatar, bot, online, score, team, alive, locked: room.game.isDone(player) };
      }),
      tv: { connected: this.screens.size > 0, casting: this.casting, volume: this.volume, banner: this.banner,
        stream: { ...this.stream, problem: this.streamProblem } },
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

// What someone may know about a seat before it is theirs. A host who only watches has no player.
const seatOf = player => ({ name: player?.name, avatar: player?.avatar, score: player?.score });

class Room {
  members = new Map();
  // Why a token no longer works. Only told to whoever has that token.
  gone = new Map();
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
    // They were taken off the list in the meantime. This throws if someone has their name now.
    if (this.isAbsent(member)) member.player = this.game.add(member.player.name, member.player.avatar);
    clearTimeout(member.cleanup);
    // After a Wi-Fi drop the old connection can look alive for minutes. The newest one always wins.
    if (member.socket) {
      member.socket.member = null;
      member.socket.close(4000);
    }
    socket.member = member;
    member.socket = socket;
    member.left = false;
    if (member.player) member.player.online = true;
  }

  isAbsent(member) {
    return !!member.player && !this.game.players.includes(member.player);
  }

  // Someone with a token gets their own seat, if they still can.
  hasSeat(member) {
    const { game } = this;
    return !this.isAbsent(member) || (game.phase !== 'podium' && game.players.length < 100 && !game.named(member.player.name));
  }

  // The player who has this name but is away. Whoever comes in with that name is probably them, on another browser.
  // The host's seat runs the game, so that one takes the token.
  awayAs(name) {
    const player = this.game.named(name);
    if (!player || player.bot || player.online || player === this.host.player) return;
    return [...this.members.values()].find(m => m.player === player);
  }

  takeSeat(socket, member) {
    this.members.delete(member.token);
    this.gone.set(member.token, { message: 'Your seat is in use on another device. You can join with another name.', taken: true });
    clearTimeout(member.cleanup);
    member.player.online = true;
    this.attach(socket, member.player);
  }

  join(socket, { name, avatar }) {
    // Someone who pressed Leave long ago can't keep the last place. In the lobby nor can a phone that is away.
    const { phase, running } = this.game;
    if ((running || phase === 'lobby') && this.game.players.length >= 100) {
      // Nobody loses a seat to someone who can't come in anyway.
      this.game.checkProfile(name, avatar);
      const [gone] = [...this.members.values()].filter(m => m !== this.host && m.player && !m.socket && (m.left || phase === 'lobby') && !this.isAbsent(m)).sort((a, b) => a.goneAt - b.goneAt);
      if (gone) this.game.remove(gone.player);
      this.forgetAbsent();
    }
    this.attach(socket, this.game.add(name, avatar));
  }

  view(player) {
    return {
      type: 'state', ...this.game.view(player), now: Date.now(),
      pin: this.pin, solo: this.solo, auto: this.auto, hostOnline: this.adminRun || !!this.host.socket,
    };
  }

  tell(member) {
    if (!member.socket) return;
    const host = member === this.host;
    send(member.socket, {
      ...this.view(member.player), host, onTv: this.tv.room === this && this.tv.screens.size > 0,
      link: host && !this.solo && this.game.phase === 'lobby' ? this.link : undefined,
    });
  }

  // Everyone, right away. For a new phase and whatever the host does.
  publish() {
    this.changed = false;
    this.checkDeserted();
    // Goes on where it stopped, and publishes that.
    if (this.held && !this.isDeserted) return this.held();
    this.game.arrange(Date.now());
    for (const member of this.members.values()) this.tell(member);
    if (this.tv.room === this) this.tv.publish();
  }

  // `member` right away, and everyone within a beat, unless a publish() comes first.
  // Each message is made when it is sent, so none is ever older than the one before it.
  publishSoon(member) {
    this.checkDeserted();
    if (this.held && !this.isDeserted) return this.publish();
    // Before anyone hears anything, or someone who has just come in would have no match yet.
    this.game.arrange(Date.now());
    if (member) this.tell(member);
    this.changed = true;
    this.soon ??= later(() => {
      this.soon = null;
      if (this.changed) this.publish();
    }, beat);
  }

  disconnect(member) {
    member.socket = null;
    member.goneAt = Date.now();
    const wait = this.game.grace ?? blink;
    if (member.player) Object.assign(member.player, { online: false, awaited: Date.now() + wait });
    // Keep the seat across a refresh, or while a phone is asleep in a pocket.
    if (member === this.host) {
      member.cleanup = setTimeout(() => this.end('The host disconnected.'), 3600000);
    } else {
      member.cleanup = setTimeout(() => {
        this.sweep();
        this.publish();
      }, patience);
    }
    // Not one of the round's timers: the next round can start in the meantime, and would wait for them too.
    setTimeout(() => {
      if (this.game.open && this.rooms.get(this.pin) === this) this.settle();
    }, wait).unref();
    this.publishSoon();
  }

  // There are people in the game, and none of them are connected, or too few for this game.
  get isDeserted() {
    const people = this.game.players.filter(p => !p.bot);
    return people.length > 0 && people.filter(p => p.online).length < (this.game.quorum ?? 1);
  }

  checkDeserted() {
    if (this.solo || !this.game.running || !this.isDeserted) {
      clearTimeout(this.giveUp);
      this.giveUp = null;
    } else {
      this.giveUp ??= setTimeout(() => this.backToLobby(), deserted);
    }
  }

  // Nothing moves on by itself while everybody is away.
  whenAround(action) {
    this.held = action;
    if (!this.isDeserted) action();
  }

  backToLobby() {
    this.clearTimers();
    this.game.reset();
    this.sweep();
    this.publish();
  }

  // In the lobby, people who left or have been gone for too long are off the list. During a game they stay on it.
  // Either way their token still gives them their name and picture back.
  sweep() {
    if (this.game.phase !== 'lobby') return;
    for (const member of this.members.values()) {
      if (member === this.host || member.socket || this.isAbsent(member)) continue;
      // Timers can be a moment early.
      if (member.left || Date.now() - member.goneAt >= patience - 1000) this.game.remove(member.player);
    }
    this.forgetAbsent();
  }

  forgetAbsent() {
    const absent = [...this.members.values()].filter(m => this.isAbsent(m));
    for (const member of absent.slice(0, -mostAbsent)) this.dismiss(member);
  }

  leave(member) {
    if (member === this.host) return this.end('The host ended the game.', member);
    send(member.socket, { type: 'left', rejoin: true });
    member.socket.member = null;
    member.socket = null;
    Object.assign(member, { left: true, goneAt: Date.now() });
    // Gone for good as far as arrange() is concerned, unlike a phone that lost its connection.
    Object.assign(member.player, { online: false, awaited: 0, awayAt: -Infinity });
    this.sweep();
    this.settle();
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
    else if (member) {
      const message = 'The host removed you from the game.';
      this.gone.set(member.token, { message });
      this.dismiss(member, message);
    }
    // Without anybody but bots, back to the lobby instead of on to the podium, where nobody can join.
    if (this.game.running && !this.game.players.some(p => !p.bot)) return this.backToLobby();
    this.settle();
  }

  // After someone answered or went away: the round is over once nobody is left to wait for.
  // `by` is whoever answered.
  settle(by) {
    const { game } = this;
    game.arrange(Date.now());
    if (game.open && game.allLocked && !this.isDeserted) {
      const before = game.endsAt;
      const end = game.closeAt(Date.now());
      if (end <= Date.now()) return this.finishRound();
      if (end !== before) this.stopAt(end);
    }
    this.publishSoon(by);
  }

  // An earlier end doesn't need the later timer gone: whichever is first takes the others with it.
  stopAt(end) {
    this.timers.push(setTimeout(() => this.whenAround(() => this.finishRound()), end - Date.now()));
  }

  // Whoever ended it, if that was a player, doesn't need telling.
  end(message, by) {
    this.clearTimers();
    this.changed = false;
    clearTimeout(this.giveUp);
    this.rooms.delete(this.pin);
    for (const member of this.members.values()) this.dismiss(member, member === by ? undefined : message);
    if (this.tv.room === this) this.tv.show([...this.rooms.values()].find(room => !room.solo) ?? null);
    this.tv.room?.publish();
  }

  clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.held = null;
  }

  timeRound() {
    const game = this.game;
    this.stopAt(game.endsAt);
    for (const player of game.players.filter(p => p.bot)) {
      const answer = game.botAnswer();
      this.timers.push(setTimeout(() => {
        const now = Date.now();
        // Too late, or removed.
        if (now >= game.endsAt || !game.players.includes(player)) return;
        game.take(player, answer, now);
        this.settle();
      }, 1300 + Math.random() * 5500));
    }
  }

  finishRound() {
    // Throws if the round is over already, and then the timer for the next one has to stay.
    this.game.reveal(Date.now());
    this.clearTimers();
    // After a survey comes the first question, or the lobby if there was too little to ask about.
    if (this.game.phase === 'question') this.timeRound();
    this.sweep();
    this.setAuto(this.auto);
  }

  setAuto(on) {
    this.auto = on;
    if (this.game.phase === 'results') {
      this.clearTimers();
      if (on) this.timers.push(setTimeout(() => this.whenAround(() => this.advance()), pause));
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
    if (['answer', 'survey', 'reveal', 'next'].includes(msg.type)) {
      check(msg.turn === game.turn, 'That question has ended.');
    }
    if (msg.type === 'answer' || msg.type === 'survey') {
      check((msg.type === 'survey') === (game.phase === 'survey'), 'That question has ended.');
      try {
        // The same vote again changes nothing for the others.
        if (game.take(member.player, msg, Date.now()) === false) return this.tell(member);
      } catch (error) {
        // They can see the refused ones.
        this.tv.tellAdmins();
        throw error;
      }
      return this.settle(member);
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
          check(!this.solo || (msg.mode ?? 'classic') === 'classic', 'Host a game to play this one.');
          this.game = startGame(game, msg, Date.now());
          this.timeRound();
          break;
        case 'reveal':
          return this.finishRound();
        case 'next':
          if (game.phase === 'survey') return this.finishRound();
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
    case 'stream': return tv.setStream(msg);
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
    return address.includes(':') ? address.split('::')[0].split(':').slice(0, 4).join(':') : address;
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
    throw new RuleError(noGame);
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
    // `ws` passes on the server's errors. A port that is taken outside may not end the game on the Wi-Fi.
    if (outside) live.on('error', () => {});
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
    check(['lookup', 'join', 'resume', 'peek'].includes(msg.type), 'Join the game first.');
    // Those who are already playing can always come back.
    if (outside && !['resume', 'peek'].includes(msg.type)) check(tv.outside, 'Joining from outside is off. Connect to the Wi-Fi and scan the code again.');
    if (msg.type === 'resume') {
      const room = rooms.get(msg.pin);
      const member = room?.members.get(msg.token);
      check(member && !(outside && member === room.host), room?.gone.get(msg.token)?.message ?? 'This game has ended.');
      return { room, member };
    }
    const room = outside ? findFromOutside(msg.pin, missedJoins, address) : rooms.get(msg.pin);
    if (msg.type === 'peek') {
      const member = room?.members.get(msg.token);
      if (member && !(outside && member === room.host) && room.hasSeat(member)) return { room, member };
      // A wrong token counts like a wrong PIN, and looks like one.
      if (outside && room) missedJoins.push({ at: Date.now(), address });
      throw new RuleError(noGame);
    }
    check(room, noGame);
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
        if (msg.type === 'stream' && tv.screens.has(socket)) return tv.streamFailed(msg);
        if (msg.type === 'admin') {
          if (msg.do !== undefined) {
            check(tv.admins.has(socket), 'Open the admin link first.');
            return await runAdmin(rooms, tv, msg, origin);
          }
          check(isAdminKey(msg.key), 'This admin link is wrong.');
          tv.admins.add(socket);
          return tv.tellAdmins();
        }
        if (socket.member) {
          const { room } = socket.member;
          // The second half of a double tap: they are in.
          if (msg.type === 'join' && msg.pin === room.pin) return room.tell(socket.member);
          return room.act(socket.member, msg);
        }
        if (msg.type === 'create') {
          new Room(rooms, tv, socket, msg.solo === true, origin).publish();
          return;
        }
        found = find(msg, outside, addressOf(req));
        const { room, member } = found;
        if (msg.type === 'lookup') return send(socket, { type: 'found', pin: msg.pin });
        if (msg.type === 'peek') return send(socket, { type: 'seat', pin: msg.pin, ...seatOf(member.player) });
        if (member) {
          room.resume(socket, member);
        } else {
          const away = room.awayAs(msg.name);
          if (away && msg.back !== true) return send(socket, { type: 'seatTaken', ...seatOf(away.player) });
          if (away) room.takeSeat(socket, away);
          else room.join(socket, msg);
        }
        room.publishSoon(socket.member);
      } catch (error) {
        if (!(error instanceof RuleError)) console.error(error);
        const gone = ['resume', 'peek'].includes(msg?.type) ? rooms.get(msg.pin)?.gone.get(msg.token) : undefined;
        if (msg?.type === 'peek' && error.message === noGame) send(socket, { type: 'noSeat', ...gone });
        else send(socket, {
          type: 'error', action: msg?.type, do: msg?.do, taken: gone?.taken,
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
