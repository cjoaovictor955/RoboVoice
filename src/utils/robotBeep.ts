/**
 * Plays a quick robotic UI sound (beep, chirp, switch)
 */
export function playRobotBeep(type: 'beep' | 'power_on' | 'glitch' | 'click' | 'success') {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();

    function tone(wave: OscillatorType, frequency: number, volume: number,
      duration: number, delay = 0, glide?: [number, number]) {
      const start = ctx.currentTime + delay;
      const end = start + duration;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(frequency, start);
      if (glide) osc.frequency.exponentialRampToValueAtTime(glide[0], start + glide[1]);
      if (type === 'glitch') {
        osc.frequency.setValueAtTime(1200, start + 0.04);
        osc.frequency.setValueAtTime(340, start + 0.08);
      }
      gain.gain.setValueAtTime(volume, start);
      if (type === 'power_on' || type === 'glitch') gain.gain.linearRampToValueAtTime(0.001, end);
      else gain.gain.exponentialRampToValueAtTime(0.001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end);
    }
    switch (type) {
      case 'beep': tone('sine', 880, 0.12, 0.12, 0, [1760, 0.1]); break;
      case 'power_on': tone('triangle', 220, 0.15, 0.3, 0, [880, 0.25]); break;
      case 'glitch': tone('square', 120, 0.1, 0.14); break;
      case 'click': tone('sine', 1200, 0.08, 0.03); break;
      case 'success': [523.25, 659.25, 783.99, 1046.5].forEach((hz, i) => tone('sine', hz, 0.1, 0.2, i * 0.06)); break;
    }
    const closeDelayMs = type === 'success' ? 700 : 450;
    window.setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, closeDelayMs);
  } catch (e) {
    // AudioContext autoplay policy or not supported
  }
}
