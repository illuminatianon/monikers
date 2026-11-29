import { ref } from 'vue';

const STORAGE_KEY = 'monikers_tts_enabled';

function loadInitialState(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

const enabled = ref<boolean>(loadInitialState());

export function useTts() {
  const isSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  function setEnabled(value: boolean) {
    enabled.value = value;
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? 'true' : 'false');
    } catch {
      // Ignore storage failures in private browsing
    }
    if (!value && isSupported) {
      window.speechSynthesis.cancel();
    }
  }

  function toggle() {
    setEnabled(!enabled.value);
  }

  function speak(text: string) {
    if (!enabled.value || !isSupported || !text.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Speech synthesis failed silently
    }
  }

  function announceTurn(teamName: string, playerName: string) {
    speak(`${teamName}, ${playerName} is up.`);
  }

  function announceRound(
    roundNumber: number,
    roundTitle: string,
    teamName: string,
    playerName: string,
  ) {
    speak(`Round ${roundNumber}: ${roundTitle}. ${teamName} goes first, ${playerName} is up.`);
  }

  return {
    enabled,
    isSupported,
    setEnabled,
    toggle,
    speak,
    announceTurn,
    announceRound,
  };
}
