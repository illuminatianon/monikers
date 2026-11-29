<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import {
  buildTeamInitials,
  getCardCountAdvice,
  getRoundInfo,
  type FullGame,
  type Player,
  type ScoringMode,
} from '@/types/game';

const props = defineProps<{
  players: Player[];
  activeGame: FullGame | null;
  initialSelectedIds: number[];
  loadingPlayers: boolean;
  startingGame: boolean;
  error: string | null;
}>();

const emit = defineEmits<{
  (e: 'resume-game'): void;
  (e: 'add-player', payload: { name: string; spoken_name: string | null; is_regular: boolean }): void;
  (e: 'edit-player', payload: { id: number; name: string; spoken_name: string | null; is_regular: boolean }): void;
  (
    e: 'start-game',
    payload: {
      scoring_mode: ScoringMode;
      teams: Array<{ name: string; spoken_name: string | null; player_ids: number[] }>;
    },
  ): void;
}>();

const selectedIds = ref<number[]>([...props.initialSelectedIds]);
const team0Ids = ref<number[]>([]);
const team1Ids = ref<number[]>([]);

const team0CustomName = ref<string | null>(null);
const team1CustomName = ref<string | null>(null);
const team0SpokenName = ref('');
const team1SpokenName = ref('');
const editingTeamIndex = ref<0 | 1 | null>(null);
const editingTeamDraft = ref('');

const newPlayerName = ref('');
const newPlayerSpokenName = ref('');
const newPlayerRegular = ref(false);

const editingPlayerId = ref<number | null>(null);
const editingPlayerName = ref('');
const editingPlayerSpokenName = ref('');
const editingPlayerRegular = ref(false);
const savingPlayer = ref(false);
const scoringMode = ref<ScoringMode>('card_value');
const settingsOpen = ref(false);

const playerMap = computed(() => {
  const map = new Map<number, Player>();
  for (const p of props.players) {
    map.set(p.id, p);
  }
  return map;
});

function syncTeamsWithSelection(ids: number[]) {
  const validSet = new Set(ids);
  team0Ids.value = team0Ids.value.filter((id) => validSet.has(id));
  team1Ids.value = team1Ids.value.filter((id) => validSet.has(id));

  const assigned = new Set([...team0Ids.value, ...team1Ids.value]);
  for (const id of ids) {
    if (!assigned.has(id)) {
      if (team0Ids.value.length <= team1Ids.value.length) {
        team0Ids.value.push(id);
      } else {
        team1Ids.value.push(id);
      }
    }
  }
}

watch(
  () => props.initialSelectedIds,
  (ids) => {
    if (ids.length > 0 && selectedIds.value.length === 0) {
      selectedIds.value = [...ids];
      syncTeamsWithSelection(selectedIds.value);
    }
  },
  { immediate: true },
);

watch(
  () => props.players,
  (list) => {
    // Keep only IDs that exist in current player list
    const existingIds = new Set(list.map((p) => p.id));
    selectedIds.value = selectedIds.value.filter((id) => existingIds.has(id));
    syncTeamsWithSelection(selectedIds.value);
  },
);

const team0Players = computed(() =>
  team0Ids.value.map((id) => playerMap.value.get(id)).filter((p): p is Player => Boolean(p)),
);

const team1Players = computed(() =>
  team1Ids.value.map((id) => playerMap.value.get(id)).filter((p): p is Player => Boolean(p)),
);

const team0Name = computed(
  () => team0CustomName.value ?? buildTeamInitials(team0Players.value, 'Team 1'),
);

const team1Name = computed(
  () => team1CustomName.value ?? buildTeamInitials(team1Players.value, 'Team 2'),
);

const cardAdvice = computed(() => getCardCountAdvice(selectedIds.value.length));

const canStart = computed(
  () => team0Ids.value.length >= 1 && team1Ids.value.length >= 1 && !props.startingGame,
);

const activeRoundLabel = computed(() => {
  if (!props.activeGame) return '';
  const info = getRoundInfo(props.activeGame.current_round, props.activeGame.tiebreaker_rule);
  return `Round ${info.number} · ${info.title}`;
});

