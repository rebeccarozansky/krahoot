// The livestream window on the TV. YouTube's own player runs here, so no video goes through the game's server.
// https://developers.google.com/youtube/iframe_api_reference
// Private and deleted videos get the same code as ones that may not play on other pages.
const refusals = [2, 100, 101, 150];
const box = document.querySelector('#stream');
let last, api, player, watch, id, wanted, tell, volume, ready, played, unmutedAt;

function loadApi() {
  return api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = reject;
    document.head.append(script);
  }).catch(error => {
    // So that the next try loads it again.
    api = null;
    throw error;
  });
}

function close() {
  clearInterval(watch);
  // The player may be half made, and then it can't clean up after itself.
  try { player?.destroy(); } catch {}
  player = id = last = null;
  box.replaceChildren();
  box.className = '';
  document.body.classList.remove('with-stream', 'stream-full');
}

function fail(problem) {
  const failed = id;
  close();
  tell(failed, problem);
}

function applySound() {
  if (!ready) return;
  player.setVolume(volume * 100);
  if (!wanted.sound) player.mute();
  else if (player.isMuted() && player.getPlayerState() === YT.PlayerState.PLAYING) {
    unmutedAt = performance.now();
    player.unMute();
  }
}

// The browser has refused to play it with sound.
function withoutSound() {
  wanted = { ...wanted, sound: false };
  player.mute();
  player.playVideo();
  tell(id, 'sound');
}

function changed({ data }) {
  const { PLAYING, PAUSED, ENDED } = YT.PlayerState;
  if (data === PLAYING) {
    played = performance.now();
    applySound();
  }
  if (data === PAUSED) {
    if (wanted.sound && performance.now() - unmutedAt < 3000) withoutSound();
    // Nobody can press play on the TV.
    else player.playVideo();
  }
  if (data === ENDED) fail('ended');
}

async function open() {
  const mine = id = wanted.id;
  ready = false;
  unmutedAt = -Infinity;
  const opened = played = performance.now();
  let tick = 0;
  watch = setInterval(() => {
    const now = performance.now();
    if (ready && player.getPlayerState() === YT.PlayerState.PLAYING) played = now;
    else if (ready && ++tick % 5 === 0) player.playVideo();
    if (!ready && now - opened > 25000) {
      // Its script came, but not the rest. Forget it, or every later try would wait for this one.
      if (!window.YT?.Player) api = window.YT = null;
      fail('offline');
    }
    // Long enough for the ads before it.
    else if (now - played > 60000) fail(navigator.onLine ? 'stuck' : 'offline');
  }, 1000);
  try {
    await loadApi();
  } catch {
    if (id === mine) fail('offline');
    return;
  }
  // Something else may have been chosen while it loaded.
  if (id !== mine || player) return;
  const place = document.createElement('div');
  box.append(place);
  // Only muted videos may start by themselves everywhere. The sound comes on once it plays.
  player = new YT.Player(place, {
    width: '100%', height: '100%', videoId: id,
    playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, origin: location.origin },
    events: {
      onReady: () => { ready = true; applySound(); player.playVideo(); },
      onStateChange: changed,
      onAutoplayBlocked: () => { if (wanted.sound) withoutSound(); },
      onError: ({ data }) => {
        console.error('YouTube player error', data);
        fail(refusals.includes(data) ? 'refused' : 'player');
      },
    },
  });
}

// `report(id, problem)` tells the server why the window has closed.
export function showStream(stream, level, report) {
  tell = report;
  // It comes with every answer somebody gives, and nearly always says the same.
  const asked = JSON.stringify([stream, level]);
  if (asked === last) return;
  wanted = stream;
  volume = level;
  if (stream.show === 'off' || stream.id !== id) close();
  if (stream.show === 'off') return;
  last = asked;
  // Only the size changes between corner and full screen, so it plays on.
  box.className = stream.show;
  document.body.classList.toggle('with-stream', stream.show === 'corner');
  document.body.classList.toggle('stream-full', stream.show === 'full');
  if (id) applySound();
  else open();
}
