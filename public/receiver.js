// A Chromecast closes a page after about five minutes without media. DashCast puts this page in its own place,
// so this page has to tell the Chromecast that it is still in use. Same way as github.com/swiergot/ha-catt-fix.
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
  // The library wants a player on the page. style.css keeps it out of sight.
  document.body.append(document.createElement('cast-media-player'));
  // A picture counts as media, and has no sound.
  const play = () => {
    const request = new framework.messages.LoadRequestData();
    request.requestId = 0;
    request.autoplay = true;
    request.media = new framework.messages.MediaInformation();
    request.media.contentId = `${location.origin}/crunchy/crunchy-lick.webp`;
    request.media.contentType = 'image/webp';
    request.media.streamType = framework.messages.StreamType.NONE;
    Promise.resolve(context.getPlayerManager().load(request)).catch(error => console.error('Staying open:', error));
  };
  context.addEventListener(framework.system.EventType.READY, () => {
    play();
    setInterval(play, 240000);
  });
  const options = new framework.CastReceiverOptions();
  options.disableIdleTimeout = true;
  context.start(options);
}
