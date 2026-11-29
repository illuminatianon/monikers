<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  getCurrentAndNextClueGivers,
  getRoundInfo,
  type FullGame,
  type Player,
  type ScoringMode,
} from '@/types/game';
import { TEAM_STYLE_KEYS, teamColorStyles, type TeamColor } from '@/types/teamColors';
import { ApiError, useApi } from '@/composables/useApi';
import { useTts } from '@/composables/useTts';

import PasscodeGate from '@/components/PasscodeGate.vue';
import SetupScreen from '@/components/SetupScreen.vue';
import GameScreen from '@/components/GameScreen.vue';
import ScoreSheet from '@/components/ScoreSheet.vue';
import RoundInterstitial from '@/components/RoundInterstitial.vue';
import GameOverScreen from '@/components/GameOverScreen.vue';

const api = useApi();
const tts = useTts();

type Screen = 'loading' | 'auth' | 'setup' | 'game' | 'gameover';
const screen = ref<Screen>('loading');


const authLoading = ref(false);
const authError = ref<string | null>(null);

const setupRef = ref<InstanceType<typeof SetupScreen> | null>(null);
const players = ref<Player[]>([]);
const loadingPlayers = ref(false);
const startingGame = ref(false);
const setupError = ref<string | null>(null);

const activeGame = ref<FullGame | null>(null);
const completedGame = ref<FullGame | null>(null);
const preselectedRosterIds = ref<number[]>([]);
const themeSources = [
  () => screen.value,
  () => activeGame.value?.teams[0]?.color,
  () => activeGame.value?.teams[1]?.color,
  () => completedGame.value?.teams[0]?.color,
  () => completedGame.value?.teams[1]?.color,
];

watch(themeSources, () => {
  const game = screen.value === 'game' ? activeGame.value
    : screen.value === 'gameover' ? completedGame.value : null;
  const styles = teamColorStyles(game?.teams[0]?.color ?? null, game?.teams[1]?.color ?? null);
  for (const key of TEAM_STYLE_KEYS) {
    const value = styles[key];
    if (value) document.documentElement.style.setProperty(key, value);
    else document.documentElement.style.removeProperty(key);
  }
}, { immediate: true });

onUnmounted(() => {
  for (const key of TEAM_STYLE_KEYS) document.documentElement.style.removeProperty(key);
});

// Score sheet state
const scoreSheetOpen = ref(false);
const scoreSheetEndedRound = ref(false);
const submittingTurn = ref(false);
const scoreSheetError = ref<string | null>(null);

// Round interstitial / tiebreaker state
const showRoundInterstitial = ref(false);
const savingTiebreaker = ref(false);
const undoingTurn = ref(false);

// Toast message
const toastMessage = ref<string | null>(null);
let toastTimer: number | null = null;

function showToast(msg: string) {
  toastMessage.value = msg;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastMessage.value = null;
  }, 4000);
}

const turnContext = computed(() =>
  activeGame.value ? getCurrentAndNextClueGivers(activeGame.value) : null,
);

function handleApiError(err: unknown, fallbackMsg: string): string {
  if (err instanceof ApiError && err.status === 401) {
    screen.value = 'auth';
    return 'Session expired. Please unlock again.';
  }
  return err instanceof Error ? err.message : fallbackMsg;
}

async function bootstrapAuthenticatedSession() {
  loadingPlayers.value = true;
  setupError.value = null;
  try {
    const [playerList, active] = await Promise.all([api.getPlayers(), api.getActiveGame()]);
    players.value = playerList;
    activeGame.value = active;
    screen.value = 'setup';
  } catch (err) {
    const msg = handleApiError(err, 'Failed to load game data');
    if (screen.value !== 'auth') {
      setupError.value = msg;
      screen.value = 'setup';
    }
  } finally {
    loadingPlayers.value = false;
  }
}

onMounted(async () => {
  try {
    const ok = await api.checkAuth();
    if (ok) {
      await bootstrapAuthenticatedSession();
    } else {
      screen.value = 'auth';
    }
  } catch {
    screen.value = 'auth';
  }
});

async function handlePasscodeSubmit(passcode: string) {
  authLoading.value = true;
  authError.value = null;
  try {
    await api.login(passcode);
    await bootstrapAuthenticatedSession();
  } catch (err) {
    authError.value = err instanceof Error ? err.message : 'Incorrect passcode';
  } finally {
    authLoading.value = false;
  }
}

