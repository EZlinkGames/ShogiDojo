/* Zen music engine: several generative Japanese styles with a modelled shakuhachi.
   Styles: koto & shakuhachi, honkyoku (solo shakuhachi), temple garden, gagaku mist (shō), rain on bamboo, wander. */
(function () {
  const ok = () => typeof Tone !== 'undefined';
  const F = (n) => Tone.Frequency(n).toFrequency();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const chance = (p) => Math.random() < p;

  // Scales
  const MIYAKO_KOTO = ['D3', 'G3', 'A3', 'Bb3', 'D4', 'Eb4', 'G4', 'A4', 'Bb4', 'D5', 'Eb5', 'G5', 'A5'];
  const MIYAKO_FL = ['D4', 'Eb4', 'G4', 'A4', 'Bb4', 'D5', 'Eb5', 'G5', 'A5', 'Bb5'];
  const HONKYOKU = ['D4', 'F4', 'G4', 'A4', 'C5', 'D5', 'F5', 'G5', 'A5'];   // ro tsu re chi ri
  const YO_FL = ['D4', 'E4', 'G4', 'A4', 'B4', 'D5', 'E5', 'G5', 'A5'];
  const YO_KOTO = ['D3', 'A3', 'B3', 'D4', 'E4', 'G4', 'A4', 'B4', 'D5', 'E5'];
  const FURIN = ['D6', 'E6', 'G6', 'A6', 'B6', 'D7'];
  const SHO = [['A4', 'B4', 'E5', 'F#5', 'A5'], ['D5', 'E5', 'A5', 'B5'], ['G4', 'A4', 'D5', 'E5', 'A5'], ['E4', 'A4', 'B4', 'E5', 'F#5'], ['B4', 'E5', 'F#5', 'A5', 'B5']];

  const STYLES = [
    ['koto', 'Koto & shakuhachi'],
    ['honkyoku', 'Honkyoku · solo shakuhachi'],
    ['garden', 'Temple garden · water & wind chimes'],
    ['sho', 'Gagaku mist · shō & flute'],
    ['rain', 'Rain on bamboo'],
    ['wander', 'Wander · changes every few minutes']
  ];

  let built = false, playing = false, loopId = null, sfxReady = false;
  let volume = 0.6, sfxOn = true, style = 'koto', active = 'koto', wanderBars = 0;
  let master, reverb, koto = [], kIdx = 0, shaku, bowl, furin, sho, drips = [], dIdx = 0, tick, rainG, streamG;
  let busyUntil = 0, shoUntil = 0, fIdx = 4;
  let sfxKnock, sfxNoise, sfxVol;
  const toDb = (v) => (v <= 0.001 ? -80 : 20 * Math.log10(v));

  // ---------------- Shakuhachi model ----------------
  // A bamboo flute is mostly breath: a soft, nearly pure tone plus noise that rings at the note's
  // harmonics, a breathy onset, pitch that bends up into notes (meri / kari), a slow swell,
  // late "yuri" vibrato, and a falling breath tail.
  class Shakuhachi {
    constructor(out) {
      this.out = new Tone.Gain(1).connect(out);
      this.freq = new Tone.Signal(293);
      this.oct = new Tone.Multiply(2); this.freq.connect(this.oct);
      this.osc = new Tone.Oscillator({ type: 'custom', partials: [1, 0.2, 0.075, 0.035, 0.014, 0.006] }).start();
      this.osc2 = new Tone.Oscillator({ type: 'sine' }).start();
      this.freq.connect(this.osc.frequency); this.oct.connect(this.osc2.frequency);
      this.tone = new Tone.Gain(0);
      this.o2 = new Tone.Gain(0.05);
      this.body = new Tone.Filter({ type: 'lowpass', frequency: 2100, Q: 0.6 });
      this.osc.connect(this.tone); this.osc2.connect(this.o2); this.o2.connect(this.tone);
      this.tone.connect(this.body); this.body.connect(this.out);
      // breath that sings at the note
      this.noise = new Tone.Noise('pink').start();
      this.bp1 = new Tone.Filter({ type: 'bandpass', Q: 9 }); this.freq.connect(this.bp1.frequency);
      this.bp2 = new Tone.Filter({ type: 'bandpass', Q: 6 }); this.oct.connect(this.bp2.frequency);
      this.hiss = new Tone.Filter({ type: 'bandpass', frequency: 3800, Q: 0.8 });
      this.n1 = new Tone.Gain(0); this.n2 = new Tone.Gain(0); this.n3 = new Tone.Gain(0);
      this.noise.connect(this.bp1); this.bp1.connect(this.n1); this.n1.connect(this.out);
      this.noise.connect(this.bp2); this.bp2.connect(this.n2); this.n2.connect(this.out);
      this.noise.connect(this.hiss); this.hiss.connect(this.n3); this.n3.connect(this.out);
      // yuri vibrato (in cents, on detune)
      this.vib = new Tone.LFO({ frequency: 4.8, min: -1, max: 1 }).start();
      this.vd = new Tone.Gain(0); this.vib.connect(this.vd); this.vd.connect(this.osc.detune); this.vd.connect(this.osc2.detune);
      // slow breath unsteadiness in loudness
      this.wob = new Tone.LFO({ frequency: 0.7, min: 0.9, max: 1.0 }).start();
      this.wobG = new Tone.Gain(1); this.wob.connect(this.wobG.gain);
      this.out.disconnect(); this.out.connect(this.wobG); this.wobG.connect(out);
      this.level = 1;
    }
    silence(t) {
      const ps = [this.tone.gain, this.n1.gain, this.n2.gain, this.n3.gain, this.vd.gain];
      for (const p of ps) { p.cancelScheduledValues(t); p.setValueAtTime(0, t); }
      this.freq.cancelScheduledValues(t);
    }
    // notes: [{f, d, meri, atari, push}]
    phrase(t, notes, level = 1) {
      const g = this.tone.gain, fr = this.freq, vd = this.vd.gain, n1 = this.n1.gain, n2 = this.n2.gain, n3 = this.n3.gain;
      const L = level * this.level;
      this.vib.frequency.setValueAtTime(rnd(4.2, 5.6), t);
      // breath onset: a puff of air before the tone speaks
      n3.setValueAtTime(0, t); n3.linearRampToValueAtTime(0.11 * L, t + 0.05); n3.linearRampToValueAtTime(0.03 * L, t + 0.35);
      g.setValueAtTime(0, t);
      n1.setValueAtTime(0, t); n2.setValueAtTime(0, t);
      vd.setValueAtTime(0, t);
      let tt = t + 0.04, prev = null;
      notes.forEach((n, i) => {
        const s = tt, e = tt + n.d;
        if (i === 0) {
          const from = n.meri ? n.f * 0.94 : n.f * 0.975;
          fr.setValueAtTime(from, s);
          fr.exponentialRampToValueAtTime(n.f, s + (n.meri ? rnd(0.35, 0.6) : 0.12));
          g.linearRampToValueAtTime(0.32 * L, s + rnd(0.25, 0.45));
        } else {
          fr.setValueAtTime(prev, s);
          if (n.atari) { // struck grace note above
            fr.exponentialRampToValueAtTime(n.f * 1.12, s + 0.03);
            fr.exponentialRampToValueAtTime(n.f, s + 0.1);
          } else if (n.meri) {
            fr.exponentialRampToValueAtTime(n.f * 0.95, s + 0.08);
            fr.exponentialRampToValueAtTime(n.f, s + 0.45);
          } else fr.exponentialRampToValueAtTime(n.f, s + rnd(0.05, 0.12));
          // tiny breath re-articulation
          n3.linearRampToValueAtTime(0.06 * L, s + 0.04); n3.linearRampToValueAtTime(0.025 * L, s + 0.25);
        }
        // swell within the note (and "muraiki" push on some notes)
        const peak = (n.push ? 0.5 : 0.4) * L;
        g.linearRampToValueAtTime(peak, s + n.d * 0.6);
        g.linearRampToValueAtTime(0.3 * L, e - 0.04);
        n1.linearRampToValueAtTime((n.push ? 0.16 : 0.09) * L, s + n.d * 0.55);
        n1.linearRampToValueAtTime(0.06 * L, e);
        n2.linearRampToValueAtTime(0.035 * L, s + n.d * 0.5);
        if (n.push) { n3.linearRampToValueAtTime(0.09 * L, s + n.d * 0.5); n3.linearRampToValueAtTime(0.03 * L, e); }
        // yuri: vibrato arrives late in long notes
        vd.setValueAtTime(0, s);
        vd.linearRampToValueAtTime(0, s + n.d * 0.35);
        vd.linearRampToValueAtTime(n.d > 1.6 ? rnd(18, 32) : rnd(6, 12), s + n.d * 0.9);
        vd.linearRampToValueAtTime(0, e);
        prev = n.f; tt = e;
      });
      // release: tone fades, pitch droops, breath tail
      fr.exponentialRampToValueAtTime(prev * 0.965, tt + 0.55);
      g.linearRampToValueAtTime(0, tt + rnd(0.35, 0.6));
      n1.linearRampToValueAtTime(0, tt + 0.45); n2.linearRampToValueAtTime(0, tt + 0.4);
      n3.linearRampToValueAtTime(0.055 * L, tt + 0.12); n3.linearRampToValueAtTime(0, tt + 0.8);
      return tt + 0.9 - t;
    }
  }

  // ---------------- Build ----------------
  async function build() {
    if (built || !ok()) return;
    built = true;
    reverb = new Tone.Reverb({ decay: 7.5, preDelay: 0.04, wet: 0.42 });
    try { await reverb.generate(); } catch (e) { }
    reverb.toDestination();
    master = new Tone.Volume(toDb(volume) - 6).connect(reverb);

    for (let i = 0; i < 4; i++) {
      const p = new Tone.PluckSynth({ attackNoise: 1.4, dampening: 3400, resonance: 0.965, release: 1.4 });
      p.connect(new Tone.Panner((i - 1.5) * 0.25).connect(master)); koto.push(p);
    }
    shaku = new Shakuhachi(new Tone.Volume(-2).connect(master));

    bowl = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'sine' }, envelope: { attack: 0.004, decay: 8, sustain: 0, release: 8 } });
    bowl.maxPolyphony = 16; bowl.volume.value = -15; bowl.connect(master);

    furin = new Tone.PolySynth(Tone.FMSynth, { harmonicity: 3.01, modulationIndex: 5, envelope: { attack: 0.001, decay: 2.6, sustain: 0, release: 2 }, modulationEnvelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.3 } });
    furin.maxPolyphony = 12; furin.volume.value = -24; furin.connect(new Tone.Panner(0.35).connect(master));

    const shoLp = new Tone.Filter({ type: 'lowpass', frequency: 1900, Q: 0.4 }).connect(master);
    sho = new Tone.PolySynth(Tone.Synth, { oscillator: { type: 'custom', partials: [1, 0.55, 0.32, 0.22, 0.14, 0.09, 0.05] }, envelope: { attack: 3.5, decay: 0.5, sustain: 0.9, release: 4.5 } });
    sho.maxPolyphony = 12; sho.volume.value = -27; sho.set({ detune: 0 }); sho.connect(shoLp);

    for (let i = 0; i < 3; i++) {
      const d = new Tone.Synth({ oscillator: { type: 'sine' }, envelope: { attack: 0.002, decay: 1.6, sustain: 0, release: 1.2 } });
      d.volume.value = -14; d.connect(master); drips.push(d);
    }
    const tickBp = new Tone.Filter({ type: 'bandpass', frequency: 3200, Q: 1.2 }).connect(master);
    tick = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.018, sustain: 0 } });
    tick.volume.value = -26; tick.connect(tickBp);

    // rain bed
    rainG = new Tone.Gain(0).connect(master);
    const rn = new Tone.Noise('pink').start();
    const rlp = new Tone.Filter({ type: 'lowpass', frequency: 2600 }), rhp = new Tone.Filter({ type: 'highpass', frequency: 350 });
    rn.chain(rlp, rhp, new Tone.Volume(-22), rainG);
    // stream bed
    streamG = new Tone.Gain(0).connect(master);
    const sn = new Tone.Noise('brown').start();
    const sbp = new Tone.Filter({ type: 'bandpass', frequency: 800, Q: 0.9 });
    new Tone.LFO({ frequency: 0.13, min: 450, max: 1250 }).start().connect(sbp.frequency);
    const sbp2 = new Tone.Filter({ type: 'bandpass', frequency: 2200, Q: 2 });
    new Tone.LFO({ frequency: 0.31, min: 1600, max: 2900 }).start().connect(sbp2.frequency);
    sn.connect(sbp); sbp.connect(new Tone.Volume(-6).connect(streamG));
    sn.connect(sbp2); sbp2.connect(new Tone.Volume(-14).connect(streamG));

    Tone.getTransport().bpm.value = 56;
  }

  async function buildSfx() {
    if (sfxReady || !ok()) return;
    sfxReady = true;
    sfxVol = new Tone.Volume(-4).toDestination();
    sfxKnock = new Tone.MembraneSynth({ pitchDecay: 0.006, octaves: 2.5, envelope: { attack: 0.001, decay: 0.09, sustain: 0, release: 0.05 } }).connect(sfxVol);
    const bp = new Tone.Filter({ type: 'bandpass', frequency: 2600, Q: 1.3 }).connect(sfxVol);
    sfxNoise = new Tone.NoiseSynth({ noise: { type: 'white' }, envelope: { attack: 0.001, decay: 0.035, sustain: 0, release: 0.02 } }).connect(bp);
  }

  // ---------------- Instruments ----------------
  const beat = () => Tone.Time('4n').toSeconds();
  const bar = () => Tone.Time('1m').toSeconds();
  function pluck(note, time) { try { koto[kIdx++ % koto.length].triggerAttack(note, time); } catch (e) { } }
  function strikeBowl(t, note) {
    const f = F(note);
    try {
      bowl.triggerAttackRelease([f, f * 1.0045], 7, t, 0.55);
      bowl.triggerAttackRelease([f * 2.71, f * 5.15], 5, t, 0.18);
    } catch (e) { }
  }
  function chimes(t) {
    const n = 2 + ((Math.random() * 4) | 0);
    let tt = t;
    for (let i = 0; i < n; i++) { try { furin.triggerAttackRelease(pick(FURIN), 2, tt, rnd(0.25, 0.6)); } catch (e) { } tt += rnd(0.12, 0.7); }
  }
  function drip(t) {
    const d = drips[dIdx++ % drips.length];
    const f = rnd(700, 1500);
    try { d.triggerAttackRelease(f, 0.4, t, rnd(0.25, 0.6)); d.frequency.setValueAtTime(f, t); d.frequency.exponentialRampToValueAtTime(f * rnd(1.08, 1.25), t + 0.07); } catch (e) { }
  }
  function flutePhrase(t, scale, opts = {}) {
    const n = opts.min + ((Math.random() * (opts.max - opts.min + 1)) | 0);
    const notes = [];
    for (let i = 0; i < n; i++) {
      const r = Math.random();
      fIdx += r < 0.4 ? -1 : r < 0.8 ? 1 : (r < 0.9 ? 2 : -2);
      fIdx = Math.max(1, Math.min(scale.length - 2, fIdx));
      notes.push({ f: F(scale[fIdx]), d: rnd(opts.dmin, opts.dmax), meri: chance(opts.meri ?? 0.35), atari: i > 0 && chance(0.25), push: chance(0.2) });
    }
    // phrases settle on a longer last note
    notes[notes.length - 1].d *= 1.4;
    return shaku.phrase(t, notes, opts.level ?? 1);
  }

  // ---------------- Styles ----------------
  const BARS = {
    koto(t) {
      const b = beat(), r = Math.random();
      if (r < 0.35) { const s = (Math.random() * 4) | 0, n = 3 + ((Math.random() * 3) | 0); for (let i = 0; i < n; i++) pluck(MIYAKO_KOTO[Math.min(12, s + i)], t + i * b * 0.5); }
      else if (r < 0.6) { pluck(MIYAKO_KOTO[0], t); pluck(MIYAKO_KOTO[4], t + 0.02); pluck(MIYAKO_KOTO[6 + ((Math.random() * 3) | 0)], t + b * 2); }
      else if (r < 0.8) { const top = 8 + ((Math.random() * 4) | 0); for (let i = 0; i < 4; i++) pluck(MIYAKO_KOTO[top - i], t + i * b * 0.75); }
      else if (r < 0.92) { const n = MIYAKO_KOTO[3 + ((Math.random() * 6) | 0)]; pluck(n, t); pluck(n, t + b * 1.5); }
      if (t > busyUntil && chance(0.55)) busyUntil = t + flutePhrase(t + b * (chance(0.5) ? 0 : 1), MIYAKO_FL, { min: 2, max: 4, dmin: 0.8, dmax: 2.4, level: 0.85 }) + bar() * 0.6;
    },
    honkyoku(t) {
      if (t > busyUntil && chance(0.75)) {
        const d = flutePhrase(t, HONKYOKU, { min: 1, max: 3, dmin: 2.0, dmax: 4.2, meri: 0.5, level: 1 });
        busyUntil = t + d + rnd(1.5, 4.5); // the silence (ma) is part of the music
      }
      if (chance(0.1)) strikeBowl(t + rnd(0, 2), pick(['A3', 'D4', 'G3']));
    },
    garden(t) {
      if (chance(0.32)) chimes(t + rnd(0, 2.5));
      if (chance(0.45)) { const n = pick(YO_KOTO); pluck(n, t + rnd(0, 1)); if (chance(0.4)) pluck(pick(YO_KOTO), t + rnd(1.2, 2.8)); }
      if (chance(0.08)) strikeBowl(t + rnd(0, 2), pick(['D4', 'A3']));
      if (t > busyUntil && chance(0.25)) busyUntil = t + flutePhrase(t + 0.5, YO_FL, { min: 1, max: 3, dmin: 1.4, dmax: 3, level: 0.6 }) + bar() * 2;
    },
    sho(t, n) {
      if (t > shoUntil) {
        const ch = pick(SHO), len = bar() * 2;
        try { sho.triggerAttackRelease(ch, len, t, 0.5); } catch (e) { }
        shoUntil = t + len - 0.5;
      }
      if (t > busyUntil && chance(0.5)) busyUntil = t + flutePhrase(t + rnd(0.5, 1.5), YO_FL, { min: 2, max: 4, dmin: 1.6, dmax: 3.4, meri: 0.25, level: 0.8 }) + bar();
      if (chance(0.18)) pluck(pick(['D3', 'A3']), t);
    },
    rain(t) {
      const k = 6 + ((Math.random() * 10) | 0);
      for (let i = 0; i < k; i++) { try { tick.triggerAttackRelease(0.02, t + rnd(0, bar()), rnd(0.2, 0.9)); } catch (e) { } }
      if (chance(0.6)) { const m = 1 + ((Math.random() * 3) | 0); for (let i = 0; i < m; i++) drip(t + rnd(0, bar())); }
      if (chance(0.28)) { pluck(pick(MIYAKO_KOTO.slice(0, 8)), t + rnd(0, 1.5)); }
      if (t > busyUntil && chance(0.14)) busyUntil = t + flutePhrase(t + 1, MIYAKO_FL, { min: 1, max: 2, dmin: 1.8, dmax: 3.2, level: 0.6 }) + bar() * 3;
    }
  };
  const BEDS = { koto: [0, 0], honkyoku: [0, 0], garden: [0, 0.9], sho: [0, 0], rain: [1, 0] };
  const WET = { koto: 0.42, honkyoku: 0.55, garden: 0.4, sho: 0.5, rain: 0.32 };

  function applyBeds(t) {
    if (!built) return;
    const [r, s] = playing ? BEDS[active] : [0, 0];
    rainG.gain.cancelScheduledValues(t); rainG.gain.linearRampToValueAtTime(r, t + 3);
    streamG.gain.cancelScheduledValues(t); streamG.gain.linearRampToValueAtTime(s, t + 3);
    try { reverb.wet.rampTo(WET[active], 2); } catch (e) { }
    if (active !== 'sho') { try { sho.releaseAll(t); } catch (e) { } shoUntil = 0; }
  }
  function setActive(s, t) { if (active === s) return; active = s; applyBeds(t ?? Tone.now()); }

  let barCount = 0;
  function onBar(time) {
    barCount++;
    if (style === 'wander') {
      if (++wanderBars > 40 || !BARS[active]) {
        wanderBars = 0;
        const others = Object.keys(BARS).filter((k) => k !== active);
        setActive(pick(others), time);
      }
    }
    try { BARS[active](time, barCount); } catch (e) { }
  }

  const Music = {
    STYLES,
    available: ok,
    async unlock() { if (!ok()) return; try { await Tone.start(); await buildSfx(); } catch (e) { } },
    setStyle(s) {
      if (!STYLES.some((x) => x[0] === s)) s = 'koto';
      style = s;
      if (!ok() || !built) { active = s === 'wander' ? 'koto' : s; return; }
      const t = Tone.now();
      shaku.silence(t); busyUntil = t + 0.5;
      wanderBars = 0;
      setActive(s === 'wander' ? pick(Object.keys(BARS)) : s, t);
    },
    async play() {
      if (!ok()) return false;
      await Tone.start(); await build();
      if (playing) return true;
      playing = true;
      if (style === 'wander' && !BARS[active]) active = 'koto';
      const tr = Tone.getTransport();
      if (loopId === null) loopId = tr.scheduleRepeat(onBar, '1m', '+0.1');
      tr.start();
      applyBeds(Tone.now());
      return true;
    },
    stop() {
      if (!ok() || !playing) return;
      playing = false;
      Tone.getTransport().pause();
      const t = Tone.now();
      try { shaku.silence(t); } catch (e) { }
      busyUntil = 0;
      applyBeds(t);
      try { sho.releaseAll(t); } catch (e) { }
    },
    isPlaying: () => playing,
    setVolume(v) { volume = v; if (master) master.volume.rampTo(toDb(v) - 6, 0.2); },
    setSfx(on) { sfxOn = on; },
    click() {
      if (!sfxOn || !ok() || !sfxReady) return;
      try { const t = Tone.now(); sfxKnock.triggerAttackRelease('A4', 0.05, t); sfxNoise.triggerAttackRelease(0.03, t); } catch (e) { }
    }
  };
  window.Music = Music;
})();
