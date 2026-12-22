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

import type { MapThemeId } from '../render/stadiumView';
import { renderCrowd, type CrowdVoices } from './crowdVoices';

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
      // The stadium must not keep murmuring in a pocket
      if (document.visibilityState === 'hidden') this.ctx?.suspend().catch(() => {});
      else if (this.ctx && this.ctx.state !== 'running') {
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
      this.crowdBus = this.ctx.createGain();
      this.crowdBus.connect(this.sfxBus);
      renderCrowd().then((v) => { this.crowd = v; }).catch(() => {}); // without voices the rest still sounds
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
    this.masterGain.gain.setTargetAtTime(this.prefs.muted ? 0 : 0.85, now, 0.02);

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
    g.connect(this.out(ctx));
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
    src.loop = true; // some whooshes outlast the buffer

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
    g.connect(this.out(ctx));
    src.start(t, Math.random() * 0.8);
    src.stop(t + 0.02 + hold + decay);
  }

  private pan = 0;
  private out(ctx: AudioContext): AudioNode {
    if (Math.abs(this.pan) < 0.06) return this.sfxBus!;
    const p = ctx.createStereoPanner();
    p.pan.value = this.pan;
    p.connect(this.sfxBus!);
    return p;
  }

  /** Plays whatever `fn` triggers from one side: -1 left, 1 right. */
  public from(pan: number, fn: () => void): void {
    this.pan = Math.max(-0.8, Math.min(0.8, pan));
    fn();
    this.pan = 0;
  }

  // =========================================================================
  // STADIUM: CROWD, ARENA AMBIENCE, FOOTSTEPS AND BALL
  // =========================================================================
  private crowdBus: GainNode | null = null;
  private crowd: CrowdVoices | null = null;
  private murmur: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private bed: { theme: MapThemeId; gain: GainNode; stop: () => void } | null = null;
  private crowdLevel = -1;
  private nextExtra = 6;

  /** Every frame. `level` 0 (silence) .. 1 (everybody on their feet). */
  public ambience(theme: MapThemeId, level: number, dt: number): void {
    const ctx = this.ready();
    if (!ctx || !this.crowdBus) return;
    if (level > 0 && !this.murmur && this.crowd) {
      const src = ctx.createBufferSource(), tone = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = this.crowd.murmur; src.loop = true;
      tone.type = 'lowpass'; tone.frequency.value = 900; gain.gain.value = 0;
      src.connect(tone).connect(gain).connect(this.crowdBus);
      src.start();
      this.murmur = { gain, tone };
      this.crowdLevel = -1;
    }
    if (level > 0 && this.bed?.theme !== theme) { this.bed?.stop(); this.bed = this.startBed(ctx, theme); this.crowdLevel = -1; }
    if (Math.abs(level - this.crowdLevel) > 0.02 || (level === 0 && this.crowdLevel !== 0)) {
      this.crowdLevel = level;
      const now = ctx.currentTime, slow = level === 0 ? 0.8 : 0.35;
      this.murmur?.gain.gain.setTargetAtTime(level * 2.4, now, slow);
      this.murmur?.tone.frequency.setTargetAtTime(700 + level * 3600, now, slow); // distant talk opens up into a roar
      this.bed?.gain.gain.setTargetAtTime(level > 0 ? 2 : 0, now, 0.6);
    }
    if (level <= 0.2) return;
    this.nextExtra -= dt;
    if (this.nextExtra > 0) return;
    this.nextExtra = theme === 'selva' ? 2.5 + Math.random() * 4 : 9 + Math.random() * 9;
    if (theme === 'selva' && Math.random() < 0.75) this.bird();
    else this.clapAlong();
  }

  private startBed(ctx: AudioContext, theme: MapThemeId): NonNullable<SoundEngine['bed']> {
    const gain = ctx.createGain(), nodes: AudioScheduledSourceNode[] = [];
    gain.gain.value = 0;
    gain.connect(this.sfxBus!);
    const air = (type: BiquadFilterType, freq: number, q: number, v: number, sway: number, rate: number) => {
      const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), depth = ctx.createGain();
      src.buffer = this.noiseBuf; src.loop = true;
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = v;
      lfo.frequency.value = rate; depth.gain.value = v * sway;
      lfo.connect(depth).connect(g.gain);
      src.connect(f).connect(g).connect(gain);
      src.start(); lfo.start(); nodes.push(src, lfo);
    };
    if (theme === 'clasica') { air('highpass', 5200, 0.5, 0.012, 0.5, 0.31); air('bandpass', 900, 0.6, 0.012, 0.4, 0.13); } // griddle and extractor
    else if (theme === 'selva') { air('bandpass', 5400, 14, 0.035, 0.95, 13); air('bandpass', 620, 0.6, 0.022, 0.7, 0.12); } // crickets and leaves
    else if (theme === 'despensa') { air('bandpass', 480, 2.2, 0.06, 0.8, 0.11); air('bandpass', 1250, 5, 0.018, 0.9, 0.17); } // icy draught
    else {
      air('highpass', 6500, 0.7, 0.006, 0.6, 7);
      for (const hz of [55, 55.4, 110.3]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = hz > 100 ? 'triangle' : 'sawtooth'; o.frequency.value = hz; g.gain.value = 0.014; o.connect(g).connect(gain); o.start(); nodes.push(o); } // neon hum
    }
    return { theme, gain, stop: () => { gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2); for (const n of nodes) n.stop(ctx.currentTime + 1.2); } };
  }

  private bird(): void {
    const f = 1900 + Math.random() * 1500, n = 2 + Math.floor(Math.random() * 4), up = Math.random() < 0.5;
    this.from(Math.random() * 1.6 - 0.8, () => { for (let i = 0; i < n; i++) this.tone('sine', f, f * (up ? 1.35 : 0.72), 0.02, 0.07, 0.035, i * 0.13); });
  }

  /** Pam, pam, pam-pam-pam. */
  private clapAlong(): void {
    for (const at of [0, 0.42, 0.84, 1.05, 1.26, 1.68, 2.1, 2.52, 2.73, 2.94]) for (let i = 0; i < 4; i++) this.from(i * 0.45 - 0.7, () => this.noiseBurst('bandpass', 1000 + Math.random() * 900, 1.3, 0.004, 0.05, 0.028, at + Math.random() * 0.035));
  }

  public crowdReact(kind: 'cheer' | 'ooh', volume: number, rate = 1): void {
    const ctx = this.ready();
    if (!ctx || !this.crowd || !this.crowdBus) return;
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = this.crowd[kind]; src.playbackRate.value = rate * (0.97 + Math.random() * 0.06); g.gain.value = volume;
    src.connect(g).connect(this.crowdBus);
    src.start();
  }

  public playStep(theme: MapThemeId, volume: number): void {
    const v = volume * (0.8 + Math.random() * 0.4), p = 0.9 + Math.random() * 0.2;
    if (theme === 'selva') this.noiseBurst('lowpass', 620 * p, 0.8, 0.008, 0.05, 0.3 * v);
    else if (theme === 'despensa') { this.noiseBurst('bandpass', 2600 * p, 1.4, 0.006, 0.045, 0.16 * v); this.tone('sine', 150 * p, 80, 0.006, 0.04, 0.12 * v); }
    else { this.tone('sine', 190 * p, 85, 0.006, 0.04, 0.2 * v); this.noiseBurst('bandpass', 1700 * p, 1.6, 0.003, 0.022, 0.13 * v); }
  }

  /** Boot nudging the ball along. */
  public playTouch(volume = 1): void {
    const p = 0.92 + Math.random() * 0.16;
    this.tone('sine', 215 * p, 95, 0.008, 0.05, 0.2 * volume);
    this.noiseBurst('bandpass', 1150 * p, 1.5, 0.004, 0.025, 0.09 * volume);
  }

  /** `taps`: seconds until each touch of the captured dribble. */
  public playSkill(taps: readonly number[], air: 'swish' | 'spin' | 'rise', volume = 1): void {
    taps.forEach((t, i) => {
      const p = 0.95 + i * 0.07;
      this.tone('sine', 290 * p, 110, 0.012, 0.055, 0.34 * volume, t);
      this.noiseBurst('bandpass', 1700 * p, 1.4, 0.006, 0.035, 0.18 * volume, t);
    });
    const last = taps[taps.length - 1] ?? 0.3;
    if (air === 'spin') this.noiseBurst('bandpass', 500, 2.2, last * 0.6, 0.28, 0.26 * volume, 0.04, 2100);
    else if (air === 'rise') { this.noiseBurst('bandpass', 600, 1.8, 0.1, 0.32, 0.22 * volume, taps[0], 2600); this.tone('sine', 420, 1050, 0.08, 0.26, 0.1 * volume, taps[0]); }
    else for (const t of taps.slice(0, 2)) this.noiseBurst('bandpass', 2300, 1.6, 0.02, 0.11, 0.17 * volume, t, 900);
  }

  /** Ball against post or bar. */
  public playPost(): void {
    this.duckMusic(0.35, 0.3, 0.35);
    this.tone('sine', 300, 90, 0.015, 0.09, 0.4);
    for (const [hz, v] of [[523, 0.12], [1387, 0.1], [2210, 0.06], [3390, 0.03]] as const) this.tone('sine', hz, hz * 0.995, 0.02, 0.75, v);
    this.crowdReact('ooh', 0.8);
  }

  public playTurbo(): void { this.noiseBurst('bandpass', 420, 1.1, 0.05, 0.3, 0.24, 0, 2400); this.tone('sawtooth', 110, 260, 0.05, 0.2, 0.1); }

  /** The special shot (or the captain's) is loaded. */
  public playPowerReady(mega: boolean): void {
    (mega ? [659, 988, 1319, 1976] : [784, 1175]).forEach((hz, i) => { this.tone('triangle', hz, hz, 0.05, 0.22, 0.17, i * 0.075); this.tone('sine', hz * 2, hz * 2, 0.03, 0.2, 0.06, i * 0.075); });
  }

  public playCountdown(left: number): void { this.tone('square', left <= 3 ? 1175 : 880, left <= 3 ? 1175 : 880, 0.05, 0.07, left <= 3 ? 0.15 : 0.09); }

  public playHazard(kind: string, warning: boolean): void {
    if (warning) {
      if (kind === 'fruit_drop') this.tone('sine', 1500, 420, 0.75, 0.5, 0.13); // something is falling
      else for (let i = 0; i < 3; i++) this.tone('square', 640, 640, 0.04, 0.05, 0.075, i * 0.2);
    } else if (kind === 'burner') { this.noiseBurst('bandpass', 380, 0.8, 0.5, 1.4, 0.34, 0, 950); this.noiseBurst('highpass', 3500, 0.7, 0.3, 1.3, 0.05); }
    else if (kind === 'fruit_drop') { this.tone('sine', 150, 42, 0.04, 0.22, 0.55); this.noiseBurst('lowpass', 900, 0.8, 0.03, 0.18, 0.4); }
    else if (kind === 'ice_patch') { this.noiseBurst('highpass', 3200, 1.6, 0.05, 0.3, 0.16); this.tone('triangle', 2300, 3100, 0.03, 0.25, 0.08); }
    else { this.tone('sawtooth', 95, 190, 0.3, 0.5, 0.14); this.tone('square', 1900, 700, 0.05, 0.3, 0.09); }
  }

  // --- Goal replay ---------------------------------------------------------
  public playReplay(moment: 'start' | 'slow' | 'kick' | 'net', seconds: number, hot: boolean): void {
    if (moment === 'start') { // tape running back
      this.duckMusic(0.12, 4.5, 0.8);
      for (let i = 0; i < 6; i++) this.tone('sawtooth', 500 + i * 190, 900 + i * 240, 0.015, 0.03, 0.055, i * 0.055);
      this.noiseBurst('bandpass', 3200, 2, 0.1, 0.26, 0.2, 0, 700);
    } else if (moment === 'slow') { // time stretches, a heartbeat
      this.tone('sine', 260, 48, 0.12, 0.45, 0.3);
      this.noiseBurst('bandpass', 1500, 1.2, 0.05, 0.45, 0.16, 0, 160);
    } else if (moment === 'kick') {
      this.tone('sine', 170, 30, 0.12, 0.7, 0.62);
      this.tone('triangle', 420, 70, 0.02, 0.2, 0.36);
      this.noiseBurst('lowpass', 2600, 0.7, 0.03, 0.4, 0.5, 0, 180);
      // The ball rushes past for as long as it takes to arrive
      const fly = Math.max(0.3, seconds);
      this.noiseBurst('bandpass', hot ? 380 : 520, hot ? 0.8 : 1.6, fly * 0.7, fly * 0.4, hot ? 0.42 : 0.24, 0.12, hot ? 1500 : 1900);
      if (hot) this.tone('sawtooth', 70, 150, fly * 0.7, fly * 0.4, 0.13, 0.12);
      for (let i = 0; i * 0.62 < fly - 0.25; i++) { this.tone('sine', 62, 40, 0.03, 0.12, 0.4, 0.35 + i * 0.62); this.tone('sine', 56, 38, 0.03, 0.1, 0.28, 0.51 + i * 0.62); }
    } else {
      this.noiseBurst('bandpass', 2600, 0.9, 0.08, 0.5, 0.42, 0, 700);
      this.tone('sine', 120, 45, 0.03, 0.2, 0.4);
      this.crowdReact('cheer', 0.95, 0.94);
    }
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
    this.crowdReact('ooh', 0.7);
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

    this.crowdReact('cheer', 0.85);
  }

  /** Rival scores: dramatic descending brass horn + crowd groan. */
  public playConcedeGoal(): void {
    this.duckMusic(0.22, 0.85, 0.5);
    this.noiseBurst('bandpass', 1800, 1.1, 0.04, 0.18, 0.3, 0, 700);
    this.tone('sawtooth', 311.13, 293.66, 0.22, 0.25, 0.26, 0.06);
    this.tone('sawtooth', 261.63, 207.65, 0.34, 0.38, 0.28, 0.28);
    this.crowdReact('ooh', 0.95, 0.8); // the home end groans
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
      this.crowdReact('cheer', 0.85);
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

  private lastClick = 0;
  public playUiClick(): void {
    // Buttons click from one shared listener and some also ask for it themselves
    if (performance.now() - this.lastClick < 60) return;
    this.lastClick = performance.now();
    this.tone('triangle', 720, 540, 0.01, 0.035, 0.15);
  }

  /** Lofted lob pass / through-chip for Sega Soccer Slam aerial volleys! */
  public playLobPass(): void {
    this.tone('sine', 290, 460, 0.03, 0.11, 0.34);
    this.noiseBurst('bandpass', 1750, 1.3, 0.02, 0.08, 0.22, 0, 900);
  }

  /** Dribble Duel Won! Anime spark impact + triumphant interval! */
  public playDuelWin(): void {
    this.duckMusic(0.32, 0.22, 0.25);
    this.tone('square', 440, 880, 0.03, 0.09, 0.26);
    this.tone('triangle', 880, 1318.5, 0.05, 0.15, 0.3, 0.04);
    this.tone('triangle', 1318.5, 1760, 0.05, 0.16, 0.26, 0.08);
    this.noiseBurst('highpass', 2600, 1.4, 0.03, 0.11, 0.28);
    this.crowdReact('cheer', 0.35, 1.1);
  }

  /** Super Mario Strikers heavy body-check / shoulder charge! */
  public playBodyCheck(): void {
    this.tone('sine', 195, 58, 0.035, 0.13, 0.48);
    this.noiseBurst('lowpass', 1200, 1.0, 0.025, 0.09, 0.3);
  }

  /** Mario Strikers Electrified Perimeter Fence zap! */
  public playElectricFence(): void {
    this.duckMusic(0.35, 0.25, 0.28);
    this.tone('sawtooth', 160, 90, 0.08, 0.22, 0.38);
    this.tone('square', 1480, 420, 0.05, 0.14, 0.3);
    this.tone('square', 980, 1920, 0.05, 0.14, 0.28, 0.06);
    this.noiseBurst('highpass', 2500, 1.2, 0.07, 0.2, 0.36);
  }

  /** Sega Soccer Slam Aerial Spotlight Volley cannon! */
  public playSpotlightVolley(): void {
    this.stopChargeSound();
    this.duckMusic(0.24, 0.32, 0.38);
    this.tone('triangle', 740, 1480, 0.04, 0.11, 0.28);
    this.tone('sine', 420, 48, 0.06, 0.24, 0.62, 0.04);
    this.noiseBurst('bandpass', 2100, 0.9, 0.09, 0.26, 0.44, 0.04, 380);
  }

  /** Captain Tsubasa / Inazuma Eleven Cinematic Cut-In Slash! */
  public playAnimeCutIn(): void {
    this.duckMusic(0.18, 0.48, 0.42);
    this.noiseBurst('highpass', 2900, 1.2, 0.04, 0.18, 0.36);
    this.tone('sawtooth', 330, 660, 0.06, 0.18, 0.3);
    this.tone('triangle', 660, 1320, 0.08, 0.24, 0.32, 0.05);
  }

  /** Mario Strikers Charged Captain Mega-Strike multi-ball split launch! */
  public playMegaStrikeLaunch(count = 4): void {
    this.stopChargeSound();
    this.duckMusic(0.15, 0.85, 0.5);
    this.tone('sawtooth', 220, 1120, 0.1, 0.18, 0.36);
    for (let i = 0; i < count; i++) {
      const delay = 0.06 + i * 0.11;
      this.tone('sine', 420 + i * 55, 58, 0.04, 0.16, 0.5, delay);
      this.noiseBurst('bandpass', 2300, 0.9, 0.05, 0.16, 0.36, delay, 480);
    }
  }

  /** Goalkeeper Spirit Guard Break shatter! */
  public playGuardBreak(): void {
    this.tone('square', 1120, 210, 0.05, 0.2, 0.34);
    this.noiseBurst('highpass', 3100, 1.5, 0.06, 0.22, 0.38);
  }

  /** Arena hazard burn/laser/fruit impact! */
  public playHazardHit(): void {
    this.tone('sawtooth', 360, 110, 0.04, 0.16, 0.34);
    this.noiseBurst('bandpass', 1800, 1.1, 0.04, 0.15, 0.32);
  }

  /** Ganbare! Super Strikers / Inazuma RPG Level-Up Fanfare! */
  public playLevelUp(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((hz, i) => {
      this.tone('triangle', hz, hz * 1.02, 0.05, 0.16, 0.26, i * 0.065);
    });
  }
}

export const sound = new SoundEngine();
