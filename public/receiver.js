// A Chromecast closes a page after about five minutes without media. DashCast puts this page in its own place,
// so this page has to tell the Chromecast that it is still in use. Much like github.com/swiergot/ha-catt-fix,
// but with a video: a picture counts as paused, and some TVs close the page anyway.
const library = 'https://www.gstatic.com/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js';

export function stayOpen() {
  if (!navigator.userAgent.includes('CrKey')) return;
  const script = document.createElement('script');
  script.src = library;
  // Without the internet this doesn't load. The game goes on, and the server puts the page back when it is closed.
  script.onload = () => {
    try { start(); } catch (error) { console.error('Staying open:', error); }
  };
  document.head.append(script);
}

function start() {
  const { framework } = window.cast;
  const context = framework.CastReceiverContext.getInstance();
  // The library wants a player on the page. style.css makes it as good as invisible.
  document.body.append(document.createElement('cast-media-player'));
  const player = context.getPlayerManager();
  // Half an hour of black, without a sound track, so the game keeps the sound to itself.
  const play = () => {
    const request = new framework.messages.LoadRequestData();
    request.requestId = 0;
    request.autoplay = true;
    request.media = new framework.messages.MediaInformation();
    request.media.contentId = `${location.origin}/quiet.mp4`;
    request.media.contentType = 'video/mp4';
    request.media.duration = 1800;
    request.media.streamType = framework.messages.StreamType.BUFFERED;
    Promise.resolve(player.load(request)).catch(error => console.error('Staying open:', error));
  };
  context.addEventListener(framework.system.EventType.READY, () => {
    play();
    // Again just before the end, and whenever something stopped it.
    setInterval(() => {
      if (player.getPlayerState() !== framework.messages.PlayerState.PLAYING || player.getCurrentTimeSec() > 1750) play();
    }, 20000);
  });
  const options = new framework.CastReceiverOptions();
  options.disableIdleTimeout = true;
  context.start(options);
}
