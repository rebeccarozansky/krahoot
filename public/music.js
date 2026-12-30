// "Bubble Shuffle": eighth-note mallet melody, offbeat chords and a walking bass.
const bars = [
  { bass: 38, chord: [57, 61, 66], tune: [78, 0, 81, 83, 0, 78, 76, 0] },
  { bass: 42, chord: [57, 61, 64], tune: [73, 0, 76, 0, 0, 73, 71, 69] },
  { bass: 40, chord: [55, 59, 62], tune: [71, 0, 74, 76, 0, 79, 0, 76] },
  { bass: 45, chord: [55, 61, 64], tune: [73, 0, 0, 69, 71, 73, 0, 76] },
  { bass: 35, chord: [57, 62, 66], tune: [78, 0, 81, 83, 0, 86, 81, 0] },
  { bass: 43, chord: [59, 62, 66], tune: [79, 0, 78, 0, 74, 0, 71, 0] },
  { bass: 42, chord: [57, 62, 66], tune: [69, 0, 74, 78, 0, 74, 0, 81] },
  { bass: 45, chord: [55, 61, 64], tune: [0, 76, 73, 71, 69, 0, 0, 73] },
];
const bpm = { home: 105, profile: 105, lobby: 112, question: 134, results: 108, podium: 122 };
const frequency = note => 440 * 2 ** ((note - 69) / 12);

export class Soundtrack {
  enabled = localStorage.getItem('krahoot-audio') !== 'off';
  scene = 'home';
  quiet = false;

  // Silent while another screen has the music. The person's own on/off choice is kept.
  set muted(quiet) {
    if (quiet === this.quiet) return;
    this.quiet = quiet;
    if (quiet) this.stop();
    else if (this.ctx) this.unlock();
  }

  unlock() {
    if (!this.enabled || this.quiet || !window.AudioContext) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = .38;
      this.master.connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * .08), this.ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (this.loop) return;
    this.master.gain.setTargetAtTime(.38, this.ctx.currentTime, .015);
    this.play();
  }

  stop() {
    clearInterval(this.loop);
    this.loop = null;
    if (this.master) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .015);
  }

  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem('krahoot-audio', this.enabled ? 'on' : 'off');
    if (this.enabled) this.unlock();
    else this.stop();
  }

  change(scene) {
    if (scene === this.scene) return;
    this.scene = scene;
    if (this.loop) this.play();
  }

  voice(source, time, duration, level) {
    const volume = this.ctx.createGain();
    volume.gain.setValueAtTime(.0001, time);
    volume.gain.exponentialRampToValueAtTime(level, time + .009);
    volume.gain.exponentialRampToValueAtTime(.0001, time + duration);
    source.connect(volume).connect(this.master);
    source.start(time);
    source.stop(time + duration);
  }

  note(key, time, duration, level, type = 'sine') {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency(key);
    this.voice(osc, time, duration, level);
  }

  beat(step, time) {
    const i = step % 8;
    const fast = this.scene === 'question';
    const bar = Math.floor(step / 8);
    const { bass, chord, tune } = bars[(bar + (fast ? 4 : 0)) % bars.length];
    if (i === 0 || i === 4) {
      const kick = this.ctx.createOscillator();
      kick.frequency.setValueAtTime(134, time);
      kick.frequency.exponentialRampToValueAtTime(43, time + .1);
      this.voice(kick, time, .22, .3);
    }
    if ([0, 3, 4, 6].includes(i)) {
      this.note(bass + [0, 0, 0, 7, 12, 0, 7][i], time, .38, .21, 'triangle');
    }
    if (i % 2 || i === 2 || i === 6) {
      const shaker = this.ctx.createBufferSource();
      shaker.buffer = this.noise;
      this.voice(shaker, time, .068, i % 2 ? .028 : .064);
    }
    if (i === 1 || i === 5) {
      for (const key of chord) this.note(key, time, .21, .052, 'triangle');
    }
    const melody = fast ? chord[(step + bar) % 3] + 12 : tune[i];
    if (melody) {
      this.note(melody, time, .46, .13);
      this.note(melody + 12, time, .13, .054);
      this.note(melody, time + .16, .25, .023);
    }
  }

  play() {
    clearInterval(this.loop);
    let step = 0;
    let time = this.ctx.currentTime + .05;
    if (this.scene === 'results' || this.scene === 'podium') {
      const bells = this.scene === 'podium' ? [62, 69, 74, 78, 81, 86] : [74, 78, 81];
      for (const key of bells) {
        this.note(key, time, .85, .22);
        time += .11;
      }
      time += .28;
    }
    // Schedule just ahead of playback so UI work doesn't change the rhythm.
    this.loop = setInterval(() => {
      if (time < this.ctx.currentTime) time = this.ctx.currentTime;
      while (time < this.ctx.currentTime + .12) {
        this.beat(step++, time);
        time += 30 / bpm[this.scene];
      }
    }, 40);
  }
}