function isSelected(id: number): boolean {
  return selectedIds.value.includes(id);
}

function togglePlayer(id: number) {
  if (isSelected(id)) {
    selectedIds.value = selectedIds.value.filter((x) => x !== id);
  } else {
    selectedIds.value = [...selectedIds.value, id];
  }
  syncTeamsWithSelection(selectedIds.value);
}

function shuffleTeams() {
  const pool = [...selectedIds.value];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const mid = Math.ceil(pool.length / 2);
  team0Ids.value = pool.slice(0, mid);
  team1Ids.value = pool.slice(mid);
}

function movePlayerToOtherTeam(playerId: number, fromTeam: 0 | 1) {
  if (fromTeam === 0) {
    team0Ids.value = team0Ids.value.filter((id) => id !== playerId);
    team1Ids.value = [...team1Ids.value, playerId];
  } else {
    team1Ids.value = team1Ids.value.filter((id) => id !== playerId);
    team0Ids.value = [...team0Ids.value, playerId];
  }
}

function reorderPlayer(teamIndex: 0 | 1, pos: number, delta: -1 | 1) {
  const list = teamIndex === 0 ? [...team0Ids.value] : [...team1Ids.value];
  const target = pos + delta;
  if (target < 0 || target >= list.length) return;
  [list[pos], list[target]] = [list[target], list[pos]];
  if (teamIndex === 0) {
    team0Ids.value = list;
  } else {
    team1Ids.value = list;
  }
}

function startEditingTeamName(teamIndex: 0 | 1) {
  editingTeamIndex.value = teamIndex;
  editingTeamDraft.value = teamIndex === 0 ? team0Name.value : team1Name.value;
}

function commitTeamName(teamIndex: 0 | 1) {
  const trimmed = editingTeamDraft.value.trim();
  const autoName =
    teamIndex === 0
      ? buildTeamInitials(team0Players.value, 'Team 1')
      : buildTeamInitials(team1Players.value, 'Team 2');
  const nextCustom = trimmed && trimmed !== autoName ? trimmed : null;
  if (teamIndex === 0) {
    team0CustomName.value = nextCustom;
  } else {
    team1CustomName.value = nextCustom;
  }
  editingTeamIndex.value = null;
}

function handleAddPlayer() {
  const trimmed = newPlayerName.value.trim();
  if (!trimmed) return;
  emit('add-player', { name: trimmed, spoken_name: newPlayerSpokenName.value.trim() || null, is_regular: newPlayerRegular.value });
  newPlayerName.value = '';
  newPlayerSpokenName.value = '';
  newPlayerRegular.value = false;
}

function startEditingPlayer(player: Player) {
  editingPlayerId.value = player.id;
  editingPlayerName.value = player.name;
  editingPlayerSpokenName.value = player.spoken_name ?? '';
  editingPlayerRegular.value = player.is_regular;
}
function chooseEditingPlayer(id: number) {
  const player = props.players.find((candidate) => candidate.id === id);
  if (player) startEditingPlayer(player);
}


function submitPlayerEdit() {
  if (editingPlayerId.value === null || !editingPlayerName.value.trim() || savingPlayer.value) return;
  savingPlayer.value = true;
  emit('edit-player', {
    id: editingPlayerId.value,
    name: editingPlayerName.value.trim(),
    spoken_name: editingPlayerSpokenName.value.trim() || null,
    is_regular: editingPlayerRegular.value,
  });
}

function finishEditingPlayer() {
  savingPlayer.value = false;
  editingPlayerId.value = null;
}

function finishSavingPlayer() {
  savingPlayer.value = false;
}

function selectPlayerById(id: number) {
  if (!selectedIds.value.includes(id)) {
    selectedIds.value = [...selectedIds.value, id];
    syncTeamsWithSelection(selectedIds.value);
  }
}

defineExpose({ selectPlayerById, finishEditingPlayer, finishSavingPlayer });

