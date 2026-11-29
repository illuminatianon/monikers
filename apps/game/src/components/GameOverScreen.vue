<script setup lang="ts">
import { computed } from 'vue';
import { computeRoundBreakdown, type FullGame } from '@/types/game';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  game: FullGame;
  undoing: boolean;
}>();

const emit = defineEmits<{
  (e: 'play-again'): void;
  (e: 'undo-last-turn'): void;
}>();

const team0 = computed(() => props.game.teams.find((t) => t.team_index === 0) ?? props.game.teams[0]);
const team1 = computed(() => props.game.teams.find((t) => t.team_index === 1) ?? props.game.teams[1]);
const breakdown = computed(() => computeRoundBreakdown(props.game));

const winnerIndex = computed<0 | 1 | null>(() => {
  if (!team0.value || !team1.value) return null;
  if (team0.value.score > team1.value.score) return 0;
  if (team1.value.score > team0.value.score) return 1;
  return null;
});

const headline = computed(() => {
  if (winnerIndex.value === 0 && team0.value) return `${team0.value.name} Wins!`;
  if (winnerIndex.value === 1 && team1.value) return `${team1.value.name} Wins!`;
  return 'Game Drawn!';
});
</script>

<template>
  <div
    class="min-h-dvh flex flex-col justify-between max-w-[430px] mx-auto px-5 pt-8 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
  >
    <div>
      <!-- Winner Banner -->
      <section
        class="rounded-2xl border p-6 text-center mb-5"
        :class="
          winnerIndex === 0
            ? 'bg-team-a-surface border-team-a/40'
            : winnerIndex === 1
              ? 'bg-team-b-surface border-team-b/40'
              : 'bg-surface border-hairline-strong'
        "
      >
        <div
          class="w-12 h-12 rounded-2xl mx-auto mb-3 flex items-center justify-center bg-ground/60"
          :class="winnerIndex === 0 ? 'text-team-a' : winnerIndex === 1 ? 'text-team-b' : 'text-ink-muted'"
        >
          <AppIcon name="trophy" :size="24" />
        </div>

        <h1 class="font-display text-3xl font-extrabold tracking-[-0.025em] text-ink">
          {{ headline }}
        </h1>
        <p class="text-sm text-ink-muted mt-1">
          {{ game.turns.length }} {{ game.turns.length === 1 ? 'turn' : 'turns' }} played
        </p>

        <!-- Final Scores -->
        <div class="grid grid-cols-2 gap-3 mt-5">
          <div
            v-if="team0"
            class="rounded-xl bg-ground/75 border border-team-a/30 p-3"
          >
            <p class="text-xs font-bold text-team-a truncate">{{ team0.name }}</p>
            <p class="font-display text-4xl font-extrabold tabular-nums text-ink mt-1">
              {{ team0.score }}
            </p>
          </div>
          <div
            v-if="team1"
            class="rounded-xl bg-ground/75 border border-team-b/30 p-3"
          >
            <p class="text-xs font-bold text-team-b truncate">{{ team1.name }}</p>
            <p class="font-display text-4xl font-extrabold tabular-nums text-ink mt-1">
              {{ team1.score }}
            </p>
          </div>
        </div>
      </section>

      <!-- Round-by-Round Breakdown -->
      <section class="rounded-2xl bg-surface border border-hairline overflow-hidden mb-6">
        <div class="px-4 py-3 border-b border-hairline">
          <h2 class="text-sm font-bold text-ink">Round Breakdown</h2>
        </div>

        <table class="w-full text-sm">
          <thead>
            <tr class="text-xs text-ink-muted border-b border-hairline">
              <th class="text-left font-semibold px-4 py-2.5">Round</th>
              <th class="text-right font-semibold px-3 py-2.5 text-team-a">
                {{ team0?.name }}
              </th>
              <th class="text-right font-semibold px-4 py-2.5 text-team-b">
                {{ team1?.name }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in breakdown"
              :key="row.round"
              class="border-b border-hairline last:border-b-0"
            >
              <td class="px-4 py-3 text-ink font-medium">
                R{{ row.round }} · {{ row.title }}
              </td>
              <td class="px-3 py-3 text-right font-display font-bold tabular-nums text-ink">
                {{ row.scores[0] }}
              </td>
              <td class="px-4 py-3 text-right font-display font-bold tabular-nums text-ink">
                {{ row.scores[1] }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>

    <!-- Bottom Actions -->
    <div class="space-y-2.5">
      <button
        type="button"
        class="w-full h-14 rounded-2xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-display font-bold text-lg tracking-[-0.01em] transition-all"
        @click="emit('play-again')"
      >
        Play Again (Same Roster)
      </button>

      <button
        v-if="game.turns.length > 0"
        type="button"
        :disabled="undoing"
        class="w-full h-10 rounded-xl text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
        @click="emit('undo-last-turn')"
      >
        <AppIcon name="undo" :size="14" />
        <span>{{ undoing ? 'Undoing...' : 'Undo last turn & return to game' }}</span>
      </button>
    </div>
  </div>
</template>
