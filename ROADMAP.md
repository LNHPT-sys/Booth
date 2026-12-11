# BOOTH roadmap

BOOTH is a phone-first vocal booth: load a beat, record over it, stack takes, export.
`index.html` is the whole app.

## Up next: full UI overhaul

The overhaul is planned for last, but every new feature should be built so it
fits it. Rules taken from real use:

- **Plain words, no studio jargon.** "Mute" and "Solo", never "M" and "S". If a
  control needs explaining, rename it or show what it does.
- **Touch it directly.** Drag clips to move them and drag the timeline to scrub.
  Buttons are shortcuts, never the only way to do something.
- **Everything can be undone.** Any edit pushes an undo step first, including
  moves, deletes, clears and sync locks. Nothing destructive happens without
  undo or a confirm.
- **No surprises.** An accidental tap must never move or change audio in a way
  you can't see and reverse.
- **Record-first layout.** Keep the controls you need while recording in reach
  without scrolling; push setup and diagnostics out of the way.
- **Mobile only.** Everyone records on a phone with headphones. No features
  that assume a speaker, studio monitors or a live room (Align, bleed removal
  and the vocal processing were removed for this reason).
- **Your data stays on your phone.** Sessions are saved in each person's own
  browser and are never shared through the link.

## UI overhaul

The redesign is now the main app (`index.html`). The previous version is kept
as `classic.html` in case anything is missing. Based on the ChatGPT mockup
(one shared timeline, pinned record controls, bottom sheets) with ideas from
the Gemini one (date-named sessions, drag scrubbing).

Done: new visual system (warm black, brass, real-feeling record button,
gradient waveforms, beat grid), shared timeline with a pinned ruler, tap a
take to edit it in a bottom sheet (Mix / Sound), hold then drag to move,
Sessions / Settings / Export sheets, live recording lane with mic meter,
date-named sessions, Saved indicator.

Next: markers (verse / hook), more tuning of the sound presets on real takes.

## Done

- Back up and restore: Sessions → Back up this session / Back up all sessions
  saves one .booth.zip with the beat, every take (as-is), positions, levels,
  sounds and settings. Restore from a backup adds them back exactly, as new
  sessions (never overwrites; same names get "(2)"). An untouched empty
  session steps aside so a fresh install doesn't keep a blank one.
- Install as an app: manifest + icons, Settings → Install card (Android button,
  iPhone Share → Add to Home Screen steps). Works offline after the first
  visit (service worker: network first, cache when offline).
- Kept safe: BOOTH asks the browser to keep its storage (after the first take
  at the latest), shown in the mic-check list.
- Lossless recording: takes are captured as raw samples (AudioWorklet) instead
  of AAC, in stereo when the mic has it, and saved as 24-bit WAV. Stereo with
  identical sides, or one dead side, is saved as mono. MediaRecorder runs
  alongside as a backup and is used alone where worklets aren't available.
  Edited takes are saved as 24-bit too (were 16-bit).
- Export file quality: 16-bit (default), 24-bit or 32-bit float; float is never
  turned down or clipped. Remembered per person.
- Tests live in `tests/` (run a local server on :8765, then `node tests/...`).
- Edit tab on every take: drag two gold handles to pick a part, then Keep only
  this (trim), Cut this out (closes the gap), Split at playhead, Loop this part,
  or Re-record from the left handle (punch-in: 2 s of lead-in, replaces the old
  audio until you stop). All undoable.
- Loop button: a gold band on the ruler with two draggable handles (snap to
  beats); playback wraps at the end of the band without a gap
- Redo (button and Ctrl/Cmd+Shift+Z); undo now also covers trims, cuts, splits
  and replaces
- Zoom and a follow-the-playhead timeline: pinch, − / + buttons, trackpad
  zoom, overview strip to jump around; the view follows playback and recording
- Bluetooth latency lock-in keeps its correction when a take starts at 0:00
- Sessions: new, open, rename, clear, delete
- Live volume, pan, mute and solo during playback; sync restarts in place
- Finger scrubbing on the transport bar and every lane
- Drag takes to move them; undo for every edit (button and Ctrl/Cmd+Z)
- Align removed; the beat's tempo is now measured on load so the Bar buttons
  always work
- Live recording strip in the bottom bar: your vocal draws over the beat as
  you record, with a mic meter that says good, quiet or too loud
- Raw audio only by default; recording asks for 256kbps
- Sound engine (per take, off by default, non-destructive): Clean, Radio,
  Adlib, Doubles presets with one Amount slider; hold-to-hear-raw A/B;
  level-matched so nothing gets louder by stealth; own compressor, gate,
  EQ, de-esser, spectral noise reduction; renders in a worker
- Tone and Space split: pick a Tone, then dial Reverb and Echo (tempo-synced)
  separately; Adlib is a shortcut that sets both
- A/B raw button: tap to latch, or hold; no text selection on buttons
- "Sound on new recordings" setting: pick a Tone once and every take you
  record starts with it (off by default; imports are left alone; saved per
  person, not per session)

- Autotune (per take): Off / Natural / Tight / Robot (a stronger Robot and a
  "Melody" mode were tried and rolled back: no better to the ear), key picker with
  Major / Minor / Any note, and a one-tap "use the beat's key"; YIN pitch
  tracking + PSOLA re-pitching (keeps the voice's character); beat key found
  in the background; stacks under any Tone; runs in the worker

## Ideas, not started

- Sound: keep tuning the presets on real takes; reverb/echo on an untouched
  (Off) take; autotune: hear it on real vocals, tune the speeds, handle
  doubled/stacked notes
- Markers for verse and hook