function handleStartGame() {
  if (!canStart.value) return;
  emit('start-game', {
    scoring_mode: scoringMode.value,
    teams: [
      { name: team0Name.value, spoken_name: team0SpokenName.value.trim() || (team0CustomName.value ? null : 'Team One'), player_ids: [...team0Ids.value] },
      { name: team1Name.value, spoken_name: team1SpokenName.value.trim() || (team1CustomName.value ? null : 'Team Two'), player_ids: [...team1Ids.value] },
    ],
  });
}

const scoringOptions: Array<{ value: ScoringMode; label: string; desc: string }> = [
  { value: 'card_value', label: 'Card Value', desc: 'Count printed point values after each turn' },
  { value: 'one_per_card', label: '1 Pt / Card', desc: 'Count total cards guessed each turn' },
  { value: 'casual', label: 'Casual', desc: 'Skip score entry and just track rotation & clock' },
];
</script>

<template>
  <div class="min-h-dvh flex flex-col max-w-[430px] mx-auto pb-28">
    <!-- Header -->
    <header class="px-5 pt-6 pb-4 flex items-baseline justify-between">
      <h1 class="font-display text-2xl font-extrabold tracking-[-0.025em] text-ink">
        Monikers
      </h1>
      <span class="text-xs font-medium text-ink-muted tabular-nums">
        {{ selectedIds.length }} {{ selectedIds.length === 1 ? 'player' : 'players' }} in
      </span>
    </header>

    <main class="px-5 space-y-5 flex-1">
      <!-- Active Game Resume Banner -->
      <section
        v-if="activeGame"
        class="bg-surface-raised border border-accent/35 rounded-2xl p-4 flex items-center justify-between gap-3"
      >
        <div class="min-w-0">
          <p class="text-sm font-semibold text-ink truncate">
            {{ activeGame.teams[0]?.name }} {{ activeGame.teams[0]?.score ?? 0 }} –
            {{ activeGame.teams[1]?.score ?? 0 }} {{ activeGame.teams[1]?.name }}
          </p>
          <p class="text-xs text-ink-muted mt-0.5 truncate">{{ activeRoundLabel }}</p>
        </div>
        <button
          type="button"
          class="shrink-0 px-3.5 h-10 rounded-xl bg-accent hover:bg-accent-hover active:scale-[0.98] text-[#FFFBF5] text-sm font-semibold transition-all"
          @click="emit('resume-game')"
        >
          Resume Game
        </button>
      </section>

      <!-- Error Alert -->
      <p
        v-if="error"
        role="alert"
        class="text-sm text-danger bg-danger/10 border border-danger/25 rounded-xl px-3.5 py-2.5"
      >
        {{ error }}
      </p>

      <!-- Player Roster Picker -->
      <section class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-ink">Who's playing tonight?</h2>
          <div class="flex items-center gap-3">
            <button
              v-if="players.length > 0"
              type="button"
              class="min-h-11 px-2 -mr-2 text-xs font-medium text-ink-muted hover:text-ink transition-colors"
              :aria-expanded="editingPlayerId !== null"
              @click="editingPlayerId === null ? startEditingPlayer(players[0]) : finishEditingPlayer()"
            >
              {{ editingPlayerId === null ? 'Edit roster' : 'Done editing' }}
            </button>
            <button
              v-if="selectedIds.length > 0"
              type="button"
              class="min-h-11 px-2 -mr-2 text-xs font-medium text-ink-muted hover:text-ink transition-colors"
              @click="
                selectedIds = [];
                syncTeamsWithSelection([]);
              "
            >
              Clear
            </button>
          </div>
        </div>

        <!-- Loading Skeleton -->
        <div v-if="loadingPlayers" class="flex flex-wrap gap-2">
          <div
            v-for="n in 6"
            :key="n"
            class="h-10 w-20 rounded-full bg-surface animate-pulse border border-hairline"
          />
        </div>

        <!-- Empty Roster State -->
        <div
          v-else-if="players.length === 0"
          class="bg-surface border border-hairline rounded-2xl p-4 text-sm text-ink-muted"
        >
          No players saved yet. Add everyone playing below to build your roster.
        </div>

        <!-- Player Chips -->
        <div v-else class="flex flex-wrap gap-2">
          <button
            v-for="player in players"
            :key="player.id"
            type="button"
            :aria-pressed="isSelected(player.id)"
            class="h-10 px-3.5 rounded-full text-sm font-medium border transition-all active:scale-[0.97] inline-flex items-center gap-1.5"
            :class="
              isSelected(player.id)
                ? 'bg-ink text-ground border-ink font-semibold'
                : 'bg-surface text-ink border-hairline hover:bg-surface-raised'
            "
            @click="togglePlayer(player.id)"
          >
            <AppIcon
              v-if="player.is_regular"
              name="star-filled"
              :size="12"
              :class="isSelected(player.id) ? 'text-ground/70' : 'text-team-a'"
            />
            <span>{{ player.name }}</span>
          </button>
        </div>
        <form
          v-if="editingPlayerId !== null"
          class="bg-surface border border-hairline rounded-2xl p-4 space-y-3"
          @submit.prevent="submitPlayerEdit"
        >
          <h3 class="text-sm font-semibold text-ink">Edit player</h3>
          <label class="block text-xs font-semibold text-ink-muted space-y-1.5">
            <span>Player</span>
            <select
              :value="editingPlayerId"
              :disabled="savingPlayer"
              class="w-full h-11 px-3 rounded-xl bg-ground border border-hairline-strong text-sm text-ink focus:border-accent focus:outline-none"
              @change="chooseEditingPlayer(Number(($event.target as HTMLSelectElement).value))"
            >
              <option v-for="player in players" :key="player.id" :value="player.id">{{ player.name }}</option>
            </select>
          </label>
          <label class="block text-xs font-semibold text-ink-muted space-y-1.5">
            <span>Display name</span>
            <input
              v-model="editingPlayerName"
              type="text"
              maxlength="40"
              required
              class="w-full h-11 px-3 rounded-xl bg-ground border border-hairline-strong text-sm text-ink focus:border-accent focus:outline-none"
            />
          </label>
          <label class="block text-xs font-semibold text-ink-muted space-y-1.5">
            <span>Spoken name / pronunciation</span>
            <input
              v-model="editingPlayerSpokenName"
              type="text"
              maxlength="80"
              class="w-full h-11 px-3 rounded-xl bg-ground border border-hairline-strong text-sm text-ink focus:border-accent focus:outline-none"
            />
          </label>
          <p class="text-xs text-ink-muted">Leave blank to use the normal display name.</p>
          <label class="flex items-center gap-2.5 text-sm text-ink">
            <input v-model="editingPlayerRegular" type="checkbox" class="accent-team-a w-4 h-4" />
            Regular player
          </label>
          <div class="flex justify-end gap-2">
            <button
              type="button"
              class="h-10 px-4 rounded-xl text-sm font-semibold text-ink-muted hover:text-ink"
              @click="finishEditingPlayer"
            >
              Cancel
            </button>
            <button
              type="submit"
              :disabled="!editingPlayerName.trim() || savingPlayer"
              class="h-10 px-4 rounded-xl bg-accent text-[#FFFBF5] text-sm font-semibold disabled:opacity-40"
            >
              {{ savingPlayer ? 'Saving...' : 'Save player' }}
            </button>
          </div>
        </form>


        <!-- Inline Add Player -->
        <form v-if="editingPlayerId === null" class="space-y-2 pt-1" @submit.prevent="handleAddPlayer">
          <div class="flex items-center gap-2">
            <div class="relative flex-1">
              <input
                v-model="newPlayerName"
                type="text"
                maxlength="40"
                placeholder="Add player..."
                aria-label="New player name"
                class="w-full h-11 pl-3.5 pr-10 rounded-xl bg-surface border border-hairline text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none transition-colors"
              />
              <button
                type="button"
                :aria-pressed="newPlayerRegular"
                :title="newPlayerRegular ? 'Saving as regular' : 'Save as regular'"
                class="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center transition-colors"
                :class="newPlayerRegular ? 'text-team-a bg-team-a/15' : 'text-ink-subtle hover:text-ink-muted'"
                @click="newPlayerRegular = !newPlayerRegular"
              >
                <AppIcon :name="newPlayerRegular ? 'star-filled' : 'star'" :size="16" />
              </button>
            </div>
            <button
              type="submit"
              :disabled="!newPlayerName.trim()"
              class="h-11 px-4 rounded-xl bg-surface-raised hover:bg-surface-hover border border-hairline-strong text-sm font-semibold text-ink inline-flex items-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-40"
            >
              <AppIcon name="plus" :size="16" />
              <span>Add</span>
            </button>
          </div>
          <label class="block text-xs font-semibold text-ink-muted space-y-1.5">
            <span>Spoken name / pronunciation</span>
            <input
              v-model="newPlayerSpokenName"
              type="text"
              maxlength="80"
              class="w-full h-11 px-3.5 rounded-xl bg-surface border border-hairline text-sm text-ink focus:border-accent focus:outline-none"
            />
          </label>
          <p class="text-xs text-ink-muted">Leave blank to use the normal display name.</p>
        </form>
      </section>

      <!-- Card Count Helper Banner -->
      <section
        class="bg-surface border border-hairline rounded-2xl px-4 py-3 flex items-center gap-3"
      >
        <div class="w-9 h-9 rounded-xl bg-surface-raised flex items-center justify-center text-ink-muted shrink-0">
          <AppIcon name="cards" :size="18" />
        </div>
        <div class="min-w-0 text-sm">
          <template v-if="cardAdvice">
            <p class="font-semibold text-ink">
              Deal {{ cardAdvice.deal }}, keep {{ cardAdvice.keep }}
              <span class="text-ink-muted font-normal">({{ cardAdvice.totalLabel }})</span>
            </p>
            <p class="text-xs text-ink-muted">Recommended deck size for {{ selectedIds.length }} players</p>
          </template>
          <template v-else>
            <p class="font-medium text-ink-muted">
              Select at least 4 players for card count guidance
            </p>
            <p class="text-xs text-ink-subtle">You can still start with 2+ players</p>
          </template>
        </div>
      </section>

      <!-- Team Assignment -->
      <section v-if="selectedIds.length >= 2" class="space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold text-ink">Teams & turn order</h2>
          <button
            type="button"
            class="h-9 px-3.5 rounded-xl bg-surface-raised hover:bg-surface-hover border border-hairline-strong text-sm font-semibold text-ink inline-flex items-center gap-1.5 transition-all active:scale-[0.97]"
            @click="shuffleTeams"
          >
            <AppIcon name="shuffle" :size="15" />
            <span>Shuffle Teams</span>
          </button>
        </div>

        <p class="text-xs text-ink-muted">
          Tap a player to switch teams. Use arrows to adjust clue-giver order.
        </p>

        <div class="grid grid-cols-2 gap-3">
          <!-- Team 0 -->
          <div class="bg-team-a-surface border border-team-a/25 rounded-2xl p-3 flex flex-col gap-2">
            <div class="flex items-center justify-between gap-1 pb-1.5 border-b border-team-a/15">
              <form
                v-if="editingTeamIndex === 0"
                class="w-full"
                @submit.prevent="commitTeamName(0)"
              >
                <input
                  v-model="editingTeamDraft"
                  type="text"
                  maxlength="24"
                  aria-label="Team 1 name"
                  class="w-full bg-ground/80 text-team-a font-display font-bold text-base px-2 py-0.5 rounded-lg border border-team-a/40 focus:outline-none"
                  autofocus
                  @blur="commitTeamName(0)"
                  @keydown.escape="editingTeamIndex = null"
                />
              </form>
              <button
                v-else
                type="button"
                class="flex items-center gap-1.5 min-w-0 text-left group"
                @click="startEditingTeamName(0)"
              >
                <span class="font-display font-bold text-base text-team-a truncate">
                  {{ team0Name }}
                </span>
                <AppIcon name="edit" :size="13" class="text-team-a/55 group-hover:text-team-a shrink-0" />
              </button>
            </div>

            <label class="block text-[11px] font-semibold leading-tight text-team-a">
              Spoken name / pronunciation
              <input
                v-model="team0SpokenName"
                type="text"
                maxlength="80"
                :placeholder="team0CustomName ? team0Name : 'Team One'"
                class="block w-full min-w-0 h-10 mt-1.5 px-2.5 rounded-xl bg-ground/65 border border-team-a/25 text-sm font-medium text-ink placeholder:text-ink-muted focus:border-team-a focus:outline-none"
              />
            </label>

            <ul class="space-y-1.5">
              <li
                v-for="(player, idx) in team0Players"
                :key="player.id"
                class="flex items-center justify-between gap-1 bg-ground/45 rounded-xl pl-2.5 pr-1 py-1.5"
              >
                <button
                  type="button"
                  class="flex-1 min-w-0 text-left text-sm font-medium text-ink truncate hover:text-team-a transition-colors"
                  :title="`Move ${player.name} to ${team1Name}`"
                  @click="movePlayerToOtherTeam(player.id, 0)"
                >
                  <span class="text-xs text-team-a/70 tabular-nums mr-1.5">{{ idx + 1 }}</span>{{ player.name }}
                </button>
                <div class="flex flex-col shrink-0">
                  <button
                    type="button"
                    :disabled="idx === 0"
                    :aria-label="`Move ${player.name} up`"
                    class="w-6 h-4 flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-20"
                    @click="reorderPlayer(0, idx, -1)"
                  >
                    <AppIcon name="chevron-up" :size="13" />
                  </button>
                  <button
                    type="button"
                    :disabled="idx === team0Players.length - 1"
                    :aria-label="`Move ${player.name} down`"
                    class="w-6 h-4 flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-20"
                    @click="reorderPlayer(0, idx, 1)"
                  >
                    <AppIcon name="chevron-down" :size="13" />
                  </button>
                </div>
              </li>
            </ul>
            <p v-if="team0Players.length === 0" class="text-xs text-team-a/60 py-2 text-center">
              Tap a player to add
            </p>
          </div>

          <!-- Team 1 -->
          <div class="bg-team-b-surface border border-team-b/25 rounded-2xl p-3 flex flex-col gap-2">
            <div class="flex items-center justify-between gap-1 pb-1.5 border-b border-team-b/15">
              <form
                v-if="editingTeamIndex === 1"
                class="w-full"
                @submit.prevent="commitTeamName(1)"
              >
                <input
                  v-model="editingTeamDraft"
                  type="text"
                  maxlength="24"
                  aria-label="Team 2 name"
                  class="w-full bg-ground/80 text-team-b font-display font-bold text-base px-2 py-0.5 rounded-lg border border-team-b/40 focus:outline-none"
                  autofocus
                  @blur="commitTeamName(1)"
                  @keydown.escape="editingTeamIndex = null"
                />
              </form>
              <button
                v-else
                type="button"
                class="flex items-center gap-1.5 min-w-0 text-left group"
                @click="startEditingTeamName(1)"
              >
                <span class="font-display font-bold text-base text-team-b truncate">
                  {{ team1Name }}
                </span>
                <AppIcon name="edit" :size="13" class="text-team-b/55 group-hover:text-team-b shrink-0" />
              </button>
            </div>

            <label class="block text-[11px] font-semibold leading-tight text-team-b">
              Spoken name / pronunciation
              <input
                v-model="team1SpokenName"
                type="text"
                maxlength="80"
                :placeholder="team1CustomName ? team1Name : 'Team Two'"
                class="block w-full min-w-0 h-10 mt-1.5 px-2.5 rounded-xl bg-ground/65 border border-team-b/25 text-sm font-medium text-ink placeholder:text-ink-muted focus:border-team-b focus:outline-none"
              />
            </label>

            <ul class="space-y-1.5">
              <li
                v-for="(player, idx) in team1Players"
                :key="player.id"
                class="flex items-center justify-between gap-1 bg-ground/45 rounded-xl pl-2.5 pr-1 py-1.5"
              >
                <button
                  type="button"
                  class="flex-1 min-w-0 text-left text-sm font-medium text-ink truncate hover:text-team-b transition-colors"
                  :title="`Move ${player.name} to ${team0Name}`"
                  @click="movePlayerToOtherTeam(player.id, 1)"
                >
                  <span class="text-xs text-team-b/70 tabular-nums mr-1.5">{{ idx + 1 }}</span>{{ player.name }}
                </button>
                <div class="flex flex-col shrink-0">
                  <button
                    type="button"
                    :disabled="idx === 0"
                    :aria-label="`Move ${player.name} up`"
                    class="w-6 h-4 flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-20"
                    @click="reorderPlayer(1, idx, -1)"
                  >
                    <AppIcon name="chevron-up" :size="13" />
                  </button>
                  <button
                    type="button"
                    :disabled="idx === team1Players.length - 1"
                    :aria-label="`Move ${player.name} down`"
                    class="w-6 h-4 flex items-center justify-center text-ink-muted hover:text-ink disabled:opacity-20"
                    @click="reorderPlayer(1, idx, 1)"
                  >
                    <AppIcon name="chevron-down" :size="13" />
                  </button>
                </div>
              </li>
            </ul>
            <p v-if="team1Players.length === 0" class="text-xs text-team-b/60 py-2 text-center">
              Tap a player to add
            </p>
          </div>
        </div>
        <p class="text-xs text-ink-muted">
          Blank uses Team One or Team Two for initials; custom team names speak as entered.
        </p>
      </section>

      <!-- Collapsed Settings Drawer -->
      <section class="bg-surface border border-hairline rounded-2xl overflow-hidden">
        <button
          type="button"
          :aria-expanded="settingsOpen"
          class="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-surface-raised/60 transition-colors"
          @click="settingsOpen = !settingsOpen"
        >
          <div>
            <span class="text-sm font-semibold text-ink">Game settings</span>
            <span class="text-xs text-ink-muted ml-2">
              {{ scoringOptions.find((o) => o.value === scoringMode)?.label }}
            </span>
          </div>
          <AppIcon
            :name="settingsOpen ? 'chevron-up' : 'chevron-down'"
            :size="18"
            class="text-ink-muted"
          />
        </button>

        <div v-if="settingsOpen" class="px-4 pb-4 pt-1 border-t border-hairline space-y-2">
          <p class="text-xs text-ink-muted pb-1">Scoring mode</p>
          <button
            v-for="opt in scoringOptions"
            :key="opt.value"
            type="button"
            class="w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors flex items-center justify-between gap-3"
            :class="
              scoringMode === opt.value
                ? 'bg-surface-raised border-ink/30 text-ink'
                : 'bg-ground/50 border-hairline text-ink-muted hover:text-ink'
            "
            @click="scoringMode = opt.value"
          >
            <div>
              <p class="text-sm font-semibold text-ink">{{ opt.label }}</p>
              <p class="text-xs text-ink-muted">{{ opt.desc }}</p>
            </div>
            <span
              class="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
              :class="
                scoringMode === opt.value
                  ? 'border-accent bg-accent text-[#FFFBF5]'
                  : 'border-hairline-strong'
              "
            >
              <AppIcon v-if="scoringMode === opt.value" name="check" :size="12" />
            </span>
          </button>
        </div>
      </section>
    </main>

    <!-- Sticky Bottom Action Bar -->
    <div
      class="fixed bottom-0 inset-x-0 bg-ground/92 backdrop-blur-md border-t border-hairline px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
    >
      <div class="max-w-[430px] mx-auto">
        <button
          type="button"
          :disabled="!canStart"
          class="w-full h-14 rounded-2xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-display font-bold text-lg tracking-[-0.01em] transition-all disabled:opacity-40 disabled:active:scale-100"
          @click="handleStartGame"
        >
          {{ startingGame ? 'Starting game...' : 'Start Game' }}
        </button>
      </div>
    </div>
  </div>
</template>
