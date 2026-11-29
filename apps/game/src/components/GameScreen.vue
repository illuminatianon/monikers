<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import {
  getCurrentAndNextClueGivers,
  getRoundInfo,
  type FullGame,
  type GameTeam,
} from '@/types/game';
import {
  TEAM_COLOR_IDS,
  TEAM_PALETTE,
  selectTeamColor,
  teamColorStyles,
  type TeamColor,
} from '@/types/teamColors';
import { useAudio } from '@/composables/useAudio';
import { useTts } from '@/composables/useTts';
import AppIcon from './AppIcon.vue';

const TURN_DURATION_MS = 60_000;

const props = defineProps<{
  game: FullGame;
  undoing: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-score-sheet', payload: { endedRound: boolean }): void;
  (e: 'undo-last-turn'): void;
  (e: 'end-game', status: 'completed' | 'abandoned'): void;
  (e: 'rename-teams', teams: Array<{ id: number; name: string; spoken_name: string | null }>): void;
  (e: 'change-team-colors', teams: Array<{ id: number; color: TeamColor }>): void;
}>();

const audio = useAudio();
const tts = useTts();

type TimerPhase = 'idle' | 'countdown' | 'running' | 'paused';
const phase = ref<TimerPhase>('idle');
const countdownNumber = ref<number | null>(null);
const remainingMs = ref<number>(TURN_DURATION_MS);

let rafId: number | null = null;
let endTimestamp = 0;

// Overflow menu & confirmation states
const menuOpen = ref(false);
const resetConfirm = ref(false);
let resetConfirmTimer: number | null = null;
const abandonConfirm = ref(false);
const teamModalOpen = ref(false);
const rename0 = ref('');
const rename1 = ref('');
const renameSpoken0 = ref('');
const renameSpoken1 = ref('');
const draftColors = ref<readonly [TeamColor, TeamColor]>(['red', 'blue']);

const team0 = computed(() => props.game.teams.find((t) => t.team_index === 0) ?? props.game.teams[0]);
const team1 = computed(() => props.game.teams.find((t) => t.team_index === 1) ?? props.game.teams[1]);
const colorGame = computed(() => Boolean(team0.value?.color && team1.value?.color));
const draftStyles = computed(() => teamColorStyles(draftColors.value[0], draftColors.value[1]));

const turnContext = computed(() => getCurrentAndNextClueGivers(props.game));
const activeTeam = computed(() => turnContext.value.activeTeam);
const currentPlayer = computed(() => turnContext.value.currentPlayer);
const onDeckTeam = computed(() => turnContext.value.onDeckTeam);
const onDeckPlayer = computed(() => turnContext.value.onDeckPlayer);

const roundInfo = computed(() =>
  getRoundInfo(props.game.current_round, props.game.tiebreaker_rule),
);

const lastTurn = computed(() =>
  props.game.turns.length > 0 ? props.game.turns[props.game.turns.length - 1] : null,
);

const lastTurnPlayerName = computed(() => {
  if (!lastTurn.value) return '';
  for (const t of props.game.teams) {
    const found = t.players.find((p) => p.player_id === lastTurn.value?.player_id);
    if (found) return found.name;
  }
  return 'Player';
});

const displaySeconds = computed(() => Math.ceil(remainingMs.value / 1000));
const formattedTime = computed(() => {
  const secs = Math.max(0, displaySeconds.value);
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
});

const progressFraction = computed(() =>
  Math.max(0, Math.min(1, remainingMs.value / TURN_DURATION_MS)),
);

const timerTone = computed<'normal' | 'warn' | 'urgent'>(() => {
  if (phase.value === 'idle' || phase.value === 'countdown') return 'normal';
  if (displaySeconds.value <= 5) return 'urgent';
  if (displaySeconds.value <= 10) return 'warn';
  return 'normal';
});

