/** Oscillator with pitch-sweep envelope: startFreq → endFreq, then exponential volume decay */
export function tone(
  ctx: AudioContext,
  now: number,
  type: OscillatorType,
  startFreq: number,
  endFreq: number,
  pitchSweepDur: number,
  decayDur: number,
  volume: number,
  destination: AudioNode,
) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(startFreq, now);
  if (pitchSweepDur > 0) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(endFreq, 1),
      now + pitchSweepDur,
    );
  }

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + decayDur);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(now);
  osc.stop(now + decayDur + 0.05);
}

/** Short bandpass-filtered noise burst (rubber/material contact attack) */
export function noise(
  ctx: AudioContext,
  now: number,
  filterFreq: number,
  filterQ: number,
  decayDur: number,
  volume: number,
  destination: AudioNode,
) {
  const bufLen = Math.ceil(ctx.sampleRate * (decayDur + 0.02));
  const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = filterFreq;
  filter.Q.value = filterQ;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + decayDur);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(destination);
  source.start(now);
  source.stop(now + decayDur + 0.02);
}
