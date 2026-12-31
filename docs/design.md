# BackBeat (fm1-drummer): design

A guitarist's accompaniment device on the M-VAVE FM-1: a drummer who knows the song's parts and takes
cues from a footswitch (named **BackBeat** 2026-10-14; it was fm1-arranger, then fm1-drummer, the name the repository
keeps). The idea comes from an arranger keyboard,
reduced to what a guitarist with a pedalboard needs: songs made of sections (intro, verse, chorus,
bridge, solo, outro), each a drum loop, switched live from the pedalboard, with fills where the
player asks for them (a footswitch can send the fill with the change). No backing tracks: the structure and the length of every section, the solo above all,
are decided on stage.

Base: a fork of [SLOOP](https://github.com/isod89/sloop-fm1) (GPL-3, from Felucca), rebased on
**SLOOP 2.6** on 2026-10-11 (first done on 2.2). SLOOP brings the sample-accurate clock, the drum engine
(synthesised kits, a drum synth, a sampled acoustic kit, your own 16-pad WAV kits from the editor), an
ADPCM sample engine, live sections that switch on the bar, a quick chain, **fills** (per-step
FILL ONLY / NO FILL conditions, "fill while held" and "fill the next bar"), the TRS MIDI jack (driver
fixed and used for MIDI clock since 2.3), per-track MIDI channels, Program Change, MIDI import and
export in the web editor, and the installer. Since 2026-10-14 the fork is drums only (`docs/drums-only.md`):
SLOOP's synth side (its engines, presets, sampled instruments, punch FX, SLICER, live recording, arpeggiator,
scales and chords, three of its four tracks) is out, and with it 332 KB of flash for the drums.

## The pedalboard