async function handleAddPlayer(payload: { name: string; spoken_name: string | null; is_regular: boolean }) {
  setupError.value = null;
  try {
    const created = await api.createPlayer(payload.name, payload.is_regular, payload.spoken_name);
    players.value = [...players.value.filter((p) => p.id !== created.id), created].sort(
      (a, b) => Number(b.is_regular) - Number(a.is_regular) || a.name.localeCompare(b.name),
    );
    setupRef.value?.selectPlayerById(created.id);
  } catch (err) {
    setupError.value = handleApiError(err, 'Could not add player');
  }
}
async function handleEditPlayer(payload: { id: number; name: string; spoken_name: string | null; is_regular: boolean }) {
  setupError.value = null;
  try {
    const updated = await api.updatePlayer(payload.id, payload);
    players.value = players.value.map((player) => player.id === updated.id ? updated : player).sort(
      (a, b) => Number(b.is_regular) - Number(a.is_regular) || a.name.localeCompare(b.name),
    );
    if (activeGame.value) {
      activeGame.value = {
        ...activeGame.value,
        teams: activeGame.value.teams.map((team) => ({
          ...team,
          players: team.players.map((player) => player.player_id === updated.id
            ? { ...player, name: updated.name, spoken_name: updated.spoken_name } : player),
        })),
      };
    }
    setupRef.value?.finishEditingPlayer();
  } catch (err) {
    setupRef.value?.finishSavingPlayer();
    setupError.value = handleApiError(err, 'Could not save player');
  }
}


async function handleStartGame(payload: {
  scoring_mode: ScoringMode;
  teams: Array<{ color: TeamColor; player_ids: number[] }>;
}) {
  startingGame.value = true;
  setupError.value = null;
  try {
    const game = await api.createGame(payload);
    activeGame.value = game;
    completedGame.value = null;
    showRoundInterstitial.value = false;
    screen.value = 'game';
  } catch (err) {
    setupError.value = handleApiError(err, 'Could not start game');
  } finally {
    startingGame.value = false;
  }
}

function handleResumeGame() {
  if (!activeGame.value) return;
  screen.value = 'game';
  if (activeGame.value.current_round >= 4 && !activeGame.value.tiebreaker_rule) {
    showRoundInterstitial.value = true;
  }
}

function handleOpenScoreSheet(payload: { endedRound: boolean }) {
  scoreSheetEndedRound.value = payload.endedRound;
  scoreSheetError.value = null;
  scoreSheetOpen.value = true;
}

async function handleConfirmTurn(payload: { points_scored: number; ended_round: boolean }) {
  if (!activeGame.value || !turnContext.value?.currentPlayer) return;

  const prevRound = activeGame.value.current_round;
  submittingTurn.value = true;
  scoreSheetError.value = null;

  try {
    const updated = await api.logTurn(activeGame.value.id, {
      round_number: activeGame.value.current_round,
      team_id: turnContext.value.activeTeam.id,
      player_id: turnContext.value.currentPlayer.player_id,
      points_scored: payload.points_scored,
      ended_round: payload.ended_round,
    });

    scoreSheetOpen.value = false;

    if (updated.status === 'completed') {
      completedGame.value = updated;
      activeGame.value = null;
      screen.value = 'gameover';
      return;
    }

    activeGame.value = updated;

    const nextCtx = getCurrentAndNextClueGivers(updated);
    if (updated.current_round > prevRound) {
      showRoundInterstitial.value = true;
      if (updated.current_round <= 3 && nextCtx.currentPlayer) {
        const roundDef = getRoundInfo(updated.current_round, updated.tiebreaker_rule);
        tts.announceRound(
          roundDef.number,
          roundDef.title,
          nextCtx.activeTeam,
          nextCtx.currentPlayer,
        );
      }
    } else if (nextCtx.currentPlayer) {
      tts.announceTurn(nextCtx.activeTeam, nextCtx.currentPlayer);
    }
  } catch (err) {
    scoreSheetError.value = handleApiError(err, 'Could not save turn');
  } finally {
    submittingTurn.value = false;
  }
}

async function handleStartTiebreaker(rule: string) {
  if (!activeGame.value) return;
  savingTiebreaker.value = true;
  try {
    const updated = await api.updateGame(activeGame.value.id, { tiebreaker_rule: rule });
    activeGame.value = updated;
    showRoundInterstitial.value = false;

    const nextCtx = getCurrentAndNextClueGivers(updated);
    if (nextCtx.currentPlayer) {
      tts.announceRound(
        updated.current_round,
        'Tiebreaker',
        nextCtx.activeTeam,
        nextCtx.currentPlayer,
      );
    }
  } catch (err) {
    showToast(handleApiError(err, 'Could not save tiebreaker rule'));
  } finally {
    savingTiebreaker.value = false;
  }
}

async function handleEndInDraw() {
  if (!activeGame.value) return;
  savingTiebreaker.value = true;
  try {
    const updated = await api.updateGame(activeGame.value.id, { status: 'completed' });
    completedGame.value = updated;
    activeGame.value = null;
    showRoundInterstitial.value = false;
    screen.value = 'gameover';
  } catch (err) {
    showToast(handleApiError(err, 'Could not close game'));
  } finally {
    savingTiebreaker.value = false;
  }
}

async function handleUndoLastTurn(fromGameOver = false) {
  const targetGame = fromGameOver ? completedGame.value : activeGame.value;
  if (!targetGame) return;
  undoingTurn.value = true;
  try {
    const updated = await api.undoLastTurn(targetGame.id);
    activeGame.value = updated;
    completedGame.value = null;
    showRoundInterstitial.value = false;
    screen.value = 'game';
    showToast('Last turn undone');
  } catch (err) {
    showToast(handleApiError(err, 'Could not undo turn'));
  } finally {
    undoingTurn.value = false;
  }
}

