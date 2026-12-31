// Each note: [MIDI key, start, length, level]. Times are in seconds.
const sounds = {
  question: [[57, 0, .5, .2], [62, .09, .5, .2], [66, .18, .55, .2], [69, .27, .9, .22]],
  tick: [[64, 0, .11, .36], [52, 0, .13, .25]],
  locked: [[62, 0, .16, .2], [69, .06, .24, .2]],
  results: [[57, 0, .35, .13], [61, 0, .35, .11], [64, 0, .35, .11],
    [50, .17, 1.1, .16], [62, .17, 1.1, .13], [66, .19, 1.1, .12], [69, .21, 1.2, .12]],
  podium: [[50, 0, .7, .17], [57, .11, .6, .15], [62, .22, .6, .15], [66, .33, .6, .15],
    [55, .5, .7, .15], [59, .5, .7, .11], [62, .5, .7, .11], [67, .5, .7, .12],
    [50, .85, 1.7, .16], [57, .86, 1.7, .1], [62, .88, 1.7, .1], [66, .9, 1.7, .1], [69, .92, 1.7, .1], [74, .95, 1.6, .09]],
};

export class Sounds {
  enabled = localStorage.getItem('krahoot-audio') !== 'off';
  quiet = false;
  #volume = .3;

  get volume() { return this.#volume; }
  set volume(value) {
    this.#volume = value;
    this.fade();
  }

  // Silent while another screen has the sound. The person's own on/off choice is kept.
  set muted(quiet) {
    this.quiet = quiet;
    this.fade();
  }

  get level() { return this.enabled && !this.quiet ? this.#volume : 0; }

  // Called for every message, so only when there is something to change.
  fade() {
    if (!this.ctx || this.faded === this.level) return;
    this.faded = this.level;
    this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, .03);
  }

  unlock() {
    if (!this.enabled || this.quiet || !window.AudioContext) return;
    if (!this.ctx) this.connect(new AudioContext());
    if (this.ctx.state !== 'running') this.ctx.resume();
    this.fade();
  }

  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem('krahoot-audio', this.enabled ? 'on' : 'off');
    this.unlock();
    this.fade();
  }

  // notes -> low-pass (plus a faint echo) -> limiter -> volume
  connect(ctx) {
    this.ctx = ctx;
    this.input = new BiquadFilterNode(ctx, { frequency: 1300, Q: -3 });
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 6, ratio: 20, attack: .002, release: .15 });
    this.master = new GainNode(ctx, { gain: this.faded = this.level });
    const echo = new DelayNode(ctx, { delayTime: .13 });
    const feedback = new GainNode(ctx, { gain: .22 });
    this.input.connect(limiter).connect(this.master).connect(ctx.destination);
    this.input.connect(echo).connect(feedback).connect(echo);
    feedback.connect(limiter);
  }

  play(name) {
    if (this.level && this.ctx?.state === 'running') this.schedule(name);
  }

  schedule(name) {
    for (const [key, start, length, level] of sounds[name]) {
      const time = this.ctx.currentTime + .01 + start;
      const osc = new OscillatorNode(this.ctx, { type: 'triangle', frequency: 440 * 2 ** ((key - 69) / 12) });
      const shape = new GainNode(this.ctx, { gain: 0 });
      const attack = Math.min(.015, length / 20);
      shape.gain.setValueAtTime(0, time);
      shape.gain.linearRampToValueAtTime(level, time + attack);
      shape.gain.setTargetAtTime(0, time + attack, length / 8);
      osc.connect(shape).connect(this.input);
      osc.start(time);
      osc.stop(time + length);
    }
  }
}
