let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
  }
  return sharedAudioCtx;
}

export function useAudio() {
  let activeAudioEl: HTMLAudioElement | null = null;
  let synthTimers: number[] = [];
  let cancelled = false;

  function unlockAudio() {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Ignore autoplay resume errors until next gesture
      });
    }
  }

  function clearSynthTimers() {
    for (const id of synthTimers) {
      window.clearTimeout(id);
    }
    synthTimers = [];
  }

  function cancelCountdown() {
    cancelled = true;
    clearSynthTimers();
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl = null;
    }
  }

  function playBeep(freq: number, durationSec: number, gainPeak = 0.24, type: OscillatorType = 'triangle') {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  function playSynthesizedCountdown(onEnded: () => void, onStep?: (step: number) => void) {
    clearSynthTimers();
    cancelled = false;

    const steps = [
      { delay: 0, label: 3, freq: 523.25, dur: 0.16 },
      { delay: 650, label: 2, freq: 523.25, dur: 0.16 },
      { delay: 1300, label: 1, freq: 523.25, dur: 0.16 },
      { delay: 1950, label: 0, freq: 880, dur: 0.28 },
    ];

    for (const step of steps) {
      const id = window.setTimeout(() => {
        if (cancelled) return;
        onStep?.(step.label);
        playBeep(step.freq, step.dur, step.label === 0 ? 0.3 : 0.22);
        if (step.label === 0) {
          onEnded();
        }
      }, step.delay);
      synthTimers.push(id);
    }
  }

  function playCountdown(onEnded: () => void, onStep?: (step: number) => void) {
    unlockAudio();
    cancelCountdown();
    cancelled = false;

    const audio = new Audio('/audio/countdown.mp3');
    audio.preload = 'auto';
    activeAudioEl = audio;

    let handled = false;
    const fallback = () => {
      if (handled || cancelled) return;
      handled = true;
      activeAudioEl = null;
      playSynthesizedCountdown(onEnded, onStep);
    };

    audio.onended = () => {
      if (handled || cancelled) return;
      handled = true;
      activeAudioEl = null;
      onEnded();
    };
    audio.onerror = fallback;

    audio.play().catch(fallback);
  }

  function playSynthesizedTimeUp() {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const duration = 1.05;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + duration);

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(0.32, now + 0.04);
    masterGain.gain.setValueAtTime(0.3, now + 0.65);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    // Layered low brass / klaxon horn chord
    const freqs = [146.83, 148.2, 220.0, 293.66];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.92, now + duration);
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + duration + 0.03);
    }
  }

  function playTimeUp() {
    unlockAudio();
    const audio = new Audio('/audio/time_up.mp3');
    audio.preload = 'auto';

    let fellBack = false;
    const fallback = () => {
      if (fellBack) return;
      fellBack = true;
      playSynthesizedTimeUp();
    };

    audio.onerror = fallback;
    audio.play().catch(fallback);
  }

  return {
    unlockAudio,
    playCountdown,
    cancelCountdown,
    playTimeUp,
  };
}
