/**
 * Procedural Web Audio API Soundtrack & Arcade Soccer / Kitchen-War SFX Engine.
 *
 * Carries forward all browser audio reliability guarantees from kitchen-war:
 * - Unlocks on `pointerup`, `touchend`, `click`, `keydown` + 1-frame silent buffer.
 * - Never schedules oscillators while `ctx.state !== 'running'` (no burst on unlock).
 * - Lag-skipping step scheduler (`advanceScheduleWindow`) prevents hitch note-bursts.
 * - Explicit ADSR hold plateau + 400–3400 Hz mid-high harmonics for laptop/mobile clarity.
 * - Automatic music ducking during live match play & high-impact events (shots, saves, goals).
 * - Independent `musicVolume` & `sfxVolume` (0..1) persisted in `localStorage`.
 */

const STORAGE_KEY = 'striker_office_audio_v1';
const UNLOCK_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;

export type MusicScene = 'lobby' | 'match' | 'urgent';

interface AudioPrefs {
  musicVolume: number;
  sfxVolume: number;
  muted: boolean;
}

function loadPrefs(): AudioPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        musicVolume: Math.max(0, Math.min(1, Number(parsed.musicVolume ?? 0.65))),
        sfxVolume: Math.max(0, Math.min(1, Number(parsed.sfxVolume ?? 0.88))),
        muted: Boolean(parsed.muted ?? false),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { musicVolume: 0.65, sfxVolume: 0.88, muted: false };
}

function savePrefs(p: AudioPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    // ignore
  }
}

export function advanceScheduleWindow(nextStepTime: number, now: number, stepDur: number): { next: number; skipped: boolean } {
  if (nextStepTime < now - 0.05) {
    return { next: now + 0.02, skipped: true };
  }
  return { next: nextStepTime + stepDur, skipped: false };
}

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// Upbeat Arcade Sports-Kitchen Funk progression (C Dorian / Mixolydian groove)
const BASS_STEPS = [
  48, -1, 48, 51, 53, -1, 55, 53,
  48, -1, 48, 55, 58, 55, 53, 51,
  46, -1, 46, 50, 53, -1, 55, 50,
  48, -1, 55, -1, 58, 57, 55, 51,
];

const LEAD_LOBBY = [
  72, -1, 75, 77, 79, -1, 77, 75,
  72, -1, 79, -1, 82, 79, 77, 75,
  74, -1, 77, 79, 82, -1, 79, 77,
  79, 82, 84, -1, 82, 79, 77, 75,
];

const LEAD_MATCH = [
  60, -1, -1, 63, 65, -1, 67, -1,
  60, -1, -1, 67, -1, 65, 63, -1,
  58, -1, -1, 62, 65, -1, 67, -1,
  60, -1, 67, -1, 70, -1, 67, -1,
];

