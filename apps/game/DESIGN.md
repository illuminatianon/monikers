# Monikers Companion — Design System

## Mode & Physical Scene
- **Mode:** Operate (single-operator mobile party-game host tool)
- **Viewport target:** Portrait phones `375px–430px` wide (`max-w-[430px] mx-auto`), full-height `100dvh` play screen with zero scroll required during active turns.
- **Physical scene:** Dimly lit living room during an in-person game of Monikers. One thumb operates the phone while glancing down briefly between clues. High-contrast warm dark surfaces prevent glare while keeping active team and clock state legible in peripheral vision.

## Color Tokens (`src/style.css`)
| Role | Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| Ground | `--color-ground` | `#121110` | Warm obsidian tabletop canvas |
| Surface | `--color-surface` | `#1B1917` | Primary cards, banners, bottom sheets |
| Surface Raised | `--color-surface-raised` | `#24211E` | Interactive buttons, numpad keys, menus |
| Surface Hover | `--color-surface-hover` | `#2C2824` | Hover/press lift on raised controls |
| Primary Ink | `--color-ink` | `#F5F0E8` | Warm ivory text & numerals |
| Muted Ink | `--color-ink-muted` | `#A99F93` | Rules, secondary labels, on-deck info |
| Subtle Ink | `--color-ink-subtle` | `#786F65` | Placeholders, low-emphasis utility actions |
| Team 1 Accent | `--color-team-a` | selected palette; legacy `#F2A93B` | Team 1 identity, active badge & button |
| Team 1 Surface | `--color-team-a-surface` | selected palette; legacy `#2B2113` | Team 1 tinted containers |
| Team 1 Foreground | `--color-team-a-ink` | selected palette; legacy `#1A1308` | Contrast on filled Team 1 accent |
| Team 2 Accent | `--color-team-b` | selected palette; legacy `#48BFE3` | Team 2 identity, active badge & button |
| Team 2 Surface | `--color-team-b-surface` | selected palette; legacy `#11252D` | Team 2 tinted containers |
| Team 2 Foreground | `--color-team-b-ink` | selected palette; legacy `#071920` | Contrast on filled Team 2 accent |
| Regular Player | `--color-regular` | `#F2A93B` | Roster stars; independent of team and warning colors |
| Primary Action | `--color-accent` | `#E85D4A` | Deck Empty!, Start Game, Confirm, Unlock |
| Warning | `--color-warn` | `#F59E0B` | Countdown clock `≤ 10s`, Paused indicator |
| Danger | `--color-danger` | `#EF4444` | Countdown clock `≤ 5s` (pulsing), Abandon/Reset confirm |
| Hairline Border | `.border-hairline` | `rgba(245, 240, 232, 0.09)` | Flat card & control separation |

The eight team palettes (Red, Orange, Yellow, Green, Teal, Blue, Purple, Pink) live in `src/types/teamColors.ts`. Apply their accent, tinted surface, and contrasting foreground through the existing team CSS variables on `document.documentElement` during active/completed games so teleported overlays inherit the same colors. Legacy games without a color use the original amber/cyan defaults. Warning, danger, success, and primary-action colors remain independent.

## Typography
- **Display & Numerals (`--font-display`):** `Bricolage Grotesque` (600/700/800) with `font-variant-numeric: tabular-nums` on every timer and score readout. Tight tracking (`-0.025em` to `-0.03em`) on headings and the `5.5rem–6rem` countdown clock.
- **UI & Body (`--font-sans`):** `Figtree` (400/500/600/700) for buttons, pills, player chips, and rule reminders.

## Signature Move
- **Live Turn Chronometer (`GameScreen.vue`):** Giant `tabular-nums` `1:00` clock anchored by a horizon depletion bar tinted to the active team's color, shifting automatically to amber at `≤ 10s` and pulsing crimson at `≤ 5s`. The primary thumb button adopts the active team's color while idle (`Start Turn`) and flips to high-contrast coral-vermilion (`Deck Empty!`) while running.

## Component & Motion Rules
- **Elevation:** Flat tinted surfaces with 1px warm hairline borders; soft directional shadow reserved for elevated overlays (bottom sheets and modals).
- **Radii:** `16px` (`rounded-2xl`) for cards and primary thumb buttons; `12px` (`rounded-xl`) for inputs and numpad keys; `9999px` (`rounded-full`) for player roster pills and status badges.
- **Icons:** Custom inline SVGs in `AppIcon.vue` (`1.85` stroke, round caps/joins); no emoji or unicode glyph icons.
- **Motion:** 150–220ms state transitions, `active:scale-[0.985]` tactile press feedback, `touch-action: manipulation` on all buttons, and `prefers-reduced-motion` disables keyframe animations.
