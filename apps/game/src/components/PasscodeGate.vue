<script setup lang="ts">
import { ref } from 'vue';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  loading: boolean;
  error: string | null;
}>();

const emit = defineEmits<{
  (e: 'submit', passcode: string): void;
}>();

const passcode = ref('');

function handleSubmit() {
  const trimmed = passcode.value.trim();
  if (!trimmed || props.loading) return;
  emit('submit', trimmed);
}
</script>

<template>
  <main class="min-h-dvh flex flex-col justify-center px-6 py-12 max-w-[430px] mx-auto">
    <div class="w-full">
      <div class="flex items-center gap-3 mb-6">
        <div
          class="w-11 h-11 rounded-xl bg-surface-raised border border-hairline flex items-center justify-center text-accent"
        >
          <AppIcon name="lock" :size="20" />
        </div>
        <div>
          <h1 class="font-display text-3xl font-extrabold tracking-[-0.025em] text-ink leading-none">
            Monikers
          </h1>
          <p class="text-sm text-ink-muted mt-1">Host companion</p>
        </div>
      </div>

      <form
        class="bg-surface border border-hairline rounded-2xl p-5 space-y-4"
        @submit.prevent="handleSubmit"
      >
        <div>
          <label for="passcode-input" class="block text-sm font-medium text-ink mb-2">
            Table passcode
          </label>
          <input
            id="passcode-input"
            v-model="passcode"
            type="password"
            autocomplete="current-password"
            placeholder="Enter shared passcode"
            :disabled="loading"
            class="w-full h-12 px-4 rounded-xl bg-ground border border-hairline-strong text-ink placeholder:text-ink-subtle text-base transition-colors focus:border-accent focus:outline-none disabled:opacity-60"
            autofocus
          />
        </div>

        <p
          v-if="error"
          role="alert"
          class="text-sm text-danger bg-danger/10 border border-danger/25 rounded-xl px-3.5 py-2.5"
        >
          {{ error }}
        </p>

        <button
          type="submit"
          :disabled="!passcode.trim() || loading"
          class="w-full h-12 rounded-xl bg-accent hover:bg-accent-hover active:scale-[0.985] text-[#FFFBF5] font-semibold text-base transition-all disabled:opacity-45 disabled:active:scale-100"
        >
          {{ loading ? 'Checking...' : 'Unlock' }}
        </button>
      </form>
    </div>
  </main>
</template>