function stopLoop() {
  if (rafId !== null) {
    window.cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function tick() {
  const now = performance.now();
  const next = Math.max(0, endTimestamp - now);
  remainingMs.value = next;

  if (next <= 0) {
    stopLoop();
    phase.value = 'idle';
    audio.playTimeUp();
    emit('open-score-sheet', { endedRound: false });
    return;
  }
  rafId = window.requestAnimationFrame(tick);
}

function startClock() {
  phase.value = 'running';
  countdownNumber.value = null;
  endTimestamp = performance.now() + remainingMs.value;
  stopLoop();
  rafId = window.requestAnimationFrame(tick);
}

function handleStartTurn() {
  if (phase.value !== 'idle') return;
  resetConfirm.value = false;
  remainingMs.value = TURN_DURATION_MS;
  phase.value = 'countdown';
  countdownNumber.value = 3;

  audio.playCountdown(
    () => {
      if (phase.value === 'countdown') {
        startClock();
      }
    },
    (step) => {
      if (phase.value === 'countdown') {
        countdownNumber.value = step > 0 ? step : null;
      }
    },
  );
}

function handleDeckEmpty() {
  stopLoop();
  audio.cancelCountdown();
  phase.value = 'idle';
  countdownNumber.value = null;
  resetConfirm.value = false;
  emit('open-score-sheet', { endedRound: true });
}

function handlePauseToggle() {
  if (phase.value === 'running') {
    stopLoop();
    remainingMs.value = Math.max(0, endTimestamp - performance.now());
    phase.value = 'paused';
  } else if (phase.value === 'paused') {
    startClock();
  }
}

function handleResetTurn() {
  const needsConfirm =
    phase.value === 'running' || phase.value === 'paused' || phase.value === 'countdown';
  if (needsConfirm && !resetConfirm.value) {
    resetConfirm.value = true;
    if (resetConfirmTimer) window.clearTimeout(resetConfirmTimer);
    resetConfirmTimer = window.setTimeout(() => {
      resetConfirm.value = false;
    }, 3500);
    return;
  }

  stopLoop();
  audio.cancelCountdown();
  phase.value = 'idle';
  countdownNumber.value = null;
  remainingMs.value = TURN_DURATION_MS;
  resetConfirm.value = false;
}

// Automatically reset timer whenever a new turn is logged or undone
watch(
  () => [props.game.turns.length, props.game.current_round, props.game.active_team_index],
  () => {
    stopLoop();
    audio.cancelCountdown();
    phase.value = 'idle';
    countdownNumber.value = null;
    remainingMs.value = TURN_DURATION_MS;
    resetConfirm.value = false;
  },
);

function openTeamEditor() {
  menuOpen.value = false;
  if (team0.value?.color && team1.value?.color) {
    draftColors.value = [team0.value.color, team1.value.color];
  } else {
    rename0.value = team0.value?.name ?? '';
    rename1.value = team1.value?.name ?? '';
    renameSpoken0.value = team0.value?.spoken_name ?? '';
    renameSpoken1.value = team1.value?.spoken_name ?? '';
  }
  teamModalOpen.value = true;
}

function changeDraftColor(teamIndex: 0 | 1, next: TeamColor) {
  draftColors.value = selectTeamColor(draftColors.value, teamIndex, next);
}
function editedTeamSpokenName(team: GameTeam, name: string, spoken: string): string | null {
  const normalized = spoken.trim();
  const generatedDefault = team.team_index === 0 ? 'Team One' : 'Team Two';
  if (name !== team.name && normalized === team.spoken_name && normalized === generatedDefault) {
    return null;
  }
  return normalized || null;
}


function saveTeamSettings() {
  if (!team0.value || !team1.value) return;
  if (colorGame.value) {
    emit('change-team-colors', [
      { id: team0.value.id, color: draftColors.value[0] },
      { id: team1.value.id, color: draftColors.value[1] },
    ]);
  } else {
    const n0 = rename0.value.trim();
    const n1 = rename1.value.trim();
    if (!n0 || !n1) return;
    emit('rename-teams', [
      { id: team0.value.id, name: n0, spoken_name: editedTeamSpokenName(team0.value, n0, renameSpoken0.value) },
      { id: team1.value.id, name: n1, spoken_name: editedTeamSpokenName(team1.value, n1, renameSpoken1.value) },
    ]);
  }
  teamModalOpen.value = false;
}

function handleUndo() {
  menuOpen.value = false;
  stopLoop();
  audio.cancelCountdown();
  phase.value = 'idle';
  countdownNumber.value = null;
  remainingMs.value = TURN_DURATION_MS;
  resetConfirm.value = false;
  emit('undo-last-turn');
}

function handleAbandon(status: 'completed' | 'abandoned') {
  menuOpen.value = false;
  abandonConfirm.value = false;
  stopLoop();
  audio.cancelCountdown();
  emit('end-game', status);
}

onUnmounted(() => {
  stopLoop();
  audio.cancelCountdown();
  if (resetConfirmTimer) window.clearTimeout(resetConfirmTimer);
});
</script>

<template>
  <div
    class="min-h-dvh flex flex-col max-w-[430px] mx-auto px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] select-none"
  >
    <!-- Top Compact Scoreboard & Overflow Menu -->
    <header class="flex items-center gap-2 mb-3">
      <div class="flex-1 grid grid-cols-2 gap-2">
        <!-- Team 0 Score -->
        <div
          v-if="team0"
          class="rounded-xl px-3 py-2 border transition-all flex items-center justify-between gap-2"
          :class="
            game.active_team_index === 0
              ? 'bg-team-a-surface border-team-a/45'
              : 'bg-surface border-hairline opacity-70'
          "
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2 h-2 rounded-full bg-team-a shrink-0" />
            <span class="text-sm font-bold text-ink truncate">{{ team0.name }}</span>
          </div>
          <span class="font-display text-lg font-extrabold tabular-nums text-ink">
            {{ team0.score }}
          </span>
        </div>

        <!-- Team 1 Score -->
        <div
          v-if="team1"
          class="rounded-xl px-3 py-2 border transition-all flex items-center justify-between gap-2"
          :class="
            game.active_team_index === 1
              ? 'bg-team-b-surface border-team-b/45'
              : 'bg-surface border-hairline opacity-70'
          "
        >
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="w-2 h-2 rounded-full bg-team-b shrink-0" />
            <span class="text-sm font-bold text-ink truncate">{{ team1.name }}</span>
          </div>
          <span class="font-display text-lg font-extrabold tabular-nums text-ink">
            {{ team1.score }}
          </span>
        </div>
      </div>

      <!-- Overflow Menu Trigger -->
      <button
        type="button"
        aria-label="Game options"
        :aria-expanded="menuOpen"
        class="w-11 h-11 rounded-xl bg-surface border border-hairline flex items-center justify-center text-ink-muted hover:text-ink hover:border-hairline-strong transition-colors shrink-0"
        @click="menuOpen = !menuOpen"
      >
        <AppIcon name="more" :size="20" />
      </button>
    </header>

    <!-- Round Banner -->
    <section class="rounded-xl bg-surface border border-hairline px-3.5 py-2.5 mb-3">
      <div class="flex items-center justify-between gap-2">
        <h1 class="text-sm font-bold text-ink">
          Round {{ roundInfo.number }} · {{ roundInfo.title }}
        </h1>
        <span
          v-if="tts.enabled.value"
          class="text-xs font-semibold text-accent inline-flex items-center gap-1"
        >
          <AppIcon name="volume" :size="13" />
          <span>Voice</span>
        </span>
      </div>
      <p class="text-xs text-ink-muted mt-0.5 leading-snug">
        {{ roundInfo.rule }}
      </p>
    </section>

    <!-- Center Stage -->
    <main class="flex-1 flex flex-col justify-between gap-3">
      <!-- Up Next Card -->
      <section
        class="rounded-2xl border p-4 transition-colors"
        :class="
          game.active_team_index === 0
            ? 'bg-team-a-surface border-team-a/35'
            : 'bg-team-b-surface border-team-b/35'
        "
      >
        <div class="flex items-center justify-between gap-2 mb-1">
          <span
            class="text-xs font-bold uppercase tracking-wider"
            :class="game.active_team_index === 0 ? 'text-team-a' : 'text-team-b'"
          >
            {{ activeTeam.name }}
          </span>
          <span class="text-xs text-ink-muted">Clue-giver</span>
        </div>

        <p class="font-display text-3xl sm:text-4xl font-extrabold tracking-[-0.025em] text-ink leading-tight truncate">
          {{ currentPlayer?.name ?? 'Player' }}
        </p>

        <div class="mt-3 pt-2.5 border-t border-hairline flex items-center justify-between text-xs text-ink-muted">
          <span class="truncate">
            On deck:
            <strong class="text-ink font-semibold">
              {{ onDeckTeam.name }} — {{ onDeckPlayer?.name ?? 'Player' }}
            </strong>
          </span>
        </div>
      </section>

      <!-- Signature Move: Live Turn Chronometer -->
      <section class="flex-1 flex flex-col items-center justify-center py-3">
        <div class="w-full text-center">
          <div v-if="phase === 'countdown'">
            <p class="font-display text-[5.25rem] leading-none font-extrabold tabular-nums tracking-[-0.03em] text-accent">
              {{ countdownNumber ?? 'GO' }}
            </p>
            <p class="text-sm font-semibold text-ink-muted mt-2">Get ready…</p>
          </div>

          <div v-else>
            <p
              class="font-display text-[5.5rem] sm:text-[6rem] leading-none font-extrabold tabular-nums tracking-[-0.03em] transition-colors"
              :class="{
                'text-ink': timerTone === 'normal',
                'text-warn': timerTone === 'warn',
                'text-danger animate-timer-critical': timerTone === 'urgent',
                'opacity-55': phase === 'paused',
              }"
            >
              {{ formattedTime }}
            </p>
            <p
              v-if="phase === 'paused'"
              class="text-xs font-bold uppercase tracking-wider text-warn mt-2"
            >
              Paused
            </p>
          </div>

          <!-- Horizon Progress Track -->
          <div class="mt-5 w-full h-2 rounded-full bg-surface-raised overflow-hidden">
            <div
              class="h-full rounded-full transition-[width,background-color] duration-100 ease-linear"
              :class="{
                'bg-danger': timerTone === 'urgent',
                'bg-warn': timerTone === 'warn',
                'bg-team-a': timerTone === 'normal' && game.active_team_index === 0,
                'bg-team-b': timerTone === 'normal' && game.active_team_index === 1,
              }"
              :style="{ width: `${phase === 'countdown' ? 100 : progressFraction * 100}%` }"
            />
          </div>
        </div>
      </section>

      <!-- Primary Thumb Zone -->
      <section class="pt-1 pb-1 space-y-2.5">
        <!-- Idle: Giant Start Turn Button (tinted in active team color) -->
        <button
          v-if="phase === 'idle'"
          type="button"
          class="w-full h-16 rounded-2xl font-display font-extrabold text-xl tracking-[-0.015em] flex items-center justify-center gap-2.5 transition-all active:scale-[0.985]"
          :class="
            game.active_team_index === 0
              ? 'bg-team-a text-team-a-ink hover:brightness-105'
              : 'bg-team-b text-team-b-ink hover:brightness-105'
          "
          @click="handleStartTurn"
        >
          <AppIcon name="play" :size="20" />
          <span>Start Turn</span>
        </button>

        <!-- Countdown / Running / Paused: Giant Deck Empty! Button -->
        <button
          v-else
          type="button"
          class="w-full h-16 rounded-2xl bg-accent hover:bg-accent-hover text-[#FFFBF5] font-display font-extrabold text-xl tracking-[-0.015em] flex items-center justify-center gap-2.5 transition-all active:scale-[0.985]"
          @click="handleDeckEmpty"
        >
          <AppIcon name="flag" :size="20" />
          <span>Deck Empty! (End Round)</span>
        </button>

        <!-- Unobtrusive Secondary Controls -->
        <div class="flex items-center justify-center gap-6 min-h-[2.25rem]">
          <button
            v-if="phase === 'running' || phase === 'paused'"
            type="button"
            class="text-sm font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1.5 py-1.5 px-2 rounded-lg transition-colors"
            @click="handlePauseToggle"
          >
            <AppIcon :name="phase === 'paused' ? 'play' : 'pause'" :size="15" />
            <span>{{ phase === 'paused' ? 'Resume' : 'Pause' }}</span>
          </button>

          <button
            v-if="phase !== 'idle'"
            type="button"
            class="text-sm font-medium inline-flex items-center gap-1.5 py-1.5 px-2.5 rounded-lg transition-colors"
            :class="
              resetConfirm
                ? 'text-danger bg-danger/15'
                : 'text-ink-subtle hover:text-ink-muted'
            "
            @click="handleResetTurn"
          >
            <AppIcon name="rotate-ccw" :size="15" />
            <span>{{ resetConfirm ? 'Tap again to reset' : 'Reset Turn' }}</span>
          </button>

          <button
            v-if="phase === 'idle'"
            type="button"
            class="text-xs font-medium text-ink-subtle hover:text-ink-muted py-1.5 px-2 rounded-lg transition-colors"
            @click="emit('open-score-sheet', { endedRound: false })"
          >
            Enter score manually
          </button>
        </div>
      </section>
    </main>

    <!-- Overflow Menu Bottom Sheet -->
    <Teleport to="body">
      <div
        v-if="menuOpen"
        class="fixed inset-0 z-40 bg-black/70 flex items-end justify-center"
        role="dialog"
        aria-modal="true"
        @click.self="menuOpen = false"
      >
        <div
          class="w-full max-w-[430px] rounded-t-3xl bg-surface border-t border-x border-hairline-strong p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-sheet-enter shadow-[0_-12px_40px_rgba(0,0,0,0.5)]"
        >
          <div class="flex items-center justify-between mb-3">
            <h2 class="font-display text-lg font-bold text-ink">Game Options</h2>
            <button
              type="button"
              aria-label="Close options"
              class="w-9 h-9 rounded-xl bg-surface-raised border border-hairline flex items-center justify-center text-ink-muted hover:text-ink"
              @click="menuOpen = false"
            >
              <AppIcon name="x" :size="18" />
            </button>
          </div>

          <div class="space-y-2">
            <!-- Undo Last Turn -->
            <button
              type="button"
              :disabled="!lastTurn || undoing"
              class="w-full px-4 py-3.5 rounded-xl bg-surface-raised text-left flex items-center justify-between gap-3 text-ink hover:bg-surface-hover disabled:opacity-35 transition-colors"
              @click="handleUndo"
            >
              <div class="flex items-center gap-3">
                <AppIcon name="undo" :size="18" class="text-ink-muted" />
                <div>
                  <p class="text-sm font-semibold">Undo Last Turn</p>
                  <p v-if="lastTurn" class="text-xs text-ink-muted">
                    Reverts {{ lastTurnPlayerName }}'s {{ lastTurn.points_scored }} pts
                  </p>
                  <p v-else class="text-xs text-ink-subtle">No turns logged yet</p>
                </div>
              </div>
            </button>

            <!-- Toggle TTS Announcer -->
            <button
              type="button"
              :disabled="!tts.isSupported"
              class="w-full px-4 py-3.5 rounded-xl bg-surface-raised text-left flex items-center justify-between gap-3 text-ink hover:bg-surface-hover disabled:opacity-40 transition-colors"
              @click="tts.toggle()"
            >
              <div class="flex items-center gap-3">
                <AppIcon
                  :name="tts.enabled.value ? 'volume' : 'volume-off'"
                  :size="18"
                  :class="tts.enabled.value ? 'text-accent' : 'text-ink-muted'"
                />
                <div>
                  <p class="text-sm font-semibold">Voice Announcer (TTS)</p>
                  <p class="text-xs text-ink-muted">
                    {{ tts.isSupported ? 'Announces next clue-giver automatically' : 'Not supported on this browser' }}
                  </p>
                </div>
              </div>
              <span
                class="text-xs font-bold px-2.5 py-1 rounded-full"
                :class="
                  tts.enabled.value
                    ? 'bg-accent/15 text-ink'
                    : 'bg-ground text-ink-muted'
                "
              >
                {{ tts.enabled.value ? 'ON' : 'OFF' }}
              </span>
            </button>

            <!-- Team Identity -->
            <button
              type="button"
              class="w-full px-4 py-3.5 rounded-xl bg-surface-raised text-left flex items-center gap-3 text-ink hover:bg-surface-hover transition-colors"
              @click="openTeamEditor"
            >
              <AppIcon name="edit" :size="18" class="text-ink-muted" />
              <span class="text-sm font-semibold">{{ colorGame ? 'Change Team Colors' : 'Rename Teams' }}</span>
            </button>

            <!-- End / Abandon Game -->
            <div class="pt-1">
              <button
                v-if="!abandonConfirm"
                type="button"
                class="w-full px-4 py-3.5 rounded-xl bg-danger/10 border border-danger/25 text-left flex items-center gap-3 text-danger hover:bg-danger/15 transition-colors"
                @click="abandonConfirm = true"
              >
                <AppIcon name="flag" :size="18" />
                <span class="text-sm font-semibold">End / Abandon Game</span>
              </button>

              <div
                v-else
                class="rounded-xl bg-danger/10 border border-danger/35 p-3 space-y-2.5"
              >
                <p class="text-xs font-semibold text-danger">
                  Close this game?
                </p>
                <div class="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    class="h-10 rounded-xl bg-surface text-xs font-bold text-ink border border-hairline-strong"
                    @click="handleAbandon('completed')"
                  >
                    Finish & Score
                  </button>
                  <button
                    type="button"
                    class="h-10 rounded-xl bg-danger text-xs font-bold text-[#FFFBF5]"
                    @click="handleAbandon('abandoned')"
                  >
                    Abandon Game
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- Team Identity Modal -->
    <Teleport to="body">
      <div
        v-if="teamModalOpen"
        class="fixed inset-0 z-50 bg-black/75 flex items-center justify-center px-5"
        role="dialog"
        aria-modal="true"
        @click.self="teamModalOpen = false"
      >
        <form
          class="w-full max-w-[380px] max-h-[calc(100dvh-2.5rem)] overflow-y-auto rounded-2xl bg-surface border border-hairline-strong p-5 space-y-4 shadow-2xl"
          :style="colorGame ? draftStyles : undefined"
          @submit.prevent="saveTeamSettings"
        >
          <h2 class="font-display text-lg font-bold text-ink">
            {{ colorGame ? 'Change Team Colors' : 'Rename Teams' }}
          </h2>

          <div v-if="colorGame" class="space-y-3">
            <div class="space-y-1.5">
              <label for="game-team-color-0" class="block text-xs font-semibold text-team-a">Team 1 color</label>
              <div class="flex items-center gap-3">
                <span class="w-4 h-4 rounded-full shrink-0 bg-team-a" aria-hidden="true" />
                <select
                  id="game-team-color-0"
                  :value="draftColors[0]"
                  class="w-full h-11 px-3 rounded-xl bg-ground border border-team-a/40 text-sm font-semibold text-ink focus:border-team-a focus:outline-none"
                  @change="changeDraftColor(0, ($event.target as HTMLSelectElement).value as TeamColor)"
                >
                  <option v-for="color in TEAM_COLOR_IDS" :key="color" :value="color" :disabled="color === draftColors[1]">
                    {{ TEAM_PALETTE[color].label }}
                  </option>
                </select>
              </div>
            </div>
            <div class="space-y-1.5">
              <label for="game-team-color-1" class="block text-xs font-semibold text-team-b">Team 2 color</label>
              <div class="flex items-center gap-3">
                <span class="w-4 h-4 rounded-full shrink-0 bg-team-b" aria-hidden="true" />
                <select
                  id="game-team-color-1"
                  :value="draftColors[1]"
                  class="w-full h-11 px-3 rounded-xl bg-ground border border-team-b/40 text-sm font-semibold text-ink focus:border-team-b focus:outline-none"
                  @change="changeDraftColor(1, ($event.target as HTMLSelectElement).value as TeamColor)"
                >
                  <option v-for="color in TEAM_COLOR_IDS" :key="color" :value="color" :disabled="color === draftColors[0]">
                    {{ TEAM_PALETTE[color].label }}
                  </option>
                </select>
              </div>
            </div>
            <p class="text-xs text-ink-muted">Each team needs a different color.</p>
          </div>

          <div v-else class="space-y-3">
            <div>
              <label for="rename-team-0" class="block text-xs font-semibold text-team-a mb-1">
                Team 1
              </label>
              <input
                id="rename-team-0"
                v-model="rename0"
                type="text"
                maxlength="24"
                class="w-full h-11 px-3.5 rounded-xl bg-ground border border-hairline-strong text-sm font-semibold text-ink focus:border-team-a focus:outline-none"
              />
              <label for="rename-team-spoken-0" class="block text-xs font-semibold text-team-a mb-1 mt-2">
                Spoken name / pronunciation
              </label>
              <input
                id="rename-team-spoken-0"
                v-model="renameSpoken0"
                type="text"
                maxlength="80"
                placeholder="Uses the team name when blank"
                class="w-full h-11 px-3.5 rounded-xl bg-ground border border-hairline-strong text-sm text-ink focus:border-team-a focus:outline-none"
              />
            </div>
            <div>
              <label for="rename-team-1" class="block text-xs font-semibold text-team-b mb-1">
                Team 2
              </label>
              <input
                id="rename-team-1"
                v-model="rename1"
                type="text"
                maxlength="24"
                class="w-full h-11 px-3.5 rounded-xl bg-ground border border-hairline-strong text-sm font-semibold text-ink focus:border-team-b focus:outline-none"
              />
              <label for="rename-team-spoken-1" class="block text-xs font-semibold text-team-b mb-1 mt-2">
                Spoken name / pronunciation
              </label>
              <input
                id="rename-team-spoken-1"
                v-model="renameSpoken1"
                type="text"
                maxlength="80"
                placeholder="Uses the team name when blank"
                class="w-full h-11 px-3.5 rounded-xl bg-ground border border-hairline-strong text-sm text-ink focus:border-team-b focus:outline-none"
              />
            </div>
          </div>

          <div class="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              class="h-10 px-4 rounded-xl bg-surface-raised text-sm font-semibold text-ink-muted hover:text-ink"
              @click="teamModalOpen = false"
            >
              Cancel
            </button>
            <button
              type="submit"
              :disabled="!colorGame && (!rename0.trim() || !rename1.trim())"
              class="h-10 px-5 rounded-xl bg-accent hover:bg-accent-hover text-sm font-bold text-[#FFFBF5] disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </div>
</template>