A Hotone Ampero II Stage. Its MIDI OUT is a 3.5 mm TRS jack, Type A (Hotone's quickstart). The FM-1's
TRS MIDI IN is Type A too: a plain stereo 3.5 mm cable from the Ampero works (verified 2026-10-19).

Each Ampero footswitch sends up to three MIDI messages (CC 0..127 or PC, with a value, on a channel),
only in Stomp mode and only when the switch's own function is Effect Slot, Scene or OFF. Scenes are the
natural pairing: the scene that switches to the lead sound also sends "go to the solo section".

**Only from the TRS jack** (2026-10-13; the Stage's manual for firmware V1.7.0, and the Ampero on the
user's computer): Footswitch MIDI and Patch MIDI go out "via the MIDI OUT/THRU jack" only. Its USB MIDI port
sent only Hotone's own SysEx (patch dumps, `F0 21 25 4D 50 ..`), no CC or PC; USB and Bluetooth MIDI are
documented as inputs (MIDI IN SOURCE) and clock out. On stage that is the design (Ampero TRS out -> FM-1 TRS
in); to try the footswitches on the computer (`aseqdump`, the editor's MIDI in from) a USB MIDI interface on the
Ampero's TRS MIDI OUT is needed. (Linux here: BlueZ 5.64 without its MIDI plugin, so the Ampero's Bluetooth
MIDI service gives no ALSA port either.)

**Verify on the Ampero:** whether a switch assigned to an effect slot sends its messages on both the
on-press and the off-press, and whether a patch change sends a program change on a global channel.
The command map is built so that neither matters.

## Command map (firmware/src/pedal.c)

One channel for the pedal, default 16 (0 = off, 17 = omni). Everything is absolute, so a switch that
repeats its message does no harm; next / previous / tap count presses.

| Message | Meaning | Status |
| --- | --- | --- |
| CC 20, value n | go to section n when the section playing has played its pattern out (its bars, counted from where it started), no fill of its own; a 1-bar section: the next bar; a fill pending (asked before or after): on the bar after the fill instead; stopped: start the loop with it. n the section playing, nothing cued: nothing; with an ending pending it cancels the ending, as any section | done (n = 0..3, A..D; at the section's end 2026-10-13; no fill 2026-10-14; after a fill 2026-10-15) |
| CC 27, value n | on the next bar, without waiting for the section's end, no fill of its own: the change wins the bar line (asked 2026-11-11; until then a fill pending held it to the bar after the fill, as CC 20). A fill pending is dropped, one sent with it (one switch, either order: within a 32nd) never plays, a fill asked for while it waits is ignored; a fill already playing plays out its bar and ends at that bar line, its bars after it gone (2026-11-22; until then it was dropped on the spot and the pattern came back for the rest of the bar, the user: "it stops playing the fill and it plays the main pattern instead before the transition") | done (no fill bar 2026-10-14; over a fill 2026-11-11, run on the unit by the user 2026-11-12: "tested and it works"; a fill playing out its bar 2026-11-22, run on the unit by the user the same day: "perfect") |
| CC 28, value n | the break: section n through its break (bars written to play before its pattern, below), when the section playing ends, as CC 20 (a fill pending: after it, so one switch can send the fill and the break); the section playing too (it comes in again through its break). n not a section (127): the section playing's (stopped: the one cued, else the first). No break written: its entry; neither: a bar of rest. Stopped: the loop starts with it. CC 20, 22, 24, 25, 27 bring a section in through its **entry**, if written, from another section or from stopped; the section playing asked for again stays a no-op | done 2026-10-18 (firmware, the browser player, the section editor) |
| CC 21, value v | the fill. A section with a fill bar of its own, as an arranger's fill-in: from now to the end of this bar (the fill bar instead of the pattern's, its step i at the bar's step i), then the pattern again from its top on the next bar, or the section asked for. A section without one: fill mode from now to the section's end (the FILL ONLY hits in, the NO FILL hits out, where they sit; a section with no fill at all: nothing changes), then the pattern on from its top, no restart, or the section asked for at that end. Asked for in the bar's last beat: the whole next bar (no fill bar, in the section's last bar: the whole next cycle). Value 1: the whole next bar from anywhere in this one (a fill bar whose hits lead off the bar); in a fill, the next bar a fill too. Value 2: the fill at the section's end: the section through, then its fill bar of its own, whole, then the pattern from its top or the section asked for (on the section's last bars, replacing them, until 2026-11-09); no fill bar of its own: as value 1, the whole next bar (a plain press until 2026-11-09). Any other value: from now. Sent with a section change at the section's end (CC 20, 22, 24, 25, 28; the same footswitch, either order): the fill into it, the change on the bar after the fill. Sent with CC 27 (either order): no fill, the change on the next bar (2026-11-11) | done (to the pattern's end 2026-10-13; the arrangers' way 2026-10-15; value 1 2026-10-16; to the section's end without a fill bar 2026-10-17; value 2 2026-11-08, item 12) |
| CC 22, value n | ending: the section playing ends (as CC 20), section n once as the outro, stop on the bar; n empty or out of range: the song's flagged outro; with none, the section cued, if one is, in its manner; with none the section ends, then stop. The outro cued already keeps its manner: a switch sending CC 27 n and CC 22 127 jumps to n on the next bar and ends with it (asked 2026-11-22, jumping from a solo to the outro; until then the ending won and the section was dropped) | done (at the section's end 2026-10-13; with the section cued 2026-11-22, run on the unit by the user the same day: "that's what I wanted, perfect") |
| CC 23 | stop now | done |
| CC 29 | the go, in arrangement mode (HOME held; LIVE at power-on): a song with an arrangement moves on to its next entry when the section playing ends, a held entry (a solo) or a counted one, through the entry's way (its fill as written); stopped: the arrangement from its first entry (the count-in first). A song without one, or the mode off: as CC 24 | firmware and host tests 2026-11-28 (`tests/arr_test.c`); installed on the unit the same day, not yet tried there |
| CC 24 / CC 25 | next / previous section, empty ones skipped, wrapping, as CC 20; stopped (nothing cued): the first / the last | done |
| CC 26 | tap tempo | done |
| PC n | load song n: 0..15 the user's slots (0..7 until 2026-10-14), 16..31 the factory grooves (since 2026-10-15); 32..127: no song, A..D again | done (verified on the unit 2026-10-24, from an Ampero patch change) |
| (setting) count-in 0, 1, 2 bars | a section from stopped: that many bars of clicks at the tempo first (the metronome's voice, accents on the bar), then the loop starts with it; CC 23 cancels, another section meanwhile only changes what starts; playing: unchanged | done 2026-10-12 |

The count-in rides on SLOOP's REC count-in (`ci_on`, `events_block`): `ci_pedal` holds its beats, so a
MIDI START or STOP cuts it as SLOOP's. Kept in the pedal settings object (`arrset_t.count_in`), set by
`tools/fm1_song.py --count-in`, the editor's pedal row, heard with `fm1_render.py --count-in`.

Program change as song select lets one Ampero patch be one song: the patch change loads the song, the
switches inside the patch are its sections. Starting a song is "go to intro".

## The model (target)

- A **song** (done in M3): a name, a tempo, a kit, swing, drum level and reverb, up to 8 **sections**.
  Sixteen songs on the device (eight until 2026-10-14: a set needs more).
- A **section** (M3): a name, a drum pattern (1 to 255 steps at any of SLOOP's divisions, 64 until 2026-11-08 (item 13), 16 lanes with a
  level, a ratchet and, since 2026-10-17, a flam per hit) with its fill conditions (FILL ONLY / NO FILL steps: the fill is inside
  the pattern, not a second one), the outro flag, and (2026-11-07) a tempo of its own, optional: item 11 below.
- **Why a section was at most 4 bars** (asked 2026-10-17; 255 steps since 2026-11-08: item 13, and the end of this
  note). Because a section is a pattern, and a pattern was at most 64 steps. Why that is 4 bars: at 1/16
  in 4/4, a bar is 16 steps, so 64 steps is 4 bars. The limit moves with the division and the meter: 8 bars at 1/8,
  4 at 1/16, 5 at 8T (12 steps a bar), 2 at 16T (24 steps a bar), 2 at 1/32. That is also why the Guitar Pro
  importer looks for a repeating period of 1, 2 or 4 bars, and only 2 at 1/32. Why it is enough by design: a
  section is a groove that repeats, not a transcription. A verse that is 8 bars of the same 2-bar beat is a 2-bar
  section that loops until the pedal says otherwise. The things that happen inside a part, the fill and the change,
  are the pedal's: the fill bar and the next section. Material that never repeats, 16 different bars in a row, is a
  drum track rather than a drummer, and the device's RAM and flash were not spent on that. If a song really has a
  part with more than 4 distinct bars at 1/16, the way through is to split it into two sections and step through
  them with the pedal, or with next-section cues, and the song keeps up to 16 sections for that. **Since 2026-11-08**
  a pattern, a fill bar, an entry or a break holds 255 steps (15 bars at 1/16 in 4/4, 31 at 1/8, 7 at 1/32, 18 at 7/8;
  item 13): the reasons above still say how a song is best written, they no longer bind it. The Guitar Pro importer
  keeps its 4-bar period and 4-bar fill cap for the same reasons.
- **Swing** (2026-10-14): a song's `"swing"` is SLOOP's 0..100 (0 straight, 100 MPC 75 %: `seq.c swing_units`, every
  second step of a straight grid that much late). The importer, `fm1_song.py` and the editor wrote 50 (MPC's "50 %",
  straight on the old scale), which the device played as a shuffle (MPC 62.5 %) while the web player ignored swing:
  the default is 0 now, the songs were set to 0, and the web player swings as the device does.
  (2026-10-19: "I think the swing option might be broken".) It was not, but it moved the wrong steps for every song on the
  bench: all at 1/16 with the hats on the 8ths, so hardly a hit on an odd 16th, and the swing had nothing to move; the
  user's case was a song whose score is marked with the shuffle (two 8ths as a triplet's quarter and 8th, Guitar Pro's
  eighth triplet feel on every measure). Now a song's swing has a grid, `"swing_grid"`: `"1/16"` (the default: every
  second step of the section's grid, as before) or `"1/8"` (the 8ths go long-short and the 16ths or 32nds inside each
  share its length evenly: `seq.c grid_den8`, chosen by `trk_grid` under 1/16 and 1/32 when the song says so; under
  1/8 it is the plain swing, and 1/4 and the triplet grids are untouched). The packed header's first spare byte is a
  flags byte, bit 0 the 8ths (`SNG_H_SWING8`; older firmware reads it as reserved and swings the 16ths). The web player
  does the same (`PLAY.tick`, the grid kept with the old song's swing when a song is loaded while playing); the section
  editor has the grid next to the swing, and both follow live into the song playing below (before, a swing edited while
  playing waited for the next Play); `fm1_song.py` packs and describes it; `gp2song.py` sets swing 67 (2:1, MPC 66.7 %)
  from a triplet feel on most measures, on the 8ths for an eighth feel. Tests: seq2_test t_swing8 (16ths 3:3:1:1 in
  each beat at swing 100), song_test (the flag read), test_web.mjs (the player's times, the packers, the editor).
  Not on the device yet: the FM-1 runs the bridge; the next BackBeat install carries it.
- A section is a whole number of bars of its time signature (2026-10-14, asked when a song's 4-step
  intro in 4/4 looped four times before the verse: the signature rules, the firmware keeps counting bars).
  `tools/fm1_song.py` (`bar_fit`, `tests/song_bars_test.py`) and the editor's section editor (`SED.barFit`) flag one
  that is not and offer the signature whose one bar is the pattern ("1/4" for that intro). A count-in before such a
  section clicks its short bars (one click a bar for "1/4"): to revisit if it feels wrong.
- A **transition** (done in M2; changed 2026-10-13 and 2026-10-14): a section request lets the section playing
  finish its pattern (a 4-bar verse plays its four bars); a 1-bar section switches on the next bar. No fill
  comes with it (asked 2026-10-14: "I don't want to force a fill on every transition"; until then the last
  bar was the fill, and CC 27 put a whole fill bar first): the fill is CC 21's, and a footswitch that wants
  one sends CC 21 with the section, the change then landing on the bar after the fill. `pedal_at_end` in seq.c: `live_bar` counts the bars
  since the section started, the pattern's bars (`sng_bars` / `section_bars`) are the period. CC 27 does
  not wait: it lands on the next bar, for a change that must come now, and a fill with it, pending, playing or sent
  after it, does not play (asked 2026-11-11: "the section transition takes precedence over the fill, and the fill
  does not play"; until then the change waited for the fill's end, as CC 20's): `pedal_fill_drop` and
  `pedal_nextbar_cued` in pedal.c, the same on LIVE's "on the next bar" keys and in the editor's player. Verified on
  the first unit by the user 2026-11-12 ("tested and it works"). The ending (CC 22) waits for the section's end the same way, then the outro once,
  then a stop on the bar (no outro: the section's end, then the stop). SLOOP's own section keys and
  the chain still switch on the next bar: only the pedal waits. A fill request (CC 21) is bar-aligned since
  2026-10-15 (see "Fills as the arrangers do them" below; until then it ran to the pattern's end, and from
  the pattern's last bar through the next cycle). SLOOP's own next-bar fill (`fill_arm`, GLO + key 10) is left to its keys.
- **Bass: dropped** (deferred 2026-10-11, dropped from the plans 2026-10-13: drums only). If ever wanted,
  it costs little: a section already stores SLOOP's synth tracks, so a bass pattern per section with a
  bass sound works without new code; the chord changes would be written into the pattern, since a
  guitarist cannot feed chords live as an arranger keyboard's left hand does.

What SLOOP 2.6 has today: 4 sections A..D that double as the 4 project slots, each a full project
(3 synth tracks + drums + kit + globals); a section switch on the next bar; a quick chain of up to 8
and a song chain of up to 16 steps; fills as step conditions inside a pattern (a FILL ONLY step plays
only during a fill, a NO FILL step is silent then), called by GLO + key 9 (while held) or key 10 (the
next bar). No named sections, one song, no fill tied to a section change.

## Milestones

1. **Pedal to section (done, host-tested).** CC / PC from the TRS jack or USB reach a `pedal_msg`
   dispatcher in the sequencer's MIDI loop; sections A..D, next / previous, stop, tap tempo. The TRS
   input is built in (`FELUCCA_UART=1`), untested on hardware as in SLOOP. Test: `tests/pedal_test.c`.
2. **Fills and endings (done, host-tested).** On SLOOP's fill conditions: a section request from the
   pedal sets `pedal_fill` for the rest of the bar (`fill_now` takes it with the UI's fill flags; since
   2026-10-13 for the section's last bar, the request waiting for the section's end), CC 27
   waits one whole fill bar, CC 21 arms SLOOP's next-bar fill, CC 22 plays the outro for its bars (as the
   quick chain counts them) and stops on the bar. The outro is whichever section the pedal names: no
   outro flag until sections are named in M3. Still 4 sections, still SLOOP's project slots.
3. **Songs (done, host-tested).** `firmware/src/sng.c`: a packed song (header + up to 8 sections: name,
   length, division, flags, fill conditions, drum steps) in one flash sector per slot, 8 slots with A/B
   copies at 0xA0000..0xAFFFF (the USR1 sample slot's flash, which the drummer gives up: sample uploads
   into USR1 are refused; first put at 0xE7000, which turned out to be USR4's), read in place through XIP
   as the FM6 bank is (static RAM was 5.5 KB from full). PC n loads a song: stopped, tempo, kit and the first section at once; playing, with the next
   section on the bar. While a song is loaded the pedal's sections are the song's; a section is the drum
   track only (the synth tracks keep theirs). The ending without a section takes the flagged outro. The
   pedal channel is a 16-byte object of its own (0xB0000 / 0xB1000), set by the tool; no menu page yet.
   A song may be up to 3800 bytes (a sector's payload; the importer shortens patterns to fit). Since 2026-10-13
   the packed form is "SNG2" (3b below): a byte a hit, so 8 sections of 64 steps fit.
   Songs are written as JSON and sent with `tools/fm1_song.py` over the editor protocol's backup PUT
   (objects 16..23, 24). SLOOP's own sections A..D and song screen are untouched and come back with PC 127 (any PC from 32).
4. **Hearing it, and the kit (reshaped on 2026-10-11: the cheap way).** The flash audit (below) showed
   that stripping SLOOP buys little except by dropping its sampled instruments, and that songs and user
   kits have their own flash anyway. So:
   - (done) `tools/fm1_render.py` / `tests/song_render.c`: a song played by the pedal, rendered to a
     WAV by the firmware's own engine, with the transitions and fills, any kit.
   - One rock kit (the user plays rock): first SLOOP's built-in ACOUSTIC kit and its treatments, judged
     with the renderer; then a CC0 rock kit as 16 WAVs on the paired user slot (USR3+4, about 15 s at
     22 kHz ADPCM) through SLOOP's own kit upload. (done, first version) `tools/mkkit.py`: a folder of
     WAVs onto the lanes by name (the word nearest the start of the file name, with second-choice
     words), the onset found, the tail cut at a per-lane length with a fade and shortened if a slot
     overflows, a per-lane peak gain, USR3 for KICK..RIM and USR4 for SNARE2..COWBELL (the device looks
     in USR3 first); outputs an image for the renderer (`fm1_render.py --usrkit`), the processed WAVs
     for the web editor, the upload tool's files, or the upload itself. Levels are peak-based for now
     (SLOOP's own kits are loudness-matched with `tools/level_drumkits.py`): judge by ear with the
     renderer and adjust with `--gain`. No firmware change. The kit index is 41 (KIT USR3+4) in a song.
     (later) The kit chosen by ear is the Muldjord Kit (CC BY 4.0; `docs/kits.md`), with two velocity
     layers after all: USR3 the hard hits, USR4 the soft ones and the one-layer lanes, the device looking
     in the other slot for a lane it misses (`drums.c`), and a sample rate per zone (hats and rim at
     44.1 kHz). The second slot is the tight one: `mkkit.py` keeps the cymbals whole with per-lane floors.
   - Stripping code only if a second built-in kit or a bigger feature needs the room.
5a. **The editor's Songs tab (done 2026-10-11).** SLOOP's web editor gained a Songs tab: the eight
   slots with name, tempo and section names (read from the headers through BK_GET, after a BK_LIST),
   a song JSON sent by drop or file picker (packed in the browser, byte for byte as the Python tool),
   saved back as JSON (unpacked from the device), erased, and the pedal channel. The simulated FM-1 in
   the editor holds songs too, so `web/test_web.mjs` round-trips one. (later the same day) **From Guitar Pro** in the tab: `tools/gp2song.py`
   unchanged, run in the browser by Pyodide (Python in WebAssembly, about 10 MB from a CDN on first
   use; PyGuitarPro from PyPI through micropip; the importer's `convert()` is what both the CLI and
   the page call, so the result is identical), with the sections and auto options, the importer's
   log, Send to a slot, Save JSON, Play. **Play**: the song through Web Audio with the Drum kit page's
   pads (as they would go to the device) or the processed WAVs of `tools/mkkit.py --wavs`; the
   section buttons and keys 1..8 are the pedal, with the wait for the section's end and its fill bar, CC 27 (shift), the next-bar
   fill, the ending and stop, as a state machine (`PLAY`) tested in `web/test_web.mjs`. The transport (since 2026-10-15,
   for a tablet): Previous / Fill / Next in one row, Play / Stop / Ending under them, a Play button being the device's
   PLAY key while stopped (the section cued, else the first, the count-in too; key p), Play and Stop greyed by the state.
   The tempo in the head (KNOB 1 on the device): - / + a BPM, the number typed, Tap (as the pedal's CC 26; keys - + t),
   40..240, from the next step; greyed while a MIDI clock drives the player.
   The page lays itself out for three sizes (the phone layer 2026-10-16): the desktop's side bar above 860 px, a top
   bar on a tablet under it, and a phone layer at 600 px and under (live mode on one screen, the pedal's rows with
   whole words, the grooves and the count-in row away; the grid's cells at 26 px with the lane names sticky).
   test_web checks the rules are there; the layouts themselves are checked by eye on the user's tablet and phone
   over adb (the future-work entry "A responsive site" has the method and what is still open).
   No Web MIDI: the status says whether the browser has none, or the page is not a secure context (http:// from another
   machine, a downloaded file opened as content:// on Android): Chrome hides the API there. A preview:
   no ADPCM, no limiter, no reverb; `tools/fm1_render.py` stays the reference. (Since 2026-10-14: no fill comes with
   a section; the card shows the device's LIVE screen in time with the sound, from the steps the audio clock has
   reached: beat lights, the bar and its progress, the count-in, what comes next, the sections as tiles; the keys
   read the key, so shift + 1..8 and the keypad work, and are listed under the tiles; the song's swing is applied as
   the device does; the ending while the outro plays stops at its end.)
5b. **The section editor (done 2026-10-11).** A card on the Songs tab over the working song (from the
   Guitar Pro import, a JSON file, a slot's Edit, or a new song): the song's name, tempo, kit and
   swing; the sections as chips; for the selected one its name, steps, division, the outro flag, up
   and down, duplicate, new, delete, split at a bar, merge with the next; a grid of 16 lanes by the
   steps with a pen (normal, hard, soft, ghost, erase) and a ratchet, bar and beat lines, and a top row
   for the fill conditions; for a song from Guitar Pro the file's bars as a strip (the importer returns
   every bar as strings at 1/16 and each section's range), 1 to 4 bars picked as the pattern, one as
   the fill by the importer's rule; Play, Send to a slot, Save JSON. The operations are a pure module
   (`SED`: norm, setHit, setCond, setSteps, split, merge, fromBars, withFill...) tested in
   `web/test_web.mjs`; the page only draws and calls them. (2026-10-30, the user: "a button in the UI that merges the
   fill bars into the pattern using the fill annotations. It will calculate the difference and apply only-fill, not in a
   fill, always accordingly") Merge into the pattern, beside the Fill select: `SED.fbMerge`, the inverse of `fbAdd`, over
   the pattern's last bars (the fill bar's): a hit in both plays always, one in the pattern only is marked N, one in the
   fill bar only is written in as F (level, ratchet and flam with it); a pattern hit marked F there was never heard with a
   fill bar (outside a fill it is out, in one the fill bar played instead), so the fill bar's step replaces it; the marks
   before those bars stay; the fill bar goes, so CC 21 then plays the marks to the section's end. A hit in both at another
   level, ratchet or flam keeps the pattern's, listed in the status; a fill bar longer than the pattern (a 2-bar fill on a
   1-bar section) cannot land its first bars, their hits listed as dropped. `fbMerge(fbAdd(sec))` gives the marked section
   back (test_web). (2026-10-21) "Keep the song in the editor" (the
   import card, on by default): with a song in the editor a Guitar Pro or MIDI file brings only its bars and
   ranges, a song JSON keeps the bars there, so a saved JSON and its file are worked on together (the saved
   JSON carries no bars). (2026-10-12) The import card opens a song JSON
   too, by picker or by a drop on it or on the editor; undo / redo on a history of JSON states (`SED.hist`,
   `mark` after every render, so a redraw is told from a change), keys for the pen, ratchet, flam, mark and
   sections, Delete / Ctrl+C / Ctrl+V on the selected columns, a lane's sound on its name, "Play this
   section"; the player counts in as the device's setting (mirrored from the pedal row, or picked on the
   Play card), with a synthesised click. (2026-10-29, the user: "moving from 1/16 to 1/8 deletes every other
   16th note, but keeps the hits in the same position on the beat") The division select re-grids the section
   (`SED.setDiv`): the new grid's step j takes the old step at the same time, when there is one, else it is empty,
   so 1/16 to 1/8 keeps every other step, 1/8 to 1/16 puts an empty step between, 1/16 to 8T keeps the beats;
   the length in time is kept (rounded up to a step); ratchets, flams, marks and conditions go with their
   steps, the fill bar, entry and break follow (the whole bars that fit); over NSTEP steps (255 since 2026-11-08) the change is refused
   with a message. **The swing is kept** (2026-11-08; the user: a 1/8 solo's kick on the "and" of 3 under swing 67 "is
   correctly swung", but on 16T, changed with the select, "the feeling is not the same"): the written rule put the
   "and" on 16T's straight step 3 of 6, where no swing applies, while under swing 67 it sounded on the triplet, step
   4. So a hit the swing moves (or that could land on a step the swing moves; one of the two, not both: between two
   swung grids the written place rules) goes to the new grid's step nearest to where it sounds, when that is within
   the swing's reach (the two shifts together) and nearer than its written place (`SED.redivMap`, seq.c `rediv_map`,
   the same rule, times in 1/4800 beat; the shuffle's 8th-swing under 1/16 and 1/32 counted as the player and
   `grid_den8` play it). A light swing keeps the written place (a 1/8 "and" under 33 or less is nearer the straight
   16T step), no swing changes nothing; the steps stay in order, two hits on one step: the nearer sounding one. The
   editor asks first when the swing places hits off their written step (`sedDivSwing`, with the hits that would go);
   the device says DIV: SWING KEPT (`rediv_moved`). The save's re-grid of the packed blocks (`sng_pack_rediv`) and the
   undo's return of the extras (ui.c `undo_swap`) use the same map. Tests: song_test.c (1/8 to 16T and back under 67, a
   light swing, none, two hits for one "and", a shuffle's 16ths onto 8T), test_web.mjs (the same in `SED`, the
   report, the strings). Verify on hardware: a 1/8 pattern with a hit on an "and" under swing 67, the SEQ layer's DIV
   knob to 16T: the hit on the triplet step, the screen's DIV: SWING KEPT, EDIT + OCT- back. The firmware does the same for the SEQ layer's DIV knob, the PATTERN page's and the
   editor's SET (seq.c `pattern_rediv`: the steps, nudges, locks, conditions, the song's marks and the
   section's fill bar in RAM; the save re-grids the packed fill bar, entry and break, sng.c `sng_pack_rediv`;
   EDIT + OCT- undoes it: the snapshot's steps back and the extras re-gridded with them, `rediv_extras`).
   Before, the steps stayed where they were and only played faster or slower. Verified by host tests
   (ui_pages_test, song_test, test_web); not on the unit yet.
5. **Authoring from Guitar Pro (decided and done 2026-10-11, first version).** The user writes songs in
   Guitar Pro 3 / 4. `tools/gp2song.py` (PyGuitarPro) takes the drum track of a .gp3 / .gp4: the measures between the
   score's section markers (Intro, Verse, Chorus...) become the sections, GM drum notes become the 16
   lanes (kick 35/36, snare 38/40, side stick 37 -> RIM, hats 42/44/46, toms 41..50, crash 49/57, ride
   51/59, cowbell 56, shaker 70, congas 62..64 (left out since 2026-10-14: the mid tom has their lane), clap 39), velocities become the four levels, a fill
   marked in the last bar (or the bar before a marker) becomes FILL ONLY steps, at 1/16 (or 1/32 when
   the bar needs it), sections up to 4 bars, the importer's own cap (64 steps at 1/16; the format holds 255 since 2026-11-08; the drum pattern repeats inside longer sections if it
   is the same). Later, other tracks of the file (the bass line) when bass comes back. The JSON stays
   the intermediate form, editable by hand.
   What the first version does: every percussion track merged; the pattern = the 1, 2, 3 or 4 bars
   (the most common bar at each position) that most of the section repeats, 1/32 only when an eighth
   of the hits sit between 16ths; the fill = the section's last bar when it deviates, else the most
   common deviating bar at phrase ends when the match is strong; sections with the same pattern as an
   earlier one skipped; at most 8, the outro kept. A limit worth knowing: a step's fill condition
   covers all its lanes, so a fill hit that lands on a step where the pattern also hits is dropped
   (listed by the tool): fills come out "additive". Tested on a handful of tabs of the
   user's, and by `tests/gp2song_test.py` on a file written with PyGuitarPro. A file without markers
   (a 348-bar one): the sections are found from the drums alone, as the runs of
   bars that repeat a pattern of 1 to 4 bars with fills allowed; silence is dropped, short runs join
   their neighbour, equal neighbours merge; they are named PART n for the user to rename (`--auto`
   does the same for a file with markers). The sections found, from markers or from the drums, are a draft: the user's
   workflow (2026-10-24) fixes them by hand in the section editor against the file open in TuxGuitar (where
   each starts and ends, the fills, the outro); README, "In practice".
3b. **Compact songs and a time signature per section (done 2026-10-13).** The packed form is "SNG2": a section
   header of 18 bytes (name, steps, division, flags, the meter, the section's size), the fill conditions, then a
   step as 2 bytes of lanes and a byte a hit (level, ratchet, fill mark; bit 6 a flam since 2026-10-17). A 64-step section of three hits a step
   takes about 340 bytes instead of 928; the user's songs shrank 3 to 5 times (TIME, 4336 bytes in SNG1, is 856).
   SNG1 is not read: no device ever held one. The meter byte (0 = 4/4, else n 1..16 and d 2, 4, 8, 16) sets the
   bar the pedal counts while the section plays (seq.c `clk_meter`): bars are counted in 16ths from the
   section's start, so a 7/8 bar line falls inside a beat and the section after it starts there
   (`seq_reset_tracks` gets the remainder past it); the armed fill bar, the ending, the click (a 1/den note, the
   bar's first accented) and the pedal's count-in (`count` bars of the cued section's meter) follow it; SLOOP's
   A..D stay 4/4. `"time": "7/8"` in the JSON; gp2song.py takes it from the pattern bars' time signature (and
   gives each bar's to the editor's bar strip); the section editor has a time field, draws its bars and beats
   and splits on them; the browser player counts in 1/48 of a beat, so a triplet division in an odd meter has
   its bar lines inside steps, as the device. Renders of the songs in 4/4 are byte-identical to SNG1's.
   Tests: song_test.c (a 7/8 section: its bar lines, the click's eighths, the count-in), test_web.mjs (the
   packers equal, the meter, the player, the editor), gp2song_test.py (a 7/8 file).
5c. **The real pedal into the editor (done 2026-10-13).** The Play card's **MIDI in from** (every input but the
   FM-1's, through a Web MIDI access of its own without SysEx, so it works beside the simulated FM-1 too) and
   **Listen to the pedal** (the click that lets the browser sound). `PEDALIN.route` turns CC 20..27 and PC on the
   Pedal card's channel into the Play card's actions, `PEDALIN.say` logs them in the FM-1's words, `PEDALIN.tap`
   is pedal_tap; PC n opens slot n of the FM-1 connected, which `PLAY.load` takes as the device does (stopped:
   cued; playing: the pattern goes on, the new song's sections from the next one asked for, its tempo with it).
   The router and the player are unit-tested; the port side is still to be tried by hand, through a USB MIDI
   interface on the Ampero's TRS out (the Ampero sends its footswitch MIDI from that jack only: "The pedalboard").
5d. **The pedal over Bluetooth (done 2026-10-19).** The Play card's **Connect Bluetooth**: the page is a BLE central
   (Web Bluetooth, Chrome and Edge on Android, Windows, macOS and Linux, from https or localhost; Safari on the iPhone
   has neither it nor Web MIDI; Chrome on Linux keeps it behind a flag, so the button is always there and says why
   when pressed without the API: hidden, it was not found, 2026-10-19), `requestDevice` filtered on the MIDI
   service `03B80E5A-EDE8-4B33-A751-6CE34EC4C700`, notifications of the MIDI I/O characteristic
   `7772E5DB-3868-4112-A1A9-F2669D106BF3` decoded by `BLEMIDI.parse` (the header and timestamp bytes, running
   status, real-time bytes anywhere, a SysEx across packets, the 13-bit clock's low bits wrapping; the rules are
   the BLE MIDI 1.0 spec) and fed to `pinMsg` as a Web MIDI port's messages are, each stamped with
   the receiver's time less the packet's spacing (the clock follower keeps working). The device connected is listed
   first in **MIDI in from** and chosen ("Bluetooth: FM-1 MIDI"; another input chosen there makes the Bluetooth one
   wait), and the box says what it holds from the start instead of staying empty until Listen. A connection lost is
   retried three times. The peripheral is a Bluetooth MIDI pedal, or an FM-1 running the MIDI bridge (TRS in to BLE): the
   player on a phone with nothing else installed. Not in it: sending (the editor's SysEx stays on Web MIDI; BackBeat
   has no radio). Tests: test_web.mjs (the parser's cases, the page's wiring, both languages). To try by hand: a phone
   and a BLE MIDI source; the Linux desktop here has BlueZ without its MIDI plugin, which does not matter to the page
   (Chrome talks GATT itself) but means no local peripheral to test against.
6. **The screen (done 2026-10-11, first version).** On the TRACKS screen (the one on stage) the title's
   place shows the section playing (the song's name for it, or A..D) and under it the bar it is in,
   grey and "cued" while stopped; the parameter pages' top bar shows the same in the octave's place.
   The pedal's events are said in the top bar for about 1.5 s: "NEXT: CHORUS", "SONG: BLACK",
   "ENDING: OUTRO", "FILL NEXT BAR", "STOP", "NO SONG 3" (and, until 2026-10-27, "SECTIONS A-D"). The UI reads only variables
   the sequencer keeps (`sng_ui_name`, `pedal_ui`), so SLOOP's UI tests, which stub the drummer, still
   build. While a request is pending the line under the section shows the one coming, ">SOLO", in
   amber (or ">STOP" for an ending with no outro). Not done: the pedal channel in the menu (no free
   row or tab; the tool sets it), the song's name on screen while playing.
6b. **The song screen (done 2026-10-13, `ui_drummer.c`).** SLOOP's SONG page (SAVE tapped on TRACKS) shows it
   while a song is loaded, or while none is and KNOB 1 + REC did not pick SLOOP's chain (opening the page brings
   it back). The song, its sections (the one playing lit, the one cued underlined, a meter other than 4/4), the
   pedal's messages. The keys reach it as the DRUMS grid page's do (seq.c `kb_grid` 2: the keyboard plays nothing,
   the UI gets the keys) and call `pedal_cc` with the IRQ off, the function the MIDI queue calls: white keys
   1..8 CC 20, 9..16 CC 27 (since 6d: 1..16 CC 20, OCT+ held CC 27), the black keys F#3 CC 25, G#3 CC 24, A#3 CC 21, C#4 CC 22, D#4 CC 23, F#4 CC 26
   (since 2026-10-14 any black key CC 21; OCT+ held, CC 21 value 1: the whole next bar, 2026-10-16);
   PLAY is CC 20 of the section cued (the count-in too) or stop. With no song the white keys 1..8 load songs.
   The section playing's key is lit, the cued one blinks. Small for the flash: no graphics, no bar counts; the
   pedal channel and count-in settings are still the tool's and the editor's. Tests: ui_pages_test.c (a stand-in
   song: the page, SLOOP's chain and back, the keys as the pedal, the LEDs, screens `page-song-drummer*.ppm`).
   On the emulator: `tools/fm1_emu.py` (fm1-emu has no USB, so the songs are written into the flash image of a
   copy of the package as storage.c writes them, and the unchanged firmware loads them at boot; the copy is
   `build/emu/felucca-emu.fwsc`, for the emulator only). Tried there 2026-10-13: the page, a song loaded by key,
   PLAY, the pedal's CC 20 over the TRS jack cueing the next section, the stop, a 7/8 song's meter.
6c. **A song-centred device UI (done 2026-10-14, five stages; README "On the device").** Asked 2026-10-14 ("help
   me redesign the UI so that it fits this use case better"): the device screen and buttons, songs and light
   editing, section edits saved back into the song, SLOOP's A..D kept out of the way, TRACKS, the visualiser, the
   GLO pages and layer and the HOME-held menu gone, the settings on the device. Four screens, a button each:
   - **LIVE** (HOME, the boot screen; `ui_drummer.c`): the song and slot, the tempo, beat lights in the bar's
     meter, the section large with "BAR n / m" (FILL n / m while a fill plays the section's fill bar of its own,
     ENTRY or BREAK n / m while one plays: the bars counted are that phrase's, item 14, 2026-11-12) and a
     bar-ticked progress (the count-in's beats while it clicks),
     what comes next in colour, the 8 sections as tiles laid out as the white keys, a footer with the kit, the
     pedal channel and a MIDI dot (`pedal_seen_ms`, set in `pedal_msg`). SEL / ENV / LFO are FILL / PREV / NEXT
     (CC 21 / 25 / 24; since 2026-10-30 SEL opens SONGS instead, from every screen but SECTIONS, and turns its page
     there, the user: "sel should actually open the page instead of save"; SAVE's tap does nothing now, its hold
     saves; the black keys fill); KNOB 1, 3, 4 tempo, drums level, swing, PRESETS the kit (KNOB 2 was the kit until
     2026-11-01); KNOB 2 and ALGORITHM (2026-10-30, the user: "algorithm should scroll through the songs/grooves
     depending on which is selected"; 2026-11-01: "make knob 2 scroll through the songs (similar to algorithm) when
     on the home menu", the knob under the hand on stage) the songs of the page shown
     in turn, each loaded as the pedal's PC would (`drummer_load`; empty slots skipped, the ends stop, a load still
     pending counted from). ISR-written strings and the clock are read
     with the IRQ off.
     The keys (asked 2026-10-14, "I don't want to force a fill on every transition"): the white keys change section
     with no fill (`pedal_section` PS_END: when the section playing ends; 9..16 PS_BAR: on the next bar), every
     black key is a fill (CC 21; to the pattern's end then, the rest of the bar since 2026-10-15; with OCT+ held the
     whole next bar, CC 21 value 1, since 2026-10-16), so a fill into a change is a black key then a white one;
     ENV / LFO step without a fill. (2026-10-19, asked: "make the first black key do a fill now, the second a
     fill-next-bar, and the fourth a break": F#3 the fill as before, G#3 CC 21 value 1 without the hold, C#4 the
     break, CC 28 value 127: the section playing through its break when it ends; A#3 and the rest as F#3.
     `key_black` in ui_drummer.c. Test: ui_pages_test. 2026-10-30, asked: D#5 the ending, CC 22 value 127, the
     song's outro once then the stop, or the section's end then the stop; the cheat sheet and README say so.
     2026-11-01, asked, "make the three middle black keys F#3, G#3, A#3 behave as a on next bar, the same as
     octave+", and when they were made the fill on the next bar, "it's issuing a fill instead", then "I meant the
     second one. So I meant F#4,G#4,A#4": the second octave's trio is OCT+'s "on the next bar", no fill at all;
     F#3, G#3, A#3 as before. Held, a white key's event carries KB_OCTUP (seq.c `KB_NEXTBAR`, the song screen only:
     on the grid the keys are steps); tapped with a change cued for the section's end (`pedal_at_end`), the change
     goes on the next bar instead (`pedal_at_end = 0`, live_block lands it at the bar line); tapped with nothing
     cued, `key_nextbar` arms the next white key (the state line says KEY: ON THE NEXT BAR, a second tap, the white
     key or the stop clears it). A fill into a change is F#3 then a white key; on the next bar there is none since
     2026-11-11 (F#4, as CC 27, drops a fill pending and the change wins; until then F#3, then F#4 + a white key, filled
     into it). Then "make
     break work on both keys of the pair C#4 and D#4, and C#5 and D#5 both the ending": the pairs, so the foot or
     the hand need not tell the two apart (`b == 3 || b == 4`, `b == 8 || b == 9`); the fill now is F#3 and A#3.
     Test: ui_pages_test. 2026-11-09, asked: A#3 "the third option for fills", the fill at the section's end, CC 21
     value 2 (item 12), so the three fills sit on the first three black keys: now, the next bar, the end.)
   - **The editor and a device that goes away** (2026-11-01, the user: "improve usb handling on the web ui, detect
     disconnected, allow to reconnect without reloading"): before, only Web MIDI's statechange was watched (an
     unplug said "lost", a port coming back reconnected once, 800 ms later), and a device that stayed enumerated but
     stopped answering (a restart into the loader, a crash, a USB stack asleep) showed timeouts for ever with the
     button on Disconnect. Now `Link` counts the misses in a row and stamps the last frame received (`silent()`:
     three misses and 3 s without a frame; a flash write that holds a reply is one miss at most, those requests
     have their own long timeouts), `reconnectTick` every 1.5 s lets a silent device go (lostSilent) and, while
     `wantConnected` and no device, tries `connect(true)` quietly whenever an FM-1 port is listed (no "Connecting",
     "not found" or "no reply" on the way, "back" when it answers, the device read again as at the first connect);
     the onState path stays for the quick case. The button reads Stop waiting while the device is waited for, the
     LED blinks amber, the live line says what is waited for. Firefox (the user's browser; "in chrome it works
     correctly, however I'm using firefox"): its Web MIDI hands out a snapshot of the ports and reports no
     hot-plug, so an unplugged device stays listed as connected with a dead port (its silence is what is detected,
     a send there throws or drops), and the one plugged back is not in the list until requestMIDIAccess is called
     again: every retry asks again (`freshAccess`, no prompt once allowed, Chrome returns its live list) and takes
     the new list; Chrome's statechange path stays. Read in mozilla-central (dom/midi, 2026-11-01): the port list is
     enumerated at the first access and refreshed only when another MIDIAccess is created (`MIDIAccessManager::
     AddObserver` -> SendRefresh), never on a timer or an OS event; a refresh marks a missing port Disconnected and
     adds a plugged-back one under a new random id; and midir makes the OS connection on a port's first open only
     (`open_port`: a connection when open_count is 0), so a port kept open across the device's absence holds a dead
     connection. Hence `reopen`: every retry closes an open port and opens it again (both ports; the output's send
     opens it), and `disconnect` closes the ports it leaves, so the next open makes a new connection. Measured on
     the unit in a headless Firefox 156 (selenium, a profile with the MIDI permission granted, the cable pulled
     and plugged back; 2026-11-01), two more things were needed: (1) each port opened exactly once: setting
     `onmidimessage` on a port not yet open is an open of its own, and the editor set the handler and then called
     open(), so Firefox counted two opens, one close left the dead connection, and no replug came back, not even
     after a reload (the count lives in the browser's MIDI service, not the page); now the input is opened first
     and the handler set after. (2) The open of a port whose device is away (unplugged but still listed) never
     settles, and that port object stays stuck for good (its later open and close hang too): `connect` hung on the
     first retry's open and no other retry ran. `reopen` gives each open and close a second (`within`), the
     request then fails and the next retry's `freshAccess` hands out new port objects, which open and answer as
     soon as the device is back. Verified: the loss seen 40 s after the pull (silence; Firefox reports nothing),
     "The FM-1 is back" 5 s after the replug, in Firefox. Test: test_web (the link's misses and silence, the page's
     wiring, both languages). The pedal followed the same day: no section change brings a fill (see the
     command map); the web editor's player (`PLAY`) mirrors it. Found while doing it: the wait for the section's
     end (`pedal_at_end`) itself made the last bar a fill, so LIVE's first fill-free keys still filled into a
     section longer than a bar; `live_block` no longer does.
   - **SONGS** (SAVE tapped; SEL since 2026-10-30): the 8 slots from a cache (`sng_lib`, refreshed after a load, an editor write or a
     section save: `sng_slot_name` read a whole copy for its CRC every frame) and, until 2026-10-27, JAM, SLOOP's
     A..D chain page.
   - **EDIT** (SEQ tapped: the drum grid): SAVE held 0.7 s + 1 s writes the section playing back into its song
     (`sng_pack_section`, the reverse of `sng_apply`, staged in `proj_tmp`, then `st_save` and the copy indexed
     again); stopped only; nudges and locks are not kept (no room in SNG2). Applying a section now clears the
     undo, and a cleared hit takes its fill mark with it (rotate and x2 move the marks).
   - **SETUP** (GLO tapped; `ui_menu.c` reworked): 12 sections of up to four rows, globals bound to `song.g`;
     PEDAL (channel, count-in, load the last song at start: `arrset_t` spare bytes `autoload` and `last`, saved
     by `arrset_save` from `sections_flush` once stopped; `arrset_boot` asks for the song).
   LIVE's state line says FILL > CHORUS when a fill runs into a change (render `live-fill-next`); the web player
   shows the same. Checked with ui_pages_test (renders `live-*`, `page-songs`, `setup-*`, `hold-save-section`), song_test (every
   section of every song packs back to the same bytes) and on the emulator (a hit added, SAVE held, the song
   reloaded with the hit). The emulator shows the loaded image through XIP as loaded, so `tools/fm1_emu.py`
   leaves the song sectors out of the image when no songs are given. The emulator also showed SELECT doing
   nothing in SETUP: SLOOP's menu read SELECT, then dropped every knob at the end of the pass (`enc_drop`), and a
   step arriving in between (the input IRQ runs as a knob read turns interrupts back on) was lost; it now drops
   only ALGORITHM, the knob SETUP does not use (on the device it would have lost turns now and then).
6d. **16 sections a song (done 2026-10-14).** Asked 2026-10-14. `SNG_SECTIONS` 8 -> 16 (seq.c); the format does not
   change (SNG2's `nsec` is a byte), the limit is the packed song's 3800 B: sections of 16..48 steps take 56..150 B,
   so 16 fit (the test song, `tests/data/sixteen.json`, 1156 B); sixteen dense 64-step ones do not, and the packer
   says so. LIVE: white keys 1..16 are sections 1..16 (PS_END), **OCT+ held** + a key on the next bar (PS_BAR: the
   ISR samples OCT+ as the key goes down, `KB_OCTUP` in the lk_q entry; the state line says KEY: ON THE NEXT BAR
   while it is held; since 2026-10-16 the same hold with a black key or SEL is the fill on the next bar, CC 21
   value 1). The tiles four to a row, a section always in the same place, as many rows as the song
   needs: 1 row (≤ 4) the whole name on two lines, 2 rows (5..8) as before, 3 and 4 rows a line each (number, name
   cut). The pedal's CC 20 / 27 / 22 carry 0..15; `fm1_song.py`, `gp2song.py` (keeps 16, the outro last) and the
   editor follow; its player's keys 1..8 reach 9..16 after `0` (Alt + a digit switches browser tabs on Linux).
   Checked: ui_pages_test (renders `live-rows1..4`, `live-nextbar`; keys 10 and OCT+ + 16), song_test (a
   16-section song through PC, CC 20 15, CC 27 12, NEXT, a section saved back; 17 refused), the web tests, and
   on fm1-emu (`tests/emu_sixteen.sh`). To verify on hardware: OCT+ held with a key while playing, the 4-row tiles
   read from the floor.
6e. **Drafting songs on the device (decided 2026-10-29, three steps).** Asked for parity with the web editor, then cut
   with the user to a notebook, not an authoring tool: capture an idea at rehearsal, finish it in the editor. Full
   parity (time signatures, the entry, fill bar and break as grids, split and merge, copy and paste, typed names)
   stays in the web editor: slow on a 240 px screen and most of the 15 KB of flash left, which the device-only work
   (the battery, the feel) also needs. (1, done 2026-10-29) **The HIT knob**: on the EDIT grid KNOB 3 is one knob for
   the hit and its level, off, ghost, soft, norm, hard (`ui_studio.c` HIT_NAME, hit_rank; turned to off the hit
   goes and an emptied step loses its lock, nudge and condition), KNOB 4 the ratchet (x1..x4; the grid had no
   ratchet); the SEQ layer with a step held has the same HIT knob in LEVEL's place (`steps_held_edit`). OCT- held
   with a key gives a ghost hit on the grid, OCT+ a hard one (the SEQ layer had it, the grid set NORM: `KB_OCTDN` in
   the lk_q entry, `grid_key(k, lvl)`); tapped alone, OCT- gives the cursor's hit a flam or takes it, OCT+ turns its
   mark (always, fill only, not in a fill: the song's per-hit marks, `drum_fonly` / `drum_fno`), the tap counted
   on the release when no key came meanwhile (`grid_oct_input`). The grid draws them: a black notch at the hit's
   left for a flam, an amber or red corner for the marks (ui_pages_test `live-grid`). (2, done 2026-10-29) SAVE held
   saves the song's header too: tempo, kit, swing, drum level and reverb as the knobs left them (`sng_pack_section`;
   before, the old header was copied, so a tempo set on LIVE never reached the song; the name and the swing grid
   stay as they were; song_test). (3, done 2026-10-29) **The SECTIONS screen** (EDIT tapped on LIVE; `ui_drummer.c`
   DV_SEC): the song's sections as LIVE's tiles, the one picked framed and named big with its steps, division, bars,
   meter and outro mark. The picked section is what the grid edits: stopped it goes into the drum track at once
   (`sections_pick`: `sng_apply`, not `pedal_section`, which would start the transport); a grid edited and not saved
   warns on the first move away and drops on the next within 3 s (`sng_same`: the drum track compared with the
   section as packed); playing, the pick cues for the section's end as LIVE's keys. KNOB 1 the section, KNOB 2 its
   length in bars (`sec_bar_steps`; 2026-11-08, asked: "I don't think it makes sense to have pattern lengths that are
   not multiple of a bar size", so the device and the editor's section length count bars, as the entry, fill and
   break do; its steps until then, and still when a bar is not whole steps at the division), KNOB 3 its division
   (`pattern_div_set`), KNOB 4 the tempo. SEL copies it after itself, ENV / LFO move it,

   OCT+ turns the outro mark, REC held takes it out (the hold ring says DELETE): `sng_edit(op, k)` in project.c
   packs the song with the drum track as the section playing (`sng_pack_section`), changes the image in place
   (`sng.c sng_image_edit`: memmove for the copy and the removal, three reversals for a move, one outro at most) and
   writes the slot (`sng_write`, shared with `sng_save_section`); then the drum track holds the section at its new
   place. On SONGS, EDIT on an empty USER slot makes a song there (`sng_new`: `sng_pack_new`, "SONG n" with the
   knobs' header and one section PART 1 from the drum track, `sng_pack_track` factored out of the section save) and
   loads it; on a row with a song it loads that song; either way SECTIONS opens. `memmove` added to libc.c (the
   firmware is freestanding). Checked: ui_pages_test (renders `sections`, `sections-new`, `hold-out-section`; the
   pick, the warning, the knobs, every edit and refusal, the new song, SAVE held, EDIT to the grid, HOME) and
   song_test (the image edits byte for byte, the refusals, a copy written and loaded again, `sng_same` on each kind
   of edit, the new song packed, checked and loaded). Flash: 567 020 of 581 564 B (14.5 KB left). To verify on
   hardware (nothing of 6e is on the unit yet): the HIT knob from off through hard and back, the ratchet, OCT taps
   and OCT held with a key on the grid (step 1); SAVE held then the song reloaded with the tempo set on LIVE (step
   2); EDIT tapped on LIVE, a section picked while stopped and while playing, SEL / ENV / LFO / OCT+ / REC held
   each followed by a power cycle (the song back as changed), a new song from an empty slot and its PART 1 (step
   3).
7. **Hardware.** Everything above on a real FM-1: the TRS jack, the cable type, the UART driver, the
   speaker. Before the first install: `sh tests/run_tests.sh` green (but for the known `fm1_alnk0_irq`
   budget failure, identical on untouched SLOOP 2.6), then SLOOP's installer page with `build/felucca.fwsc`.
   **Installed 2026-10-19** on the first unit: tests green, a full dump of the stock flash first (the soft
   key into the ROM, jl-uboot-tool; nothing of the unit's where the songs go), then `tools/fm1_install.py
   build/felucca.fwsc` from stock V15 in one go; the FM-1 enumerates as "Felucca MIDI 1" plus USB audio
   and answers `FM-1_900`. A reinstall of the same package started the loader from BackBeat (step 1 works)
   but the loader dropped off USB a quarter of the way in; nothing was written (equal sectors are skipped)
   and BackBeat started again: cause open. The procedure, and every way back: `docs/recovery.md`. **Played 2026-10-19 afternoon** (the user):
   the Ampero's MIDI OUT into the TRS jack over a plain stereo 3.5 mm cable (so Type A), two of the user's songs start to end, cued from the footswitches with fills and section changes, heard on the
   speaker and from the audio out into the Ampero. So the TRS jack, the cable type, the UART driver and the
   speaker are facts. Not yet tried on the unit: every other "verify on
   hardware" note above. **2026-10-22** (the user, Ampero firmware 1.6.5): CC 24 / 25 (next / previous) work; the
   Ampero sends a footswitch's messages the same on every press (an effect slot's switch too), CCs
   only (a PC from a patch change, up to six messages), a channel per message, a scene change sends no MIDI
   (`docs/ampero-setup.md`). **Corrected 2026-10-24** (the user; first written as "on the release, a held switch
   sends nothing"): switches 1..5 send on the press (foot down), 6 and 7 on the release (foot up), and 6 and 7 held
   longer than about 2 s send nothing. **2026-10-24** (the user): a patch change's PC loads the song on the unit. The FM-1 (SETUP > PEDAL > MIDI CLOCK IN TRS) and the web player on
   a tablet (through a TRS-to-MIDI adapter) both followed the Ampero's MIDI clock; its START / STOP not tried yet.
   **TRS to USB** (asked 2026-10-22, to replace a DIY TRS-to-USB MIDI bridge for the tablet that mirrors the FM-1):
   SETUP > MIDI 2 (LEARN until then) > TRS TO USB, off by default (the settings word's bit 28). On, midi_uart.c also
   queues every channel message and realtime byte from the jack for USB (usb.c `midi_thru_q`: its own ring, filled
   and emptied in the TIMER5 ISR; not SysEx, which would interleave with the editor's on the one cable, nor system
   common); the editor lists the FM-1's own port in MIDI in from (a listener, so its link keeps the port). On core 0:
   a few hundred bytes a second at most, not worth the second core (asked). 304 B of code. Tests: midi_uart_test,
   ui_pages_test. **Verified on the unit 2026-10-22** (the user): the tablet's player following the Ampero through the
   FM-1, ON and BRIDGE ONLY. **BRIDGE ONLY**
   (asked the same day): a third value (bits 28 and 29), passed on and not for the FM-1 (midi_uart.c returns after the
   thru: no pedal, song, clock or note from the jack); LIVE's state line says BRIDGE: PEDAL TO USB. Measured on the
   tablet (wireless adb, DevTools): the FM-1 to the page 1.6 ms, the clock even (sd 1.5 ms), the player locked to it
   within about 1 ms as heard; what was left was the screen's delay (the editor's Screen ahead, 50 ms by default).
   Installed the same day, BackBeat over BackBeat (`fm1_install.py`, no new dump): written to 100 %, `FM-1_900`
   (the loader drop of 2026-10-19 not seen again).
   **Tap tempo on the device** (asked 2026-10-22; GLO, then REC, considered first): the last black key, F#5, on the
   song screen taps the tempo (pedal.c pedal_tap, the pedal's CC 26), song loaded or not; its light flashes the tempo
   (ui_input.c tempo_led: PLAY's flash while playing, the count-in's clicks, free at G_BPM stopped). The other black
   keys keep their fills and the break. Tests: ui_pages_test. **Verified on the unit 2026-10-22** (the user): the taps
   and the light.
   **Screen off** (asked 2026-10-24, after the bridge's was verified on the unit the same day): SETUP > SCREEN > SCREEN
   OFF, NEVER (the default), 1, 5 or 15 MIN, the settings word's bits 30 and 31 (no older firmware wrote them). Stopped
   and untouched that long, the panel sleeps (DISPOFF, SLPIN) and the backlight goes dark too: PA2 is the backlight
   and the key matrix 595s' /OE, so the scan (fm1_input.h `fm1_dark`) drives it low only for its read, a 4 us settle,
   and high again; the LEDs go dark with it, but for that window. A song playing, a message, a button or key held
   keep it on; a button, key, knob or the pedal's channel wakes it, and the panel's press or turn that wakes it does
   nothing else until everything is let go (screen.c `scr_input`; Program Change and MIDI LEARN go on in the dark).
   Wakes a frame at a time: SLPOUT 120 ms after the SLPIN, a full redraw 120 ms later, DISPON. UBOOT and an update
   wake it at once. Image 568052 B. Tests: ui_pages_test (the row, the settings word; asleep after the time, woken by a
   button, a knob, the pedal, the waking press eaten; every UI test runs through scr_input / scr_poll). The target cost check's
   mix_block line re-based (tests/target_budget.txt says why: layout, no audio code). **Verified on the unit
   2026-10-24** (the user): it goes dark after the time set and wakes again.
   **Published 2026-10-24 as 0.9** (github.com/ForrestPanda/backbeat, the site on GitHub Pages): version
   `BACKBEAT 0.9` (1.0 once the rest is cleaned up), identity `FM-1_985`, its own (below; the package first
   published that morning answered SLOOP's `FM-1_900`). The docs made standalone for it:
   `docs/recovery.md` (the backup, the rescue screen, the ROM's download mode, the way back), with
   `tools/fm1_recover.py` and `tools/fm1_flash.sh` from the bridge project (MIT); the README opens with the tagline.
   **Its own identity, `FM-1_985`** (2026-10-24, for the Firmware Hub listing, which asks each firmware for an identity
   no other uses and the `9NN` form it can resume): SLOOP's `FM-1_900` is shared by some twenty firmwares in the hub's
   catalogue; 985 was claimed by none (the catalogue's `ident` patterns, the catch-all `FM-1_\d{3,8}` aside), and
   92x (SLOOP 2.x release builds) and 96x (Shine On's 963x) were left alone. build.py's PRODUCT, also the loader's
   (`ota-FM-1_985`, passed in); `--release` no longer maps X.Y to `FM-1_9XY`. The USB names stay "Felucca": every
   installer (the hub's, the editors', M-VAVE's way back) finds the FM-1 under them. **Installed on the unit
   2026-10-24** over 0.9 (`fm1_safe_install.sh --no-dump`): written to 100 %, `--info` reports `FM-1_985`, the port
   still "Felucca MIDI 1". **Left and back the same day**: V15 (M-VAVE's `FM-1.fwsc`) installed from 985, `FM-1_015`;
   then the site's `backbeat-0.9.fwsc` (the 985 package) from V15, `FM-1_985` again, both written to 100 %. To verify
   on hardware: an install unplugged while writing and resumed (the hub's last check).
   **0.9.1 (2026-10-30)**: version `BACKBEAT 0.9.1`, the package `backbeat-0.9.1.fwsc`, **identity `FM-1_988`**: the
   user found the unit listed as Loom on thefirmwarehub.com; Loom FM-1 (Co-oscillator) has shipped `FM-1_985` since
   2026-10-18, six days before BackBeat took it, and fm1-site lists a second firmware on it. 988 is in none of the
   three catalogues (thefirmwarehub.com/catalog.json's `ident` patterns, cicloid/awesome-fm-1's mooring and
   ocean/fm1-site's bootloader check, read 2026-10-30; the other free 9NN were 922, 923, 929, 962, 963, 965, 967,
   968, 984) and no hub pattern but the catch-all matches it. `fmhub.json` at the root is what the hub reads from a
   listed repository (the text, the kinds, the editor and installer links); the listing itself is the hub's. The
   panel diagram (the user, 2026-10-30: "an FM1 diagram with the function of the keys/buttons"): `tools/gen_panel.py`
   draws the FM-1 after the emulator's geometry with every control's LIVE role on it and the other screens' roles in
   four columns, `assets/panel/backbeat-panel.svg` (and .png), in the README before the button table, in the editor as
   its Cheat sheet tab (under Device; the one-file editor carries the SVG as a data URI) and on the site as
   `webapp/cheatsheet/` (the hub's "cheat" link in fmhub.json). What
   changed since 0.9 is in `CHANGELOG.md` at the root (the firmware and the website apart), rendered by
   `web/make_site.py` as the site's `webapp/changelog/` and linked from the installer and the editor.
   **0.9.2 (2026-10-30)**: version `BACKBEAT 0.9.2`, the package `backbeat-0.9.2.fwsc`, identity `FM-1_988` still:
   the two kinds of fill (the fill bar whole from the next bar line), the bar-line race (`bar_in_doubt`), and the
   editor's marks-or-fill-bar rule, the selected bars on the section's grid and the label row (all below and in the
   changelog). The release build no longer appends ` BETA` to the version (the 0.9.1 package says `BACKBEAT 0.9.1
   BETA` on the device, the docs 0.9.1; `tools/build.py`). **0.9.3 (2026-11-01)**: version `BACKBEAT 0.9.3`, the
   package `backbeat-0.9.3.fwsc`, identity `FM-1_988` still: KNOB 2 scrolls the songs on LIVE, F#4, G#4, A#4 "on
   the next bar", the pairs (C#4 and D#4 the break, C#5 and D#5 the ending), and the editor's reconnect (a device
   gone away waited for and connected again by itself, in Firefox too; the keys and the reconnect are in 7 and the
   note on the editor above). The panel drawing says 0.9.3. **0.9.4 (2026-11-06)**: version `BACKBEAT 0.9.4`, the
   package `backbeat-0.9.4.fwsc`, identity `FM-1_988` still: the kit's sound without more samples (item 9, KIT PAN on
   DRUMS 2), the notes on a song and its sections with "@n" for a section's name (item 10), OCT- / OCT+ tapped as PREV /
   NEXT and ENV for NOTES; the editor's Song tab with the notes and their preview, its player's state line. A song with
   notes needs this firmware. The panel drawing says 0.9.4. **Verified on the first unit by the user, 2026-11-06**: the
   kit's sound, KIT PAN, the notes and "@n" on LIVE and NOTES, OCT- / OCT+ as PREV / NEXT, ENV for NOTES.
   **0.9.5 (2026-11-11)**: version `BACKBEAT 0.9.5`, the package `backbeat-0.9.5.fwsc`, identity `FM-1_988` still: a
   tempo per section (item 11), the fill at the section's end on CC 21 value 2 and A#3 (item 12), 255 steps a pattern,
   a fill bar, an entry and a break with the autosave as DRM2 and the editor protocol v12 (item 13), a section's
   length in bars, the swing kept when the division changes, the bar-big layout without the beat, the battery reading
   unfrozen and its icon on LIVE, SNARE2 as the Red Zeppelin's Porkpie snare, and SLOOP 2.8.5's second flash part
   (the UC25HQ80). A song with a section's tempo or past 64 steps needs this firmware; the first autosave writes DRM2,
   which 0.9.4 does not read. The panel drawing says 0.9.5. **Run on the first unit by the user the same day, 2026-11-11:
   "everything working correctly"** (the items' "verify on hardware" lists stand as what was exercised).
   **0.9.6 (2026-11-19)**: version `BACKBEAT 0.9.6`, the package `backbeat-0.9.6.fwsc`, identity `FM-1_988` still: a
   change on the next bar (CC 27, the F#4 / G#4 / A#4 keys, OCT+ held) wins over a fill, the fill dropped; the bar
   count follows what plays, FILL, ENTRY or BREAK n / m with their own bars (item 14); the battery on the song's row
   with USB under it; the editor's player the same. No format change: a 0.9.5 unit reads every song and project this
   one writes. The panel drawing says 0.9.6. **Each change run on the first unit by the user before the release**
   (2026-11-12 "tested and it works", 2026-11-13 "perfect working correctly"); the release build differs from those
   builds in its version string only.
   **0.9.7 (2026-12-31)**: version `BACKBEAT 0.9.7`, the package `backbeat-0.9.7.fwsc`, identity `FM-1_988` still:
   the ARRANGEMENT mode with the go (CC 29) and the fills inside a part (songs with an arrangement in the song
   format's new field; an older firmware loops their sections), SETUP > AUDIO > USB HOST kept across power-off,
   SETUP > CLOCK's WHOLE BPM and its trim, a fill playing out its bar under CC 27 and the ending taking the section
   cued; the importer writes the arrangement; the editor's and the installer's "not found" name USB HOST. **Each
   run on the first unit by the user before the release** (2026-11-22, 2026-11-28, and 2026-12-31: "arrangement
   mode is working correctly", "midi messages are working now", "it's working correctly" of the build with USB HOST
   kept); the release build differs from that last build in its version string only.
8. **More flash for the kit (proposed 2026-10-29, not started).** The user asked whether the samples could be
   compressed and loaded into RAM for better sound, since RAM is free and flash is not. Measured that day: the kit is
   IMA ADPCM, 4 bits a sample at 22 kHz (11 KB a second; 399 478 B, 36 s), played in place from the memory-mapped
   flash (`samples.c` indexes `SMP_DATA` directly), so a RAM copy frees nothing by itself; ADPCM barely compresses
   further (zlib 9: 335 045 B, xz: 310 212 B, 16 to 22 %); and the app's free RAM (about 37 KB of the static area
   and 150 KB of the pool, 187 KB) holds 17 s of ADPCM or 4 s of 16-bit PCM, under half the kit. A perceptual codec
   would be the lever for quality per byte, but twelve voices of it per sample are beyond this core and decoding
   once at load lands on the RAM limit. So: not RAM. **The room is the data region**: the user sample slots USR3
   (0xC8000..0xDBFFF) and USR4 (0xE7000..0xFAFFF), 80 KB each, which user kits already play from in place
   (`SMP_USER_XIP`, `usr_zone` rebased onto `SMP_DATA`), plus the holes (0xC4000..0xC7FFF, 0xDC000..0xDFFFF,
   0xE5000..0xE6FFF). The factory kit spilling into the two slots gives about 160 KB, 15 s more ADPCM, at the cost
   of the user's own kit pair (their call; `tools/mkkit.py` and the editor's kit upload would go, or keep one slot).
   The build: `tools/gen_samples.py` emits the set REAL in two parts, the first in the image, the second as a slot
   image (the FSMP header, zones with offsets) written by the installer or by `tools/fm1_sample_upload.py` with the
   package; `samples.c` rebases the second part's zones as a user slot's; the fit in `tools/gen_realkit.py`
   (`realkit.json` budget 412000) raised by what the slots hold, minus the headers. Three ways to spend the 15 s,
   to pick after listening to the kit on the unit (what 22 kHz ADPCM hurts most is the top octave of the hats and
   cymbals, and the hiss on long tails): (a) the hats and cymbals at 44 kHz (`realkit.json` per-lane rate; the
   closed hat, open hat, ride and crash lanes are about 7 s, so 7 s more); (b) a second velocity layer or
   round-robin takes on the snare and the hats (the machine-gun on 16th hats is what a listener hears first);
   (c) longer crash and ride tails (3.2 and 2.0 s now, cut with a fade). The host renders (`tests/golden.txt`)
   change with any of them: `GOLDEN_UPDATE=1`, reviewed by ear. Verify on hardware: a slot image survives a
   song save next to it (the slots and the songs are different sectors), and the install order (the package first,
   the slot image after: the kit must not reference the slot before it is written, so `samples.c` falls back to the
   first part's zones when the FSMP magic is missing).
9. **The kit's sound without a byte more of samples (2026-11-01, done; `docs/kits.md`, the 2026-11-01 note).** The
   user asked to go over the resources and how the kit could sound better; of the options, the four free of flash:
   pre-emphasis in the recipe against the device's interpolation roll-off (`preemph_db`), a beam-search ADPCM encoder
   for the built-in set (+1.5 to 2 dB on the cymbal tails), stand-in layers for the one-take lanes (the hats' machine
   gun), the pitch jitter with HUMANIZE, and a pan per lane (a drummer's view, every sampled kit). Not taken yet, from
   the same review: a better interpolation filter in `drums_mix` (the images of the 2x lanes; 2 multiplies a voice
   sample), bake-time EQ and compression per lane, a block codec with a per-block shift in place of IMA (quieter tails
   at the same bytes), and item 8 above. Heard on the unit with 0.9.4 (the user, 2026-11-06: verified); the cap and
   the pans are recipe numbers.
   2026-11-02, after the user listened: the 6 dB render "noisier" than 0.9.3 (not the ADPCM noise, which fell: the
   cymbals' top against their body, the hiss and the images with it), the cap set to 3 dB from an A/B at 0, 3 and 6
   (`build/host/compare.html`); the pans liked, the kick expected in the middle (it is: the hats on the same beats lean
   left), so SETUP > DRUMS 2 > KIT PAN: OFF, DRUMMER (the default), AUDIENCE (the mirror); drums.c `drum_kpan`, kept in the
   settings word (panel.c, bits 17..18 as the value plus one: a word from 0.9.3 reads DRUMMER). Image 564108 B. It was
   DRUMS' fifth row at first: the user, 2026-11-03, "the device only displays four rows per menu" (a row is 48 px of
   the 219 under the head: the fifth drew off the panel), so its own section, DRUMS 2, as MIDI 2 and TEXTURE 2; the
   host test checks no section has more than four rows.
10. **Notes on a song and its sections (2026-11-02, done).** Asked: "a way to add text to the song section, or maybe
   to the song as a whole so that I can register notes about how to play the song. things like on 3rd time bridge
   happens a bar earlier", to remember how the song is organised on the Ampero 2 Stage; asked whether the device had
   room (it has: a song's 4 KB sector holds 3800 B and the example songs pack to 540..850 B; the code 17 KB; no RAM,
   the text read in place from flash as the names are), then "let's add the help text to the device as well then I
   think oct- on the home page would be nice". JSON `"notes"` on the song and on a section: free text, Latin-1, up to
   255 bytes each (`fm1_song.py note_bytes`, the editor's `SNG.noteBytes`, byte for byte the same: newlines kept,
   trailing blanks dropped). Packed (sng.c): a section's note is its last block (flag bit 4, `SNG_F_NOTE`: a length
   byte, the text), so the device's own copy, move and delete of sections carry it and the pack-back keeps it (on a
   new grid too); the song's note follows the last section (the header's flag bit 1, `SNG_H_NOTE`), where the image
   edits' memmoves carry it as well. `sng_check` 7 (a section's note not meeting its size) and 8 (the song's past
   the end); a firmware before this refuses a song with notes (check 6: bytes left over), and this one reads older
   songs as before. On the device: LIVE's state line shows the section's first line, dim, while nothing else is
   announced (the song's when the section has none; `live_state`, `sng_note`, `cut_text`); OCT- on LIVE opens NOTES
   (`DV_NOTE`, `notes_draw`: the section's note under its name, the song's under the song's, word-wrapped in the
   small font, 12 lines, KNOB 1 scrolls, drawn in two strips as the canvas is 240 x 124 at most), OCT- again or HOME
   back. KNOB 2 and PRESETS on NOTES turn the sections to read (2026-11-04, asked: "make the knob2 and preset knob
   scroll through the song sections"; there they were the songs and the kit, as on LIVE): `note_sec`, -1 the section
   playing (the screen opens on it and follows it; after a turn it stays until OCT- again, a load or the section
   gone), the title its number and name, "no note" under it when it has none, so the knob is seen to move; what
   plays is untouched (SECTIONS' KNOB 1 is the one that cues), the song and the kit too; ALGORITHM scrolls the
   lines as KNOB 1 (asked next: "make the algorithm scroll the page itself like knob1 does"). Then, the same day,
   "make oct- / oct+ in live mode cue the previous and the next section": OCT- and OCT+ tapped are PREV and NEXT on
   LIVE and on NOTES (`oct_t`, `oct_used`: the release within 400 ms with no key meanwhile, so OCT+ held with a white
   key stays "on the next bar"), NOTES moved to ENV (the user, asked where: "env opens the notes, but lfo loses the
   next section"), LFO nothing with a song and the keys' other page with none; SONGS and SECTIONS keep their ENV /
   LFO / OCT+. ui_pages_test: the taps, a half-second hold let go (no cue), the hold with a key (next bar, no cue on
   the release), LFO idle, ENV with no song (render `live-nosong-notes`). The editor's player follows the device's
   state line (2026-11-04, asked: "update the UI to show the section note in one line similar to the device"):
   `playLiveDraw` puts the section's note's first line (the song's when it has none), dim and cut with an ellipsis,
   where NEXT / FILL / ENDING go while nothing is announced; test_web checks it. The editor's Song tab: a Song notes field and a Section notes field (kept through the section editor's
   normalisation and the undo history, read back from the device). Tests: song_test (lengths and flags refused, read,
   kept through the pack-back on a new grid, through DUP, RIGHT and DEL), ui_pages_test (the state line, NOTES open,
   scrolled, closed; renders `live-note`, `live-notes`, `live-big-note`), test_web (parity with `fm1_song.py` on
   `tests/example-song.json`, which carries notes now; the refusals; the editor keeps them). Cheat sheet and README.
   **"@n" in a note is section n's name (2026-11-06**, the user: "would it make sense in the notes to use some sort of
   shorthand for the sections names like "@1" "@2"? displayed text would print the section names"; answered yes, by
   number as the pedal and SECTIONS name them, expanded when shown so the text follows a rename, and the editor must
   renumber them when its section list changes, else a cue points at the wrong section; "yes, let's try it that
   way"). `sng_note` replaces "@" and a number from 1 to the count, ended by a non-digit, with that section's name as
   it copies the text out (so LIVE's line and NOTES show the name; anything else, "@0", "@9" of five, "@" alone, as
   typed); the packed note keeps the "@n". The editor: `SNG.noteShow` the same rule for the player's state line,
   `SED.renum` rewrites the song's and the sections' notes on Duplicate, New section, Split (the ones after move up),
   Merge (the second's number becomes the first's) and Delete (the gone section's reference becomes its name, as text).
   Known limit: the device's own SECTIONS edits (DUP, LEFT / RIGHT, DEL) move the numbers and leave the text as
   typed, as the notebook they are (song_test shows "@2" naming the copy after them). Tests: song_test (the
   expansion and its edge cases, through the pack-back and the image edits, a name cut to the room), test_web
   (noteShow, renum's four shapes, the five handlers call it, the player uses noteShow). The Song tab's help says it.
   Then "add a preview button or window so that I can validate quickly the numbers are correct": `sedNotePrev`, a
   line under each notes field while the note has an "@", the note as the device shows it, each name in colour with
   its "@n" as the tooltip, an "@n" naming no section struck in red; refreshed on input and on a render (so a
   Duplicate or Delete shows the renumbering at once). The user's own songs' notes were rewritten with "@n" the same
   day (their folder, outside this repo; a name standing for several sections, or a repeated name, resolved in the
   song's order).
11. **A tempo per section (2026-11-07, done; on the unit with 0.9.5, 2026-11-11, the user: working).** Asked: "support for different bpms per section".
   A section may carry its own tempo; one without plays at the song's. JSON `"bpm"` on a section (40..240;
   `fm1_song.py`, the editor's `SNG.pack`, byte for byte the same). Packed (sng.c): one byte in the section's tail,
   flag bit 5 (`SNG_F_BPM`), after the break and before the note, so the device's copy, move and delete of sections
   carry it and the pack-back keeps it, on a new grid too (the tempo and the note are copied together after the
   re-gridded blocks); `sng_check` 7 when out of range. A firmware before this refuses a song with one (check 6:
   bytes left over), as with the notes, and this one reads older songs as before. **When it takes effect**
   (`sng_tempo`, called by `sng_apply` as the section lands, on the bar, and by `pedal_section_to` when a section is
   cued from stopped, so the count-in clicks at it and LIVE shows it): the section's own when it has one; the song's
   back when it has none and the one before had its own; else nothing, so a song without any keeps today's behaviour,
   the tempo set on LIVE going on through the sections. The song's tempo is kept meanwhile as the knob left it
   (`sng.bpm` is refreshed from `G_BPM` as a section with its own lands from one without), so a tempo nudged on LIVE
   in a verse is not lost through a bridge with its own. `sng.secbpm` says the tempo heard is the section's own:
   KNOB 1, SELECT and the tap then move that one (LIVE's "bpm" label amber, `sng_sec_tempo`; the SECTIONS tiles show
   a section's own tempo where the meter goes, amber, after "end"), `sng_same` counts a moved one as an edit (not
   under a MIDI clock, whose tempo is the master's), and SAVE held writes it into the section and the song's into the
   header (`sng_pack_section`, `sng_pack_knobs`); a section's own tempo moved and not saved is gone with the next
   landing, as its unsaved hits would be. A song loaded while playing: `sng_globals` with its first section clears
   `secbpm`, then that section's own over it. Not on the device: setting or clearing a section's own tempo (the
   editor's; a SECTIONS-screen action would cost a row and a flag toggle, cheap if asked for). The editor
   (`PLAY.tempo`, `secBpm`, `songBpm`: the same rules; the section editor's BPM box next to the time, the song's tempo
   as its placeholder and in the tooltip, `sedBpmLive` into the player at once while that section plays; the player's
   BPM label amber with a tooltip, the tiles' small text) and the importers (`gp2song.py`: `Bar.bpm`, the tempo in
   force at the bar's start; a change on a section's first bar is the section's own; one inside a section counts
   from its next bar and so reaches the next section whose first bar it is in force at, and the duplicate check
   tells sections apart by it; MIDI set-tempo events, Guitar Pro's mix-table tempo on a beat; they said a tempo
   change was ignored). Tests: song_test.c (slot 12: the check, the landing and the restore, the knob's save where it
   came from, the count-in, the pack-back on a new grid, the image edits), test_web.mjs (the parity with the tool,
   the player's switches, the loaded song, the count-in, the box and the label), midi2song_test.py and
   gp2song_test.py (the outro's own tempo from a change on its first bar; a change inside the chorus not a section's).
   Verify on hardware: a song with a bridge at another tempo, the switch on the bar, the knob's save, the label.

12. **The fill at the section's end (CC 21 value 2; 2026-11-08, done; on the unit with 0.9.5, 2026-11-11, the user: working).** Asked: "I feel the
   need to have an option to play the fill after section runs through, maybe CC 21 2". Since 2026-10-30 a fill bar of
   its own plays whole from the next bar line and the pattern restarts after it, which cuts a 4-bar phrase short
   when the fill is asked in its second bar. Value 2 places the fill bar on the section's last bars instead (as many
   as it has), so the phrase plays through, the fill ends with the section, and the pattern is at its top after it
   (the restart after a fill bar lands on the same bar line) or the section asked for lands there, as CC 20 would.
   `pedal_fill_req(PF_END)` set `pedal_fill_wait` to the bar lines to the fill's first bar (`live_sec_bars` minus
   `fb_bars` minus the bar the section is in; the next day's note below moves the fill after the end); `live_block` already counted that variable down, so nothing changed
   there, and LIVE says FILL AT THE END while it is more than a bar line away (`live_state`). Asked once those bars
   have begun (the fill could not end with the section), or in a section without a fill bar of its own (fill mode
   runs to the section's end anyway, the marks where they sit): as a plain press. A section cued before
   or after lands at the fill's end, the section's end; the ending's stop too. The editor's player:
   `PLAY.fillNext(st, "end")`, the same rule; a fifth button on the fill row, the key `g`, `PEDALIN` decodes CC 21 2 and says FILL AT THE END,
   the state line too; the Pedal card's table lists it. Tests: song_test.c (slot 13, a 4-bar section with a 1-bar fill
   bar: asked in bar 0 it waits three bar lines, the fill on bar 3, the pattern from its top; a section cued lands
   after it; asked in bar 3, as a plain press; the ending's stop after it; the 2-bar VERSE and a section without a
   fill bar), test_web.mjs (the same in the player, the decoder, the markup). Verify on hardware: a 4-bar section
   with a fill bar, CC 21 2 pressed in its first bar: the fill on the fourth, the phrase whole, the label.
   **After the end, not on the last bars (2026-11-09).** The user: "if fill at end of section is pressed well before
   the end, the fill happens before the section reaches its end", and when the fill was moved to the pattern's last
   bar after an entry: "the fill should happen after the section reaches its end, it seems it's replacing its last few
   bars". So value 2 is now: the section plays through to its end, then its fill bar, whole, as extra bars, then the
   pattern from its top (the restart after a fill bar) or the section cued. `pedal_fill_req(PF_END)` sets
   `pedal_fill_wait` to the bar lines to the section's end: the pattern's bars (`sng_bars(live_sec)`) minus the bar
   it is in, plus the entry's or break's bars left while one plays (the first version counted the entry's bars as the
   section's, `live_sec_bars`, and put the fill on the entry's last bar). In the last bar that is one bar line, a
   plain press. The ending's stop (`live_block`) now waits for a fill that starts on its bar line, as it did for one
   pending (`!pedal_fill && !pedal_fill_wait` beside `fill_over`). **Without a fill bar of its own** (the fill in the
   marks), value 2 was a plain press, fill mode from now; the user the same day: "if the section does not have fill
   bars (they are embedded) CC 21 2 behaves the same as CC 21 1": so it is value 1 then, the whole next bar, fill mode
   from the next bar line to the section's end (`pedal_fill_req`: `mode != PF_NOW` sets the press in the last beat;
   `PLAY.fillNext`: `next` truthy). The player the same (`PLAY.secBars`, `st.ebB`,
   `PLAY.bar`). **The device's key**: A#3 on LIVE is this fill (asked the same day: "make the fill keys A#2? behave as
   the third option for fills"; the key's name on the panel is A#3, the first octave's third black key; it was F#3's
   twin), so F#3, G#3, A#3 are the fill now, on the next bar, after the end. Tests: song_test.c (slot 13: asked in bar
   0 of 4, four bar lines, the fill on a fifth bar, the pattern from its top; a section cued lands after it; asked in
   bar 3, one; the ending's stop after the fill; the 2-bar VERSE; slot 14: FOUR with a 2-bar entry, asked in the
   entry's first bar, six, the entry whole; in its last, five, a section cued after the fill), test_web.mjs (the same
   in the player), ui_pages_test.c (A#3). Verify on hardware: a 4-bar section with a fill bar, A#3 (or CC 21 2) in its
   first bar: the four bars through, the fill as a fifth, the pattern from its top; the same with an entry.

13. **255 steps a pattern (2026-11-08, done; on the unit with 0.9.5, 2026-11-11, the user: working).** Asked: "if a section contains no fills no
   entry, not break can we make it longer than 64 steps? essentially having the combined steps of fills, entry, break
   pattern a bucket that can be distributed between each", then "let's make it possible to use 255 steps". Not a
   pool: `NSTEP` (core.h) went from 64 to 255, the song format's length byte, for each of the four buffers (the
   pattern, the fill bar, the entry and the break). A pool would have put an offset under every step index in the
   sequencer, the editor and the format for the same RAM; 255 each costs 10.3 KB of static RAM, which drums only had
   freed (73776 of 98304 B after it, 63184 before). With it the pattern's bars and the fill bar's, entry's and break's go to what
   255 steps hold (15 bars at 1/16 in 4/4, 31 at 1/8, 7 at 1/32, 18 at 7/8, `SED.ebMax`); the division change (5b)
   refuses past 255 (the screen says DIV: TOO MANY STEPS); the song format did not change (sng.c always read the
   length as a byte; a 0.9.4 unit refuses a song with a section past 64 steps at the check, "not a song", as it
   refuses the tempo byte, so such a song wants this firmware), nor the sound (`tests/golden.txt` untouched).
   **The autosave** is format DRM2 (project.c: the drum track of NSTEP steps, `proj_trk_t`); DRM1 (the 64-step
   layout, every unit's autosave before this version), FUN6, FUN5 and FUN4 are read and converted (`proj_trk64_t`
   frozen at 64 steps), so the working project comes back after the update and the first autosave then writes DRM2.
   An older firmware does not read DRM2: after a downgrade the project starts plain (the songs are not touched, they
   have their own slots). A project still fits a sector (3840 B payload): the track is 255 steps of 10 B, 255 nudge
   and condition bytes, 64 locks, about 3.2 KB with the globals. **The editor protocol is v12** (`web/EDITOR_PROTOCOL.md`):
   a 7-bit SysEx byte cannot hold a step past 127, so `DRUM_STEP`, `STEP_CHANGED`, `LOCK_GET` / `LOCK_SET`,
   `MICRO_SET` and `FILL_SET` carry the step as two bytes (low 7 bits first), INFO's NSTEP byte holds the low 7 bits
   and a byte after the protocol version the high ones, `MICRO_GET` sends NSTEP bytes and `FILL_GET` 64 packed bytes;
   `STEP_GET` / `STEP_SET` / `TRACK_STEP`, kept for older tools, keep one byte (steps 0..127). The editor speaks v12
   only, as it spoke v11 only: a unit on 0.9.4 or before is refused after INFO until it is updated (the Song tab and
   the player need no device). **The device**: SEQ and GRID show 16 steps a page as before; the first four black keys
   pick a page within the current group of 64 steps (ui_layers.c, ui_studio.c `PG`), OCT- / OCT+ walk all the pages,
   and the overview strip (ui_draw.c `graph_steps`) shows the 64 steps around the playhead or the cursor. The
   backup's working project object is DRM2 (the editor lists DRM2 with the formats a restore may hold). Tests:
   project_test.c (DRM2 written and read back, DRM1 to DRM2 with the pattern, nudges, conditions and locks, a lock on
   step 254 kept by apply), seq2_test.c (a lock on step 255 refused), song_test.c (a 255-step fill bar re-gridded to
   1/32 keeps the 7 bars that fit, a 128-step pattern refuses 1/32), ui_pages_test.c (KNOB 2 in bars, 128 steps at
   1/16 to 1/8 and the refusal at 1/32), song_bars_test.py (an entry of 16 bars refused, 15 taken), test_web.mjs (the
   v12 encodings against the mock, 255 in the section editor, merge and setDiv limits, the backup's DRM2).
   **Verify on hardware**: the update over a 0.9.4 working project (the pattern as it was after the first boot, then
   a power cycle after an edit: DRM2 written and read), a 128-step pattern (the SEQ pages: black keys within the
   group, OCT- / OCT+ across it, the strip following the playhead), the editor's grid at 255 steps with locks past
   step 127 (LOCK_GET's two-byte steps), a song with a 15-bar entry and a 7-bar fill bar played from the pedal.
14. **The bar count follows what plays (2026-11-12, done; run on the unit by the user 2026-11-13, "perfect working correctly").** Asked: "update the UI to reflect
   the bar count depending on the number of bars in the current section/entry/fill/break ... I don't think the count
   follows the fill number of bars for the standalone bars case". Until now LIVE counted the section's pattern bars
   throughout: through a 2-bar fill bar of its own asked in bar 3 of 4 it read BAR 4 / 4, then BAR 1 / 4 while the
   fill still played (the sequencer's count goes on underneath, for the pedal); an entry or break already counted
   its own bars (`live_sec_bars`) but said BAR. Now `seq.c live_bar_now` gives the screen the bar and what it is a
   bar of: a fill playing the section's fill bar of its own counts that phrase's bars (`fb_bars`, from
   `pedal_fill_bars` left), an entry or break its bars, else the pattern's; and the label names it, BAR, FILL (the
   fill's colour), ENTRY or BREAK (white), in both layouts (the tiles: "FILL 2 / 2" where "BAR n / m" was; the bar
   big: the digits, the word at the right where COUNT goes). A fill without a fill bar of its own is the section's
   own bars with the marks where the writer put them, so it keeps the pattern's count and the state line says FILL,
   as before. The progress bar and its ticks follow the bars counted. `eb_brk` (seq.c, set in `sng_eb`) records
   whether the phrase playing is the break: a section with no break written plays its entry as its break, and the
   screen says BREAK. The editor's player does the same (`PLAY.barLabel`; the event carries `ebB`, `ebBrk`,
   `fillBars`). Tests: song_test.c (FILL 1 / 2 and 2 / 2 through a 2-bar fill bar, ENTRY 2 / 4, BAR 1 / 3 after
   it, BREAK 1 / 4), ui_pages_test.c (live-fill, live-big-fill, live-entry, live-big-break rendered),
   test_web.mjs (the label on each case, the event's fields). The sound did not change (golden renders
   unchanged). Verified on the unit by the user 2026-11-13, with the battery moved to the song's row the same day
   (the LIVE header: the battery left of the transport, USB under it).


The fork is **rebased** onto SLOOP upstream as it moves
 (2026-10-12: its editor and installer as an app
that works without internet; the offline copy keeps the importer and the kit too), so `git log
upstream/main..HEAD` is exactly the fork's own work: `git fetch upstream && git rebase upstream/main`.
`rerere` is on in the repository (`git config rerere.enabled`), so a conflict resolved once is replayed
on any later commit that hits the same hunk. In practice a conflict comes once per file region (the
commit that first rewrote it), not once per commit: the README, which the fork replaced whole, is taken
as the fork's (`git checkout --theirs README.md`); `web/editor.html` has not conflicted so far, since
upstream's additions sit at its head and tail and the fork's in the middle. The fork's own files are
listed in the README. Since the drums-only work (2026-10-14) the fork no longer follows upstream: SLOOP's synth
side, most of its editor and its project format are gone here, so a rebase would conflict everywhere. A fix
upstream to what is shared (the drum track, the sequencer, storage, USB) is ported by hand, cherry-picked
where it applies.

## Flash budget

Audit of the 2.6 + M3 image (nm, 2026-10-11): `.text` 569800 B, of which the sampled instrument sets and
the acoustic kit (`SMP_DATA`) 303054 B, the UI with font and icons about 70 KB, the punch FX code about
10 KB (its 64 KB ring is RAM), the sequencer, project and storage code about 45 KB, the editor 19 KB, USB
MIDI and OTA 17 KB, and all twelve synth engines together under 30 KB. Dropping engines gains little;
the only big lever is `SMP_DATA`, and the acoustic kit is in it.

| Item | Size |
| --- | --- |
| Flash, total | 1 MB |
| App area (0x04000..0x93000) | about 572 KB |
| App slot (`tools/fm1pkg_make.py` APP_SLOT, `firmware/app.ld` XIP) | 581564 B |
| SLOOP 2.6 image, and this fork after milestone 3, after the fills by mark and the two layers, with the count-in, with SNG2 and the meter, with the song screen | 573052 B, 575660 B, 578532 B, 579440 B, 579876 B, 581448 B: 116 B left |
| Drums only (2026-10-14, `docs/drums-only.md`): the sampled instrument sets, punch FX, SLICER, live recording, the synth parts, engines, presets and FM6, three of the four tracks | 248780 B: **332784 B left** |
| Static RAM (.data + .bss) / the pool, drums only | 64672 of 98304 B / 200124 of 344064 B |
| After the UI redesign (2026-10-14, 6c: LIVE, SONGS, SETUP, the section save; the visualiser out) | 244556 B: **337008 B left**; static RAM 57664 B, the pool 194620 B |
| With the layered kit MULDJORD (2026-10-14: 289642 B of ADPCM, set REAL; 12 drum voices) | 541192 B: **40372 B left**; static RAM 59408 B |
| The five GM-sampled kits (ACOUSTIC, DEEP, TIGHT, BRIGHT, DUST: the CC0 kit as set PERC, 86144 B of ADPCM) gone, 2026-10-15 evening: nobody played them since the grooves went on MULDJORD; every kit number 5 lower (808 is 0, MULDJORD 41) | 471360 B: **110204 B left**, spent on MULDJORD's crash (below) |
| MULDJORD's crash (two takes, 3.2 s) and the snare, open hat and ride at their recipe lengths, 2026-10-15 evening: 385288 B of ADPCM (`tools/realkit.json` budget 412000); round-robin hats from the Muldjord hi-hat tried and reverted (the user prefers Black Pearl's) | 549360 B: **32204 B left** |
| With entries and breaks (CC 28, 2026-10-18; the flams and the fills to the section's end before it) | 550984 B: **30580 B left**; static RAM 61312 B |
| The ride 2.0 s (399478 B of ADPCM), the voice pick (at most four of a note, the quietest given way) and SETUP > LOAD, 2026-10-22 | 566616 B: **14948 B left**; static RAM 61344 B |
| SLOOP 2.7 to 2.8.4 looked through (2026-10-30, below): the mix rounded, the rescue key, the clock's mean tempo, the knobs' acceleration, MIDI CLOCK OUT, the crash screen's stack and the stacks painted; then the non-audio functions compiled for size (`UI_SMALL`, clang minsize, SLOOP 2.7's) | 568460 B with the changes, **563116 B** with UI_SMALL: **18448 B left**; static RAM 61568 B |
| 255 steps a pattern, a fill bar, an entry and a break (2026-11-08, item 13: the four step buffers, the DRM2 autosave, protocol 12; the tempo per section, CC 21 2 and the bars on KNOB 2 of the same days before it), then the swing kept across the grids (seq.c `rediv_map`, 5b) | 568484 B then 569380 B: **12184 B left**; static RAM 73776 B (10.6 KB more than the row below: the four step buffers at 255 steps and the project's staging) then 74544 B (the map and its errors) |
| 0.9.3, then the kit's sound without more samples (2026-11-01, `docs/kits.md`): the stand-in layers, the pitch jitter, a pan per lane (the pre-emphasis and the encoder change no byte count) | 563320 B, 563912 B, 564108 B (KIT PAN), then 565620 B (the notes, 2026-11-02), 565628 B (DRUMS 2, 2026-11-03), 566004 B then 566020 B (NOTES' sections, 2026-11-04), 566404 B (OCT- / OCT+ PREV / NEXT, ENV NOTES, the same day), 566564 B ("@n" in the notes, 2026-11-06): **15000 B left**; static RAM 63184 B (the NOTES screen's text, 512 B) |
| SETUP > AUDIO > USB HOST (2026-12-31, Melodee's host code; its main-loop side `UI_SMALL`) | 578368 B (574380 B before it, with the arrangement mode), 578832 B with the row saying how far the search got and the setting kept: **2732 B left**; static RAM 74800 B |
| Data region (0x93000..0xE0000): projects, the user sample slots of 80 KB (USR1 and USR2 now hold the songs: USR3 and USR4 are the user's; free: 0xC4000..0xC7FFF, the old user preset banks 0xDC000..0xDFFFF, the FM6 bank 0xE5000..0xE6FFF, 0xFB000) | about 308 KB |
| Songs 1..8 (0xA0000..0xAFFFF, A/B) and the pedal settings (0xB0000 / 0xB1000); songs 9..16 (0xB4000..0xC3FFF, A/B, since 2026-10-14) | 72 KB of USR1's 80 KB, 64 KB of USR2's; the kit pair USR3+4 stays the user's |
| ADPCM sample audio | about 11 KB per second (mono 22 kHz, 4 bit) |

So a general-MIDI-grade kit with many velocity layers does not fit. A drums-only firmware that
reclaims the synth engines, effects and sampled instrument sets, plus the data region, has roughly
400 to 500 KB for drum audio: about 40 seconds. Enough for one good acoustic kit with two layers.
Milestone 4 took the cheap way (no code stripping; the kit on the user slots, with layers). The image
fills the app area (milestones 1 to 3 cost about 2.6 KB together, the marks and layers about 3 KB more, SNG2
and the meter 0.4 KB, the song screen 1.6 KB, trimmed to fit), and static RAM is at about 92.8 of 98.3 KB:
songs are therefore read from flash in place. The flash was then full (the earlier "7 KB of headroom" was
measured against a wrong slot size: the slot is 0x8DFBC).

**Drums only (2026-10-14).** SLOOP's synth side is out in ten stages (`docs/drums-only.md`): the image went from
581448 to 248780 B, static RAM from about 92.8 to 64.7 KB. The room is for the drums: a more realistic kit in the
app's own flash (future work below), the song screen's settings rows, bar counts (both done, 6c), more songs.

## Fills, mark by mark (2026-10-11, evening)

The user expected to mark each box of the grid as a fill, and that is the better model: SLOOP's fill condition
covers a whole step, every lane at once, which forced the "additive" fills and the dropped hits. The drummer
now marks a section's hits one by one: a lane at a step is "only in a fill" or "not in a fill". In the
firmware two 16-bit masks a step for the drum track (`seq.c drum_fonly / drum_fno`, 256 bytes), taken out of
the lanes a step plays (`drum_step`, the ratchets too), set by a song's section (format flag 2: four bytes a
step after the drum steps), cleared with the pattern and by a project load; SLOOP's whole-step condition
still applies on top. In the JSON `"fills": {"HITOM": "............F..."}` per lane (`"fill"` per step stays
for SLOOP's). The importer marks the fill bar's own hits F and the pattern's hits it leaves out N, lane by
lane: nothing dropped any more. The editor's pen has a fill mark (always, only in a fill, not in a fill);
with it set, clicking a hit that is there changes its mark; cells show an amber or red ring. The player and
the packers (Python, JavaScript) follow. Found on the way: the review's project-load fixes (the song unloaded
by a project, USR1 not scanned at boot) had never landed because their anchor text differed; applied now.
Since 2026-10-14 a section change brings no fill of its own, so the imported fill bar's F hits play when the
player asks for the fill (CC 21, with the change or alone; LIVE's black keys or SEL). Since 2026-10-15 the importer
writes a fill bar of its own instead (below), and the marks are for hand-made sections without one.

## The GM kits out, the flash to the cymbals (2026-10-15, evening)

Asked "if I forego user kits, will the built-in kit be much better?": no, 160 KB buys fullness, not a different
kit. The user chose instead to drop the five GM-sampled kits (ACOUSTIC and its treatments, 86 KB of ADPCM plus
their code, unplayed since the grooves went on MULDJORD) and spend the room on the hats and the crash, keeping the
user kit pair USR3+4. Done: drums.c without the PERC set and the treatments' pitch shifts (`DRUM_DS0` is kit 0,
the first synthesised one; `drums.set` gone), `tools/gen_samples.py` without `gm_kit`, the golden list without
`drums/gm_kit` and the five grooves (the other 44 renders' hashes unchanged), the CPU baseline rewritten (its
reference groove, kit 0, is now the 808: the per-mille numbers moved with it), the editor's and the packers' kit
lists and defaults, the grooves and the example on kit 41. A song from before with `"kit": 46` plays MULDJORD still
(the device clamps the number; the editor shows the number); `"kit": 0` would now be the 808. Then, the same evening,
the user asked for MULDJORD as kit 0: it leads the list (`DRUM_REAL` 0, the synthesised kits from 1, `DRUM_DS0`), so
a song's default is 0 and the knob starts on it; the grooves, the example and the user's songs (songs/, backed up first)
say 0; the golden and CPU lists renumbered (no render changed).

The flash went to the crash (two takes, 3.2 s), and the snare, open hat and ride got the recipe's full lengths back.
Round-robin hats were tried the same evening: Black Pearl's hats have one hit a layer (no round robins), so the closed
and open hats were taken from the Muldjord kit's own hi-hat (4 x 3 and 2 x 2 takes), which cost the crash its ring
again (2.6 s) and the closed hat its length (0.24 s); renders of CLASSIC ROCK and FOUR FLOOR before and after were
made, and the user preferred Black Pearl's sound: reverted (commit eb714cf and its revert). Hats with round robins
would need another hi-hat or the user kit pair. The recipe keeps the older lanes' lengths as floors so a fit only
shortens new material; `seq2_test` seeds the round robins so two runs match.

## Fills as the arrangers do them (2026-10-15)

The user found the fills "still a bit counterintuitive" and asked for a comparison with arranger keyboards. Yamaha
(PSR, Genos), Korg (Pa), Roland (BK, E-A), Ketron (SD), Casio, the Alesis SR-16 and the BeatBuddy pedal share one
model, and BackBeat's (fills aligned to the pattern's cycle: to its end, or the next cycle when asked in its last
bar) departed from it in two places, so it was replaced by the common model the same day (firmware, the browser
player, the docs):

- **A fill is one bar, from the press to the bar line**, the phrase cut from the front (pressed on beat 3, its beats 3
  and 4 are heard: Yamaha, Korg, the BeatBuddy all do this). On the device: `pedal_fill` from the press, over at the
  next bar line (`pedal_fill_bars`, counted down in `live_block`); the fill bar of its own plays at the bar's own
  step (`drum_src`: step i of the bar is fill step i), a section without one by its marks and conditions in that
  bar. A fill bar of more than one bar (`fb_bars`, `fb_bar` steps each, from `sng_apply`) ends that many bars on,
  the phrase ending with it.
- **Pressed late, the next bar**: in the bar's last beat (Yamaha's rule, Casio's; the BeatBuddy's is the last half
  beat) the whole next bar is the fill (`pedal_fill_wait`; the LIVE screen says FILL NEXT BAR). One rule, no
  cycle arithmetic; `tests/song_render.c --fills` asks for its fills this way, just before the last bar.
- **After the fill the pattern restarts from its top** (an arranger's variation after its fill-in), its bar count
  with it (`seq_reset_tracks`, `live_bar = 0`), unless a section is cued: then that one lands. The quick chain
  keeps its count. Since 2026-10-17 only after a fill bar of its own (below).
- **A fill pulls any change to its end**: a section asked for with a fill (CC 21 with CC 20 or 27, either order,
  before or after) lands on the bar after the fill, not at the pattern's end (`pedal_at_end` is cleared by the fill
  request, not set by a request made during one). An ending's outro the same; an ending with no outro stops at the
  fill's end.
- **An outro with an entry** (the user, 2026-10-28: the entry played, then the stop, the pattern never: the outro's
  bars were counted from the landing, so a 1-bar outro ended with its 1-bar entry): the ending's bars count from
  the entry's end (`pedal_end_eb`, `live_block`): the entry, the pattern once, the stop on the bar. A fill during
  that entry cuts it and pulls the stop to the fill's end, as above (song_test). The browser player had the same
  (`PLAY.bar`, `PLAY.ebCut`; test_web). To verify on the unit: an ending into an outro with an entry.
- A fill asked for again while one plays changes nothing (it ends at its bar line), except in the last beat of its
  last bar: then the next bar is a fill too, straight on, the pattern restarting after both (asked 2026-10-16: the
  press was ignored there; `pedal_fill_wait` while `pedal_fill`, chained in `live_block`). The "fill hits ahead"
  rule and the next-cycle rule are gone with `pedal_fill_hold` and `pedal_fill_hits`.
- **A section without a fill bar of its own: fill mode to the section's end** (asked 2026-10-17: "play the remaining
  of the section in fill mode"; "if there's no fill whatsoever, fill should not reset the section"). The one-bar
  model above fits a fill bar, whose phrase is cut from the front wherever the press lands. A fill written into the
  section's marks (F / N per lane, or SLOOP's step conditions) is positional: a 4-bar verse with its fill in bar 4
  never played it unless the press was in bar 4; pressed in bar 2 the player heard bar 2's marks, usually none, and
  the pattern cut back to its top. A section with no fill at all had its phrase chopped by the restart for nothing.
  So without a fill bar: `pedal_fill_bars` is the bars to the section's end, this one counted (`fill_bars_from`
  in seq.c, used by `pedal_fill_req` and `live_block`'s two waits), `fill_now` stays on through them, and at the
  end there is no restart (the section is at its top; `live_bar` counts on, so a request waiting for the end and
  the quick chain stay right). One rule for both kinds without a "has marks" test: a section with nothing marked
  shows FILL on the screen and plays on unchanged. Pressed in the last beat of the section's last bar (or value 1
  there): the whole next cycle is fill mode (the alternative was a fill of zero bars); the chained press in the
  fill's last beat the same, another cycle. A change cued with the fill lands at the section's end, the same place a
  plain change would; an ending's stop too. A 1-bar section without a fill bar: as before minus the restart. The
  browser player (`PLAY.fillBars`) mirrors it; `tests/pedal_test.c` (SLOOP's A..D have no fill bar) and
  `web/test_web.mjs` assert the count going on; the fill-bar cases in `tests/song_test.c` are unchanged.
- Not done, cheap now that fills are bar-aligned if ever wanted: hold-to-loop (Korg, the BeatBuddy) for a footswitch
  that sends its release. The break (Yamaha's, Korg's, Ketron's, the BeatBuddy's pause) is CC 28 since 2026-10-18
  (below: entries and breaks).

## Entries and breaks (2026-10-18)

Asked 2026-10-18, after a day of playing with a footswitch a section (scenes 1..5, start and stop on 6 and 7): "for
songs that have a silent bar or two requiring a separate section for the interval is not good". A section for the
silence costs a switch and a second press on the bar. One of the user's drum tracks (the GP4, bars 166-170
and 204-208) showed the shape: P3-SYNTH's 3-bar phrase ends with its fill at 165 and the ride groove's starts at 170
(its fills sit on 181, 187, 193, 199, 202: the phrase's last bar), so the way between them is **4 bars where the cycle
counts 3** (the user, the same day: "there's an extra bar between the 3-bar pattern, specifically I think the extra
bar is 168"); 204-207 is a fill bar and a 3-bar break. So:

- **An entry and a break, a section's own**, each bars written (any lanes, silence too, whole bars of its meter, 64
  steps at most then, 255 since 2026-11-08) played **before its pattern** as it comes in; after them the pattern starts from its top
  (`live_block` restarts it, as after a fill bar), and a section asked for meanwhile lands at their end: while one
  plays the section's bars are its bars (`eb_bars`, `live_sec_bars`). So a 4-bar break on P3-SYNTH with P3-GUITAR
  pressed during it puts the groove's top on 170, as a 4-bar entry on P3-GUITAR does. (The first form, the same
  morning, laid them over the section's first bars with its count running underneath, the pattern then going on at
  bar N mod its length; read from the transcription as "the cycle keeps counting", it put the groove a bar off, and a
  change pressed during a 4-bar break landed after 3.) The steps are the drum track's 0..eb_len-1 from the landing
  (`drum_src`, by the absolute step).
- **The entry** plays when the section comes in from another one or from stopped (after the count-in), whatever
  brought it (CC 20, 22, 24, 25, 27, LIVE's keys). Never when the section playing is asked for again: that stays a
  no-op, which a switch sending a fill with its own section relies on (one song's crash fills in the chorus).
- **The break** is a command of its own, CC 28 (the user's choice over "press the section playing again"). CC 28 n
  waits as CC 20 does and composes with CC 21 the same way: the fill (its fill bar or its marks), then the break. CC 28
  with a value that is not a section is the section playing's break, so one BREAK switch serves every song; stopped,
  the section cued (else the first) starts with it. A section with no break falls back to its entry, then to a bar of
  rest, which also serves SLOOP's A..D.
- **What cuts one**: a fill (CC 21) pressed during it (the fill takes over as from the pattern; `eb_len = 0` where the
  fill starts), a stop, another landing. **A fill right after one** (asked 2026-10-18): CC 21 value 1 in its last bar,
  or a plain CC 21 in its last beat: it plays out, the next bar is the fill from the pattern's top (the fill bar, or
  fill mode for the whole cycle: `fill_bars_from(0)`, not the break's bar count), then the pattern. CC 28 itself
  waits for the section's end, as CC 20; a "break on the next bar" (as CC 27) is not done. External MIDI START with nothing cued: no entry (no landing).
- **The device**: `sng_eb` decodes the entry or the break at the landing (`live_block`, `live_req_brk` from
  `pedal_section_to`) into one buffer (`eb_dstep`, `eb_flam`: 768 B of RAM; only one plays at a time), read as a fill
  bar is (no condition, no mark, its flams). The section save keeps both as they are. The LIVE footer says
  "BREAK: name" while one waits, the top bar "BREAK: name" on the press.
- **The format**: flags bits 2 and 3 (`SNG_F_ENTRY`, `SNG_F_BREAK`), each a byte of steps and the steps, after the fill
  bar, in that order (check code 7 for a bad block). Old firmware refuses such a song (code 6); the firmware and the
  editor ship together. JSON: `"entry": {"bars": 4, "lanes": {...}}`, `"break": {...}` (`tools/fm1_song.py`; "steps"
  instead of "bars" allowed, whole bars); `tools/fm1_render.py --play "... !GROOVE:6"`: that entry through its break.
- Tests: `tests/song_test.c` (checked, saved back, from stopped and from another section, never on a re-press, the
  pattern from its top after a 4-bar entry into a 3-bar section and a change pressed during it at its end, not at the
  pattern's 3 bars, CC 28 on the section playing with the entry as
  fallback, a bar of rest, with a fill on one switch, from stopped after a count-in, a fill cutting one, SLOOP's A..D),
  `tests/song_bars_test.py` (the JSON side). Rendered: the user's song (P3-SYNTH's 4-bar break, bars 166-169,
  P3-GUITAR pressed during it) sounds as the GP4, the ride groove from its top at 170. To verify on hardware with the
  rest.
- **The browser player** (stage 2): `SNG` packs, checks and unpacks both (in bars when whole: the same bytes as
  `tools/fm1_song.py`), `PLAY` lands them as `live_block` does (`PLAY.ebOf`, `st.eb` over `st.step` from the landing;
  `PLAY.brk` is CC 28), the transport's **Break** (CC 28 127, key b), the pedal input's CC 28, "BREAK: name" on the LIVE
  line. `tests/example-song.json` carries an entry (CHORUS) and a break (SOLO). Tests: test_web.mjs (editorEntryBreak).
- **The section editor** (stage 3): **Entry** and **Break** selects beside the fill bar's button (none, or 1 to 4 bars of
  1/16 in 4/4, 64 steps at most; 15 bars, 255 steps, since 2026-11-08), a new one silent; their columns after the fill bar's, each after a wide blue gap,
  blue dashed cells on the pen (level, ratchet, flam; no marks), bar lines inside; **Entry = selected bars** and
  **Break = selected bars** in the file's bar strip (1 to 4 bars, as they are: the same song's 166-169 and 205-207 in one
  click each). Through split both go with the first part, through merge the first's (`SED.ebSet`, `ebSetHit`,
  `withBlock`, `norm` in bars). Tests: test_web.mjs (editorEntryBreak's sed part); looked at in headless Chrome.
  Copy and paste reach the blocks (asked 2026-10-18: "copy sequencer entries into fills, entries, and breaks"): the
  fill bar's, entry's and break's step numbers select steps as the pattern's do (`SONGED.colKey`), so Copy / Paste /
  Clear (Ctrl+C / Ctrl+V / Delete) work there; pattern steps pasted into a block keep their levels, ratchets and
  flams, not their marks or conditions (a block plays as written); a block's steps paste back into the pattern
  (`SED.copyCols`, `pasteCols`, `clearCols` with a block's key; `SED.view`).
- The user docs (stage 4): README (the pedal table, entries and breaks), `docs/ampero-setup.md` (a switch a section,
  the BREAK switch), `web/EDITOR_PROTOCOL.md` (the song objects' new blocks).

Host-tested (`tests/pedal_test.c`, `tests/song_test.c`, `tests/ui_pages_test.c`, `web/test_web.mjs`); to verify on
hardware with the rest.

**Fills of several bars (asked 2026-10-20: "fill bars similar to entry and breaks, that can go up to 4 bars").** The
firmware, the format and the browser player already played a fill bar of more than one bar (`fb_bars`, since
2026-10-15: its first bar from the press, cut from the front, then its others whole, the phrase ending on a bar line,
then the pattern from its top or the section asked for); only the editor and the importer made one bar. Now:
- **The section editor**: the fill bar's button became a **Fill** select beside Entry and Break (none, 1 to 4 bars,
  64 steps at most; 15 bars, 255 steps, since 2026-11-08; `SED.fbSet`, `fbBars`): a new one as before from the pattern's last bars the way a fill played
  them (`fbAdd(sec, empty, bars)`, rests before the pattern's start), shorter cut, longer rests; **Fill = selected
  bars** takes 1 to 4 bars of the file (`withFill` through `fromBars`).
- **The importer** (`gp2song.py make_section`): the bars that deviate at a section's end are its fill, up to 4 (the
  pattern's limit then, 64 steps; the importer keeps the 4-bar cap since the limit went to 255 on 2026-11-08), only in a section that keeps to its pattern (`MATCH`) with a whole pattern before them;
  else one bar as before. The user's files: a chorus, two solos and a song's
  last part got 2-bar fills.
- **It ends on the section's last bar line** (superseded 2026-10-30, the section "Two kinds of fill" below: a fill of its own plays whole from the next bar line) (asked the same day: "make the long fill end on the section's last bar
  line"; before, it ran its bars from the press, past the section's end). A fill bar of several bars asked for with
  more bars left than it has waits (`pedal_fill_wait` is now the bar lines to its start: 1 the last beat's next bar
  as before, more a long fill waiting; `fill_wait_from`), then plays whole; with fewer left, its last bars from now,
  the first cut from the front (`fill_bars_from`); a pattern shorter than the fill (a 1-bar groove, a 2-bar fill):
  the first section end it reaches whole (`fill_span_from`). The last beat and CC 21 value 1 count from the next
  bar. A 1-bar fill is unchanged (the rest of this bar), and so is a section without a fill bar. The screen says
  FILL AT THE END while one waits (FILL NEXT BAR for one bar). A chained press in a fill's last beat still plays the
  next one straight on. The browser player mirrors it (`PLAY.fillSpan`, `fillWaitFrom`, `st.fillWait` a count).
Tests: test_web.mjs (the select, fbSet, a 2-bar withFill; the player: a 2-bar fill asked in a 2-bar section's last
bar and first, a 3-bar one waiting a bar, a 2-bar one in a 4-bar section waiting two), song_test.c (the device, the
same first three), gp2song_test.py. To verify on hardware.

## Two kinds of fill: embedded, and extra bars (2026-10-30)

Asked with a song whose solo is a 4-bar riff with a 2-bar fill bar: "I need to somehow play the fill on section 7 after
the 3rd bar of the pattern, but I want to play the whole fill, not just the last bar". Under the 2026-10-20 rule (a fill
of several bars ends on the section's last bar line) a press in bar 3's last beat or in bar 4 left one bar, so only the
fill's second bar played. Two ways were weighed: (A) a fill bar of its own always plays whole, like a section, and a fill
wanted on part of a bar is merged into the pattern as marks; (B) a flag per section, whole or replacing the pattern's
last bars. The user chose A ("what do you think is more reasonable?", then "go with option A"), then named the two
kinds and asked for them documented and kept apart in the editor: "'embedded' which work like typical arranger keyboard
fills, and extra bars, played to completion when requested. Both follow the fill, fill-now logic, update the web UI to
prevent the user from defining both simultaneously".

- **Embedded** (a section without a fill bar; `docs/design.md` "Fills, mark by mark", 2026-10-11): the fill is in the
  pattern's marks (only in a fill, not in a fill) and step conditions. CC 21 puts the section in fill mode from now to
  its end, the marks heard where they sit, the pattern on with no restart; in the bar's last beat, or CC 21 value 1,
  from the next bar. Unchanged.
- **Extra bars** (a section with a fill bar of its own, `fillbar`, 1 to 4 bars): CC 21, any value, any place in the
  bar, plays the fill bar whole from the next bar line, past the section's end when fewer bars are left, then the
  pattern from its top or the section cued meanwhile (on the bar after the fill). Pressed again in its last beat,
  another one follows. The screen says FILL NEXT BAR while it waits (FILL AT THE END is gone: nothing waits longer than
  a bar line now). Firmware: `pedal.c pedal_fill_req` (a fill bar: `pedal_fill_wait = 1`), `seq.c fill_bars_from`
  (a fill bar: `fb_bars`; `fill_span_from` and `fill_wait_from` removed), `ui_draw.c` and `ui_drummer.c` (the text);
  the player: `PLAY.fillNext`, `PLAY.fillBars` (`fillSpan`, `fillWaitFrom` removed). What goes: the arranger habit of a
  mid-bar press for the back half of a 1-bar fill bar; the fill bars of the user's songs are phrase-end fills from the
  records, so the next-bar landing is the one wanted, and the merge gives the other.
- **Never both.** The device plays the fill bar and never hears the marks, so the editor keeps them apart
  (`SED.embedded`, `SED.marksClear`): adding a fill bar (`fbAdd`) folds every mark and step condition in (F hits
  outside its bars go, they were never heard with a fill bar; N marks clear; the conditions clear), the status says the
  counts (sedFbAddedMarks); with a fill bar the mark pens and the m key are off (sedMarkOff); the grid's top row no
  longer edits the step conditions (F / N for a whole step: never used, the user, 2026-10-30, "we don't make use of
  that flag anymore"), it labels the columns ENTRY, PATTERN, FILL, BREAK (`sec.fill` stays in the model and the file
  for the device, folded or cleared as before);
  a file that has both (older files, hand-written JSON) shows a warning (sedBothWarn) with **Drop the marks**
  (sedFbDropMarks, the fill bar kept) beside **Merge into the pattern** (the marks kept). Tests: song_test (the
  device, a 1-bar, a 2-bar and a 3-bar fill bar whole from the next bar line, past the end), test_web (the player the
  same, the editor's exclusivity), pedal_test unchanged (its section has no fill bar). Docs: README (the CC table, the
  keys, the section editor, the two kinds under "The pedal"), ampero-setup.md, the editor's help strings (en, ja),
  CHANGELOG. To verify on hardware: the user's solo, a 2-bar fill from bar 4 over the section's end, then the riff.
- **A second crash, on the device only** (the user, the same evening: "I hear a second crash when the fill only has it
  on the first bar of the fill ... on the web ui it behaves as expected"). Not the count: a race in the audio block.
  `live_block` (the bar line: the fill's start, its bar count, its end and the restart, a section landing) runs before
  `seq_tick` in each block, both on the block's clock position, so a bar's first step nudged early (SLOOP's nudge, or
  humanize: `hum_shift` is a hash of the absolute step, 3 or 6 ms either way, the same step every time) fires in the
  block before the bar line, with the state of the bar before: the fill's second bar read the fill bar's step 0 again
  (the crash); the fill's start the pattern's step; the bar after a fill, an entry or a section change the old
  position's step, then the restart fired step 0 again, a double hit. The browser player sequences step by step with
  the bar's bookkeeping first, so it never showed it. Fix: `seq.c bar_in_doubt` (the condition `seq_flam` already used
  for the grace notes, with a fill playing and an entry or break added): a bar's first step nudged early into a bar
  whose content the bar line decides waits for the bar line's block, after `live_block`, at most a few ms late once.
  song_test: the fill's bar-first steps nudged an eighth early (`micro`), the first step of each fill bar fired after
  the bar line set the fill and moved its count, the restart's step 0 once; the test fails at the fill's first step
  with the hold disabled. Installed on the unit the same evening.

## The backup holds the songs; the editor's Projects tab gone (2026-10-21)

Asked: "I don't see a purpose for projects in this tool". The project slots are SLOOP's (the device's JAM
PROJECTS: the Jam's sections A..D), so their card moved onto the Jam page, under the side bar's "future: not
supported yet" with the Sequencer; the Backup card moved to Settings, and the Projects tab went. The backup itself
missed what matters most: `ED_BK_IDS` (editor.c) listed SLOOP's objects only, the songs and the pedal settings were
readable and writable through `BK_GET` / `BK_PUT` (fm1_song.py, the Setlist tab) but not listed, so "everything on
the FM-1" left them out. Now `BK_LIST` lists 16..23, 40..47 (an empty slot with length 0: a restore erases it) and
24, after the samples; the editor writes them back before the working project and the settings (`BK.RESTORE`) and
reads the slots again after. A backup from before has none and leaves the songs alone. Tests: test_web.mjs (the ids
against editor.c, a backup with two songs and the pedal set, a restore that brings one back and erases another, an
old backup that leaves them). On the unit (2026-10-21, FM-1_900 installed over the bridge): `BK_LIST` lists 28
objects, the six songs there (slots 2..7) and the pedal settings among them, kept across the install, and every
object read back by `BK_GET` matches its CRC; the editor's Save backup and Restore on the unit work (the user, the same day). (Found on the way: tools/fm1_song.py
named the song header's size `HDR` too, over the SysEx header, so its link to the FM-1 had failed since SNG2,
2026-10-13; renamed `SNG_HDR`.)

## Review notes (2026-10-11)

An independent review of the firmware diff (interrupt safety, flash, bounds, logic) found no memory
hazard; what it found and what was done:

- A section request pending when another song lands, or naming a section the song does not have
  (SLOOP's keys 1..4, a quick chain), is dropped at the bar instead of resetting the tracks to nothing.
- SLOOP's SONG REC does not record a song's sections (they are not A..D); a project loaded over a song
  (SAVE + key while stopped, the menu, a restore) unloads the song.
- The pedal takes only its own messages from its channel (CC 20..27 and PC); sustain, learned CCs and
  the rest pass to the tracks as usual.
- USR1 is never scanned as a sample slot and the editor's backup lists it empty: its flash holds the
  songs. A device that had a USR1 sample from SLOOP shows it as empty here.
- The UI copies the names the ISR writes with the interrupt off; the song request is read and cleared
  with the interrupt off; the ending's stop ends a take as STOP does; a song load during a free take
  drops the take as a project load does.
- Known and accepted: a flash write started while the pedal starts the transport in the same instant
  drops the audio for about 50 ms (SLOOP has the same window with a MIDI START).

## Future work (the user's wishes, 2026-10-11)

- (done 2026-10-13, 5c) **The real pedal into the editor** (asked 2026-10-12; first in line since 2026-10-13, the simulator
  card dropped: the Play card's buttons already do every action). The editor opens only the FM-1's port;
  Web MIDI already lists every input, so a "MIDI in from" selector on the Songs tab and a handler feeding
  each CC / PC into the player as the Play card's buttons do (CC 20 / 27 -> `PLAY.request`, 21 ->
  `fillNext`, 22 -> `ending`, 23 -> `stop`, 24 / 25 -> `step`, PC n -> the slot's Play; the channel
  checked against the Pedal card's; a log line in the FM-1's own words) let the Ampero drive the browser
  player: the live workflow rehearsed with the real footswitches before the hardware. A small pure router
  next to `PLAY`, unit-tested; the mock has no second port, so the port side is tested by hand. Messages
  arrive outside a user gesture, so Play is pressed once first for the audio context. To check first:
  whether the Ampero II Stage sends MIDI over USB or only from its TRS MIDI OUT (then a USB MIDI
  interface in between). About half a day.
- (done 2026-10-11) **A section editor in the web editor**: see 5b.
- (done 2026-10-11) A kit of real recordings: the Muldjord Kit, chosen by ear (CC BY 4.0, credited in
  `LICENSING.md` and `web/kit/ATTRIBUTION.txt`).
- (done 2026-10-13, 6b; bar counts and the settings rows done 2026-10-14, 6c) **A song screen on the device** (asked 2026-10-13): a page of its own for the drummer, reached from
  the TRACKS screen (a key combination or the HOME menu), with the songs in the slots to pick (KNOB 1, the
  names from `sng_name`; loading as PC does: stopped at once, playing with the next section) and playback
  on the keys as the pedal would do it: the **white keys** are the song's sections (key 1 = section 0,
  the names drawn above them, the one playing lit, the one cued framed; a key again while it plays: the
  fill), the **black keys** the actions (play / stop, pause, fill, next section, previous section, the
  ending / outro, maybe tap). Everything goes through `pedal_section`, `pedal_fill_req`, `pedal_step`,
  `pedal_ending` and the transport requests, so the keys and the footswitches are one path and the host
  tests cover both. The screen shows the song, the section and its bar, the count-in, and the pedal's
  messages as the top bar does today. Also the place for the pedal channel and the count-in setting
  (the item below). Flash: about 6 KB left, so the page must be small (ui_draw.c's text and key
  handling only, no new graphics); check the budget first. Try it on the emulator (fm1-emu, which
  runs the package and feeds MIDI into the jack) before the hardware.
- (done 2026-10-14, 6c: SETUP > PEDAL) The pedal channel on the device's menu, if a place for it turns up (or on the song screen above).
- The kit's balance by ear (per-lane gains are peak-based guesses), and the Salamander ride as the alternative.
- The importer: tempo changes inside a song, pickup bars, a meter that changes inside a section (a meter per
  section is done: 3b).
- (done 2026-10-12) Undo and keyboard shortcuts in the section editor.
- (done 2026-10-13, 3b) **A compact packed song ("SNG2")**, asked for 2026-10-12 when a real song packed to 4336 bytes against
  the 3800 limit. The limit is a flash sector per song copy (4096 bytes, 256 of them the storage
  header), and the packed form is SLOOP's RAM drum step copied as is: 10 bytes a step (lanes on, four
  levels, four ratchets) plus 4 a step for the marks, so a 64-step section with marks costs 928 bytes
  and four fill the sector. Proposed: 2 bytes of lanes-on a step, then one byte per hit (level,
  ratchet, mark), which is 4..6 bytes a step for two to four hits, about 2.5 times the room, with the
  old form still read so songs in flash keep loading. Touches sng.c (check / apply unpack into
  dstep_t), the editor's pack / unpack, fm1_song.py, gp2song.py's size estimate and their tests.
  The alternatives, two sectors a song (four slots, and SLOOP's storage has no multi-sector objects)
  or authoring shorter sections, are worse.
- (done 2026-10-13, 3b) **A time signature per section** (asked for 2026-10-12, for 7/8 and the like). A pattern already
  loops on its own length, and the importer slices by each measure's tick length, so a 7/8 groove as
  14 sixteenths plays; what is nailed to 4/4 is the bar the pedal lands on: seq.c counts bars as four
  quarter-note beats of the transport clock in about six places (where a section request lands, the
  armed fill bar, the ending's bar count, the click accents, the count-in's four clicks), and
  `sng_bars` / `section_bars` divide by four beats too. Proposed: a meter in the spare byte of the
  section header (numerator and denominator), bars counted from the moment the section was applied in
  that meter (every section starts on a bar and resets its tracks, so the anchor exists), the count-in
  clicking the target section's beats, the player and the section editor taking steps per bar from
  the meter, a `"time": "7/8"` field in the JSON that gp2song.py fills from the measure's signature,
  a 7/8 case in pedal_test and test_web. SLOOP's own A..D stay 4/4. One to two days with the tests.
  Changes of meter inside a section (a bar map) were considered and discarded 2026-10-12 as too much
  complexity: such a passage is written as sections of one meter each. Best done with the compact song
  format above, since both change the packed form and its three readers (sng.c, the editor,
  fm1_song.py), so songs need re-sending only once.
- (done 2026-10-14) **Drums first: SLOOP's synth side taken out**, in ten stages (`docs/drums-only.md`): 332 KB of
  flash and about 28 KB of static RAM free. Kept: the drum track (kits, steps with levels, ratchets, nudges,
  locks and fill conditions, rolls, erase, the mutes), sections A..D and their chain (gone 2026-10-27: "JAM
  removed" below), the songs and the pedal,
  the INSERT and FILTER, the delay and reverb, the master (DUST, DUCK, the DJ filter, the limiter), TEXTURE, MIDI
  in / out / clock / learn, the visualiser, the web editor (protocol v11).
- (done 2026-10-14, but by ear and on hardware) **A more realistic kit** (asked 2026-10-14): KIT **MULDJORD** (46), the
  power-on kit and new songs' default, built into the app's flash (289642 B of IMA ADPCM, set REAL; the user's
  USR3+4 stays theirs). Decided with the user: built in; balanced (4 layers on kick, snare, hats; takes on kick and
  snare; 2 layers on toms, open and pedal hats, rim, ride; the crash and ride long); today's mix of sources. Five
  stages: (1) `tools/gen_realkit.py` renders `tools/realkit.json` once from the source kits (fm1-mvave/kits, sox)
  into `assets/realkit/` (a WAV a take, `kit.json`), each hit its mics summed, trimmed, cut, the layers levelled
  on the velocity curve x 1.5 (0 / -3 / -7.5 / -14.5 dB: the sources' own range, 25 dB on the snare, lost ghosts
  under a guitar) and fitted to the budget; `tools/gen_samples.py` encodes it (set REAL, `RK_LANE`: per lane its
  layers' first zone, takes and velocities), so the build needs no source kit. (2) drums.c: `rk_layer` the layer
  whose velocity is nearest the hit's (a step's 127 / 100 / 72 / 42), `rk_take` a take other than the lane's last
  (an LCG: deterministic renders), the voice's velocity raised to full at its layer's own (a MIDI velocity between
  two layers a little under); NDRUM 6 -> 12 (static RAM +1.6 KB). (3) userkit_test (the layers, the levels, 60
  snares never twice the same take, a crash under eleven hits), the golden groove `46_MULDJORD`, CPU: its groove
  1094 per mille (the other kits 760..1290), the busy pattern on it 2165, the busy one on 808 1785 -> 3132 (twelve
  voices sound where six did; the loops' bodies unchanged; device static check `drums_mix` within budget); on
  fm1-emu the real image boots on MULDJORD and plays a song. Its loudness is the user kit's (the same sources,
  two layers: RMS about -25 dB in a song), some 7 dB under the synthesised 808 (the power-on kit before). (4) The editor's player plays it from `realkit/` next to the editor with the same rules.
  (5) these notes, `docs/kits.md`. Black Pearl's hats have one take a layer (no round robin there). To do: listen
  (renders: `fm1_render.py song.json --kit 46`), adjust the recipe; on hardware the CPU with twelve voices.
  **2026-10-22** (asked: the ride cut short, "I think it might be the voices"): a hit takes, with four of its note
  sounding, the oldest of them; else a free voice; else the quietest (velocity x the part of its sample left; a
  synthesised voice counts half), no longer the oldest (`drums.c drum_voice`, userkit_test). The ride 1.5 -> 2.0 s
  (16 KB; at 1.5 s it rang 16 dB under the hit). The CPU on the unit: SETUP > LOAD (ui_menu.c) shows what audio.c
  already measured (the average, the worst half buffer since OCT+, the late ones, the voices' peak and the hits
  that found none free; the console's `status` too). **Read on the unit 2026-10-30:** the busiest song of the
  user's thirteen (a 152 bpm verse of 32 steps at 1/16, 13 hits a second, 14 cymbal hits a bar; a simulation of
  every section with the recipe's sample lengths wants up to 20 voices there, 10.6 on average; a ride-on-every-eighth
  chorus of another song 12.8 on average) shows a worst half buffer of **40 %** on LOAD. So 16 voices would fit:
  the voices' loop is roughly three quarters of the busy cost (the host's 1630 against the idle mix's 397), so four
  more voices put the worst block near 50 %. Done the same day: NDRUM 12 -> 16 (about 270 B of RAM a voice, static RAM +1.1 KB, flash +48 B; the 44 golden renders
  unchanged: none of them stole a voice). Read on the unit with 16, the same song: the worst half buffer **46 %**, so a
  voice costs about 1.5 points of the block and the margin stays wide. Shipped in the 0.9.1 package the same evening.
- **The drummer without the device** (lower priority, asked 2026-10-13): the PC, phone or tablet as the
  drummer, driven by the pedal, when no FM-1 is at hand, with higher-fidelity samples than the device
  can hold (longer samples, more velocity layers, round robins). Two routes: (a) the web editor's player,
  which already plays the real song format with the kit through Web Audio and runs as the installed app
  on Android: a "no device" mode for the Songs tab (done 2026-10-14: the tab, renamed Song, works without
  an FM-1; only the pedal settings and Send need one; the device's slots moved to a Setlist tab, and SLOOP's
  Song tab became Jam), the real
  pedal in (the item at the top of this list), a hi-fi kit folder served next to the editor or chosen
  from disk (untrimmed WAVs; the device's trims, two layers and ADPCM do not apply in the browser),
  latency checked on each platform; (b) the firmware's own engine as a desktop program (see "Related
  programs"), faithful but bound to the device's sample limits. Route (a) is the natural one: the pieces
  exist and the phone is already the editor's home.
- (done 2026-10-19) **MIDI file import** (asked 2026-10-16; see the end of this item). The plan: a Standard MIDI File (.mid, type 0 or 1) into a song, as tools/gp2song.py
  does for Guitar Pro: the drums are channel 10 (and any track whose notes are all in the GM drum range), the same
  GM note table to the 16 lanes (`GM` in gp2song.py: kick 35 36, snare 38 40, side stick 37, clap 39, hats 42 44
  46, toms, crash, ride, the rest dropped), velocities to the four levels where Guitar Pro gave accents and ghosts
  (under ~40 GHOST, under ~70 SOFT, over ~110 HARD; to tune on a few files), notes quantised to the grid the bar
  needs (16ths, or 12ths when the off-grid share says triplets, as `offgrid_share` picks it today; two notes on a
  step a ratchet), the tempo from the first set-tempo event, the time signature per bar from the meta events (the
  song's per-section meter), the sections from the marker meta events (the markers' names, as the Guitar Pro
  markers) or, without them, from the drums alone (`auto_sections`, the repeating runs of 1..4 bars, a lone
  different bar before a repeat as the fill bar), duplicates folded as now. The shape: a reader of SMF chunks and
  variable-length deltas in plain Python (no library: `mido` is not in Pyodide's wheels by default, and the format
  is a page), the rest of gp2song.py shared, so one importer with two front ends, `gp2song.py file.mid` and the
  editor's From Guitar Pro card taking .mid too (the drag-and-drop and the file picker already dispatch by
  extension). Why: MIDI drum tracks are everywhere (drum machine exports, DAW projects, the groove packs the
  rhythm sites sell), where Guitar Pro files are the tab sites' only; and a DAW is the easier place to write a
  part by ear. Tests: gp2song_test.py with a type-0 and a type-1 file written by the test itself (a few bars, a
  marker, a triplet bar, a tempo change), the same sections, levels and fill bar as the Guitar Pro twin.
  Done 2026-10-19, as planned with these choices. gp2song.py now reads a file into bars of its own (`Bar`: length,
  time signature, notes as position, lane, level, flam) through one of two readers, `read_gp` (PyGuitarPro, imported
  only then) and `read_midi` (the SMF chunks and running status in a page of Python, no library), told apart by the
  first bytes (`MThd`), and everything after the reader is the one code: patterns, fills, duplicates, the cuts to fit
  the sector, `bars` and `ranges` for the editor. The drums: channel 10 on any track; `--track n` one track whatever
  its channels; without channel 10, a track named for drums (DRUM, PERC, KIT, BATT, SCHLAG), else one whose notes all
  sit in 35..81 with a kick or a snare among them; none: the error lists the tracks. The levels are the same velocity
  thresholds as for Guitar Pro notes without accent flags (under 50 ghost, under 80 soft, 110 and over hard: one
  table, `level_of_velocity`, to tune for both at once). Flams: two notes of one drum less than a 32nd apart, the
  first the grace, the hit's own velocity (Guitar Pro has the grace as a flag on the note; a DAW writes it as a
  note); a drag written as two 32nds stays a ratchet, as before. Humanised parts: a note within a 64th triplet
  (1/24 of a quarter) of a 32nd line is put on it; 8th and 16th triplets (160 and 320 ticks of 960) stay off the
  grid and count as Guitar Pro's off-grid hits do (towards 1/32, not a triplet grid: the importer still never picks
  8T or 16T, for either format; a later item). The bars follow the time signature meta events (a change takes the
  bar line it sits on, or the next), the markers (cue points when there are none) take the nearest bar line, the
  tempo is the first set-tempo event and later ones are counted and said to be ignored; the title is the first
  track's name unless it names the drums, else the file's. The editor's card is **From Guitar Pro, MIDI or JSON**:
  the picker accepts .mid / .midi, the page sniffs `MThd` and loads Pyodide and gp2song.py without the PyGuitarPro
  install for a MIDI file (`gpiLoad(gp)`), so a MIDI import costs the Pyodide download alone. Tests:
  `tests/midi2song_test.py` (its own SMF writer: the Guitar Pro test's synthetic song as a type-1 file, with the same
  assertions, its bars equal to the twin's; a type-0 file with a 7/8 section, humanised notes, a tempo change; the
  drums found by the track's name; `--track`; no drums; junk), run unconditionally by run_tests.sh, where the Guitar
  Pro test still needs PyGuitarPro; `web/test_web.mjs` for the card. Not verified in a browser yet: the Pyodide path
  with a .mid on the tablet (the laptop's Chrome ran it for Guitar Pro files before; the reader itself has no
  browser-side code).
- (asked and done 2026-10-17) **Flams.** A hit flagged as a flam plays a grace note first: the same drum as a ghost,
  about 25 ms before the hit (`seq.c FLAM_SMP`, 1100 samples: a drummer's flam, the same at any tempo; a quarter of
  the step at most, so 32nds at 240 BPM still read), the hit itself on the grid; with a ratchet, the grace before
  its first hit only. The format did not change: the packed hit byte's bit 6 was spare (level 0..1, ratchet 2..3,
  mark 4..5), so SNG2 stays SNG2 and the editor's check now refuses only bit 7. In the JSON, `"flams"` beside
  `"ratchets"`: a string a lane, `f` where the hit is a flam, the fill bar's too (`tools/fm1_song.py`). The device:
  the masks `drum_flam` / `fb_flam` beside the fill marks (moved, rotated and cleared with them; the packer writes
  them back, so a section edited on the device keeps its flams; the EDIT page does not show or set them). The grace
  is predicted: `seq_flam` runs each block before the step logic, finds the step due next (the nudge and humanize
  shift included) and plays its graces once it is within reach (`t->flam_abs` remembers which step's), through the
  same note-on as the ratchets, humanize's hash of its own. Not for the first step of a bar while a section change,
  a fill's start or end, an ending or the chain could change what that bar plays (the prediction would be the
  pattern as it is): that grace is skipped rather than played for the wrong bar. The browser player mirrors it
  (`PLAY.FLAM`, `flamAt`: a ghost of the same drum scheduled 25 ms before, never in the past); the section editor
  has a flam box in the pen row (key `l`; `f` stays the player's fill), the cell shows a bar on its left, flams go
  through split, merge, copy, paste, the fill bar's own and the bar taken from the pattern; the Guitar Pro importer
  reads the file's grace notes as flams (two 32nds stay a ratchet, a drag written out). Why a grace note and not a
  ratchet: a ratchet's hits are even and equal, and at 120 BPM two in a 16th are 62 ms apart; a flam is 20..40 ms
  and soft first. Tests: seq2 (the timing, the level, a ratchet's, the cap, the bar in doubt), the example song
  (a flam on the chorus's first snare, the packers' round trip, the renders: golden updated), gp2song_test (a
  grace note), test_web (the packers, the section editor, the player). To hear on the device: whether 25 ms reads
  as a flam on MULDJORD's snare through the limiter, or wants 20 or 30 (one constant).
- (first stage done 2026-10-16) **A responsive site, usable on a smartphone** (asked 2026-10-16). The editor is laid out for a desktop and a
  tablet (the transport, the tiles in rows of four, the section editor's grid; the Setlist's 16 rows fit a tablet):
  on a phone it needs a layout of its own, not a scaled one. What that means: the tabs and cards stacking in one
  column at phone width, the Play card's transport and the LIVE view first (the phone on the floor or the mic stand
  is the drummer's screen), buttons at a thumb's size, the section editor's grid scrolling sideways with the lane
  names fixed, the tables (the set, the slots) as rows that wrap, the kit page's pads in a grid that fits, the help
  texts folded. The PWA already installs on Android; the manifest's orientation and the wake lock want checking
  there. Test it in headless Chrome at 360 x 780 as the tablet layout was, and on the user's phone over adb as the
  tablet is served (`docs/`, the reverse rule). First stage done 2026-10-16, on the user's phone over adb (1080 x 2400
  at 440 dpi: 418 x 788 CSS px in Chrome, the page driven through its DevTools socket, `adb forward tcp:9223
  localabstract:chrome_devtools_remote`, screenshots by `screencap`): a phone layer at 600 px and under, on top of
  the 860 px top-bar layout that was there. Live mode fits one screen with every element on it, a set of 16
  sections included (the set's row small, the LIVE view's head wrapping with the tempo row under the name, the
  section name at 52 px, the tiles and the pedal's two rows at 66 px with whole words, the grooves card and the
  count-in / humanize row away until the show is over; the user's complaint was that live mode did not fit at
  all). The frame: the download link folded (it is for a computer), the install button wrapping, the title bar
  wrapping, the set's and the grooves' rows wrapping their buttons. The section editor: the cells at 26 px
  (`--cell`, the grid's columns from the same variable) and the lane names sticky while the grid scrolls sideways.
  Still open: the tables, the kit page's pads and the help texts folded; the manifest's orientation; landscape.
- **JAM on the device, fixed** (asked 2026-10-16: "the Jam feature that we lost with SLOOP"; **removed instead,
  2026-10-27**: "JAM removed" below). JAM is what is left
  of SLOOP's own way of playing: its sections A..D with the quick chain and the song chain, reached from the SONGS
  screen's last row (`sng_view DV_JAM`, `drummer_load(SNG_JAM)`: no song loaded, the drum track's own pattern) and
  the JAM PROJECTS pages under SETUP > SYSTEM. The drums-only stages and the UI redesign (LIVE, SONGS, SETUP, the
  song screen) left it as it was found, and the user reports it no longer works as it did on SLOOP: what exactly
  (the keys and layers on that page, SAVE held + key for the sections, the chain editor, the project pages, SONG
  REC) is to be established on the device or in `tests/ui_pages_test.c` and `tests/arranger_test.c`, then restored
  or, where a drummer has no use for it, taken out on purpose and said so. **Dormant (decided 2026-10-19):** left
  in as found, a SLOOP leftover, neither fixed nor removed; the user likes the idea of sketching a rough song
  structure on the device alone and will decide later. Not a blocker for sharing BackBeat: say so where it is
  shared (JAM is SLOOP's, unsupported).
- **The second core** (asked 2026-10-16: "is there any advantage we could take from the two cores?"). The AC791N
  has two pi32v2 cores (the SDK's `CPU_CORE_NUM 2`); Felucca runs bare metal on one: the audio interrupt (every
  32-sample block: the sequencer, the drum voices decoding ADPCM in place from flash, the master chain) and the
  main loop (UI, flash, USB). Core 1 idles; the SDK's two-core RTOS is never started. The host's instruction counts
  per sample (tests/regress.c, 2026-10-16): the idle mix 397, with the drums 677, MULDJORD's worst case (every lane
  every step, ratchets) 1630, a synthesised kit's 2425: roughly 30..45 % of a core at 44.1 kHz and 160..240 MHz if
  the pi32v2 retired an instruction a cycle, which it will not with code and samples executed in place from SPI
  flash through the cache: twelve ADPCM streams at once is the real unknown, and only hardware gives it. Decided:
  nothing before the device is measured (the busiest groove with a long crash: dropped blocks, the limiter's
  declick tail; the health checks on a capture). Then, in order: shorter tails on the toms and ride (fewer voices
  ringing), the master chain at a lower rate, and only then core 1, with the master chain (reverb, delay, EQ, the
  limiter: the fixed ~400 instructions a sample, a finished block as its input) as the piece to move there, one
  block (0.7 ms) of latency more; or the main loop on core 1 so a save or a load can never steal the interrupt's
  time. Not the drum voices: both cores share the flash controller and the caches, and the mix is one buffer. The
  cost: bringing core 1 up by hand (its reset vector, stack and interrupt routing from the SDK's bare sources; the
  part the emulator once stalled on), spinlocks and cache maintenance between two caches with no documented
  coherence, and one translation unit of static state read from both sides. Not started.
- **The firmware's own engine in the browser** (from aroum/fm1-custom-fw, 2026-10-16: FM-1 Mobile compiled X0X,
  Felucca and SLOOP to WebAssembly behind a touch UI; fm1-emu runs unmodified firmware in a browser). Route (b) of
  "the drummer without the device", made cheap: the host tests already compile the firmware's sources with a plain
  cc (hostsim.c), so the same sources through emscripten give the web player the real engine (seq.c, pedal.c,
  drums.c, the ADPCM kit) instead of `PLAY` and `playHit`, which reimplement it and must be kept in step by hand
  (the fill rules changed three times in two days; each time both). The page would feed it the pedal's messages
  and take its audio blocks into Web Audio; the kit's WAVs in web/realkit would no longer be needed there. Not
  started; `tests/hostsim.c` is the starting point.
- **A one-switch pedal adapter** (from the same list: pfkellogg's Arduino adapter turns a plain 1/4" footswitch
  into a MIDI CC over TRS). A fill pedal for a guitarist without an Ampero, for a few euros: one switch sending CC
  21 (or two: a section change and the fill), the firmware already listening. To do: a page in docs/ with the
  wiring, a recommended sketch (TRS Type A, the FM-1's jack, verified 2026-10-19) and the CC map;
  nothing in the firmware. Not started.
- **Stage modes for a dark room** (from the official open firmware's "LED illumination modes for dark
  environments"). BackBeat lights the playing section's key on LIVE; a stage mode would raise the LIVE screen's
  contrast and the key LEDs' brightness, dim the menus, and perhaps blink the beat on a LED (the pedal has no
  metronome of its own). A SETUP setting, kept with the pedal's. Not started.
- **To test on the device: USB audio to a DAW.** SLOOP's USB audio out survived the drums-only stages (uac_fir.h,
  usb.c; `tests/uac_test.c`), so the drums should record into a DAW session as a class-compliant stereo device, as
  Melodee's outputs do with take-taker on Android. Verify on hardware with BackBeat's own USB names (fm-static
  exists because renamed USB descriptors confuse the official updater: ours never needs it, but note it in the
  recovery docs), then document it. Not started.
- **The drummer without the FM-1 at all** (the user, 2026-10-16: "exploring the idea of not using the FM-1 at all"; a
  main reason for the FM-1 was its TRS MIDI jack, since the Ampero only sends its footswitch CCs over TRS). The
  laptop or the tablet as the drummer, the Ampero's TRS into a USB MIDI bridge built on a spare STM32F4-Discovery
  (the F407's USB OTG FS port as a class-compliant MIDI device through TinyUSB, a UART at 31250 baud behind an
  optocoupler, H11L1 at 3.3 V, on a TRS jack of the Ampero's type; one direction; a Pico does the same for less).
  What exists: the editor's player follows the device's rules step for step (`PLAY`, kept in step by test_web
  against the firmware's tests), "listen to the pedal" (`PEDALIN`: CC 20..27 and PC from any MIDI input the browser
  sees), the Setlist tab, the LIVE view, humanize, MIDI clock in, the PWA on Android. What it gives: a kit without
  the flash limits (full-length cymbals, every layer and take, 44.1 kHz: the recipe keeps the sources; a hi-fi
  folder for the page is a generator option), unlimited songs, a big screen. What it costs: latency (a laptop with
  an audio interface about 10 ms; Android's Web Audio out 20..100 ms by tablet: measure first), audio out from the
  browser (the jack, or a USB interface on a hub beside the bridge), a laptop on stage with its sleep and update
  hygiene (the PWA on the tablet is more pedal-like), browser audio only after a tap (the Listen button). The FM-1
  keeps: standalone, a speaker, instant boot, a battery, nothing to wake, and that is the point of it: the user's
  idea with the FM-1 is "a simpler setup without smart devices or laptops" (2026-10-16), so this is a second rig
  for when a hi-fi kit or a big screen is worth a laptop on stage, not a replacement, and the firmware stays the
  product. If the second rig is used, "the firmware's own engine in the browser" (WebAssembly) is what keeps the
  two in step, and "a responsive site" matters more. To test, in this order: the bridge on the laptop, Listen, a
  groove, a fill from the Ampero's switch, the latency by ear; then the tablet. Not started.
- (asked and done 2026-10-15, in four stages: the format and the firmware, the packers and the player, the importer,
  the editor) **A fill bar of its own.** Before, a fill was not a separate pattern: it switched on the pattern's fill-only hits
  (and off its not-in-a-fill ones), which the importer put in the phrase's last bar, so a fill asked for in bar 1 of
  a 4-bar verse was heard in bar 4, and a fill's hit on a step the pattern also hits lost its own level. Now a
  section may carry a fill bar of its own, which a fill plays instead of the bar it is in (instead of the pattern's
  last bar until the evening of the same day: "Fills as the arrangers do them"). Decided:
  - **The format**: section flag bit 1 (`SNG_F_FILLBAR`); after the pattern's steps a byte of steps (1..64, 1..255 since 2026-11-08; one bar
    of the section's meter and division as packed) and those steps in the step form (lanes, a byte a hit: level and
    ratchet, no marks); the section's size covers it (sng.c `sng_walk`, check code 7 for a bad fill bar). In the
    JSON `"fillbar": {"steps": 16, "lanes": {...}, "ratchets": {...}}` (stage 2).
  - **What a fill does** (CC 21, LIVE's black keys, SEL, the editor's f): while it is on, the drum track's steps come
    from the fill bar at the bar's own step (seq.c `fb_dstep`, `drum_src`: step i of the bar is fill step i; the
    phrase cut from the front, as the fill starts where it was asked for), played as they are: no condition, no
    mark. A section with no fill bar fills by its marks as before. (As first done that day the fill bar sat on the
    pattern's last bar and the fill ran to the pattern's end; the arranger model replaced that the same evening.)
  - **The device**: loaded beside the pattern (`fb_len`, 640 B of RAM at most), cleared with the pattern and by a
    song unloaded; the section save (EDIT, SAVE held) keeps it as it is: the device edits the pattern only. Tests:
    song_test.c (checked, loaded, the steps a fill takes, saved back with an edited pattern, cleared).
  - **The editor**: the fill bar as columns of its own after the pattern, a wide amber gap and a FILL label apart,
    amber dashed cells edited with the pen's level and ratchet (no marks there); **Add a fill bar** starts it as the
    pattern's last bar the way a fill played it (its F hits in, its N hits out) and leaves that bar as it plays
    outside a fill (its F hits out), those marks gone (`SED.fbAdd`); **Remove the fill bar** drops it; the bar
    strip's **Fill = selected bar** sets it from the file's bar as it is (`SED.withFill`, which made marks before);
    through split it goes with the last bar, through merge the last part's. The importer emits it instead of the
    marks, losslessly (a hit on a step the pattern also hit keeps its own level now). Tests: test_web.mjs
    (editorFillBar: the packers, the player, the operations), gp2song_test.py.
- (asked 2026-10-15; done 2026-10-16 as CC 21's value) **Play the fill now.** Builds on the fill bar: a command (e.g. CC 28, or some of
  LIVE's black keys) that jumps to the fill bar at once (the rest of this bar from the same beat) or plays it whole
  from the next bar line, the pattern then going on (from where it would have been, or from its top: to decide), a
  section change able to follow it. CC 21 kept as it is (raised 2026-10-14 as "two kinds of fill: now and on the
  next bar"; asked for 2026-10-15). Done: the first half is what CC 21 does since the arrangers' model (the rest of
  this bar from the fill bar, the pattern from its top after); the second is **CC 21 value 1** (asked 2026-10-16:
  "if I press the fill too early the current bar enters fill mode and the fill on the next bar does not play"): the
  whole next bar from anywhere in this one, as a press in the last beat; in a fill, the next bar a fill too; a section
  with it lands on the bar after the fill bar. Any other value is the fill from now. The case: a fill bar whose hits
  lead off the bar (one of the user's songs), which the cut from the front never reaches. On the device, OCT+ held
  with a black key or SEL (the hold the white keys use for "on the next bar"); in the editor, a Fill next bar
  button in the pedal's row (previous, fill, fill next bar, next; the user's layout for the tablet) and the key F,
  and the pedal in says FILL NEXT BAR. Considered first and parked: a rule that defers to the next bar by itself when the
  fill from here would sound exactly like the groove (every lane from the press to the bar line, hits added or
  dropped; a section without a fill bar: its marks). It never makes a fill worse and it costs a scan of 12 lanes
  by 48 steps at press time, but it is a strict diff (one extra ghost note in the fill bar's back half counts as
  "hits ahead"), and the user has an Ampero patch a song, so the switch can say which; the value scheme extends to
  a second fill bar (value 2) if a song ever needs a lead-off and a build-up in the same section, which none does
  yet (two fill bars were discussed and turned down: a format change for a case no song has shown). Tests:
  pedal_test, ui_pages_test (OCT+ + a black key, OCT+ + SEL), test_web (the player, the pedal in's router).
- (done 2026-10-15, superseded the same evening by "Fills as the arrangers do them": a fill is the rest of its bar, or
  the next bar from the last beat) **A fill asked in the last bar is the next time round.** The user's rule: CC 21 (LIVE's black
  keys, SEL, the editor's f) in a pattern's last bar no longer fills the rest of that bar (whatever fill hits are
  still ahead): the next cycle is the fill, all of it (`pedal_fill_wait`, the editor's `fillWait`; a one-bar verse:
  the next bar). A section change asked for meanwhile waits for the fill (live_block holds `pedal_at_end` while a
  fill is pending: chosen with the user), and so does an ending's stop. Asked before the last bar: from now to the
  pattern's end as before (through the next cycle when the fill hits are all behind). LIVE says FILL NEXT TIME
  ROUND while it waits. Checked: pedal_test and song_test (a one-bar section, fill with a change, the 2-bar D), the
  web tests, and both engines on a one-bar verse and a 4-bar section.
- (asked 2026-10-14; not started) **Per-drum fill marks on the device.** EDIT sets a whole step's fill
  condition (step keys held + OCT+: normal, fill only, no fill; OCT- clears it), but a lane's own marks (the
  song's `"fills"`: `F` only during a fill, `N` never during one; seq.c `drum_fonly` / `drum_fno`) come only
  from the web editor, the importer or a JSON. The device plays them, keeps them through rotate / x2 and the
  section save (SNG2 has the room), and a cleared hit takes its mark with it, but it can neither set nor show
  them. Wanted: a gesture for one lane at a step (e.g. a step key held + the lane's sound chosen + OCT+, cycling
  that hit's mark as OCT+ does a step's) and a mark on the grid where the selected lane's hit has one (the
  step tile's F / x corner, ui_layers.c, is the step's). To check: which lane the gesture means on a step with
  several hits (the selected sound, as SEQ's SOUND knob), the undo, and that the editor's live sync sees it.
- (done 2026-10-14, the user's report on a one-bar verse; gone 2026-10-15 with the arranger model: no fill carries past
  its bar line) **A fill carries into the next cycle only when it is too late for this one.** CC 21 (LIVE's black keys, SEL, the editor's f) made the fill last to the pattern's end, and through
  the next cycle too when asked in the pattern's last bar: a one-bar pattern therefore always filled
  twice. Now it carries only when the pattern's fill hits (a step's FILL ONLY, a hit's F mark) are all behind the
  request (pedal.c `pedal_fill_req` from the drum track's step, the editor's `PLAY.fillNext` / `fillHits` alike); a
  pattern with no fill hits keeps the last-bar rule. Checked: song_test (a one-bar section: before its tom, this bar;
  after it, the next bar too), the web tests, and both engines on the one-bar verse (beats 1-3: this bar; beat 4: the next).
- (done 2026-10-14) **A mid tom instead of the conga.** The lanes renumbered, the toms together: ... SNARE2 8, LOWTOM 9, MIDTOM 10 (GM 45;
  "MID TOM", "tom m"), HITOM 11, CRASH 12, RIDE 13, SHAKER 14, COWBELL 15 (the synthesised kits' lanes likewise: TOMLO 5,
  MIDTOM 6, TOMHI 7 ... SHAKER 10); songs name their lanes, so the JSON stays as it is; the user's songs' tom hits
  were moved onto MIDTOM where their Guitar Pro files play 45 or 47 (each bar matched to the file's; three songs, 25 hits). Why:
  the user's twelve Guitar Pro files had no conga, and five of them move between three toms (one of them: 33 of its 52 tom changes fell on one lane with two). Every kit: the GM
  toms map 41 43 low, 45 47 mid, 48 50 high (drums.c LANE_OF_GM; congas 62..64 the mid tom, bongos the high: the
  nearest sound, as every note); the synthesised kits' lane 10 (DS_MAP, gen_drumkits.py `midtom`: the low tom's
  sound at the geometric mean of the two toms' pitches, their mean decay; level: the toms' mean trim, so no other
  lane's level and no other golden moved); the GM sample kit plays 45 from its low tom 2 semitones up (as before);
  MULDJORD the Muldjord toms of a 5-piece: Tom4 the floor (69 Hz), Tom2 the mid (98), Tom1 the high (127; it was
  Tom2), budget 290000 -> 312000 B (the image 558952 B, about 22 KB left: the user's choice, "this firmware does
  pretty much everything I want"). gp2song maps the three toms and leaves congas out; fm1_song.py and the editor read
  an old song's "CONGA" as MIDTOM; mkkit, the editor's kit page (KIT_WORDS: mid tom, tom 3) and its served kit
  (web/kit/MIDTOM_A2.wav) follow. Not migrated (no device has them yet): a user kit image with a zone at 63 (its lane
  14 is silent: make it again), a SYN bank's lane 10 (it plays its stored conga sound).
- (done 2026-10-15, see below) **A little random variation per hit (humanize).** MULDJORD's hi-hats (Black
  Pearl, kept by ear over the DRS, Muldjord and Salamander hats auditioned) have one recording a layer, so a run of
  16ths at one level plays the same sample every time. Wanted: each hit of a sampled kit a little different, at no
  flash cost: its level about +-1 dB and its pitch about +-1 % (drum_on: the gain from the voice's velocity, the
  pitch from `v->s[5]`, the step), from the LCG `rk_take` already uses (deterministic renders and goldens). To
  decide: on the hats only or on every lane (the snare and kick already have takes), on MULDJORD only or on the GM
  and user kits too, a SETUP switch or always on; checked by ear on a 16th run, the goldens updated on purpose.
- (done 2026-10-15) **The grooves are the factory songs.** `grooves/` (sixteen generic grooves, `docs/grooves.md`)
  fill the firmware's slots 1..16 in `grooves/factory.txt`'s order (`tools/gen_songs.py`; until then every
  `songs/*.json`, the user's own set, which made the published package depend on what was in that folder). A slot
  plays its groove until the user sends a song to it (the Setlist tab, `--put`); an erased slot stays empty; the
  editor reads a factory song like any slot (editor.c through sng_fetch), so "copy the FM-1's songs into the set"
  takes the grooves too. (Superseded the same day by the two banks below: a user slot never written is empty.)
- (done 2026-10-15) **MIDI clock in: on / off, found where the pedal is.** The FM-1 already followed a clock with
  SETUP > LEARN > SYNC (INT / USB / TRS, G_SYNC); it moved to SETUP > PEDAL as MIDI CLOCK IN (OFF / USB / TRS, KNOB
  4, the same setting and storage: panel.c lights word), LEARN keeps MIDI LEARN and its clear. The web editor's
  Pedal card sets it on the FM-1 (a menu, SET of the SYNC global at once). For the user's rig the Ampero II Stage is
  the master: Global > MIDI > CLOCK OUT(TRS) on (docs/ampero-setup.md). MIDI clock out from the FM-1 (below) is not
  needed for that rig; the FM-1 and the Ampero are both USB devices, so no USB link between them.
- (tried 2026-10-15, turned down) **The ride's bell.** A third ride layer, the bell of the same Zildjian A 24" (Red
  Zeppelin key 53, 0.8 s, 12.8 KB) for the `X` hits, the tip for `x` and `o`. Rendered before / after on RIDE N
  KICK, HALF SHUFFLE, SEVEN and THREE OVER 4: the user preferred the ride as it was (two tip layers), so it was
  reverted (the commit stays in the history: its recipe "bell", gen_realkit.py's support for it, gp2song's bell
  mapping). The 19 KB of the app slot stay free.
- (done 2026-10-15) **Humanize.** SETUP > FEEL (a new section: SWING moved there from TEMPO) > HUMANIZE: OFF, LIGHT
  (the default), MORE; kept in the settings word (panel.c lights word, bits 26..27; a word saved before: off). Each
  step a little early or late (seq.c hum_shift through micro_units, as a nudge: LIGHT +-3 ms, MORE +-6 ms, at most an
  eighth of the step so the steps stay in order; all the lanes of a step together: no flams) and each hit a little
  louder or softer (hum_hit: +-16 / +-32 of 128, about 1 and 2 dB, set for the one hit the sequencer plays next,
  drums.c drum_hum_g, applied in drum_on after the layer is picked: an accent keeps its sample; a hard hit only goes
  down, the voice's velocity is at its top). Triangular spreads from a hash of the step's count (and the lane, the
  ratchet): it varies bar to bar but a render is the same every time. MIDI in, the keys and the auditions play as
  written. The pitch variation of the first idea (+-1 %) was left out: the level and the time carry the feel. Cost:
  about 0.7 KB of code, 16 B of RAM; host CPU +0.1 % at MORE (tests/target_budget.txt: the static count of mix_block
  jumped from inlining, noted there). The host tests run with it off (hostsim host_tracks_init, -DHOST_HUM) except
  seq2's own check (same hits on the same samples, levels within an eighth, timing within 3 ms, repeatable); the web
  player mirrors it (PLAY.humGain / humShift, the same spreads, test_web checks them against seq.c); fm1_render.py
  --humanize (default light). LIGHT chosen by ear on the renders (off / light / more on slow rock, classic rock,
  linear: "light is the best", 2026-10-15), so it stays the default. Verify on hardware: by ear through the FM-1's output.
- (done 2026-10-15) **Two banks: USER and FACTORY.** Sending songs hid the grooves (a slot written no longer played
  its groove), so the grooves became a bank of their own: songs 16..31 (`SNG_FAC0`, `SNG_ALL` 32 in seq.c), read from
  the firmware image (sng_fetch), read-only; the user's 16 slots in flash are empty until written. The pedal: PC 0..15
  the user's slots, PC 16..31 the grooves, PC 32 and on no song (A..D). SONGS has two pages as header tabs, USER and
  FACTORY (SEL the other one since 2026-10-30, ENV / LFO USER / FACTORY outright; also on LIVE with no song, whose 16 tiles and white keys follow the page shown); it opens on the
  loaded song's page, else USER, or FACTORY while USER is empty. LIVE's header says "song n" or "factory n"; EDIT's
  SAVE held on a groove answers FACTORY: READ-ONLY (sng_save_section 5). The autoload keeps a groove (last 1..32). The
  editor protocol: objects 48..63 GET the grooves, a PUT is refused (rc 1). The web editor's Setlist tab lists the
  grooves from the site's copy of `grooves/` (offline too, cached by the service worker): play, open in the editor,
  add to the set; the pedal-in player plays PC 16..31 from it. RAM +224 B (`sng_lib` 32 entries), the image +544 B (561728 -> 562272 B with the header hint). Tested: song_test
  (PC 17 a groove, PC 32 none, the autoload's 32), ui_pages_test (the pages, keys, start page, header), test_web.mjs,
  the emulator (boots on FACTORY with no user songs, PC 17 loads BLUES as "factory 2", PC 5 on an empty slot says NO
  SONG 6). Verify on hardware: ENV / LFO on SONGS, objects 48..63 over USB.
- (done 2026-10-15, five stages) **A Setlist tab that works without the device: the tablet as the drummer.** The set:
  up to 16 songs (the FM-1's slots) in the browser's localStorage (`SET`, tested: checked as the device would, kept,
  restored, a set file `{"backbeat_set": 1, "songs": [...]}` to export and import), added from JSON files (a drop on
  the card too) or the Song tab's editor, a row a song (16 fit a tablet), reordered, removed. Played there: the one
  player (`#splay`) moves into the tab that shows; previous / next song (also the arrow and Page keys: a page-turner
  pedal); a song picked while playing loads as a PC (the groove goes on); the pedal's PC n is song n of the set first,
  else the FM-1's slot. Live mode: the stage view (the song, the LIVE view, the tiles and transport, all big; the
  editor's chrome away), full screen, a screen wake lock (asked again when the page comes back); Esc leaves. The
  section tiles were made brighter everywhere (the user's request: hard to read with many sections). With the FM-1:
  "send the set" (`SET.sendPlan`: song n in slot n, the slots after it erased only where they hold a song; stopped)
  and "copy the FM-1's songs into the set". Checked: the web tests (the set, the send on the simulated FM-1) and in
  Chrome driven headless (the set stored and reloaded, a song played from the list, live mode at 1180 x 820 with a
  14-section song, the send on ?mock=1). To check on a real tablet: the wake lock, full screen, latency, the pedal
  through a USB MIDI interface. **Latency, by ear** (the user, 2026-10-24): the browser's player, driven by the
  pedal, is quite late, too late to play live with; it stays for authoring, trying and rehearsing, and the FM-1
  plays on stage (README, "Latency"). Not measured yet: where it comes from (the input, the page's scheduling, the
  output's buffer) and how it differs between USB and Bluetooth MIDI and between platforms.
- (asked 2026-10-14; not started) **MIDI clock out over USB.** The device follows a clock (SETUP > SYNC = USB /
  TRS, seq.c `mclk_event`) but sends none: MIDI OUT (SETUP > MIDI > OUT: KEYS / SEQ) has no F8 / FA / FB / FC, so
  BackBeat cannot be the master of a DAW, a looper or the Ampero (whose USB port takes a clock in: MIDI IN SOURCE);
  the other way round works: with the Ampero as the clock master, its looper stays in sync with BackBeat's drums
  (the user, 2026-10-24; docs/ampero-setup.md).
  Wanted: with SYNC = INT, 24 pulses a beat from the transport clock (seq.c, sample-accurate: a pulse every
  BEAT_U / 24 units, in the block that crosses it), START when the pedal or PLAY starts (after the count-in, on the
  downbeat), STOP on stop and at an ending's end, on the USB port (usb.c's MIDI IN endpoint: the packets as the
  notes go, CIN 0xF single bytes); a SETUP row (CLOCK OUT: OFF / USB) so it is asked for, off by default. To check:
  the jitter of the USB frames (1 ms) against the pulses, a tempo change by tap or by section (the pulses follow at
  once), never out while SYNC follows an external clock (no loop), and the editor's link sharing the port (SysEx
  between the pulses).
- (done 2026-10-14) **The editor's player follows a MIDI clock**, as the device does with SYNC = USB / TRS: on the
  Play card's MIDI input (the pedal's), the box "Follow its MIDI clock". `PCLK` (next to `PEDALIN`, pure, tested)
  reads the realtime bytes as seq.c `mclk_event`: the tempo every 24 pulses (40..240 BPM), START / CONTINUE from
  the top (the player keeps no place) on the next pulse, the downbeat, STOP; no count-in (the master counts); a
  section pressed while stopped starts on the clock's next beat; the LIVE view says `ext`. The phase: each beat of
  the clock (its Web MIDI time stamp on the audio clock) is matched to the player's own time of that beat
  (`PCLK.timeOf` over the steps scheduled) and the steps not yet scheduled move half the difference, 20 ms at most
  a beat. To check by hand with a real master (the mock has no clock): the lock at 60..200 BPM, a tempo ramp, and the
  output latency (the master's sound against the browser's; an offset setting if it shows).

- (done 2026-10-19, the same evening) **Two songs refused by the device** (asked 2026-10-19, evening: both
  "issue errors when sending to device"). The cause: both songs were imported in the browser that day and both carry
  `"kit": 46`, where every song that sends has kit 0. 46 was MULDJORD's index before 2026-10-15, when the GM kits
  went and MULDJORD became kit 0; `gp2song.py convert()` still defaults `kit=46` (the command line's `--kit` default
  was moved to 0, the function's was not, and the editor's import calls `convert()` without a kit). The firmware
  refuses a song whose kit is past the device's kits (`sng.c sng_read`: `kit >= DRUM_KITS`, rc 2, the editor's
  "not a song"). Done: `convert()` defaults to `KIT_DEFAULT` (0) like the command line, gp2song_test.py
  calls it as the editor does and checks the kit, the site rebuilt, the two songs' JSON set to kit 0. Still open: the
  device could clamp an old kit index instead of refusing the song (a song saved before 2026-10-15 has the same 46).
- **Demo songs for newcomers** (asked 2026-10-20: do the songs in `songs/` show a guitarist how the tool is used? No).
  `songs/` cannot be the overview: it is never committed, and every song in it is a transcription of a commercial
  record. It is also narrow (classic rock, mostly one band, nearly all 4/4, two of eight finished) and a song file
  shows sections, not how a guitarist plays them. The plan: (1) the factory grooves (`grooves/`, original, already
  shipped) as the range of styles; (2) two or three **original demo songs** built from them, written to show the
  workflow: a verse/chorus rock song with fills into changes, a break and an outro; a 12-bar blues shuffle; a 6/8
  ballad with a count-in; each committed with its **pedal plan** (switch, message, what happens), in the README or a
  `docs/demos.md`, and in the Setlist tab like the grooves; (3) a short video or audio clip of the user playing a song
  from the Ampero (playing over a record is not publishing its transcription). Also noticed:
  one `songs/` file held a copy of another song under its own name (sections P2/P3). (2) done the same day: `songs/` emptied by the user and renamed `song_examples/`, which holds three original
  demo songs (FIRST LIGHT, rock 4/4; BACK PORCH, a blues shuffle on 8T; SLOW TIDE, a 6/8 ballad) covering several
  sections, triplets, fill marks, fill bars, entries, breaks (a stop, the blues stop, a silent bar), flams, ratchets
  and outros, each rendered through the firmware's engine with its plan; the pedal plans are `docs/demos.md`. Not
  in the Setlist tab yet; (3) not started.
- **A crash after a fill** (asked 2026-10-20: "often times a fill is followed by a crash on beat 1 of the next bar").
  Today nothing adds hits to the bar after a fill: `live_block` restarts the pattern from its top when a pedal fill
  ends, but an entry plays only when a section comes in from another one (never on the same section looping, and it
  replaces the bar), and a crash written on the pattern's step 0 would sound on every cycle. The plan: a **landing
  accent** per section, an overlay on step 0 of the first bar after a pedal fill (CC 21, a fill bar or fill mode),
  a lane mask (crash, optionally kick) and a level, **added** to the pattern's own hits. A one-shot flag set in
  `live_block` where the fill ends; the drum track's step-0 read (`drum_src`) ORs the overlay in and clears the flag.
  The section whose bar it is carries it, so a fill into a change crashes the chorus and not the verse. **Only after
  a fill**: a plain section change (the white keys, CC 20, CC 27) gets nothing (the entry stays the tool for that).
  The format: a flags bit (as `SNG_F_ENTRY`, `SNG_F_BREAK`) and a byte or two (old firmware refuses such a song, code
  6; firmware and editor ship together); JSON `"landing": {...}`; the section editor a "Crash after fill" select
  (off, crash, crash + kick); `PLAY` in the web player mirrors `live_block`. Tests: `song_test.c` (a fill back into the
  same section, a fill into a change, no accent without a fill), `test_web.mjs`; the existing renders and
  `tests/golden.txt` do not change. Not started.
- **Your sounds over MULDJORD, lane by lane; kit extras as packs** (asked 2026-10-22, after the ride went to 2.0 s:
  the app slot has 15 KB left, so more of the kit cannot live in the firmware). The biggest reserve is USR3 + USR4,
  160 KB of flash outside the package (the installer never writes them, an update keeps them), already read in place
  by the voices (samples.c `smp_user_scan`: up to 16 zones a slot, a rate each). Today a song picks MULDJORD or
  USR3+4, all or nothing. The plan: a kit **MULDJORD + USR** (a kit number of its own, appended so songs keep
  theirs): a lane with a sound in USR3+4 plays it (USR3 the hard hits, USR4 the soft, as `DRUM_PAIR`), every other
  lane MULDJORD's, its layers and takes. "Kit extras" are then not a mechanism of their own but ready-made packs the
  editor's Drum kit page sends into those slots, the first **long cymbals** (the same Red Zeppelin ride at 4..5 s
  and a longer crash, hard and soft); the page shows which lanes a pack or the user covers. The cost: a lane lookup
  in `drums.c drum_on` and the kit's name (about 1 KB of code), the editor's player following the same rule, a
  pack or two (`tools/gen_realkit.py` rendering into slot images; `sampleio.user_slot`). The limits: a slot sound
  has two layers at most (USR3 / USR4) and no round robins (the slot format has neither: fine for cymbals, a step
  down for a snare); 160 KB in all (a 5 s ride in two layers at 22 kHz is about 110 KB, so long cymbals or a few
  short replacements, not both), shared with the user's own sounds; a fresh install has plain MULDJORD until a pack
  is sent (a step in the setup docs), and a song on MULDJORD + USR sounds as the slots of the unit it plays on (the
  editor warns). Not chosen: a slot format with layers and takes (the editor, the upload tool and the firmware all
  change, for little gain on cymbals), and the installer writing the data region (a riskier update path; not before
  the alpha). Not started.
- **512 steps a section** (asked 2026-11-09, the day after 255). Not a constant bump: the 255 is what a byte holds,
  and three places lean on that byte. The autosave (DRM2) stores 10 bytes a step plus a nudge in one sector
  (payload under 3840 B): a 512-step track is about 5760 B, so the project would span two flash objects and the
  save stops being one atomic write (both halves need a serial checked at load). The song format's length, fill
  bar, entry and break bytes become two (SNG3; sng.c, `fm1_song.py`, `gp2song.py`, the editor, the old format
  still read). The locks' step byte (0xFF free) lives in the project too; the re-grid map, the fill bar and entry
  lengths, the cursor and bank are bytes. MICRO_GET returns a byte a step in a 600-byte reply (chunking) and
  FILL_GET grows to 128 packed bytes (protocol 13). RAM about +13 KB (the four step buffers, their flams, the
  staging), from 74544 B to about 87800 of 98304. Unchanged: renders, the per-step work, the 16-step pages (32 of
  them). The gain: 32 bars at 1/16, 16 at 1/32, 21 at 16T, where 255 stops one step short of 16 bars at 1/16.
  **The cheaper step is 256**: a length byte of 0 meaning 256 (0 is invalid today) keeps SNG2 and DRM2, the project
  still fits its sector (about 3100 B), RAM grows by a few dozen bytes; only the two 0xFF sentinels move (the lock's
  free mark to its param byte, `RD_NONE` likewise). Not started; see the backing track entry below for where long
  sections led.
- **A backing track mode: a song played through** (the user, 2026-11-09: long sections made them "consider to have a
  backing track mode for storing essentially a song's midi file"). Not the MIDI file itself (parsing it costs code
  the image no longer has, and the pedal's bar-aware behaviour needs the sections and bars the importer computes once
  on the computer) but two additions to the song, in this order.
  **Layer 1, the arrangement**: a written order of sections with repeat counts, and the player advances by itself at
  each section's end as CC 24 does on a press; the last entry carries the outro flag, so the song stops on the bar.
  The pedal keeps every meaning (stop, fill, tap, CC 20 n jumps to marker n, next / previous marker, the ending; a
  jump resets the arrangement's position; count-in unchanged). Format: a header flag and an order list of up to 32
  pairs (section, repeats), about 70 B, SNG2 still readable (no list: the song loops as now). The importer writes the
  order from the markers and merges identical sections (a verse heard four times costs one). The SONG page shows the
  position (bar x of y); the site's player follows the list. About 1 KB of code, no RAM to speak of.
  **Layer 2, the through-composed part**: a section type holding an event list instead of a pattern (a delta and a hit
  byte a hit, nothing for silence, ticks of 1/96 beat so the file's feel survives the grid), played by tick on the
  same step clock into the same voices (renders, levels and lanes the drummer's; velocities collapse to the three
  levels as the importer does). Sizes: a rock part of 3 hits a beat over 4 minutes about 3 KB, a busy one (16th hats,
  fills) about 6 KB; a whole song 3..8 KB, against a song sector's 3800 B and a storage without multi-sector objects.
  Either one such section beside patterned ones inside the cap, or a home of its own in the free holes
  (0xC4000..0xC7FFF and 0xDC000..0xDFFFF, 16 KB each, enough for two long tracks without A/B: a torn write loses only
  that track, which the editor's file restores; read in place as the user samples are, no RAM copy).
  Do the arrangement first, then count the transcriptions that still do not fit a sector: the event list is worth
  its code only if that number is not zero. Not started.
  **Layer 1 started 2026-11-28** (the user: "a song or backing track mode ... specify section repetition counts and
  section transitions, with the added option of waiting for a transition request (not to a specific section, just a go
  to the registered next section) for long running improvisations, solos"). Decided with the user that day:
  - **The go is a CC of its own, CC 29** (not CC 24, which keeps meaning the next section by number). It lands at the
    section's end, as CC 20 (not on the next bar).
  - **An entry**: a section, its times (1..255) or **held** (until the go), and its **way into the next**: plain, the
    fill at the end (CC 21 value 2's: the fill bar after the last bar; a section without one: fill mode in its last
    bar), or the **fill from bar b** of its last time through (the user's example: a 2-bar fill in bar 3 of a 4-bar
    section, then the change). The change follows the fill, as CC 21 with CC 20 does: a 1-bar fill from bar 3 of 4
    changes after bar 3. The last entry's end is the stop (its fill first, if it has one).
  - **A jump follows**: a section asked for by the pedal (CC 20, 27, 24, 25, 28) lands as it always did, and the
    arrangement goes on from the entry naming it next after the one playing (wrapping); a section not in the order
    leaves the arrangement waiting until the go, which starts it from its top. An ending (CC 22) or a section the
    pedal cued takes the place of the entry's own change; a fill already asked for is the way out.
  - **A go too late for the fill** (in or past bar b): the next time through is the last, so the written fill plays
    (chosen by Claude, not asked; the other choice: the change at this end without the fill). Revisit if it feels slow
    on stage.
  Format: the header's flags bit 2 (`SNG_H_ARR`), the arrangement last (after the song's note): a count (1..32), then
  3 bytes an entry (section | way << 4, times with 0 held, the fill's bar). An older firmware reads such a song and
  loops it as before (the bytes after the sections are not checked). The device keeps it when SAVE held repacks a
  section, and the SECTIONS screen's copy, take out and move renumber the entries (a section taken out takes its
  entries with it). Code: `pedal.c` `arr_*` and `pedal_go`, `seq.c live_block` calls `arr_bar` at each bar line,
  `sng.c` checks and reads it; `tools/fm1_song.py` writes it from `"arrangement"` (its docstring) and describes it.
  Tests: `tests/arr_test.c` (the go from stopped, the counts, both fills, the hold and the go, a go past the fill's
  bar, jumps, the same section twice, the packed form and the edits), `tests/example-arrangement.json`. Golden renders
  unchanged. Image 572200 B, RAM 74592 B.
  **LIVE and the editor, the same day.** LIVE shows the place: "PART 2/5" and "2 OF 3" (or "HOLD", amber) on the bar's
  line, at the name's right on the bar-big layout (`ui_drummer.c live_arr`); a held entry with nothing cued says where
  the go leads on the state line, "GO > OUTRO" (or STOP). Renders: `live-arr`, `live-arr-hold`, `live-big-arr`,
  `live-big-arr-hold` (ui_pages_test). Image 572900 B. The editor: `SNG.arrOf` / `pack` / `check` / `unpack` (the bytes
  as `fm1_song.py`'s; a slot read back keeps the arrangement, `SNG.summaries` counting its bytes), the Song tab's
  Arrangement (an entry a row: section, times or hold, plain / fill at the end / fill from bar b, moved, taken out; "Play
  it through"; the entries kept by section number and renumbered with the sections' copy, move, split, merge and
  delete, `SED.arrRenum`; a name in a loaded JSON resolved to its number; "Play this section" loops without it), and
  the player: `PLAY.arr*` and `PLAY.go` the firmware's rules (test_web.mjs plays the arr_test.c song and gets the same
  bars), a Go button (key a), the pedal input's CC 29, the place and GO > on the view. Checked in headless Firefox:
  the rows, Play it through, the hold, the go. **The leftovers, done 2026-12-29** (asked: "finish the arrangement mode
  leftovers"): (1) `gp2song.py` writes the order (`convert`, `arr_entry`): every section of the file in its order an
  entry of the section kept for it (a skipped repeat: the one it repeats; with --sections, a section left out: the
  kept one with its body, else no entry), times = its bars over the kept pattern's (after the cuts to fit the sector),
  and the way out when its bars end off the pattern and the section has a fill bar: the bar the fill starts in when
  it takes the place of the last time's last bars (8 bars of a 2-bar pattern closed by a 1-bar fill: x4, fill from
  bar 2), "end" when it follows whole times through (6 bars and a 2-bar fill on a 1-bar pattern: x6, fill at the end).
  Two entries of one section in a row with a plain way between are one. Not whole times through: the nearest count
  and a log line; over 32 entries: none, a log line. Fills inside a section of the file (a deviating bar that is not
  its last) are not written: with a fill bar of its own an entry's fill is extra bars, which would not be the file's
  bar count (chosen by Claude; the editor's nested fills are the place). The entries' bytes count in the fit
  (`packed_size`). gp2song_test.py (the synthetic file's order, --sections, `arr_entry`'s four shapes),
  midi2song_test.py (the bytes, last). (2) `docs/ampero-setup.md`, "A song played through: the go (CC 29)"; the
  README's pedal table and a paragraph; CHANGELOG, Unreleased. (3) The site regenerated. **On the unit 2026-12-31**
  (the user, the arrangement build with that day's USB HOST): "arrangement mode is working correctly". Not told
  apart in that: CC 29 from the Ampero, an imported file's order against its recording.
  **A mode, the same evening** (the user, after the first install: "I want this to be a mode playing, 'arrangement' for
  example"; then "long press home to enable arrangement, there should be some UI element that indicates it is
  active", LIVE by default, CC 29 the next section in LIVE). `seq.c arr_mode`: 0 LIVE (the arrangement ignored: the
  sections loop until the pedal says otherwise, CC 29 as CC 24), 1 ARRANGEMENT; LIVE at power-on, not kept. HOME held
  0.7 s on the song screens turns it (`ui_drummer.c drummer_input`, BT_HOLD, unused until then; the release is no tap,
  so the layout stays; a HOME that unlocked a layer is not taken), with a message (ARRANGEMENT ON / OFF, "ON: NONE IN
  THIS SONG"). The badge: ARR after the song's number on LIVE's header, both layouts, filled in the drums' colour when
  the song has an arrangement, framed grey when it has none (`live_head`; renders `live-big-arr`, `live-arr-none`).
  Turned on while playing, the arrangement takes the section playing (its entry, counted from the pattern's next top);
  stopped, its first entry's section is cued. Turned off, what it cued (the next entry, the last entry's stop) is
  dropped and the section loops; a fill it armed plays (`pedal.c arr_mode_set`). `sng_narr` is the entries played (0
  with the mode off), `sng_has_arr` the song's. The editor's player has it too: an ARR button by the song's name
  (`PLAY.arrModeSet`, kept from song to song for the page's session, off at load), "Play it through" turns it on. Tests:
  arr_test (off: loops, CC 29 next; on mid-play: follows; off: the cue dropped; on stopped: the first cued),
  ui_pages_test (HOME held on and off, the tap after a hold none, the tap still the layout), test_web.mjs (the same
  three in the player), headless Firefox (the badge, off clearing the place). Image 573500 B.
  **Fills inside a part (2026-11-30)** (the user: "I want to specify how many times a section repeats, but I don't
  want to have to add a new entry just because of a fill, I want to have a nested list of events for each section
  with the possibility of filling at repetition X or repetition X, bar Y"; the same section twice, the earlier advice,
  was what they did not want). Each entry has a list of fills, each on repetition X or every Nth one, with a bar Y or
  none, counted through a held part too. What a fill does follows the section's own kind (the user: "there are two
  types of possible fills: either it's built into the section and replaces the original pattern bars, or it plays
  after; naturally the default option follows this"): a section whose fill is in its marks plays fill mode from bar Y
  (none: its last bar) to the end of that time through, the bars replaced; a section with a fill bar of its own plays
  it after that time through (no bar: extra bars, the next time from the pattern's top, as CC 21 value 2) or inserted
  before bar Y (asked: "inserted (extra bars)": the pattern goes on from bar Y after it, the time through longer by the
  fill's bars, nothing written skipped). On the last time through the entry's own way into the next comes instead
  when it is a fill; with a plain way a fill of the list plays and the change follows it (inserted: after the whole
  time through, `arr_defer`). Format: after the entries a count byte and 3 bytes a fill (entry, N, bar | 0x80 every),
  64 a song (SNG_EVT_MAX); the SECTIONS screen's take out drops a removed entry's fills and renumbers the rest. Code:
  `pedal.c arr_event`, `arr_fill_arm`, `arr_cue` (out of `arr_final`); `seq.c seq_seek_bar` (the clock to bar Y's
  start, as a landing's reset) and `arr_seek` / `arr_nocount` in live_block's restart after a fill bar. LIVE says
  FILL ON BAR n for a fill waiting for a bar inside the time through (it said FILL AT THE END for any wait over one
  bar line). The editor: "fills" in the entries' JSON ({rep: X} / {every: N}, bar), the Song tab's rows with a
  nested line (repetition / every, N, "after it" or "last bar" by the section's kind, or bar Y; + fill), the player
  the same (`PLAY.arrEvent`, `arrFillArm`, the seek in PLAY.bar). Tests: arr_test E1..E5 (marks on rep 2 and from
  bar 2 of rep 3; a fill bar after rep 1; inserted before bar 2, the drum track at its step 18 an 8th into the next
  bar; inserted on the last time, the change after the whole; a held part every 2nd time before bar 1, the go; the
  SECTIONS take out), test_web.mjs the same bars in the player, headless Firefox (the nested list: add, kind, N, bar,
  remove, the JSON saved). Image 574380 B.
- (asked 2026-12-03 as a MIDI out with no computer, and 2026-12-31 for the Ampero, set to send its footswitches over
  USB as well; **done 2026-12-31; on the unit that day the Ampero II Stage was found and its MIDI messages arrived**,
  after two rounds: "ON: NO DEVICE" with the first build, "NO MIDI IN IT" with the row saying how far the search got
  (`uh.diag`: so the Ampero answers with no 5 V on the cable), then in with any bInterfaceProtocol taken on the MIDI
  streaming interface and a packet size over 64 taken as 64 (usb_host_desc.h; it needed the second, below; the row
  now shows the step and the descriptors' figures, `uh.dstep`, `uh.dm`). Image 578620 B then; 578832 B with the setting kept: **2732 B left**.
  The Ampero II Stage on USB, read on a computer 2026-12-31 (lsusb, its other-speed descriptors, ALSA's
  stream list): **a hub with two devices behind it**, both high-speed. `84ef:0053` "Ampero II Stage MIDI": one
  configuration, audio control and a MIDI streaming interface (protocol 0), bulk endpoints 3 OUT and 3 IN with a
  packet size of 512, and no device qualifier or other-speed descriptors (it stalls them), so a full-speed host is
  told 512 too: that is what turned it away, and the 64 taken for it is what let it in. So the hub walk is needed
  for the Ampero: not to be dropped for flash. `84ef:0052` "Ampero II Stage Audio": USB audio 2.0, 8 channels out
  and 8 in, 44.1 to 192 kHz, 16 bits in 2 bytes (packet size 400) or 24 in 4 (800), asynchronous with implicit
  feedback (the 8-channel IN stream is the feedback), plus DFU; its other-speed configuration is the high-speed
  one, byte for byte. **No USB audio from the FM-1 to it** (asked the same day): on the FM-1's full-speed bus a
  packet goes once a millisecond, 44.1 kHz of 8 channels at 16 bits is 706 bytes of it against the endpoint's 400
  (sized for eight packets a millisecond), the feedback stream would need 1411 against the bus's 1023, and there is no
  2-channel or lower-rate setting. The audio stays on a cable (the FM-1's output to the Ampero's AUX IN or return).
  The rest below is still to verify) **USB HOST: the FM-1's USB-C as the host of a
  USB-MIDI device.** SETUP > AUDIO > USB HOST (ui_menu.c MI_HOST; first never saved, as in Melodee; **kept with
  the settings since 2026-12-31**, asked the day it first worked: panel.c `usb_host_keep`, bit 19 of the lights
  word. Every start is still a device first; main.c makes it a host 0.6 s into the loop, about 1.5 s after the
  port came up, unless a computer has sent the device a request by then (`usb.setups`): switched on with a
  computer on the cable, the editor and the web installer find the FM-1, and the row says ON: A COMPUTER HAS IT.
  The update key, the rescue key and the dongle do not depend on any of it. OFF brings the device side back at
  once. **On the unit 2026-12-31** (the user, the 578832 B build installed that day): "it's working correctly".
  Not told apart in that: a start on a computer's cable staying a device; a start with nothing on the cable). The host code is
  Melodee 1.6.1's (github.com/keremimo/melodee, GPL-3.0-only, a Felucca fork like this one; a clone in
  `../../melodee`): `firmware/src/usb_host.c`, `usb_host_desc.h`, the two host helpers in `hal/fm1_usb.h`, and its
  test with a model of the SIE and the bus (`tests/usb_host_test.c`). What it does: waits for a device on the line,
  resets the bus, enumerates with blocking EP0 transfers from the main loop (the drums play on, the screen waits),
  walks the configuration as it arrives for the first MIDI streaming interface (an audio interface with MIDI lists it
  last), goes through a hub and a hub on a hub's port, then leaves host EP1 to the TIMER5 poll: IN packets to
  `midi_in_q` as cable 0 (so the pedal map, the notes and MIDI CLOCK IN = USB work as from a computer; SysEx and Song
  Position dropped), OUT from `midi_out_q` (MIDI CLOCK OUT's clock, OUT = SEQ's notes), each packet kept until the
  ACK. A stall, 16 errors in a row, 500 ms without an ACK or 8 ms of an idle line end the session: the bus is reset
  and the device looked for again. Changed from Melodee: one output ring (it has a second for the clock), no note
  owners to release, the switch stops this firmware's audio stream, console and editor state. Away while a host: the
  editor, USB audio, the update over USB, TRS TO USB. The header says HOST (dim: waiting; lit: a device). Cost:
  3988 B of flash (574380 to 578368 B: 3196 B left in the app slot), 112 B of static RAM. **Not driven: VBUS.** The
  device needs its own power; the Ampero has it, but whether it attaches with no 5 V on the cable is the first thing
  to see (else a powered hub between them). Melodee's own notes say its host OUT was never tried on hardware; h1
  (github.com/jakehandy/h1, MIT) shows the input side working on an FM-1. **Verify on the unit**: the Ampero found
  (alone, then through a powered hub); a footswitch's CC and a patch change taken; its clock followed (MIDI CLOCK IN =
  USB); the FM-1's clock reaching it (MIDI CLOCK OUT); unplug and replug; USB HOST OFF and the editor back; an update
  started from a host session (OFF first, or a power cycle). Open after that: a quicker way to the setting than the menu, if it is still
  wanted now that it is kept.

## The battery (2026-10-27)

The user asked (2026-10-26) whether the firmware could be made more efficient for the battery: nothing measured,
no complaint yet, "wondering". What was found, what was done, what to measure. Nothing in BackBeat managed power
until then, and no number exists: the first step is the measurement, not a change.

**What the firmware did, up to 0.9.** (1) The core never halted: the main loop spun at full speed for the rest
of each 15 ms frame, polling the panel and the editor's link. The pi32v2 has an `idle` instruction that halts the
core until the next interrupt, and the SDK's own idle task spins on it; Felucca had no equivalent, and runs at
whatever clock the boot loader leaves (the SDK's `clk_set` is in a closed library; the bridge's notes have lsb_clk
at 192 MHz under the SDK), never lowered. (2) The audio engine rendered every block, playing or not: stopped, the
reverb, the echo, the master chain and the limiter ran on silence; on the host the idle mix was about 60 % of the
playing mix (tests/cpu_baseline.txt: idle 586 against idle + drums 1000). (3) The codec and I2S run always; the
four control lines (PC0, PC1, PC2, PC6) are set once at init and the chip is not identified, so there is no mute or
shutdown path. (4) The backlight is full on or off: SCREEN OFF exists, default NEVER, no brightness. (5) The rest is
cheap: the 10 kHz scan, the LEDs' duty, the ADC reads, the dirty-signature redraws; USB without a cable retries once
a second (keeps the 48 MHz PLL and the PHY up: small).

**Done (after 0.9).** (1) `fm1_idle()` (hal/fm1_sys.h) in the main loop's wait between frames (main.c): the core
halts until TIMER5's next tick (100 us) or the audio block, and sleeps the rest. As the SDK does it with DMA audio
and USB running. (2) **The audio gate** (fx.c before mix_block, core.h): after 3 s of silence (the output exactly
0, the mix before the MASTER knob within -54 dBFS: the buses keep a DC residue of some -13 after a tail, the master's
DC blocker takes it out) with the transport stopped and nothing sounding, the mix is skipped and the block zeroed:
the reverb's and the echo's lines, the limiter and the beds stay as they are and go on when sound comes back; 3 s is
longer than the echo's line (1.49 s), so the zeroed block is what the mix would have given, and `tests/golden.txt`
is unchanged. The sequencer's events_block still runs every block, so what opens the gate does so in the block it
arrives: the transport, a count-in, a roll (seq.c seq_quiet); a drum voice, the click or a declick tail
(drums.c drums_sounding: a key, the pedal, MIDI, the editor's audition all end in drum_on); TEXTURE asked to play or
still fading. DUST's hiss turns with PLAY only, so DUST on leaves it closed. On the host (tests/gate_test.c): closed
3.00 s from rest, 5.0 s after a kick with the default sends, 8.3 s after a crash into the largest reverb and the
echo, 4.3 s after a groove's stop; TEXTURE turned on while closed is heard in the next block. `audio_gated`:
SETUP > AUDIO LOAD reads 0 then; the console's `status` (`audio_gated`, `gate_blocks`, `screen_dark`); the
battery log. (3) **The battery log** (battlog.c): one reading a minute of `song.batt_raw` (the SARADC's raw 10
bits on PB1, smoothed) in .noinit RAM (1024 minutes, 17 h, a reset or UBOOT keeps it, a power-off clears it), with
the minute's flags: playing, played, the screen dark, a USB host alive, the gate closed, the first minute after a
boot. Read over the console (SETUP > USB SERIAL = ON): `batt`, `batt clear`; `tools/fm1_batt.py` prints the
readings and the slope of each run of minutes in one state, in raw counts an hour (the counts to volts are not
calibrated: the number to compare is the slope, between states and between firmwares).

**Measuring (the user, to do):** on the battery, the cable out (in, it charges), an hour or more in each state,
then the cable in and `tools/fm1_batt.py --csv`: stopped with the screen on; stopped with the screen dark (SCREEN
OFF 1 MIN); a song playing (the pedal or PLAY, the speaker at a usual level). The slopes rank what is left below.
A charger alone leaves no host flag: note when the cable went in and out. The same three runs on the 0.9 package
(docs/firmware/backbeat-0.9.fwsc) give the gain of the idle instruction and the gate.

**On the first unit, 2026-10-27:** installed over USB (FM-1_900 -> FM-1_985, the usual path); it restarts,
enumerates and answers the identity SysEx. Over the console, 19 s after a boot, stopped: `audio_gated 1`,
`cpu_pct 0`, 21002 blocks skipped (15 s of the 19), `late 0`, the worst block 732 us; the audio halves, TIMER5's
ticks and the UI frames advance at their rates between two `dbg` reads 2 s apart, no USB reset or suspend. So the
core idles through `fm1_idle()` with the audio DMA, the scan and USB running, and the gate closes on the unit.
**The first run, 2026-11-06, and what it found.** An hour on the battery, stopped, the screen on, 0.9.4 verified: the
log held 63 readings and every one was 625, the cable out or in. The reading never moved because SLOOP's smoothing,
`raw += (b - raw) / 32` in whole counts (main.c, since SLOOP 2.0), adds nothing while a sample is within 31 counts of
the reading: it freezes at the first sample after a boot and follows only a jump of 32 or more, then a count a frame
while the gap stays that wide. So the screen's bars (thresholds 30 apart, ui_draw.c) and the log were both reading
the boot value. Fixed: the IIR keeps an accumulator in 1/32 counts (`acc += b - acc / 32`, the reading `acc / 32`
rounded); `status` prints `batt_last`, the last raw sample, next to `batt_raw`. The measurement starts again with
this build on the unit; the run above is discarded. The user, asked where the battery shows (the parameter pages'
header only, ui_draw.c draw_head; LIVE, SETUP and ABOUT have their own): "add it to the LIVE header", so the icon is
`batt_icon` (ui_studio.c, with `batt_level` and `batt_shown`, moved there since ui_drummer.c comes before ui_draw.c in
felucca.c) and LIVE's header has it (live_head, in its signature): on the second row left of "bpm", USB to its left
with a host, until 2026-11-13; since then on the song's row, left of the transport, USB under it (asked: "move the
battery indicator to be on the same row as the song title, put the usb label underneath").

**Run 1 (2026-11-06, the fixed reading): stopped, the screen on, an hour.** `docs/battery/2026-11-06-run1-stopped-screen-on.csv`.
The reading 619 with the cable in, 613 a minute after it went out, 604 after 61 minutes: -7.0 counts an hour over the
whole hour, -5.7 over the last 50 minutes, -4.2 over the last 30: the first minutes are the surface charge going,
the slope then settling. The gate was closed throughout. Against the icon's range (618 full, 531 the last bar's
threshold, some 90 counts), a stopped unit with the screen on would run a day or so, if the curve stayed as flat:
the cell's curve is not straight, so this is a first figure for the ranking only. Still to verify (the user): the load back on a hit; the log over
a run. Found on the way: a setting changed in SETUP reached flash only when the menu closed (menu_close), so USB
SERIAL set ON and the unit powered off from the menu lost it; now every change in the menu marks the settings for
the save when quiet (ui_menu.c mi_set, `settings_later`; tests/ui_pages_test.c), the menu open or not.

**Run 2 (2026-11-06): stopped, the screen dark, an hour.** `docs/battery/2026-11-06-run2-stopped-screen-dark.csv`.
SETUP > SCREEN OFF = 1 MIN, the cable out: 613 with the cable in (the unit had charged a few minutes only, after run 1),
606 the minute after, dark from minute 3, 602 at minute 61: -3.5 counts an hour over the 59 dark minutes, against
run 1's -4.2 over its settled last half hour and -5.7 over its last 50. The screen is worth less than a count an
hour, so a stopped unit lasts about as long dark as lit: the idle core and the codec draw the rest. (Run 2 started
lower and later in the surface-charge decay than run 1, so part of the difference is that, not the screen.)
Next: playing, the jack in an amp at its loudest.

**Run 3, first try (2026-11-06): playing, the jack in an amp at its loudest, about 70 minutes: lost.** The unit was
switched off before the cable went back in, and the log lives in RAM that a power-off clears (above). One number
survives: `status` read 601 a minute after the next boot, the cable in. The cable in has so far pushed the reading
up by 6 to 10 counts within a minute or two (619 against 613 in run 1, 613 against 606 in run 2), so the cell stood
around 590 to 595 when the cable went in, down from run 2's 602: some 8 to 12 counts over 70 minutes, 7 to 10 an hour,
two to three times the stopped rate. A guess from one reading, for the ranking only; the run is to be done again, the
cable in before the switch goes off. If that rule bites again, the log could write a summary to flash every ten
minutes.

**Left (in the order the measurement should decide):** the backlight by PWM (PA2 is on or off and shared with the
key matrix's /OE; the dark mode shows the scan can force it low for its reads, so a duty cycle from the 10 kHz tick
is feasible: a SETUP > SCREEN > BRIGHTNESS row; flicker and the matrix reads to check on the unit); the speaker
amplifier asleep after a few idle minutes, if one of the codec's control lines is a shutdown or mute (the chip to
identify from the board first; an amplifier's quiescent current is often tens of mA); a lower system clock while
stopped (the PLL dividers to reverse engineer; a lower clock tightens the audio budget: last, and only if the core
matters by the numbers); whether the radio's power domain is off at all (never enabled; a measurement tells).

## JAM removed (2026-10-27)

Asked: "let's remove the JAM feature entirely from this project, I don't see myself using it on the device". JAM
was what was left of SLOOP's own way of playing, dormant since 2026-10-19 (the item above): the four project slots
that doubled as its sections A..D (`proj_slot`, flash objects 1..4, backup objects 2..5), the live sections and
the quick chain (SAVE held + keys, `ui_layers.c` LY_SONG, `seq.c` chain_*), SONG REC and the song chain
(`arranger.h`, `arrangement` in bytes 48..83 of the settings object, song mode), the SONG chain page
(`ui_song.c`, the SONGS list's last row "JAM: SECTIONS A..D"), the JAM PROJECTS pages under SETUP > SYSTEM
(SAVE's PROJECT and TOOLS pages: load, save, erase, new), the editor's `PROJECT` command and its Jam tab.

What the device does now without a song: the drum track's own pattern loops (PLAY), the grid edits it, and
there are no sections: the pedal's section commands, LIVE's keys and NEXT / PREV do nothing (`pedal_ready` 0),
PC 127 unloads the song and keeps its last section's pattern in the track. SAVE is no longer a layer: tapped
anywhere it opens SONGS (from SONGS, LIVE), held on the drum grid it writes the section into its song as before,
and with no song it says NO SONG TO SAVE INTO. The LIVE header's second line reads "keys: songs" with no song.

Kept on purpose, for compatibility: the settings object keeps its size and magic ("PER3"), bytes 48..83 are
reserved zeros (`persist_t.reserved`); a backup from before restores with its objects 2..5 left out (the
firmware answers rc 1 to a BK_PUT of them, the editor skips them); flash objects 1..4 are retired with 5, 6
and 8 (`storage.c` OBJ_RETIRED: never read or written, their 8 sectors at 0x97000.. free); the global ids
G_SLOT, G_LOAD, G_SAVE, G_CLRSEQ, G_NEWPRJ and the command id 9 keep their numbers, unused. The renders are
unchanged (tests/golden.txt as it was).

Tests: `tests/arranger_test.c`, `song_ui_test.c` and `song_audio_test.c` (all arrangement) are gone;
`pedal_test.c` runs on a song of four sections (tests/songbuild.h, the packers shared with song_test.c)
instead of the slots, every check as before; seq2_test lost the quick chain; ui_pages_test checks SAVE's tap
and hold without the layer, the SONGS list of 16 rows, SYSTEM's two rows; storage_test checks the retired
objects refuse a save; song_test checks PC 127 leaves no sections. The web editor: test_web.mjs follows
editor.c's ED_BK_IDS and the mock's protocol. Installed on the first unit over USB (2026-10-27) and checked
over the editor protocol: INFO answers BACKBEAT 0.9 v11, BK_LIST lists 25 objects without 2..5 (the twelve
songs kept, their lengths as before), BK_GET of 2..5 answers rc 1, the settings object is 88 bytes PER3 with
48..83 zero (the arrangement bytes cleared by the restore at boot), the pedal settings kept (channel 16,
no count-in). By hand (the user, 2026-10-27): SAVE's tap, SONGS' last row and SETUP > SYSTEM as meant; SAVE
held did nothing on LIVE, the hold was EDIT's only, so it is LIVE's too now (ui_input.c holds_input, ui_pages_test),
and ABOUT names this repository (github.com/ForrestPanda/backbeat) above SLOOP's. Still to verify by hand: SAVE
held on LIVE, a song through the pedal, a restore of an older backup.

**2026-10-29: the division re-grids the pattern.** Milestone 5b's note above. On the unit, to verify by hand: the
SEQ layer's DIV knob on a section with hits (the hits stay on their beats, the length halves or doubles, the
message over 64 steps, 255 since 2026-11-08; since 2026-11-08 also under swing 67 to 16T: an "and" on the triplet step and DIV: SWING KEPT), EDIT + OCT- after it, SAVE held after it (the section's fill bar and entry still right
when the song comes back), and the editor's PATTERN page DIV with the drum grid open (the grid re-reads).

**2026-10-29: drafting songs on the device (milestone 6e, all three steps).** The HIT knob, the song's header
saved with the section, and the SECTIONS screen with new songs from an empty slot. Host tests and renders only;
the hardware checks are listed under 6e.

**2026-10-29: LIVE's other layout, the bar big.** Asked: "a large number regarding the current beat of the total
beats in the measure like 1/4, 2/4, 3/4" and "only the current section, not all of them at once"; of five mock-ups
(the tiles as now; the beat big under the header; the section only with the next one big; the beat and the section
with the next one big; the beat filling the top in place of the header) the user picked the fourth with the beat
lights taken out for bigger digits, and both layouts kept, HOME cycling them. Seen rendered, they turned it round:
"switch the beat counter with the bar in section counter as that's what's most useful for me for transitions", and
the beat lights back "when there's no cue": the bar of the section is the big number (the count-in's count), the
beat of the bar beside it, and the state area shows the lights (tall) while no section is coming. `ui_drummer.c
live_big` and `live_state`'s big form, `panel.c live_view` (bit 9 of the settings word, SLOOP's REC MODE bit, which
BackBeat never wrote), `gfx.c`: the font's shift became a scale, the L and the new XL font (S at 5x, 80 px digits)
share S's bitmaps and tables, so XL costs no flash of its own (`tools/gen_font.py`). ui_pages_test renders live-big,
live-big-nocue, live-big-countin, live-big-cued. Not on the unit yet: to check by eye that the 5x digits draw
within a frame at a bar change, and that the layout comes back after a power-off. 2026-11-09, the user: "with
double digit bar numbers the UI can no longer show the beat count correctly, let's remove it as I don't think I've
really used it, instead I prefer to follow through the bars": the beat of the bar is gone from the right of the big
number (the header's lights still show it); the count-in keeps its COUNT label there, stopped keeps CUED: PLAY.

## SLOOP 2.7 to 2.8.4, what was taken (2026-10-30)

Asked "are there any updates from sloop that make sense in the context of backbeat?": the 14 upstream commits since
the fork point (cb6dedc, SLOOP 2.6 of 2026-10-11) read against BackBeat's own code, then "do all of these points".
Taken:

- **The rescue key never worked.** The key matrix reads only while PA2, the backlight (active low), is driven low;
  `recovery_key` (recovery.c) scanned before `lcd_init`, so OCT- at power-on was never seen, in SLOOP 2.6 and here.
  SLOOP 2.7.2 measured it on an FM-1 and drove the backlight first: `fm1_lcd_backlight_on` in hal/fm1_lcd_hw.h,
  called before the scan (`RECOVERY_KEYS_ON`, the host test counts it). The automatic rescue after two failed starts
  and OCT- + OCT+ held 5 s never depended on it. **Verified on the unit 2026-10-30:** OCT- held while switching on
  brought the BACKBEAT USB RESCUE screen up (identity FM-1_000 on USB, seen from the computer), the first time that
  route ever worked on this unit; off and on again, BackBeat back.
- **The master rounded** (SLOOP 2.8.4, "clean fades", SLOOP Pro #4): `(x >> 2) * m >> 10` floored the output to
  steps of 4 LSB times the MASTER, signal-correlated distortion that stays as loud while a hit fades, on the jack and
  USB; dsp.c `MULQ12R` keeps the low bits (~6 ops), used by the master and DUST's drive (fx.c). The drums' own LEVEL
  is a Q15 multiply without a pre-shift and was never affected. Golden renders updated (every render moves by an LSB
  here and there). Heard on the unit the same day (the user: "tails sound better").
- **A user kit zone's root clamped** (drums.c, SLOOP after 2.8.3): a typed root of 300 shifted the pitch by 2^20.
- **The installer finds the update loader by its handshake** (web/fm1ota.js, SLOOP 2.8): Windows often names the
  re-enumerated loader generically ("USB MIDI Device"), so the name filter missed it and the install stalled at "the
  loader did not appear". `find(filter, deep)`: the named ports first, then, hunting the loader only, every other port,
  accepted solely when it answers the FM-1 handshake (other gear returns no identity); `probe` pairs an input with the
  output of the same or a containing name first ("MIDIOUT2 (Felucca)"), else any; 60 s for the loader and the way
  back. test_web: the loader under a generic name installed and resumed, an unnamed port probed only deep.
- **The editor matches the FM-1's port names** as the installer does (editor.html `FM1_PORT`, `fm1Ports`, SLOOP
  d315ad8): Windows and macOS keep the port name of the first FM-1 firmware they saw ("X0X FM-1", "USB-MIDI"), and
  BackBeat's editor looked for "felucca" only. The pairs in rank (Felucca / SLOOP, FM-1, the generic names), the first
  that answers INFO kept; the state watcher and the Pedal card's port list take the same names.
- **The clock's tempo is the mean of the last 8 beats** (seq.c `mclk_tempo`, SLOOP 2.7.2 / 2.8): taken when it moved
  0.8 BPM or more, a beat 5 BPM off starts the window over, so a master whose beats jitter no longer flickers BPM.
- **Knob acceleration** (ui_input.c `accel`, SLOOP 2.7 after JIANT FM): progressive by the time per detent, capped by
  the range (x16 on the tempo), only while the turn goes on in one direction, so a reversal never jumps; SLOOP 2.6's
  x3 / x6 step before. Always on (no menu entry: BackBeat's knobs are few).
- **MIDI CLOCK OUT** (SETUP > MIDI 2, KNOB 4; seq.c `clkout_block`, SLOOP 2.7's CLK OUT): BackBeat the clock master
  on USB, 24 pulses a beat at the tempo, sent stopped too, START with the downbeat's pulse as the sequencer starts
  (after a count-in: then), STOP as it stops or the setting turns off; only while MIDI CLOCK IN is INT. A setting of
  the FM-1, kept in the MIDI part's spare byte (project.c `midi_part`, 2 x ML_N + 5; a part saved before reads 0:
  off), no global id, so the editor protocol and the projects are unchanged. **Verified on the unit 2026-10-30**
  (aseqdump on the FM-1's port): pulses while stopped, START then its pulse at PLAY, 380 pulses and 63 drum notes
  over four bars, STOP at STOP, pulses on after. (The Ampero's looper over TRS stays the other way round,
  docs/ampero-setup.md: the Ampero the master.) Installed on the unit the same day (the whole set below it too).
- **The crash screen** shows the stack pointer too and stays 10 s (main.c `fm1_fault`, SLOOP 2.7.1: time for a
  photo), and **the two stacks are painted at boot** (`stack_paint`, 24 KB main and 8 KB supervisor, hal
  `fm1_sp / fm1_ssp / fm1_usp`): the console's `status` says `stack_main_free`, `stack_sup_free` and `stack_sp`, the
  bytes above each guard band never reached since boot and which region the main loop runs on. What they say decides
  whether `_guard0` may move up and the pool grow (milestone 8's RAM). **Read on the unit 2026-10-30** (the console
  over USB SERIAL, 84 s after boot, idle): `stack_main_free 23160` of the main stack's 24320 B, `stack_sup_free 7216`
  of the supervisor's 7936 B, `stack_sp 0x1C79EB8` (the main loop on the main stack, 328 B below its top): about
  1.2 KB and 0.7 KB used, the paint's 512 B margin included. Read again at 237 s, after a song with fills, section
  changes and every screen (LIVE, SONGS, SECTIONS, EDIT, SETUP; 12 voices at the peak, five blocks with none free,
  the worst block 2333 us): **the same numbers**, nothing went deeper than the paint's starting line. So playing and
  the screens take under 1.2 KB of the main stack and under 0.7 KB of the supervisor's, and 20 KB of the main
  stack's 24 KB look free for the pool (milestone 8). Read a third time at 953 s, after a setlist uploaded from the
  editor (the flash written), a backup made, a backup restored, the device's setlist copied into the editor, while
  a song played (`cpu_pct 15`): `stack_main_free 22664`, 496 B deeper than a song, **1656 B of the main stack
  used** at the deepest, the supervisor's unchanged at 7216 free; one late audio block over the 16 minutes, most
  likely a flash erase while the song played (a setlist is written as the editor sends it; the settings alone
  wait for a quiet moment): to confirm with a `status` read before and after an upload while playing; the main
  loop on core 1 (milestone 8's list) is the way to make it never. So 20 KB stay free with the song, the screens, the editor's transfers and the flash writes
  all walked. The update cannot be read this way: its staging (ota.c, the loader written to 0xE0000) runs on this
  stack with the same SysEx receive and flash erase and program as an upload, then resets into the loader, a
  program with a stack of its own, and the paint is gone with the reset. The console's own frames are in every
  reading.
- **Compiled for size off the audio path** (core.h `UI_SMALL`, clang's minsize attribute, SLOOP 2.7's way): the
  pages, menus, panel, songs' packing, projects, updater, console, 289 functions in 21 files (not seq.c, fx.c,
  drums.c, gfx.c, lcd.c, usb.c, midi_uart.c, samples.c, voice.c). 5344 B back, nothing taken out; each file guards
  the macro for the host tests and the loader. The flash table above.
- **Docs:** M-VAVE publishes V16 now; the installer's return to stock knows V15 by its hash and refuses V16, SLOOP
  removed that path as unreliable and points at M-UPGRADE (README, recovery.md).

Left where it was: the 2.8.3 drum voice stealing (BackBeat's own rule of 2026-10-22, the quietest voice by the sample
left, 12 voices, is finer; a kick is rarely the quietest), everything synth-side (the NOTES editor, UNISON, PHYS, the
arp, KBD HOLD, held notes, favourites, themes, the two cores, the browser's wasm preview, the stuck-note fix for held
MIDI notes), TUNE and DECAY per drum sound and the FX filter on the drums (flash and the song format), the OCT+
per-step sheet (OCT+ is the mark here), REMOTE and DR MAP (the pedal map covers them), Match levels on the kit page.

### SLOOP 2.8.5 (2026-11-11)

The one commit after 2.8.4 (bac9c05, 2026-11-03), taken whole. **A second flash part.** FM-1 units sold from late
2026, mostly on AliExpress, carry a UC25HQ80 flash (JEDEC 0xB36014) instead of the Puya P25Q80 (0x856014). The three
checks that gate flash writes compared against the Puya id alone, so on such a unit projects stayed in RAM ("flash
error") and the update loader refused to install. Now `hal/fm1_flash_id.h` holds both ids in `FL_JEDEC_OK()`, used by
`persist_boot` (project.c), `recovery_main` (recovery.c) and `ldr_flash_known` (loader.c); the recovery test checks both
ids pass, three others do not, and that the rescue reads the new id as flash_ok. Same size, same SPI NOR commands, so
nothing else moves. **Verify on hardware:** no UC25HQ80 unit here; the first unit is a Puya part (0x856014, read
through the mask ROM 2026-10-19) and is unaffected.

## Open questions

- (answered 2026-10-19) The FM-1's TRS MIDI type: Type A (the Ampero over a plain stereo cable, milestone 7).
- (answered 2026-10-22, but for the patch change's own test) The Ampero's toggle and patch-change MIDI behaviour:
  `docs/ampero-setup.md`.
- Tempo sync with the Ampero's own drum machine or its tempo: not needed, noted.
- (answered 2026-11-28: SETUP > CLOCK, WHOLE BPM and its trim, below) **A slow drift between the drums and the Ampero's
  looper under MIDI CLOCK IN.** The goal is looping: the user plays guitar loops on the Ampero's looper over
  BackBeat's drums ("this is important to me because I wanted to use this with the builtin looper"), and a loop must
  stay in time with the drums for the length of a song. With
  the 2026-11-22 build the loops creep against the drums, slowly, not in jumps; about a month before (2026-10-24,
  ampero-setup.md) a few loops stayed in time. Not investigated on the unit yet. What the code and a simulation say
  (2026-11-25, host only: seq2_test's harness, pulses pushed as the jack would, the drums started as the pedal starts
  them): the follower counts pulses (seq.c `mclk_event`, `mclk_adv`), so with a steady clock it stays a constant 10
  to 20 ms behind over 30 minutes at 93, 120 and 147.3 BPM with 2 ms of jitter, no growth; the only change in the
  path since 2026-10-24 is the tempo's mean of 8 beats (`mclk_tempo`, 2026-10-30), which moves the BPM shown and the
  catch-up's cap, not the position; a section's own tempo is not taken under a clock. A slow drift therefore points
  outside the follower. To check, in this order: (1) LIVE says `ext`, not `bpm`, while it drifts: MIDI CLOCK IN still
  TRS (the unit went through stock on 2026-10-30 and 2026-11-12; whether the setting survives that is not known) and
  TRS TO USB not BRIDGE ONLY; with `bpm` the FM-1 plays its own tempo and creeps against the Ampero's. (2) With
  `ext`: whether the shift grows by the same amount each pass of the loop, which is the loop's length not being a
  whole number of beats (the Ampero's manual: a free-length looper, in sync only with its own drum machine; the clock
  does not quantize it), the few loops of October close enough not to show it. (3) Pulses lost on the way: each is
  1/24 beat behind for good (about 20 ms at 120), nothing in the firmware loses them at a clock's rate (the UART ring
  128 bytes read at 2 kHz, `midi_in_q` 64 read every block), a cable or noise could. Two weak spots found on the
  way, not the cause of a slow drift (they jump): the clock silent for 0.4 s or more leaves the drums 420 to 490 ms
  behind for good (they wait up to 0.5 s, then play at their own tempo; `mclk_on`), where a follower that runs on at
  the tempo measured through a gap would not; and nothing counts the pulses or the gaps, so the unit cannot say
  which of these it is (a counter on the console's status would).
  **Measured 2026-11-28** (the Ampero and the FM-1 on a laptop, the Ampero's clock out on USB and TRS, a patch at 94;
  the FM-1 MIDI CLOCK IN TRS, TRS TO USB ON, MIDI CLOCK OUT off, LIVE `ext`; python/mido, the laptop's clock NTP
  synchronized): the Ampero's clock 93.98 BPM, steady to 0.03 BPM in 10 s windows over a minute, its pulses 26 or
  27 ms apart over USB (so a non-round pulse length is not the cause: whole ms each, the mean exact); over 3 minutes
  6767 pulses from the Ampero's USB and 6767 passed on by the FM-1 from its TRS jack (no pulse lost on the cable or
  in the firmware). The Ampero's own drums and BackBeat's stayed together. Two settings found on the way that stop
  BackBeat following, either a slow drift: TRS TO USB = BRIDGE ONLY (the clock passed on, not used) and MIDI CLOCK IN
  OFF (MIDI CLOCK OUT sends only then; BackBeat plays its own whole-number tempo). Still to do: the Ampero's looper
  against the drums with these settings, and whether a loop drifts the same each pass (its length).
  **Found the same day: the Ampero's clock out is not in time with the Ampero's own audio; BackBeat follows the clock
  exactly.** The user heard the FM-1 grow late against the Ampero's drum machine, slowly, at 94 and again at 100.
  BackBeat's drum notes (SETUP > MIDI > OUT = SEQ, on USB) against the Ampero's pulses over 3 minutes at 100: the
  same place on the 16th grid in every 10 s window (-22.0 to -22.7 ms, the USB paths' constant), no slide. The
  Ampero's clock against the laptop (a line fitted through 3600 pulses over 90 s): at 100, 25.00217 ms a pulse,
  **-87 ppm**; at 94 about -181 ppm (10 s windows only; to fit again). The Ampero's USB audio over 87 s: 44099.99 Hz,
  0 ppm. So its drums and looper (at the audio rate) run ahead of the clock it sends, by 87 ppm at 100 (5 ms a
  minute) and more at 94 (about 10 ms a minute): the FM-1, locked to that clock, falls behind. The 0.1 ms rounding
  of the pulse first suspected does not fit 100's -87 ppm (a 25 ms pulse rounds to itself); some of 94's extra may
  be a rounding of a finer step. Not known: the Ampero's audio clock off USB (here it may be locked to the laptop's
  USB frames), so on stage the gap can be other than measured. Also found: the FM-1's own audio runs at 44119.8 Hz,
  +450 ppm (hardware.md), so BackBeat on its own tempo would be 27 ms a minute early: a mode that runs on the whole
  BPM instead of the pulses needs that corrected.
  **Built the same day (the user: "yes build it"): SETUP > TEMPO > MIDI CLOCK TEMPO = EVERY PULSE / WHOLE BPM**
  (KNOB 4; ui_menu.c MI_CLKBPM; kept in the MIDI part's byte 2 x ML_N + 5, bit 1, beside MIDI CLOCK OUT's bit 0).
  WHOLE BPM (seq.c `mclk_whole`, `mclk_whole_adv`): START, STOP and the tempo from the clock; the tempo `mclk.bpm`,
  the mean of 8 beats to the whole BPM with `mclk_tempo`'s rule against its own last value (a section's tempo or the
  tap moving G_BPM never reaches what plays; G_BPM shows it again on the clock's next beat); played at that tempo,
  `FM1_RATE_PPM10` (4498, the first unit's +449.8 ppm) taken off per block; through a gap the tempo it left (no 0.5 s
  wait, no loss). Out of line: inside mix_block its divides read as the render loop's (target_budget.py; mix_block
  now notes -90 %, the baseline left). seq2_test t_mclk_whole: a master 87 ppm slow played at exactly 100 for a
  minute (0.000 ms off; the pulses would be 21.8 ms behind), a 2 s gap played through, G_BPM moved, STOP; ui_pages_test
  the row. Golden unchanged. To verify on the unit: the Ampero's drums and looper against it at 94 and 100 for 10
  minutes; the setting kept through a power-off (the MIDI part has no host test); the first unit's 450 ppm on other
  units (the systematic part looks like 12 MHz / 272 = 44117.6 Hz, +400 ppm, the rest its crystal). Not done: the web
  editor's Pedal card and player (EVERY PULSE only); EVERY PULSE's 0.5 s gap loss.
  **WHOLE BPM on the unit, then the Ampero's own drums measured (2026-11-28).** At 100 for 10 minutes, BackBeat's
  notes moved ahead of the Ampero's clock by 5.2 to 5.3 ms a minute, its 87 ppm: the FM-1 plays 100.000 by the
  laptop's clock, the +450 ppm correction right within about a ppm. The user still heard a smaller drift against the
  Ampero's drums, so its drums were timed from its USB audio (the FM-1's cable out of its input; channels 1 and 2;
  the kicks low-passed at 120 Hz, fitted to the 16th grid, 3 minutes each, about 3 ppm):
  | Ampero tempo | its drums | its MIDI clock (a fit through 90 s of pulses) |
  | --- | --- | --- |
  | 66 | +115 ppm | -107 ppm |
  | 94 | +115 ppm | -234 ppm |
  | 100 | +115 ppm | -87 ppm |
  | 120 | +115 ppm | -209 ppm |
  Its drums run a constant +115 ppm against its own USB audio (itself 0 ppm against the laptop), at every tempo;
  its clock's error moves with the tempo (the pulse length's rounding: 25.00217, 26.60196, 37.88286, 20.83768 ms).
  Following the pulses, BackBeat is 200 to 350 ppm behind its drums (12 to 21 ms a minute); WHOLE BPM alone 115 ppm
  (7 ms a minute). **SETUP > CLOCK** (a section of its own after TEMPO, 2026-11-28): MIDI CLOCK TEMPO moved there
  (KNOB 1) and **WHOLE BPM TRIM** (KNOB 2, ppm, -999 .. +999, 1 a detent, faster turned fast, OCT+ back to 0; seq.c
  `mclk_trim`, kept in the MIDI part's bytes 2 x ML_N + 6 and 7, 0 before it): +115 for the Ampero. seq2_test: a
  minute at +115 and at -300 ppm; ui_pages_test: the section, both knobs, the limits. Not known: the Ampero's drums
  off USB (on stage its audio runs on its own crystal, so +115 may move by that crystal's error).
  **Verified on the unit the same day**: WHOLE BPM, trim +115, the Ampero at 66; over 5 minutes BackBeat's notes
  (laptop time) against the Ampero's kicks (its USB audio, laptop time): 66.0074 against 66.0075 BPM, -2 ppm, 0.1 ms a
  minute; the offset on the drums' grid -16.7 to -16.1 ms over the five minutes (the constant is the two paths' latency,
  MIDI against audio). The looper against it: a few minutes in sync by ear (the user). WHOLE BPM and +115 PPM kept
  through a power-off (the user, the same day). **tools/fm1_clock_cal.py** (2026-11-28, print-only, the user's choice; FM1_RATE_PPM10 kept a
  constant): the measurements of the day in one tool, `all` (the FM-1's audio rate from its USB audio, the master's
  clock from its USB MIDI or through the FM-1, the master's drums from its USB audio or a microphone; the trim =
  the drums' ppm less this FM-1's rate's difference from the constant, so another unit gets its own) and `check`
  (BackBeat's notes against the master's drums, the drift left a minute). tests/clock_cal_test.py: made-up drums at
  +115 and -300 ppm with snares, hats and 2 ms of human timing, a clock in USB packets, the trim's arithmetic. Run on
  the unit the same day at 94: the FM-1 +444.8 ppm (+450.0 that morning), the Ampero's audio -2.7, its drums +112.2,
  its clock -175 (-234 at the same tempo earlier: not repeatable, a reason to leave it out); the trim printed +117,
  the +115 set by hand within the 5 ppm the readings repeat to (0.3 ms a minute). Next,
  if wanted: the editor protocol carrying the two settings so it writes them; the FM-1's rate as a calibration
  setting in place of the constant.
  **A measurement in the editor was tried and dropped (2026-11-28).** A Clock calibration card did `check` in the
  browser: the master's drums from a sound input (getUserMedia, an AudioWorklet, the audio clock brought onto
  performance.now by getOutputTimestamp's pairs) and BackBeat's notes over Web MIDI. In Firefox against the unit at
  120 it read the drums +77 ppm and BackBeat -4 ppm, where the tool read +112.7 and about +111 the same hour: each path
  off by its own amount (the MIDI stamps about 115 ppm, the sound about 36), so a drift of 80 ppm that was not there.
  Not found why (perhaps the MIDI stamps on another clock than performance.now, the input resampled to the output's
  clock); at the user's word the card became instructions (the Song tab, under the Pedal card: why, the Ampero's
  settings, the tool for another master). Also found: the tool deadlocked once in its analysis (every thread in a
  futex wait) with the MIDI ports still open from the clock's measurement and the editor's page reading the same
  ports; the ports are closed after each capture since. The Ampero's clock read -209, -133 and -79 ppm at 120 within
  hours: its drums +112.7 to +115 throughout.

## Related programs (noted 2026-10-12)

Nothing on Linux does this workflow as such (sections from a footswitch with the fill played into the
transition, an ending that plays the outro once, songs from tabs): that is the BeatBuddy pedal's, and it
is hardware. The nearest, for comparison or as a fallback:

- **Hydrogen** (native drum machine, kits and a pattern list): MIDI actions bindable to the Ampero's CCs
  (select the next pattern, select and play a pattern, play / stop, tap tempo); in pattern mode a selected
  pattern takes over at the end of the current one. No automatic fill (a fill is another pattern: two
  presses, or a chain), no ending logic; its own song files.
- **Seq66** (live pattern launcher): patterns armed and muted from MIDI, mute groups switch a set at once
  (a section), changes queued to the next bar, a one-shot pattern plays once and mutes itself (a fill).
  No sound of its own: feed sfizz with an SFZ kit from `tools/mkkit.py`. The closest workflow, the most
  wiring (JACK / PipeWire, sfizz, seq66).
- **Giada** (loop machine): MIDI learn per channel, quantised starts; loops per section rather than
  patterns with fill marks.
- **EZdrummer 3, Groove Agent** (commercial, under Wine with yabridge in a DAW): real fill and ending
  transitions triggered by MIDI notes; the only software with BeatBuddy-style logic built in.
- **This firmware on the desktop**: `tests/song_render.c` already runs the engine, sequencer and pedal code
  on the PC (that is what renders the WAVs). An ALSA MIDI input for the Ampero and a real-time audio output
  around the mixer's block call would make it a rehearsal program with the same songs, kit image, pedal map,
  count-in and fill rules as the FM-1: about a day, and the most faithful option until the hardware comes.
  Not started; listed here, not under future work, until the user asks for it.
