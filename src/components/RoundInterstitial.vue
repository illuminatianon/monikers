<script setup lang="ts">
import { computed, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import {
  getCurrentAndNextClueGivers,
  getRoundInfo,
  TIEBREAKER_RULES,
  type FullGame,
} from '@/types/game';

const props = defineProps<{
  game: FullGame;
  busy: boolean;
}>();

const emit = defineEmits<{
  (e: 'continue'): void;
  (e: 'start-tiebreaker', rule: string): void;
  (e: 'end-draw'): void;
}>();

const isTiebreakerSetup = computed(
  () => props.game.current_round >= 4 && !props.game.tiebreaker_rule,
);

const rolledRule = ref<string>(
  TIEBREAKER_RULES[Math.floor(Math.random() * TIEBREAKER_RULES.length)],
);

function rollRule() {
  const candidates = TIEBREAKER_RULES.filter((r) => r !== rolledRule.value);
  rolledRule.value =
    candidates[Math.floor(Math.random() * candidates.length)] ?? TIEBREAKER_RULES[0];
}

const roundInfo = computed(() =>
  getRoundInfo(props.game.current_round, props.game.tiebreaker_rule),
);

const turnContext = computed(() => getCurrentAndNextClueGivers(props.game));
const activeTeam = computed(() => turnContext.value.activeTeam);
const currentPlayer = computed(() => turnContext.value.currentPlayer);

const team0 = computed(() => props.game.teams.find((t) => t.team_index === 0) ?? props.game.teams[0]);
const team1 = computed(() => props.game.teams.find((t) => t.team_index === 1) ?? props.game.teams[1]);

const trailingNote = computed(() => {
  if (!team0.value || !team1.value) return '';
  if (team0.value.score === team1.value.score) {
    return 'Scores are tied — alternating to the next team.';
  }
  return `${activeTeam.value.name} trails and goes first.`;
});
</script>

<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-50 bg-ground flex flex-col justify-between px-6 py-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] max-w-[430px] mx-auto"
      role="dialog"
      aria-modal="true"
    >
      <!-- Top Score Summary -->
      <div class="grid grid-cols-2 gap-3">
        <div
          v-if="team0"
          class="bg-team-a-surface border border-team-a/25 rounded-2xl px-4 py-3 text-center"
        >
          <p class="text-xs font-semibold text-team-a truncate">{{ team0.name }}</p>
          <p class="font-display text-3xl font-extrabold tabular-nums text-ink mt-0.5">
            {{ team0.score }}
          </p>
        </div>
        <div
          v-if="team1"
          class="bg-team-b-surface border border-team-b/25 rounded-2xl px-4 py-3 text-center"
        >
          <p class="text-xs font-semibold text-team-b truncate">{{ team1.name }}</p>
          <p class="font-display text-3xl font-extrabold tabular-nums text-ink mt-0.5">
            {{ team1.score }}
          </p>
        </div>
      </div>

      <!-- Center Announcement -->
      <div class="my-auto py-8 space-y-6">
        <template v-if="isTiebreakerSetup">
          <div class="space-y-2 text-center">
            <h2 class="font-display text-4xl font-extrabold tracking-[-0.03em] text-ink">
              Tiebreaker!
            </h2>
            <p class="text-sm text-ink-muted">
              Deadlocked after Round 3. Roll a sudden-death 4th-round rule or call it a draw.
            </p>
          </div>

          <div class="bg-surface border border-hairline-strong rounded-2xl p-5 text-center space-y-4">
            <p class="font-display text-2xl font-bold text-ink leading-snug">
              {{ rolledRule }}
            </p>
            <button
              type="button"
              class="h-10 px-4 rounded-xl bg-surface-raised hover:bg-surface-hover border border-hairline text-sm font-semibold text-ink inline-flex items-center gap-2 transition-all active:scale-[0.97]"
              @click="rollRule"
            >
              <AppIcon name="dice" :size="16" />
              <span>Roll another rule</span>
            </button>
          </div>
        </template>

        <template v-else>
          <div class="space-y-3 text-center">
            <h2 class="font-display text-4xl font-extrabold tracking-[-0.03em] text-ink leading-tight">
              Round {{ roundInfo.number }}:<br />{{ roundInfo.title }}
            </h2>
            <p class="text-base text-ink-muted max-w-[32ch] mx-auto leading-relaxed">
              {{ roundInfo.rule }}
            </p>
          </div>

          <div
            class="rounded-2xl p-5 border text-center space-y-1.5"
            :class="
              activeTeam.team_index === 0
                ? 'bg-team-a-surface border-team-a/35'
                : 'bg-team-b-surface border-team-b/35'
            "
          >
            <p
              class="text-sm font-semibold"
              :class="activeTeam.team_index === 0 ? 'text-team-a' : 'text-team-b'"
            >
              {{ activeTeam.name }} starts
            </p>
            <p class="font-display text-3xl font-extrabold text-ink">
              {{ currentPlayer?.name }}
            </p>
            <p class="text-xs text-ink-muted pt-1">{{ trailingNote }}</p>
          </div>
        </template>
      </div>

      <!-- Bottom Actions -->
      <div class="space-y-2.5">
        <template v-if="isTiebreakerSetup">
          <button
            type="button"
            :disabled="busy"
            class="w-full h-14 rounded-2xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-display font-bold text-lg transition-all disabled:opacity-50"
            @click="emit('start-tiebreaker', rolledRule)"
          >
            {{ busy ? 'Starting...' : 'Play Tiebreaker Round' }}
          </button>
          <button
            type="button"
            :disabled="busy"
            class="w-full h-11 rounded-xl text-sm font-semibold text-ink-muted hover:text-ink transition-colors"
            @click="emit('end-draw')"
          >
            End in a Draw
          </button>
        </template>

        <template v-else>
          <button
            type="button"
            class="w-full h-14 rounded-2xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-display font-bold text-lg transition-all"
            @click="emit('continue')"
          >
            Start Round {{ roundInfo.number }}
          </button>
        </template>
      </div>
    </div>
  </Teleport>
</template>