async function handleEndGame(status: 'completed' | 'abandoned') {
  if (!activeGame.value) return;
  try {
    const updated = await api.updateGame(activeGame.value.id, { status });
    if (status === 'completed') {
      completedGame.value = updated;
      activeGame.value = null;
      screen.value = 'gameover';
    } else {
      preselectedRosterIds.value = activeGame.value.teams.flatMap((t) =>
        t.players.map((p) => p.player_id),
      );
      activeGame.value = null;
      screen.value = 'setup';
      showToast('Game abandoned');
    }
  } catch (err) {
    showToast(handleApiError(err, 'Could not update game'));
  }
}

async function handleRenameTeams(teams: Array<{ id: number; name: string; spoken_name: string | null }>) {
  if (!activeGame.value) return;
  try {
    const updated = await api.updateGame(activeGame.value.id, { teams });
    activeGame.value = updated;
  } catch (err) {
    showToast(handleApiError(err, 'Could not rename teams'));
  }
}
async function handleChangeTeamColors(teams: Array<{ id: number; color: TeamColor }>) {
  if (!activeGame.value) return;
  try {
    activeGame.value = await api.updateGame(activeGame.value.id, { teams });
  } catch (err) {
    showToast(handleApiError(err, 'Could not change team colors'));
  }
}


function handlePlayAgain() {
  if (completedGame.value) {
    preselectedRosterIds.value = completedGame.value.teams.flatMap((t) =>
      t.players.map((p) => p.player_id),
    );
  }
  completedGame.value = null;
  screen.value = 'setup';
}
</script>

<template>
  <div class="min-h-dvh bg-ground text-ink">
    <!-- Loading Boot Screen -->
    <main v-if="screen === 'loading'" class="min-h-dvh flex items-center justify-center px-6">
      <div class="w-full max-w-[320px] space-y-3">
        <div class="h-7 w-36 rounded-lg bg-surface animate-pulse" />
        <div class="h-12 w-full rounded-xl bg-surface animate-pulse" />
        <div class="h-12 w-3/4 rounded-xl bg-surface animate-pulse" />
      </div>
    </main>

    <!-- Screen 1: Passcode Gate -->
    <PasscodeGate
      v-else-if="screen === 'auth'"
      :loading="authLoading"
      :error="authError"
      @submit="handlePasscodeSubmit"
    />

    <!-- Screen 2: Roster & Team Setup -->
    <SetupScreen
      v-else-if="screen === 'setup'"
      ref="setupRef"
      :players="players"
      :active-game="activeGame"
      :initial-selected-ids="preselectedRosterIds"
      :loading-players="loadingPlayers"
      :starting-game="startingGame"
      :error="setupError"
      @resume-game="handleResumeGame"
      @add-player="handleAddPlayer"
      @edit-player="handleEditPlayer"
      @start-game="handleStartGame"
    />

    <!-- Screen 3: Active Game -->
    <template v-else-if="screen === 'game' && activeGame">
      <GameScreen
        :game="activeGame"
        :undoing="undoingTurn"
        @open-score-sheet="handleOpenScoreSheet"
        @undo-last-turn="handleUndoLastTurn(false)"
        @end-game="handleEndGame"
        @rename-teams="handleRenameTeams"
        @change-team-colors="handleChangeTeamColors"
      />

      <!-- Screen 4: Post-Turn Score Sheet -->
      <ScoreSheet
        :open="scoreSheetOpen"
        :player-name="turnContext?.currentPlayer?.name ?? 'Player'"
        :team-name="turnContext?.activeTeam.name ?? 'Team'"
        :team-index="activeGame.active_team_index"
        :scoring-mode="activeGame.scoring_mode"
        :initial-ended-round="scoreSheetEndedRound"
        :submitting="submittingTurn"
        :error="scoreSheetError"
        @cancel="scoreSheetOpen = false"
        @confirm="handleConfirmTurn"
      />

      <!-- Round Transition / Tiebreaker Interstitial -->
      <RoundInterstitial
        v-if="showRoundInterstitial"
        :game="activeGame"
        :busy="savingTiebreaker"
        @continue="showRoundInterstitial = false"
        @start-tiebreaker="handleStartTiebreaker"
        @end-draw="handleEndInDraw"
      />
    </template>

    <!-- Screen 5: Game Over -->
    <GameOverScreen
      v-else-if="screen === 'gameover' && completedGame"
      :game="completedGame"
      :undoing="undoingTurn"
      @play-again="handlePlayAgain"
      @undo-last-turn="handleUndoLastTurn(true)"
    />

    <!-- Global Toast -->
    <div
      v-if="toastMessage"
      role="status"
      aria-live="polite"
      class="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[380px] w-[calc(100%-2rem)] rounded-xl bg-surface-raised border border-hairline-strong px-4 py-3 text-sm font-semibold text-ink text-center shadow-lg"
    >
      {{ toastMessage }}
    </div>
  </div>
</template>
