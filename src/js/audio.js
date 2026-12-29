/**
 * Synthesized Web Audio cues for Time Soup (zero external audio files).
 * Includes iOS 17+ audioSession playback mode and synchronous first-gesture unlock.
 */

export function createAudioController({ initialMuted = false } = {}) {
  let ctx = null;
  let muted = Boolean(initialMuted);
  let unlocked = false;

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      if (globalThis.navigator?.audioSession) {
        globalThis.navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore unsupported audioSession
    }
    ctx = new AudioCtx();
    return ctx;
  }

  function unlock() {
    if (unlocked && ctx?.state === 'running') return;
    const c = ensureContext();
    if (!c) return;
    try {
      if (c.state === 'suspended') {
        c.resume().catch(() => {});
      }
      const buffer = c.createBuffer(1, 1, 22050);
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.connect(c.destination);
      src.start(0);
      unlocked = true;
    } catch {
      // Ignore WebKit unlock errors
    }
  }

  function playTone({ freq = 440, endFreq = null, duration = 0.12, type = 'triangle', gain = 0.18, delay = 0 } = {}) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});

    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq && endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gain, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playNoise({ duration = 0.08, gain = 0.12, freq = 1400 } = {}) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});

    const length = Math.max(1, Math.floor(c.sampleRate * duration));
    const buffer = c.createBuffer(1, length, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const src = c.createBufferSource();
    src.buffer = buffer;

    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.2;

    const g = c.createGain();
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(c.destination);
    src.start();
  }

  return {
    unlock,
    isMuted() {
      return muted;
    },
    setMuted(next) {
      muted = Boolean(next);
      return muted;
    },
    toggleMute() {
      muted = !muted;
      return muted;
    },
    playGotIt() {
      // Crisp bright tabletop double-chime
      playTone({ freq: 587.33, duration: 0.11, type: 'triangle', gain: 0.2, delay: 0 });
      playTone({ freq: 880, duration: 0.18, type: 'triangle', gain: 0.2, delay: 0.07 });
    },
    playPass() {
      // Paper card flick/whoosh
      playNoise({ duration: 0.09, gain: 0.14, freq: 1600 });
      playTone({ freq: 340, endFreq: 220, duration: 0.09, type: 'sine', gain: 0.1 });
    },
    playTick(urgent = false) {
      // Mechanical stopwatch tick
      playTone({ freq: urgent ? 1150 : 840, duration: 0.045, type: 'square', gain: urgent ? 0.12 : 0.07 });
    },
    playBuzzer() {
      // Classic game-show / kitchen timer buzzer
      playTone({ freq: 185, endFreq: 165, duration: 0.42, type: 'sawtooth', gain: 0.18, delay: 0 });
      playTone({ freq: 140, endFreq: 128, duration: 0.42, type: 'square', gain: 0.12, delay: 0.02 });
    },
    playFoul() {
      // Sharp descending double-honk
      playTone({ freq: 290, endFreq: 210, duration: 0.16, type: 'sawtooth', gain: 0.18, delay: 0 });
      playTone({ freq: 210, endFreq: 145, duration: 0.26, type: 'sawtooth', gain: 0.18, delay: 0.16 });
    },
    playFanfare() {
      // Cheerful 4-note brass/marimba flourish for round/game end
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, idx) => {
        playTone({ freq: f, duration: idx === 3 ? 0.34 : 0.13, type: 'triangle', gain: 0.18, delay: idx * 0.09 });
      });
    },
    playTap() {
      playTone({ freq: 520, duration: 0.04, type: 'sine', gain: 0.08 });
    }
  };
}
