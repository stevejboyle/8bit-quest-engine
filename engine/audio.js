// A small chiptune synth: two pulse channels, a triangle bass and noise, like the NES sound chip.
// Songs are text. Each channel is a string of steps: "c4" plays a note, "." holds it, "-" is silence.
// The noise channel uses "k" (kick), "s" (snare) and "h" (hat).
const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
export function noteFreq(n) {
  const m = /^([a-g])(#?)(\d)$/.exec(n);
  if (!m) throw new Error(`Bad note "${n}"`);
  return 440 * 2 ** ((SEMI[m[1]] + (m[2] ? 1 : 0) + (m[3] - 4) * 12 - 9) / 12);
}
// Turns a channel string into [{ step, note, len }].
export function parseChannel(str) {
  const out = [];
  const steps = str.replace(/\|/g, ' ').trim().split(/\s+/);
  steps.forEach((t, i) => {
    if (t === '.') { const last = out[out.length - 1]; if (last && last.step + last.len === i) last.len++; }
    else if (t !== '-') out.push({ step: i, note: t, len: 1 });
  });
  return { steps: steps.length, notes: out };
}

export class Audio {
  constructor({ songs, sfx }) {
    this.songs = songs; this.sfx = sfx;
    this.ctx = null; this.muted = false; this.song = null; this.timer = null;
  }

  // Browsers only allow sound after a key press or tap, so this runs on the first one.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {}); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch { return; }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(c.destination);
    this.waves = {};
    for (const duty of [0.125, 0.25, 0.5]) {
      const n = 24, re = new Float32Array(n), im = new Float32Array(n);
      for (let k = 1; k < n; k++) re[k] = 2 / (k * Math.PI) * Math.sin(Math.PI * k * duty);
      this.waves[duty] = c.createPeriodicWave(re, im);
    }
    const len = c.sampleRate / 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    if (this.song) { const s = this.song; this.song = null; this.play(s); }
  }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.01);
  }

  suspend(on) { if (this.ctx) (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => {}); }

  tone({ type, duty, freq, to, t, len, vol, out }) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    if (type === 'tri') o.type = 'triangle'; else o.setPeriodicWave(this.waves[duty || 0.25]);
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(vol, t);
    if (type !== 'tri') g.gain.linearRampToValueAtTime(vol * 0.45, t + len * 0.8);
    g.gain.setValueAtTime(type === 'tri' ? vol : vol * 0.45, t + len * 0.85);
    g.gain.linearRampToValueAtTime(0, t + len);
    o.connect(g).connect(out);
    o.start(t); o.stop(t + len + 0.02);
  }

  // A breath of air, for blowing on cartridges.
  puff() { if (this.ctx) this.hiss({ t: this.ctx.currentTime, len: 0.28, vol: 0.22, rate: 0.6, out: this.master }); }

  thunder() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss({ t, len: 0.5, vol: 0.3, rate: 0.12, out: this.master });
    this.hiss({ t: t + 0.25, len: 1.6, vol: 0.2, rate: 0.06, out: this.master });
  }

  // Rain keeps up until told otherwise. `level` runs from 0, for none, to 1.
  rain(level) {
    if (!this.ctx || (this.wet || 0) === level) return;
    const c = this.ctx;
    this.wet = level;
    if (!this.rainGain) {
      const s = c.createBufferSource();
      this.rainGain = c.createGain(); this.rainGain.gain.value = 0;
      s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.7;
      s.connect(this.rainGain).connect(this.master);
      s.start();
    }
    this.rainGain.gain.setTargetAtTime(level * 0.05, c.currentTime, 0.4);
  }

  hiss({ t, len, vol, rate = 1, out }) {
    const c = this.ctx, s = c.createBufferSource(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; s.playbackRate.value = rate;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(g).connect(out);
    s.start(t); s.stop(t + len + 0.02);
  }

  play(name) {
    if (this.song === name) return;
    this.stop();
    this.song = name;
    if (!this.ctx || !name) return;
    const song = this.songs[name];
    if (!song) throw new Error(`Unknown song "${name}"`);
    const step = 60 / song.bpm / 2;
    const ch = Object.entries(song.channels).map(([kind, str]) => ({ kind, ...parseChannel(str) }));
    const total = Math.max(...ch.map((c) => c.steps));
    const bus = this.bus = this.ctx.createGain();
    bus.connect(this.master);
    let start = this.ctx.currentTime + 0.05, i = 0;
    const pump = () => {
      // After a long stall, skip ahead instead of rushing through everything that was missed.
      if (start + i * step < this.ctx.currentTime - 0.2) start = this.ctx.currentTime + 0.05 - i * step;
      while (start + i * step < this.ctx.currentTime + 0.25) {
        const t = start + i * step;
        for (const c of ch) for (const n of c.notes) if (n.step === i % c.steps) this.voice(c.kind, n, t, step, bus);
        i++;
        if (i >= total) { if (song.once) { clearInterval(this.timer); return; } start += total * step; i = 0; }
      }
    };
    this.timer = setInterval(pump, 60);
    pump();
  }

  voice(kind, n, t, step, out) {
    const len = n.len * step * 0.95;
    if (kind === 'lead') this.tone({ duty: 0.25, freq: noteFreq(n.note), t, len, vol: 0.16, out });
    else if (kind === 'harmony') this.tone({ duty: 0.5, freq: noteFreq(n.note), t, len: len * 0.8, vol: 0.07, out });
    else if (kind === 'bass') this.tone({ type: 'tri', freq: noteFreq(n.note), t, len, vol: 0.32, out });
    else if (n.note === 'k') this.tone({ type: 'tri', freq: 160, to: 45, t, len: 0.1, vol: 0.5, out });
    else if (n.note === 's') this.hiss({ t, len: 0.12, vol: 0.16, out });
    else this.hiss({ t, len: 0.035, vol: 0.07, rate: 2, out });
  }

  stop() {
    clearInterval(this.timer);
    this.song = null;
    if (this.bus) { try { this.bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); } catch {} const b = this.bus; setTimeout(() => b.disconnect(), 300); this.bus = null; }
  }

  // Effects are lists of [kind, startHz, endHz, delaySeconds, lengthSeconds, volume].
  effect(name) {
    const fx = this.sfx[name];
    if (!fx) throw new Error(`Unknown sound "${name}"`);
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const [kind, f, to, delay, len, vol] of fx) {
      const t = this.ctx.currentTime + delay;
      if (kind === 'noise') this.hiss({ t, len, vol, rate: f, out: this.master });
      else this.tone({ type: kind, duty: kind === 'tri' ? 0 : +kind, freq: f, to, t, len, vol, out: this.master });
    }
  }
}
