# Custom Audio Assets

Drop custom MP3 files into this folder to override the built-in Web Audio API synthesized fallbacks:

- `countdown.mp3` — Plays when **Start Turn** is tapped. The 60-second timer begins as soon as this clip finishes.
- `time_up.mp3` — Dramatic end-of-turn sound played when the timer reaches `0:00`.

If either file is absent or fails to load, `useAudio()` automatically falls back to a synthesized 3-2-1 countdown beep and a low brass/klaxon horn.
