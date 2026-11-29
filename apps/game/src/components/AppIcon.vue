<script setup lang="ts">
export type IconName =
  | 'lock'
  | 'shuffle'
  | 'plus'
  | 'star'
  | 'star-filled'
  | 'chevron-up'
  | 'chevron-down'
  | 'more'
  | 'undo'
  | 'volume'
  | 'volume-off'
  | 'flag'
  | 'play'
  | 'pause'
  | 'rotate-ccw'
  | 'check'
  | 'backspace'
  | 'dice'
  | 'trophy'
  | 'edit'
  | 'x'
  | 'swap'
  | 'cards';

withDefaults(
  defineProps<{
    name: IconName;
    size?: number;
  }>(),
  {
    size: 20,
  },
);
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.85"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="shrink-0"
  >
    <template v-if="name === 'lock'">
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </template>
    <template v-else-if="name === 'shuffle'">
      <path d="M16 3h5v5" />
      <path d="M4 20 21 3" />
      <path d="M21 16v5h-5" />
      <path d="m15 15 6 6" />
      <path d="M4 4l5 5" />
    </template>
    <template v-else-if="name === 'plus'">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </template>
    <template v-else-if="name === 'star'">
      <path d="m12 3 2.75 5.58 6.16.9-4.45 4.34 1.05 6.13L12 17.05 6.49 19.95l1.05-6.13-4.45-4.34 6.16-.9L12 3Z" />
    </template>
    <template v-else-if="name === 'star-filled'">
      <path
        fill="currentColor"
        d="m12 3 2.75 5.58 6.16.9-4.45 4.34 1.05 6.13L12 17.05 6.49 19.95l1.05-6.13-4.45-4.34 6.16-.9L12 3Z"
      />
    </template>
    <template v-else-if="name === 'chevron-up'">
      <path d="m18 15-6-6-6 6" />
    </template>
    <template v-else-if="name === 'chevron-down'">
      <path d="m6 9 6 6 6-6" />
    </template>
    <template v-else-if="name === 'more'">
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'undo'">
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </template>
    <template v-else-if="name === 'volume'">
      <path d="M11 5 6 9H2v6h4l5 4V5Z" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </template>
    <template v-else-if="name === 'volume-off'">
      <path d="M11 5 6 9H2v6h4l5 4V5Z" />
      <path d="m22 9-6 6" />
      <path d="m16 9 6 6" />
    </template>
    <template v-else-if="name === 'flag'">
      <path d="M4 22V4" />
      <path d="M4 4h13l-2 5 2 5H4" />
    </template>
    <template v-else-if="name === 'play'">
      <path fill="currentColor" stroke="none" d="M6.5 4.8a1 1 0 0 1 1.5-.86l11.5 7.2a1 1 0 0 1 0 1.72l-11.5 7.2a1 1 0 0 1-1.5-.86V4.8Z" />
    </template>
    <template v-else-if="name === 'pause'">
      <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'rotate-ccw'">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </template>
    <template v-else-if="name === 'check'">
      <path d="M20 6 9 17l-5-5" />
    </template>
    <template v-else-if="name === 'backspace'">
      <path d="M21 5H9l-6 7 6 7h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z" />
      <path d="m17 9-6 6" />
      <path d="m11 9 6 6" />
    </template>
    <template v-else-if="name === 'dice'">
      <rect x="3" y="3" width="18" height="18" rx="3.5" />
      <circle cx="8.5" cy="8.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="8.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="8.5" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
    </template>
    <template v-else-if="name === 'trophy'">
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </template>
    <template v-else-if="name === 'edit'">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
    </template>
    <template v-else-if="name === 'x'">
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </template>
    <template v-else-if="name === 'swap'">
      <path d="M8 7h12m0 0-4-4m4 4-4 4" />
      <path d="M16 17H4m0 0 4 4m-4-4 4-4" />
    </template>
    <template v-else-if="name === 'cards'">
      <rect x="4" y="6" width="12" height="15" rx="2" />
      <path d="M8 6V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-2" />
    </template>
  </svg>
</template>
