/** Stadium voices without audio files: dozens of synthetic throats sung through vowel formants, rendered once in the background. */
export interface CrowdVoices { murmur: AudioBuffer; cheer: AudioBuffer; ooh: AudioBuffer }

const RATE = 24000;
/** First and second formant in Hz: a, e, o, u. */
const VOWELS: [number, number][] = [[800, 1250], [480, 1900], [480, 850], [340, 720]];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

interface Choir {
  seconds: number;
  voices: number;
  vowel: () => [number, number];
  /** Schedules pitch and loudness of one voice. */
  sing: (pitch: AudioParam, gain: AudioParam, base: number) => void;
}

async function render({ seconds, voices, vowel, sing }: Choir): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  for (let i = 0; i < voices; i++) {
    const osc = ctx.createOscillator(), level = ctx.createGain(), pan = ctx.createStereoPanner(), high = i % 3 === 0;
    osc.type = 'sawtooth';
    sing(osc.frequency, level.gain, high ? rnd(210, 330) : rnd(105, 190));
    pan.pan.value = rnd(-0.9, 0.9);
    vowel().forEach((f, n) => {
      const band = ctx.createBiquadFilter(), g = ctx.createGain();
      band.type = 'bandpass'; band.frequency.value = f * rnd(0.9, 1.12) * (high ? 1.12 : 1); band.Q.value = n ? 7 : 4.5;
      g.gain.value = n ? 0.55 : 1;
      osc.connect(band).connect(g).connect(level);
    });
    level.connect(pan).connect(ctx.destination);
    osc.start();
  }
  return ctx.startRendering();
}

/** Mixes breath, claps and whatever else is noise straight into the samples, then brings the peak to 0.9. */
function finish(buf: AudioBuffer, air: number, claps: number): AudioBuffer {
  const ch = [buf.getChannelData(0), buf.getChannelData(1)], n = buf.length;
  let peak = 0;
  for (const d of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  for (const d of ch) {
    let low = 0, slow = 0;
    for (let i = 0; i < n; i++) { // band of noise around the voices
      const w = Math.random() * 2 - 1;
      low += (w - low) * 0.3; slow += (low - slow) * 0.07;
      const shape = claps ? Math.min(1, i / RATE / 0.3) * Math.max(0, 1 - i / n) : 1;
      d[i] = d[i]! / (peak || 1) + (low - slow) * air * shape;
    }
  }
  for (let c = 0; c < claps; c++) {
    const at = Math.floor(rnd(0.15, 0.85) ** 0.8 * n), len = Math.floor(RATE * rnd(0.008, 0.018)), v = rnd(0.05, 0.22) * (1 - at / n), left = Math.random();
    let last = 0;
    for (let i = 0; i < len * 3 && at + i < n; i++) {
      const w = Math.random() * 2 - 1, s = (w - last * 0.5) * v * Math.exp(-i / len); last = w;
      ch[0]![at + i]! += s * (1 - left); ch[1]![at + i]! += s * left;
    }
  }
  peak = 0;
  for (const d of ch) for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(d[i]!));
  for (const d of ch) for (let i = 0; i < n; i++) d[i]! *= 0.9 / (peak || 1);
  return buf;
}

/** Folds the extra tail over the beginning so the loop has no seam. */
function loopable(buf: AudioBuffer, fade: number): AudioBuffer {
  const f = Math.floor(fade * RATE), n = buf.length - f, out = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE });
  for (let c = 0; c < 2; c++) {
    const from = buf.getChannelData(c), to = out.getChannelData(c);
    for (let i = 0; i < n; i++) { const t = i / f; to[i] = t < 1 ? from[i]! * Math.sqrt(t) + from[n + i]! * Math.sqrt(1 - t) : from[i]!; }
  }
  return out;
}

export async function renderCrowd(): Promise<CrowdVoices> {
  const pick = () => VOWELS[Math.floor(Math.random() * VOWELS.length)]!;
  const murmur = await render({
    seconds: 9, voices: 46, vowel: pick,
    sing: (pitch, gain, base) => { // everybody chatting: short syllables with pauses
      gain.value = 0;
      for (let t = rnd(0, 0.6); t < 9;) {
        const len = rnd(0.1, 0.28);
        pitch.setValueAtTime(base * rnd(0.85, 1.25), t);
        gain.setTargetAtTime(rnd(0.3, 1), t, 0.03); gain.setTargetAtTime(0.02, t + len, 0.05);
        t += len + rnd(0.04, 0.2) + (Math.random() < 0.18 ? rnd(0.3, 1.2) : 0);
      }
    },
  });
  const cheer = await render({
    seconds: 3.4, voices: 64, vowel: () => VOWELS[Math.random() < 0.6 ? 0 : 1]!,
    sing: (pitch, gain, base) => { // "¡eeeh!": everyone jumps in, climbs and runs out of breath at a different moment
      const on = rnd(0, 0.35), off = rnd(1.3, 2.7), top = base * rnd(1.5, 1.9);
      pitch.setValueAtTime(base * 1.15, 0); pitch.linearRampToValueAtTime(top, on + rnd(0.25, 0.5)); pitch.linearRampToValueAtTime(top * rnd(0.8, 0.95), off + 0.6);
      gain.setValueAtTime(0, 0); gain.setTargetAtTime(rnd(0.5, 1), on, 0.09); gain.setTargetAtTime(0, off, 0.28);
    },
  });
  const ooh = await render({
    seconds: 1.9, voices: 52, vowel: () => VOWELS[Math.random() < 0.7 ? 2 : 3]!,
    sing: (pitch, gain, base) => { // "¡uuuh!": up and down together
      const on = rnd(0, 0.14), off = rnd(0.7, 1.15);
      pitch.setValueAtTime(base, 0); pitch.linearRampToValueAtTime(base * 1.3, on + 0.25); pitch.linearRampToValueAtTime(base * 0.8, off + 0.5);
      gain.setValueAtTime(0, 0); gain.setTargetAtTime(rnd(0.5, 1), on, 0.06); gain.setTargetAtTime(0, off, 0.17);
    },
  });
  return { murmur: loopable(finish(murmur, 0.15, 0), 1), cheer: finish(cheer, 0.35, 260), ooh: finish(ooh, 0.25, 0) };
}
