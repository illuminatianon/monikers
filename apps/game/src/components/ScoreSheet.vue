<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import type { ScoringMode } from '@/types/game';

const props = defineProps<{
  open: boolean;
  playerName: string;
  teamName: string;
  teamIndex: number;
  scoringMode: ScoringMode;
  initialEndedRound: boolean;
  submitting: boolean;
  error: string | null;
}>();

const emit = defineEmits<{
  (e: 'confirm', payload: { points_scored: number; ended_round: boolean }): void;
  (e: 'cancel'): void;
}>();

const digits = ref('');
const endedRound = ref(false);

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      digits.value = '';
      endedRound.value = props.initialEndedRound;
    }
  },
  { immediate: true },
);

const numericPoints = computed(() => {
  if (props.scoringMode === 'casual') return 0;
  if (!digits.value) return 0;
  return parseInt(digits.value, 10) || 0;
});

const headline = computed(() => {
  if (props.scoringMode === 'casual') {
    return `${props.playerName}'s turn is up`;
  }
  if (props.scoringMode === 'one_per_card') {
    return `How many cards did ${props.playerName} get?`;
  }
  return `How many points did ${props.playerName} score?`;
});

const unitLabel = computed(() => {
  if (props.scoringMode === 'one_per_card') {
    return numericPoints.value === 1 ? 'card' : 'cards';
  }
  return numericPoints.value === 1 ? 'point' : 'points';
});

function appendDigit(d: string) {
  if (digits.value.length >= 3) return;
  if (digits.value === '0') {
    digits.value = d;
  } else {
    digits.value += d;
  }
}

function backspace() {
  digits.value = digits.value.slice(0, -1);
}

function clearDigits() {
  digits.value = '';
}

function handleConfirm() {
  if (props.submitting) return;
  emit('confirm', {
    points_scored: numericPoints.value,
    ended_round: endedRound.value,
  });
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex flex-col justify-end bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="score-sheet-title"
    >
      <div
        class="w-full max-w-[430px] mx-auto bg-surface border-t border-x border-hairline-strong rounded-t-3xl px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] animate-sheet-enter shadow-[0_-12px_40px_rgba(0,0,0,0.5)]"
      >
        <!-- Header -->
        <div class="flex items-start justify-between gap-3 mb-4">
          <div>
            <h2
              id="score-sheet-title"
              class="font-display text-xl font-bold tracking-[-0.02em] text-ink leading-snug"
            >
              {{ headline }}
            </h2>
            <p
              class="text-xs font-semibold mt-1"
              :class="teamIndex === 0 ? 'text-team-a' : 'text-team-b'"
            >
              {{ teamName }}
            </p>
          </div>
          <button
            type="button"
            aria-label="Back to timer"
            :disabled="submitting"
            class="w-9 h-9 rounded-xl bg-surface-raised border border-hairline flex items-center justify-center text-ink-muted hover:text-ink transition-colors shrink-0"
            @click="emit('cancel')"
          >
            <AppIcon name="x" :size="18" />
          </button>
        </div>

        <!-- Last Card of Round Toggle -->
        <button
          type="button"
          role="switch"
          :aria-checked="endedRound"
          class="w-full mb-4 px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 transition-colors"
          :class="
            endedRound
              ? 'bg-accent/15 border-accent/45 text-ink'
              : 'bg-ground/60 border-hairline text-ink-muted hover:text-ink'
          "
          @click="endedRound = !endedRound"
        >
          <span class="text-sm font-semibold">Last card of the round?</span>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors flex items-center"
            :class="endedRound ? 'bg-accent justify-end' : 'bg-surface-raised justify-start'"
          >
            <span class="w-5 h-5 rounded-full bg-[#FFFBF5]" />
          </span>
        </button>

        <!-- Custom Thumb Numpad (card_value & one_per_card) -->
        <template v-if="scoringMode !== 'casual'">
          <div
            class="bg-ground border border-hairline rounded-2xl px-4 py-3 mb-3 flex items-baseline justify-between"
          >
            <span class="text-xs font-medium text-ink-muted uppercase tracking-wider">
              {{ scoringMode === 'one_per_card' ? 'Cards Guessed' : 'Turn Total' }}
            </span>
            <div class="flex items-baseline gap-2">
              <span class="font-display text-4xl font-extrabold tabular-nums text-ink leading-none">
                {{ numericPoints }}
              </span>
              <span class="text-sm text-ink-muted">{{ unitLabel }}</span>
            </div>
          </div>

          <div class="grid grid-cols-3 gap-2 mb-4">
            <button
              v-for="n in ['1', '2', '3', '4', '5', '6', '7', '8', '9']"
              :key="n"
              type="button"
              class="h-14 rounded-xl bg-surface-raised hover:bg-surface-hover active:scale-[0.96] border border-hairline font-display text-2xl font-bold text-ink tabular-nums transition-all"
              @click="appendDigit(n)"
            >
              {{ n }}
            </button>

            <button
              type="button"
              class="h-14 rounded-xl bg-ground/70 hover:bg-surface-raised active:scale-[0.96] border border-hairline text-sm font-semibold text-ink-muted hover:text-ink transition-all"
              @click="clearDigits"
            >
              Clear
            </button>

            <button
              type="button"
              class="h-14 rounded-xl bg-surface-raised hover:bg-surface-hover active:scale-[0.96] border border-hairline font-display text-2xl font-bold text-ink tabular-nums transition-all"
              @click="appendDigit('0')"
            >
              0
            </button>

            <button
              type="button"
              aria-label="Backspace"
              class="h-14 rounded-xl bg-ground/70 hover:bg-surface-raised active:scale-[0.96] border border-hairline flex items-center justify-center text-ink-muted hover:text-ink transition-all"
              @click="backspace"
            >
              <AppIcon name="backspace" :size="22" />
            </button>
          </div>
        </template>

        <p
          v-if="error"
          role="alert"
          class="text-sm text-danger bg-danger/10 border border-danger/25 rounded-xl px-3.5 py-2.5 mb-3"
        >
          {{ error }}
        </p>

        <button
          type="button"
          :disabled="submitting"
          class="w-full h-14 rounded-2xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-display font-bold text-lg tracking-[-0.01em] transition-all disabled:opacity-50"
          @click="handleConfirm"
        >
          {{
            submitting
              ? 'Saving...'
              : scoringMode === 'casual'
                ? 'Next Turn'
                : 'Confirm & Next Turn'
          }}
        </button>
      </div>
    </div>
  </Teleport>
</template>