const CHORDS: number[][] = [
  [60, 63, 67, 70], // Cm7
  [60, 65, 69, 72], // F7sus/C
  [58, 62, 65, 69], // Bbmaj7
  [62, 65, 67, 71], // G7
];

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicDuckBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  private prefs: AudioPrefs = loadPrefs();
  private scene: MusicScene = 'lobby';
  private stepIdx = 0;
  private nextNoteTime = 0;
  private schedulerId: number | null = null;
  private listeners: Array<() => void> = [];

  // Continuous shot-charge oscillator
  private chargeOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;
  private wasInSweetSpot = false;

  constructor() {
    this.bindUnlockListeners();
  }

  private bindUnlockListeners(): void {
    if (typeof window === 'undefined') return;
    const handler = () => {
      this.unlock();
    };
    for (const ev of UNLOCK_EVENTS) {
      window.addEventListener(ev, handler, { passive: true, capture: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    });
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    if (!this.ctx) {
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.16;
      comp.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(comp);

      this.musicDuckBus = this.ctx.createGain();
      this.musicDuckBus.gain.value = 1;
      this.musicDuckBus.connect(this.masterGain);

      this.musicBus = this.ctx.createGain();
      this.musicBus.connect(this.musicDuckBus);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.connect(this.masterGain);

      this.noiseBuf = this.buildNoiseBuffer(this.ctx);
      this.applyVolumes();
      this.startScheduler();
    }

    if (this.ctx.state !== 'running') {
      this.ctx.resume().then(() => {
        if (!this.ctx) return;
        // 1-frame silent buffer unlock for mobile Safari / Chromium
        const b = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        const s = this.ctx.createBufferSource();
        s.buffer = b;
        s.connect(this.ctx.destination);
        s.start(0);
        this.nextNoteTime = this.ctx.currentTime + 0.03;
      }).catch(() => {});
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private ready(): AudioContext | null {
    if (!this.ctx || this.ctx.state !== 'running' || this.prefs.muted) return null;
    return this.ctx;
  }

  public getPrefs(): AudioPrefs {
    return { ...this.prefs };
  }

  public onChange(cb: () => void): void {
    this.listeners.push(cb);
  }

  private emitChange(): void {
    for (const cb of this.listeners) cb();
  }

  public setMusicVolume(v: number): void {
    this.prefs.musicVolume = Math.max(0, Math.min(1, v));
    if (this.prefs.musicVolume > 0 && this.prefs.muted && this.prefs.sfxVolume === 0) {
      this.prefs.muted = false;
    }
    savePrefs(this.prefs);
    this.applyVolumes();
    this.emitChange();
  }

  public setSfxVolume(v: number): void {
    this.prefs.sfxVolume = Math.max(0, Math.min(1, v));
    savePrefs(this.prefs);
    this.applyVolumes();
    this.emitChange();
  }

  public toggleMute(): boolean {
    this.prefs.muted = !this.prefs.muted;
    savePrefs(this.prefs);
    this.applyVolumes();
    this.emitChange();
    return this.prefs.muted;
  }

  public setScene(scene: MusicScene): void {
    if (this.scene === scene) return;
    this.scene = scene;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.musicBus || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.prefs.muted ? 0 : 1, now, 0.02);

    // During match play, keep music noticeably lower so kicks, tackles, saves & goals shine!
    const sceneScale = this.scene === 'lobby' ? 0.42 : this.scene === 'urgent' ? 0.22 : 0.16;
    this.musicBus.gain.setTargetAtTime(this.prefs.musicVolume * sceneScale, now, 0.08);
    this.sfxBus.gain.setTargetAtTime(this.prefs.sfxVolume * 1.05, now, 0.02);
  }

  /** Briefly ducks music when a big gameplay SFX fires (goal, save, perfect shot, whistle). */
  private duckMusic(depth = 0.25, holdSec = 0.28, releaseSec = 0.45): void {
    if (!this.ctx || !this.musicDuckBus) return;
    const now = this.ctx.currentTime;
    const g = this.musicDuckBus.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(depth, now + 0.015);
    g.setValueAtTime(depth, now + 0.015 + holdSec);
    g.linearRampToValueAtTime(1.0, now + 0.015 + holdSec + releaseSec);
  }

  // =========================================================================
  // PROCEDURAL FUNK / ARCADE SPORTS MUSIC SCHEDULER
  // =========================================================================
  private startScheduler(): void {
    if (this.schedulerId !== null) return;
    this.schedulerId = window.setInterval(() => {
      const ctx = this.ready();
      if (!ctx || !this.musicBus || this.prefs.musicVolume <= 0.005) return;

      const bpm = this.scene === 'urgent' ? 138 : this.scene === 'match' ? 126 : 120;
      const stepDur = 60 / bpm / 4; // 16th note
      const now = ctx.currentTime;

      if (this.nextNoteTime < now - 0.05) {
        this.nextNoteTime = now + 0.02;
      }

      while (this.nextNoteTime < now + 0.12) {
        this.scheduleMusicStep(ctx, this.stepIdx, this.nextNoteTime, stepDur);
        const adv = advanceScheduleWindow(this.nextNoteTime, now, stepDur);
        this.nextNoteTime = adv.next;
        this.stepIdx = (this.stepIdx + 1) % 32;
      }
    }, 35);
  }

  private scheduleMusicStep(ctx: AudioContext, step: number, t: number, stepDur: number): void {
    if (!this.musicBus) return;

    // 1. Drums: groovy 4-on-the-floor + syncopated kitchen shaker
    if (step % 4 === 0) {
      this.musicKick(ctx, t, this.scene === 'lobby' ? 0.34 : 0.26);
    }
    if (step % 8 === 4) {
      this.musicSnare(ctx, t, this.scene === 'lobby' ? 0.22 : 0.16);
    }
    if (step % 2 === 0 || step % 4 === 3) {
      this.musicHat(ctx, t, step % 4 === 2 ? 0.11 : 0.055, step % 8 === 6 ? 0.07 : 0.03);
    }

    // 2. Slap-funk bassline
    const bassMidi = BASS_STEPS[step];
    if (bassMidi && bassMidi > 0) {
      const osc = ctx.createOscillator();
      const filt = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToHz(bassMidi), t);

      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(980, t);
      filt.frequency.exponentialRampToValueAtTime(280, t + stepDur * 1.4);
      filt.Q.value = 3.2;

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.26, t + 0.008);
      g.gain.setValueAtTime(0.22, t + stepDur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 1.6);

      osc.connect(filt);
      filt.connect(g);
      g.connect(this.musicBus);
      osc.start(t);
      osc.stop(t + stepDur * 1.7);
    }

    // 3. Warm Rhodes / Marimba off-beat chord stabs
    if (step % 8 === 2 || step % 8 === 6) {
      const chord = CHORDS[Math.floor(step / 8) % CHORDS.length]!;
      const stabVol = this.scene === 'match' ? 0.045 : 0.075;
      for (const note of chord) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(midiToHz(note), t);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(stabVol, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, t + stepDur * 1.8);
        osc.connect(g);
        g.connect(this.musicBus);
        osc.start(t);
        osc.stop(t + stepDur * 1.9);
      }
    }

    // 4. Catchy Whistle / Brass Lead (prominent in lobby & urgent final 20s, subtle in match)
    const leadArr = this.scene === 'match' ? LEAD_MATCH : LEAD_LOBBY;
    const leadMidi = leadArr[step];
    if (leadMidi && leadMidi > 0) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = this.scene === 'urgent' ? 'square' : 'triangle';
      const hz = midiToHz(leadMidi);
      osc.frequency.setValueAtTime(hz * 0.985, t);
      osc.frequency.linearRampToValueAtTime(hz, t + 0.02);

      const peak = this.scene === 'lobby' ? 0.14 : this.scene === 'urgent' ? 0.11 : 0.055;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.012);
      g.gain.setValueAtTime(peak * 0.85, t + stepDur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0008, t + stepDur * 1.75);

      osc.connect(g);
      g.connect(this.musicBus);
      osc.start(t);
      osc.stop(t + stepDur * 1.85);
    }
  }

  private musicKick(ctx: AudioContext, t: number, peak: number): void {
    if (!this.musicBus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.09);
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g);
    g.connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  private musicSnare(ctx: AudioContext, t: number, peak: number): void {
    if (!this.musicBus || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1850;
    filt.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.musicBus);
    src.start(t);
    src.stop(t + 0.12);
  }

  private musicHat(ctx: AudioContext, t: number, peak: number, dur: number): void {
    if (!this.musicBus || !this.noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.musicBus);
    src.start(t);
    src.stop(t + dur + 0.01);
  }

  // =========================================================================
  // HELPER SYNTH PRIMITIVES FOR CRISP, PUNCHY ARCADE SFX
  // =========================================================================
  private tone(
    type: OscillatorType,
    fStart: number,
    fEnd: number,
    hold: number,
    decay: number,
    gainPeak: number,
    delay = 0,
  ): void {
    const ctx = this.ready();
    if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, fEnd), t + hold + decay);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.005);
    g.gain.setValueAtTime(gainPeak * 0.9, t + 0.005 + hold);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.005 + hold + decay);

    osc.connect(g);
    g.connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + 0.02 + hold + decay);
  }

  private noiseBurst(
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    hold: number,
    decay: number,
    gainPeak: number,
    delay = 0,
    freqEnd?: number,
  ): void {
    const ctx = this.ready();
    if (!ctx || !this.sfxBus || !this.noiseBuf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.setValueAtTime(freq, t);
    if (freqEnd) {
      filt.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), t + hold + decay);
    }
    filt.Q.value = q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainPeak, t + 0.006);
    g.gain.setValueAtTime(gainPeak * 0.85, t + 0.006 + hold);
    g.gain.exponentialRampToValueAtTime(0.0008, t + 0.006 + hold + decay);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.sfxBus);
    src.start(t);
    src.stop(t + 0.02 + hold + decay);
  }

  // =========================================================================
  // SOCCER & KITCHEN-WAR GAMEPLAY SOUND EFFECTS
  // =========================================================================

  /** Realistic referee pea-whistle with dual detuned oscillators + 32 Hz trill! */
  public playWhistle(kind: 'kickoff' | 'fulltime'): void {
    const ctx = this.ready();
    if (!ctx || !this.sfxBus) return;
    this.duckMusic(0.22, kind === 'fulltime' ? 0.95 : 0.4, 0.4);

    const blasts =
      kind === 'fulltime'
        ? [
            { delay: 0, dur: 0.18 },
            { delay: 0.25, dur: 0.18 },
            { delay: 0.5, dur: 0.48 },
          ]
        : [{ delay: 0, dur: 0.42 }];

    for (const b of blasts) {
      const t = ctx.currentTime + b.delay;
      const o1 = ctx.createOscillator();
      const o2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const g = ctx.createGain();

      o1.type = 'sine';
      o2.type = 'triangle';
      o1.frequency.setValueAtTime(2820, t);
      o2.frequency.setValueAtTime(2985, t);

      lfo.frequency.value = 34;
      lfoGain.gain.value = 85;
      lfo.connect(lfoGain);
      lfoGain.connect(o1.frequency);
      lfoGain.connect(o2.frequency);

      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32, t + 0.015);
      g.gain.setValueAtTime(0.28, t + b.dur - 0.04);
      g.gain.exponentialRampToValueAtTime(0.0008, t + b.dur + 0.04);

      o1.connect(g);
      o2.connect(g);
      g.connect(this.sfxBus);

      o1.start(t);
      o2.start(t);
      lfo.start(t);
      o1.stop(t + b.dur + 0.05);
      o2.stop(t + b.dur + 0.05);
      lfo.stop(t + b.dur + 0.05);

      this.noiseBurst('bandpass', 3100, 3.5, b.dur * 0.7, 0.06, 0.12, b.delay);
    }
  }

  /** Crisp soccer pass kick: leather thump + upper snap. */
  public playPass(): void {
    this.tone('sine', 240, 72, 0.025, 0.085, 0.42);
    this.tone('triangle', 680, 190, 0.015, 0.055, 0.24);
    this.noiseBurst('bandpass', 1450, 1.4, 0.015, 0.05, 0.22);
  }

  /** Quick player switch tick. */
  public playSwitch(): void {
    this.tone('triangle', 620, 880, 0.018, 0.045, 0.16);
  }

  /** Live rising synth pitch while holding Shoot button + sweet-spot ding at 72%! */
  public updateChargeSound(progress: number, inSweetSpot: boolean): void {
    const ctx = this.ready();
    if (!ctx || !this.sfxBus) return;
    const now = ctx.currentTime;

    if (!this.chargeOsc || !this.chargeGain) {
      this.chargeOsc = ctx.createOscillator();
      this.chargeGain = ctx.createGain();
      this.chargeOsc.type = 'sawtooth';
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 1600;
      this.chargeOsc.connect(filt);
      filt.connect(this.chargeGain);
      this.chargeGain.connect(this.sfxBus);
      this.chargeGain.gain.setValueAtTime(0.001, now);
      this.chargeOsc.start(now);
    }

    const hz = 220 + progress * 640;
    this.chargeOsc.frequency.setTargetAtTime(hz, now, 0.02);
    this.chargeGain.gain.setTargetAtTime(0.11 + progress * 0.09, now, 0.02);

    if (inSweetSpot && !this.wasInSweetSpot) {
      // Sparkle chime when entering the 72%-92% Perfect Fire zone!
      this.tone('triangle', 1046, 1568, 0.03, 0.09, 0.25);
    }
    this.wasInSweetSpot = inSweetSpot;
  }

  public stopChargeSound(): void {
    this.wasInSweetSpot = false;
    if (this.chargeOsc && this.chargeGain && this.ctx) {
      const now = this.ctx.currentTime;
      try {
        this.chargeGain.gain.cancelScheduledValues(now);
        this.chargeGain.gain.setTargetAtTime(0.0001, now, 0.015);
        this.chargeOsc.stop(now + 0.05);
      } catch {
        // ignore if already stopped
      }
    }
    this.chargeOsc = null;
    this.chargeGain = null;
  }

  /** Normal shot kick scaled by charge power. */
  public playShot(power = 0.7): void {
    this.stopChargeSound();
    this.duckMusic(0.55, 0.12, 0.22);
    const boost = 0.85 + power * 0.35;
    this.tone('sine', 310 * boost, 62, 0.035, 0.13, 0.52);
    this.tone('sawtooth', 520 * boost, 140, 0.02, 0.09, 0.28);
    this.noiseBurst('bandpass', 1600, 1.1, 0.02, 0.09, 0.32, 0, 520);
  }

  /** Blazing Perfect Fire Shot (72%-92% sweet spot): cannon thump + roaring fire whoosh! */
  public playPerfectShot(): void {
    this.stopChargeSound();
    this.duckMusic(0.28, 0.28, 0.35);
    this.tone('sine', 380, 55, 0.045, 0.18, 0.58);
    this.tone('sawtooth', 740, 220, 0.04, 0.18, 0.34);
    this.tone('triangle', 880, 1320, 0.05, 0.16, 0.26, 0.02);
    this.noiseBurst('bandpass', 2200, 0.85, 0.08, 0.26, 0.42, 0, 420);
  }

  /** Signature Role Overdrive Super Shot SFX! */
  public playSuperShot(role: string): void {
    this.stopChargeSound();
    this.duckMusic(0.2, 0.42, 0.45);
    if (role === 'DEL') {
      // Gomu-Rasen Meteoro: massive anime power launch + fire jet roar!
      this.tone('sawtooth', 190, 960, 0.07, 0.12, 0.36);
      this.tone('sine', 440, 52, 0.06, 0.25, 0.62, 0.04);
      this.noiseBurst('bandpass', 2400, 0.7, 0.14, 0.34, 0.48, 0.03, 320);
      this.tone('triangle', 1175, 1760, 0.06, 0.2, 0.28, 0.05);
    } else if (role === 'MED') {
      // Banana Tornado: Dual swirling Doppler wind-whip!
      this.tone('triangle', 420, 1480, 0.08, 0.18, 0.36);
      this.tone('sine', 1320, 480, 0.07, 0.2, 0.32, 0.09);
      this.noiseBurst('bandpass', 1850, 2.2, 0.15, 0.28, 0.4, 0, 3200);
    } else {
      // Cañonazo PEM: Electric railgun discharge + crackling zaps!
      this.tone('square', 1420, 180, 0.05, 0.22, 0.34);
      this.tone('sawtooth', 880, 2400, 0.04, 0.14, 0.3, 0.03);
      this.noiseBurst('highpass', 2800, 1.5, 0.06, 0.22, 0.38);
    }
  }

  /** Slide tackle launch whoosh across the butcher-block / turf / ice! */
  public playSlideTackle(): void {
    this.noiseBurst('bandpass', 1350, 1.1, 0.06, 0.18, 0.3, 0, 480);
    this.tone('triangle', 320, 130, 0.03, 0.12, 0.22);
  }

  /** Clean tackle steal crunch / body hit! */
  public playTackleSteal(): void {
    this.duckMusic(0.5, 0.12, 0.2);
    this.tone('sine', 260, 68, 0.03, 0.11, 0.46);
    this.tone('square', 520, 240, 0.02, 0.08, 0.24);
    this.noiseBurst('bandpass', 1900, 1.3, 0.025, 0.09, 0.32);
  }

  /** Goalkeeper diving glove save + crowd gasp! */
  public playKeeperSave(): void {
    this.duckMusic(0.3, 0.28, 0.35);
    // Leather glove slap
    this.tone('sine', 340, 88, 0.03, 0.12, 0.5);
    this.noiseBurst('bandpass', 2100, 1.4, 0.025, 0.09, 0.38);
    // Heroic save chord sting
    this.tone('triangle', 587, 880, 0.05, 0.16, 0.26, 0.04);
    this.tone('triangle', 880, 1175, 0.06, 0.2, 0.24, 0.09);
  }

  /** Subtle ball ground bounce or wooden/glass wall ricochet. */
  public playBounce(strength = 0.5): void {
    const s = Math.max(0.15, Math.min(1, strength));
    this.tone('sine', 180 + s * 90, 65, 0.015, 0.06, 0.22 * s);
  }

  public playWallHit(): void {
    // Tactile kitchen butcher-block / sideboard knock
    this.tone('triangle', 460, 190, 0.018, 0.07, 0.28);
    this.noiseBurst('bandpass', 1650, 2.0, 0.012, 0.05, 0.2);
  }

  /** Shield block zap! */
  public playShieldBlock(): void {
    this.tone('square', 680, 1240, 0.03, 0.11, 0.26);
    this.tone('triangle', 1240, 520, 0.03, 0.12, 0.22, 0.04);
  }

  /** Stadium GOAL celebration: airhorn triad + cheering crowd roar + net swish! */
  public playGoal(isFire = false): void {
    this.duckMusic(0.16, 1.15, 0.6);
    // Net swish impact
    this.noiseBurst('bandpass', 2400, 1.0, 0.05, 0.2, 0.36, 0, 900);

    // Triumphant arcade stadium horn fanfare (C5 - E5 - G5 - C6)
    const notes = isFire ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 659.25, 783.99];
    notes.forEach((hz, i) => {
      this.tone('sawtooth', hz, hz * 1.005, 0.32, 0.38, 0.22, 0.06 + i * 0.07);
      this.tone('triangle', hz * 0.5, hz * 0.5, 0.34, 0.4, 0.2, 0.06 + i * 0.07);
    });

    // Synthesized stadium crowd cheer swell
    this.noiseBurst('bandpass', 1150, 0.65, 0.55, 0.65, 0.34, 0.08, 1650);
  }

  /** Rival scores: dramatic descending brass horn + crowd groan. */
  public playConcedeGoal(): void {
    this.duckMusic(0.22, 0.85, 0.5);
    this.noiseBurst('bandpass', 1800, 1.1, 0.04, 0.18, 0.3, 0, 700);
    this.tone('sawtooth', 311.13, 293.66, 0.22, 0.25, 0.26, 0.06);
    this.tone('sawtooth', 261.63, 207.65, 0.34, 0.38, 0.28, 0.28);
    this.noiseBurst('bandpass', 720, 0.9, 0.35, 0.45, 0.22, 0.12, 420);
  }

  /** Special item spawn & pickup sounds! */
  public playItemSpawn(): void {
    this.tone('sine', 784, 1175, 0.025, 0.09, 0.16);
  }

  public playItemPickup(type: string): void {
    this.duckMusic(0.45, 0.18, 0.25);
    if (type === 'coffee') {
      // Turbo espresso rev-up arpeggio
      [523, 659, 784, 1046].forEach((hz, i) => {
        this.tone('triangle', hz, hz * 1.06, 0.03, 0.08, 0.25, i * 0.045);
      });
    } else if (type === 'shield') {
      // Kitchen pot-lid / firewall metallic chime
      this.tone('triangle', 587, 880, 0.06, 0.2, 0.28);
      this.tone('sine', 1175, 1397, 0.06, 0.22, 0.22, 0.04);
    } else if (type === 'bomb') {
      // Spice glitch bomb blast!
      this.tone('sine', 210, 42, 0.06, 0.28, 0.56);
      this.noiseBurst('lowpass', 1400, 0.8, 0.08, 0.32, 0.46, 0, 240);
    } else {
      // Cámara Fría freeze crystal shatter!
      this.tone('sine', 1568, 2093, 0.04, 0.16, 0.26);
      this.tone('triangle', 2349, 1318, 0.04, 0.18, 0.22, 0.04);
      this.noiseBurst('highpass', 3600, 1.8, 0.04, 0.16, 0.24);
    }
  }

  /** Match end fanfare (win / draw / loss). */
  public playMatchResult(outcome: 'win' | 'draw' | 'loss'): void {
    this.playWhistle('fulltime');
    if (outcome === 'win') {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((hz, i) => {
        this.tone('triangle', hz, hz, 0.12, 0.24, 0.26, 0.85 + i * 0.09);
      });
    } else if (outcome === 'draw') {
      [523.25, 587.33, 659.25].forEach((hz, i) => {
        this.tone('triangle', hz, hz, 0.1, 0.2, 0.22, 0.85 + i * 0.11);
      });
    } else {
      [392.0, 349.23, 311.13].forEach((hz, i) => {
        this.tone('sawtooth', hz, hz * 0.96, 0.12, 0.24, 0.2, 0.85 + i * 0.14);
      });
    }
  }

  public playUpgrade(): void {
    this.tone('triangle', 659.25, 880, 0.025, 0.08, 0.24);
    this.tone('triangle', 987.77, 1318.5, 0.035, 0.11, 0.24, 0.055);
  }

  public playSub(): void {
    this.tone('sine', 587.33, 880, 0.03, 0.09, 0.22);
    this.tone('triangle', 880, 1174.66, 0.03, 0.1, 0.2, 0.06);
  }

  public playUiClick(): void {
    this.tone('triangle', 720, 540, 0.01, 0.035, 0.15);
  }
}

export const sound = new SoundEngine();
