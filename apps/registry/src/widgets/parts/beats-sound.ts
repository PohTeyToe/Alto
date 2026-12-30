// Five instruments, made out of nothing but oscillators and noise.
export type Sound = ReturnType<typeof makeSound>;

const BASS = [55, 55, 55, 65.4, 65.4, 65.4, 82.4, 82.4, 49, 49, 49, 49, 73.4, 73.4, 61.7, 61.7];
const BELL = [880, 659, 784, 880, 523, 659, 784, 1047, 784, 587, 659, 784, 587, 440, 494, 659];

export function makeSound() {
  const audio = new AudioContext();
  const out = audio.createAnalyser();
  out.fftSize = 1024;
  const limit = audio.createDynamicsCompressor();
  limit.connect(out).connect(audio.destination);

  const hiss = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  /** Loud at once, then gone after `long` seconds. */
  const fade = (at: number, loud: number, long: number) => {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + long);
    gain.connect(limit);
    return gain;
  };
  const tone = (at: number, type: OscillatorType, from: number, to: number, loud: number, long: number) => {
    const wave = new OscillatorNode(audio, { type, frequency: from });
    wave.frequency.setValueAtTime(from, at);
    wave.frequency.exponentialRampToValueAtTime(to, at + long * 0.4);
    wave.connect(fade(at, loud, long));
    wave.start(at);
    wave.stop(at + long);
  };
  const noise = (at: number, above: number, loud: number, long: number) => {
    const source = new AudioBufferSourceNode(audio, { buffer: hiss });
    const filter = new BiquadFilterNode(audio, { type: "highpass", frequency: above });
    source.connect(filter).connect(fade(at, loud, long));
    source.start(at);
    source.stop(at + long);
  };

  const play = [
    (at: number) => tone(at, "sine", 150, 44, 0.9, 0.42),
    (at: number) => (tone(at, "triangle", 210, 140, 0.35, 0.16), noise(at, 1400, 0.4, 0.2)),
    (at: number) => noise(at, 7500, 0.2, 0.07),
    (at: number, step: number) => tone(at, "triangle", BASS[step]!, BASS[step]!, 0.55, 0.3),
    (at: number, step: number) => tone(at, "sine", BELL[step]!, BELL[step]!, 0.16, 0.7),
  ];
  return { audio, out, hit: (row: number, step: number, at: number) => play[row]!(at, step) };
}
