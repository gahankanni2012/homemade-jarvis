export type MusicGenre = 'cinematic' | 'lofi' | 'synthwave' | 'ambient' | 'jazz';

interface GenrePreset {
  label: string;
  bpm: number;
  chords: number[][];
  wave: OscillatorType;
  cutoff: number;
}

const PRESETS: Record<MusicGenre, GenrePreset> = {
  cinematic: {
    label: 'Cinematic Pulse',
    bpm: 84,
    chords: [
      [130.81, 196.0, 233.08, 311.13], // Cm7
      [116.54, 174.61, 207.65, 293.66], // Bb6
      [103.83, 155.56, 196.0, 261.63], // Abmaj7
      [98.0, 146.83, 174.61, 246.94], // G7sus4
    ],
    wave: 'sawtooth',
    cutoff: 720,
  },
  lofi: {
    label: 'Lo-Fi Study',
    bpm: 72,
    chords: [
      [146.83, 220.0, 261.63, 329.63], // Dm9
      [98.0, 174.61, 220.0, 246.94], // G13
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [110.0, 164.81, 196.0, 261.63], // Am7
    ],
    wave: 'triangle',
    cutoff: 540,
  },
  synthwave: {
    label: 'Synthwave Drive',
    bpm: 108,
    chords: [
      [110.0, 164.81, 220.0, 261.63],
      [87.31, 130.81, 174.61, 220.0],
      [130.81, 196.0, 261.63, 329.63],
      [98.0, 146.83, 196.0, 246.94],
    ],
    wave: 'sawtooth',
    cutoff: 1100,
  },
  ambient: {
    label: 'Deep Orbit Ambient',
    bpm: 56,
    chords: [
      [130.81, 196.0, 293.66, 392.0],
      [110.0, 164.81, 246.94, 329.63],
      [174.61, 220.0, 261.63, 392.0],
      [146.83, 220.0, 261.63, 329.63],
    ],
    wave: 'sine',
    cutoff: 600,
  },
  jazz: {
    label: 'Midnight Lounge Jazz',
    bpm: 80,
    chords: [
      [174.61, 220.0, 261.63, 329.63],
      [116.54, 174.61, 207.65, 293.66],
      [155.56, 196.0, 233.08, 293.66],
      [103.83, 155.56, 196.0, 246.94],
    ],
    wave: 'triangle',
    cutoff: 680,
  },
};

export class JarvisMusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private timerId: number | null = null;
  private stepIndex = 0;
  private genre: MusicGenre = 'cinematic';
  private playing = false;
  private ducked = false;

  public start(genre: MusicGenre = this.genre): string {
    this.genre = genre;
    this.stop();

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.ducked ? 0.05 : 0.18;

    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = PRESETS[this.genre].cutoff;

    this.filter.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.playing = true;
    this.stepIndex = 0;

    const beatMs = Math.round((60 / PRESETS[this.genre].bpm) * 1000);
    this.tick();
    this.timerId = window.setInterval(() => this.tick(), beatMs);
    return PRESETS[this.genre].label;
  }

  private tick() {
    if (!this.ctx || !this.filter || !this.playing) return;
    const preset = PRESETS[this.genre];
    const now = this.ctx.currentTime;
    const chordIdx = Math.floor(this.stepIndex / 4) % preset.chords.length;
    const chord = preset.chords[chordIdx];
    const beatInBar = this.stepIndex % 4;

    if (beatInBar === 0) {
      // Warm sustained chord pad
      for (const freq of chord) {
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        osc.type = preset.wave;
        osc.frequency.setValueAtTime(freq, now);

        env.gain.setValueAtTime(0.001, now);
        env.gain.exponentialRampToValueAtTime(0.09, now + 0.25);
        env.gain.exponentialRampToValueAtTime(0.001, now + 2.4);

        osc.connect(env);
        env.connect(this.filter);
        osc.start(now);
        osc.stop(now + 2.5);
      }
    }

    // Gentle melodic arpeggio note per beat
    const arpFreq = chord[this.stepIndex % chord.length] * 2;
    const arpOsc = this.ctx.createOscillator();
    const arpEnv = this.ctx.createGain();
    arpOsc.type = 'sine';
    arpOsc.frequency.setValueAtTime(arpFreq, now);
    arpEnv.gain.setValueAtTime(0.001, now);
    arpEnv.gain.exponentialRampToValueAtTime(0.07, now + 0.04);
    arpEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

    arpOsc.connect(arpEnv);
    arpEnv.connect(this.filter);
    arpOsc.start(now);
    arpOsc.stop(now + 0.6);

    this.stepIndex++;
  }

  public setDucked(ducked: boolean) {
    this.ducked = ducked;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(ducked ? 0.045 : 0.18, this.ctx.currentTime, 0.12);
    }
  }

  public pauseOrStop() {
    this.stop();
  }

  public nextGenre(): { genre: MusicGenre; label: string } {
    const order: MusicGenre[] = ['cinematic', 'lofi', 'synthwave', 'ambient', 'jazz'];
    const next = order[(order.indexOf(this.genre) + 1) % order.length];
    const label = this.start(next);
    return { genre: next, label };
  }

  public stop() {
    this.playing = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.filter = null;
  }
}
