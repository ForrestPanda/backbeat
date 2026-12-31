<p align="center"><img src="assets/logo/backbeat-logo.png" alt="BackBeat" width="440"></p>

# BackBeat

**A pedal-cued drummer for guitarists, on the M-VAVE FM-1.**

BackBeat is a replacement firmware for the FM-1 that turns it into a drummer you lead from your
pedalboard. A song is a set of drum sections (intro, verse, chorus, bridge, solo, outro); you switch
between them live from your footswitches over the FM-1's TRS MIDI jack, with fills where you ask for
them. No backing tracks: how long each section lasts is decided on stage.

<p align="center"><img src="assets/screens/backbeat-live.png" alt="The LIVE screen: a fill into the chorus, a song of eleven sections, the count-in" width="720"></p>

- **Songs from your pedal:** load a song, go to any section on the next bar line, ask for a fill, a
  break, the ending or a stop, tap the tempo, all with plain MIDI CC and PC messages.
- **A real kit on board:** MULDJORD, a layered acoustic kit (up to four velocity layers a drum,
  round-robin kicks and snares, sixteen voices), plus a humanize setting so it never sounds quantized.
- **Songs from Guitar Pro or MIDI:** the web editor imports the drum track, finds the sections, and
  lets you fix them on a grid, hear them, and send them to one of 16 slots. 16 factory grooves to
  start with.
- **A screen you can read from the floor:** the section playing in large letters, the bar count,
  what comes next, the sections as tiles.
- **Works with a tablet:** the FM-1 can pass the pedal on over USB, so the editor's player on a
  tablet follows along as a big screen on the music stand.

**Status.** It runs on a real FM-1 and has been played live from a Hotone Ampero II Stage. It has
been tested on one unit so far, so treat it as early: back up your unit first
([docs/recovery.md](docs/recovery.md)), and [open an issue](https://github.com/ForrestPanda/backbeat/issues) to say how it went.

A fork of [SLOOP](https://github.com/isod89/sloop-fm1) 2.6 (GPL-3.0, itself from
[Felucca](https://github.com/hugelton/Felucca)), **drums only**: SLOOP's synth side (the synth engines and
presets, the sampled instruments, the punch FX, the SLICER, live recording, the arpeggiator, scales and chords,
three of its four tracks) is gone, see [docs/drums-only.md](docs/drums-only.md). What is left of SLOOP is its
drum track, sequencer and sections (SLOOP's own manual is upstream). What this fork adds is in
[docs/design.md](docs/design.md); what changed in each version is in [CHANGELOG.md](CHANGELOG.md), also on the
site. The firmware reports itself as BACKBEAT 0.9.7 (the editor's INFO keeps its
`FELUCCA ` prefix, and the USB port names and the backup format stay SLOOP's, so the tools keep working).

## Getting started

**What you need.** An M-VAVE FM-1; a pedalboard or MIDI controller with a 3.5 mm TRS MIDI out (Type A, as the
FM-1's jack; the Hotone Ampero II Stage is the one it was built with, see [docs/ampero-setup.md](docs/ampero-setup.md))
or one that sends MIDI over USB; a plain stereo 3.5 mm cable; Chrome or Edge on a computer for the install.

**Before you install.** This is a replacement firmware, installed at your own risk. The FM-1 is hard to
brick (the installer never touches its boot code, and BackBeat has a rescue screen), and the way back to the
official firmware is the same installer with M-VAVE's FM-1 V15 file, or M-VAVE's own updater M-UPGRADE with any version
(m-vave.com, Downloads; the installer checks for V15 exactly, and M-VAVE publishes V16 now).
[docs/recovery.md](docs/recovery.md) has a one-minute backup of your unit to take first (Linux), and every way back.

**Install.** Open the installer at <https://forrestpanda.github.io/backbeat/> in Chrome or Edge, plug in the
FM-1 and follow the page. The package is also on the
[releases page](https://github.com/ForrestPanda/backbeat/releases) and in [docs/firmware/](docs/firmware/), for
the command line (`python3 tools/fm1_install.py backbeat-0.9.7.fwsc`) or a local copy of the site
(`cd docs && python3 -m http.server 8000`, then `http://localhost:8000/webapp/installer/`). If BackBeat
stops starting after an install, hold **OCT-** alone while switching on: the BACKBEAT USB RESCUE screen
takes the package again.

**Play something.** BackBeat starts on its LIVE screen with sixteen factory grooves on board (the SONGS screen,
the pedal's PC 16..31). PLAY starts, SEL opens SONGS, OCT- / OCT+ go to the previous / next section.

**Your songs.** Open the editor (<https://forrestpanda.github.io/backbeat/webapp/editor/>, or `webapp/editor/` on a local copy): its Song editor tab
imports a Guitar Pro or MIDI file, finds the sections, lets you fix them on a grid and play them; Send puts the
song in one of the FM-1's 16 slots. Connect once: an FM-1 unplugged, switched off, restarting after an install or
gone silent is waited for (the LED blinks, the button reads Stop waiting) and read again when it answers, with no page
reload.

**Your pedal.** Set it to send on channel 16. The five messages that cover a gig:

| Switch | Sends | Does |
| --- | --- | --- |
| a section | CC 20, value 0..15 | that section when the one playing reaches its end (stopped: starts with it) |
| fill | CC 21 | a fill; sent with a section's CC 20, the fill leads into it |
| ending | CC 22, value 127 | the song's outro, then stop (no outro: the section cued, if one is, else the section ends, then stop) |
| stop | CC 23 | stop now |
| a song | PC 0..15 | load song 1..16 |

Everything else (breaks, next / previous, tap tempo, entries, the count-in) is in the full table below.

**Known limits.** No MIDI out: the FM-1 has no MIDI out jack. How much of its time the audio takes on your unit is on SETUP > LOAD (the
average, the worst block since OCT+, blocks rendered too late, which you would hear as a click, and the drum voices):
play your busiest song, then look.

## The pedal

Footswitches send MIDI on channel 16 (default) to the TRS jack or over USB:

| Message | Meaning |
| --- | --- |
| CC 20, value 0..15 | section 1..16 of the song (no song loaded: 0..3, SLOOP's A..D) when the section playing has played its pattern out (a 1-bar section: the next bar; a fill pending: the bar after it), no fill of its own; stopped: start with it. The section already playing: nothing. A section with an entry comes in through it (below) |
| CC 27, value 0..15 | that section on the next bar, without waiting for the section's end, no fill of its own: the change wins the bar line. A fill pending, or one sent with it, is dropped and does not play; a fill already playing plays out its bar and ends at that bar line, its bars after it gone |
| CC 21 | the fill, of two kinds. A section with a fill of its own (extra bars, 1 to 4, the section editor's Fill select or the importer's): it plays whole, from the next bar line, past the section's end if fewer bars are left, then the pattern from its top (the screen says FILL NEXT BAR while it waits). A section without one, its fill embedded in the pattern as marks, as an arranger keyboard's: fill mode from now to the section's end, the marks heard where they sit, the pattern on with no restart (nothing marked: nothing changes); pressed in the bar's last beat, the whole next bar. Sent with a CC 20 / 22 / 24 / 25 / 28 (either order), the fill into that change, which lands on the bar after the fill; with a CC 27 the change wins and the fill does not play (a fill already playing ends at the next bar line). Value 1: the whole next bar from anywhere in this one, for a fill that leads off its bar. Value 2: the fill at the section's end: the section plays through, then its fill of its own, whole, as extra bars, then the pattern from its top or the section asked for (the screen says FILL AT THE END while it waits); in a section without a fill of its own it is value 1, the whole next bar |
| CC 22, value 0..15 | ending: the section playing ends, that section once as the outro (its entry first, if it has one), stop on the bar (other values: the song's flagged outro; with none, the section cued, if one is; with none the section ends, then stop; the outro playing already: it plays to its end, then stop). The outro cued already keeps its manner: a switch sending CC 27 n and CC 22 127 jumps to n on the next bar and ends with it |
| CC 28, value n | the break: section n through its break, when the section playing ends (as CC 20; with CC 21 on the switch: the fill, then the break); the section playing too. Value 127 (not a section): the section playing's, so one switch serves every song. No break written: its entry; neither: a bar of rest. Stopped: start with it |
| CC 23 | stop now |
| CC 24 / CC 25 | next / previous section (empty ones skipped, wrapping), as CC 20; stopped: the first / the last |
| CC 29 | the go, in ARRANGEMENT mode (below): the arrangement's next part when the section playing ends; stopped: the song from its first part. In LIVE mode, or a song without an arrangement: the next section, as CC 24 |
| CC 26 | tap tempo (on the device: the last black key, F#5, on LIVE; the ending is C#5 or D#5 there) |
| PC 0..15 | load your song in slot 1..16: stopped, its tempo and kit now and its first section cued; playing, with the next section |
| PC 16..31 | load factory groove 1..16 (the same way) |
| PC 32..127 | no song: the drum track's own pattern loops, with no sections to cue |

**Count-in.** A setting kept with the pedal channel (off by default): a section pressed while stopped first
clicks one or two bars at the song's tempo (the metronome's voice, the first beat of each bar accented), then
the loop starts with that section. CC 23 cancels it; another section pressed meanwhile only changes what starts.
`python3 tools/fm1_song.py --count-in 1`, the Song editor tab's pedal row, or SETUP > PEDAL on the device; hear it with
`fm1_render.py --count-in 1`.

**A song played through: the arrangement.** A song can carry its order: up to 32 parts, each a section, how many
times its pattern plays (or **hold**: until the go, for a solo whose length is decided on stage), the way into the next
part (plain, the section's fill at the end, or its fill from a bar of the last time through), and fills inside it (on
repetition X or every Nth, at a bar if wanted). The editor's Song tab has it under Arrangement, with "Play it
through"; in the JSON it is `"arrangement"` (`tools/fm1_song.py`'s docstring); the importer writes the file's order
(each of the file's sections an entry, the repeats of a section too, its times through and its closing fill).
The device plays it in **ARRANGEMENT mode: HOME held on the song screen** (ARR by the song's number, filled when the
song has an arrangement; LIVE mode at every power-on, where the sections loop as ever). LIVE shows the place,
"PART 2/5" and "2 OF 3" or HOLD, and where the go leads. The last part's end is the stop. The pedal keeps every
meaning: a section asked for lands as it does and the arrangement goes on from that section's next place in the
order. Firmware 0.9.7 or later; an older one plays such a song with its sections looping.

**Entries and breaks.** A section can carry an entry and a break: one to fifteen bars (255 steps; one to four until
2026-11-08), silence too, played
before its pattern as it comes in; after them the pattern starts from its top, and a section pressed meanwhile comes in
at their end (a song's 4 bars between two 3-bar phrases: the next section on the 5th bar, not the 4th). The entry
plays when the section comes in from another section or from stopped; pressing the section already playing still does
nothing, so a switch with a fill and its own section plays just the fill. The break plays on CC 28, at the end of
the section playing (as CC 20). A fill pressed during one cuts it (an embedded fill at once, a fill of its own at the next bar line); CC 21 value 1 in
its last bar (or a plain CC 21 in its last beat) lets it play out and fills the bar after it. In the JSON
`"entry": {"bars": 4, "lanes": {...}}` and `"break": {"lanes": {}}` (a silent bar); in the editor, the section's
Entry and Break selects and their blue columns, or **Entry / Break = selected bars** from a Guitar Pro file (the
file's 16ths put on the section's grid, as Fill = selected bars: a hit between a coarser division's steps is
dropped and listed, so set the division first);
`fm1_render.py --play "VERSE:4, !VERSE:4"` plays a section through its break.

**Songs.** A song is up to 16 named drum sections (intro, verse, chorus, bridge, solo, outro...) with its
tempo, kit and swing (`"swing"`: 0 straight, the default, up to 100, MPC's 50 to 75 %; every second step of a 1/4,
1/8, 1/16 or 1/32 grid comes late; `"swing_grid": "1/8"` moves the 8ths instead, the 16ths inside each sharing them:
a shuffle for a 1/16 pattern with its hats on the 8ths, which a swing on the 16ths would leave straight; the importer
sets it from a Guitar Pro triplet feel, with swing 67, two to one); 16 songs live in flash. The screens (the device and the editor) number
them 1..16; the pedal's PC and `fm1_song.py --put` count from 0 (song 1 is PC 0, `--put 0`). Sections the same:
the screens show 1..16, the value of CC 20 / 27 / 22 counts from 0 (section 1 is CC 20 value 0). Each section has a time signature (`"time"`, 4/4 if left out) and is
a whole number of its bars: the FM-1 counts bars, so a change waits for the bar line. A pickup or a short intro is a
short bar (4 steps of 1/16 is `"time": "1/4"`); `fm1_song.py` and the editor's section editor flag a section that
is not whole bars and offer the signature that fits. A section can have a tempo of its own (`"bpm"` on the section,
40..240; the editor's BPM box next to the time, blank for the song's): it takes effect as the section lands, on the
bar (at once from stopped, the count-in clicking at it), and the song's tempo comes back with the next section that
has none. On the device KNOB 1 and the tap then move the section's own tempo (LIVE's "bpm" label turns amber) and
SAVE held keeps it with the section; the SECTIONS tiles show it. The importer takes a tempo change that falls on a
section's first bar as that section's. BackBeat 0.9.4 and earlier refuse a song with one. Write one as JSON (`tests/example-song.json` is the model; `song_examples/` has three demo songs, docs/demos.md) and send it over USB:

```
python3 tools/fm1_song.py tests/example-song.json            # check it (and print its notes)
python3 tools/fm1_song.py tests/example-song.json --put 0    # into song slot 0 (the FM-1 stopped)
python3 tools/fm1_song.py --pedal-channel 16            # the pedal's MIDI channel, kept through power-off
python3 tools/fm1_song.py --count-in 1                  # one bar of clicks before a start from stopped (0, 1, 2)
```

Its **Setlist** tab keeps the songs of a gig in the browser (offline in the installed app) and plays them there with
the real pedal (PC n picks song n of the set), with a **live mode** for a tablet on a music stand (full screen, big
section tiles, the screen kept awake); with the FM-1 connected it sends the set to the device's slots.

The site works on a **desktop or laptop, a tablet and a phone**: the side bar beside the page above 860 px, a top
bar under it, and a phone layout at 600 px and under where live mode fits one screen (the song, the LIVE view, the
pedal's rows) and the section editor's grid scrolls sideways under fixed lane names; checked on a 1080 x 2400
phone and a tablet. Chrome or Edge for the FM-1 over Web MIDI, and for the pedal over Bluetooth (Web Bluetooth, BLE MIDI);
the installed app works offline, on Android too.

Or open the web editor (`web/editor.html`): its **Song** tab works without an FM-1 (the import, the section
editor and the player below); with the FM-1 connected by USB it also lists
the sixteen slots, takes a song JSON by drop or file picker, saves one back as JSON, erases a slot, and sets
the pedal's MIDI channel. Its **From Guitar Pro, MIDI or JSON** card runs `tools/gp2song.py` itself in the browser (Python
through Pyodide, loaded from the internet the first time; PyGuitarPro fetched for Guitar Pro files only) on a
Guitar Pro file or a MIDI file, or opens a song JSON as it is (one saved from the
editor, or from `song_examples/`); a file dropped on that card or on the editor opens too. Its **Play** card plays a song
with the kit's pads as the pedal would, on a view of the device's LIVE screen (the beat lights in the section's
time signature, the section with its bar and a progress ticked per bar, the count-in, what comes next, the sections
as tiles, all in time with what you hear): the tiles are the footswitches, with fills, the ending, stop, the song's
swing and the count-in as the device has them; keys (shown under the tiles): 1..8 a section (0 switches them to 9..16 and back), shift + the key on the next
bar, f a fill (F: the whole next bar, g: at the section's end), comma and period previous / next, e the ending, space stop; **MIDI in from** and **Listen to the pedal** let the real pedal (the

Ampero, or a USB MIDI interface between it and the computer, or the FM-1 itself with SETUP > MIDI 2 > TRS TO USB on:
what its TRS jack receives, over its USB: "A tablet beside the FM-1" below) drive that player with the same CCs and PCs as the
FM-1, on the Pedal card's channel (PC n opens song n of the FM-1 connected, or of the simulated one), so the
live workflow can be rehearsed before the hardware; **Follow its MIDI clock** makes the player take that input's
tempo and START / STOP, as the FM-1 does with SETUP > PEDAL > MIDI CLOCK IN; **Connect Bluetooth** takes the pedal over BLE MIDI instead
(a Bluetooth MIDI pedal or interface), so a phone
with nothing installed can be the player: Chrome or Edge on Android, Windows or macOS, from https or
localhost (Chrome on Linux keeps Web Bluetooth behind a flag; Firefox and Safari on the iPhone have none). Its **Section editor** card edits a song by hand: names, order,
length in bars (at most 255 steps, 15 bars at 1/16; 64 steps until 2026-11-08, and `docs/design.md` says why a short groove that repeats is still the better section), the division (changing it keeps the hits in their place on the
beat: 1/16 to 1/8 drops the 16ths between, 1/8 to 1/16 puts an empty step between, the fill bar, entry and break follow; under the song's swing a hit the swing moves lands where it sounds, a 1/8 "and" under a triplet swing on 16T's triplet step, and the editor says so first; a pattern that would pass 255 steps is refused), the time signature, the outro, split and merge, the hits on a grid with levels, ratchets, flams (a grace note
before the hit) and fill marks, the fill
conditions, the section's fill of its own (the Fill select, 1 to 4 extra bars, played whole from the next bar line; started as the pattern's last bars the way the marks played them, and the marks go: a section has embedded marks or a fill of its own, never both, and the editor keeps them apart, the mark pens off with a fill of its own, a file with both warned with a **Drop the marks** button;
**Merge into the pattern** folds it back into those bars as fill marks and removes it: a hit in both plays always, one in the pattern only is marked
not in a fill, one in the fill only is written in as only in a fill, so the fill then plays the marks to the section's end), columns copied and pasted, undo and redo (Ctrl+Z / Ctrl+Y), keys for the pen (n h s g x, r for the
ratchet, l for the flam, m for the mark, [ ] between sections), a lane's sound on a click of its name, "Play this section" to
loop it, and, for a song read from Guitar Pro, the file's bars to pick as a section's pattern or its fill (with a song
already in the editor, a Guitar Pro or MIDI file brings only its bars, and a song JSON opened keeps them: work from a
saved JSON and the file side by side, "keep the song in the editor" on the import card); then
Play, Send or Save JSON. The
Drum kit page opens with the Muldjord Kit on its pads (served from `web/kit/`, CC BY 4.0, see `docs/kits.md`), and
the player plays the device's layered kit MULDJORD (`web/realkit/`, its layers and takes as the device picks them),
or those pads once you edit them, or WAVs you pick. The page must be served, not opened as a file: from the project
root `python3 -m http.server 8000`, then `http://localhost:8000/web/editor.html?mock=1` for the simulated
FM-1 (serving `web/` itself works too: the importer is linked there).

**Latency.** Played from the pedal, the browser's player answers noticeably later than the FM-1: in the author's
tests its latency is quite high. It is fine for building songs, trying BackBeat out and rehearsing; on stage, play
the drums from the FM-1 (a tablet beside it can still show the LIVE view, below).

<p align="center"><img src="assets/screens/backbeat-editor-setlist.png" alt="The web editor's setlist: three songs, the first playing in the Play card, its sections as tiles" width="840"></p>

<p align="center"><img src="assets/screens/backbeat-editor-song.png" alt="The web editor's section editor: a song's sections, the chorus open on the grid with its entry and fill bars" width="840"></p>

Or take the drum track of a Guitar Pro file (.gp3 / .gp4 / .gp5; `pip install pyguitarpro`) or of a MIDI file
(.mid, type 0 or 1, nothing to install: channel 10 is the drums, the marker meta events the sections, the time
signatures the bars, the first set-tempo the tempo): the section markers become the sections, each with the
pattern its bars repeat and the bar that deviates as the fill; a file without markers gets its sections from the
drums alone; edit the JSON afterwards:

```
python3 tools/gp2song.py "song.gp4" --out song.json
python3 tools/gp2song.py "song.mid" --out song.json
```

**In practice** (the author's workflow): the sections the importer finds, from the file's markers or from the drums
alone, are a draft, not a finished song. Import the Guitar Pro or MIDI file in the editor, open the same file in
TuxGuitar beside it, and fix the sections against the score: where each one starts and ends, which bar is its fill,
the outro. Pick the bars in the section editor's strip, play the result on the Play card, then send it to a slot.

Then PC 0 from the pedal loads it and CC 20 picks its sections (0 = the first). Hear it on the computer
first, played by the pedal through the firmware's own drum engine (after a `./build.sh`):

```
python3 tools/fm1_render.py tests/example-song.json --play "INTRO:2 VERSE:8 CHORUS:8 SOLO:8 OUTRO" --listen
```

Or see the device itself on the [fm1-emu](https://github.com/joakimeriksson/fm1-emu) emulator (built with
`cargo build --release -p fm1-emu`; `--emu PATH` points at its batch runner): your songs imported into its flash (as `fm1_song.py --put` would put them on a device), the firmware
run with a script of keys, knobs and pedal messages into the TRS jack, the screen saved at the times you ask
(`build/emu/lcd_<ms>.png`) and the sound with `--wav`. The emulator runs about 30 times slower than the device
on a PC. (With songs given, a song saved on the device in that run does not read back: the emulator shows the
flash image as loaded; with no songs given your slots are empty and it plays the factory grooves, which are read-only.)

```
python3 tools/fm1_emu.py                                                             # the demo on the factory grooves
python3 tools/fm1_emu.py song_examples/first-light.json my.json --wav build/emu/run.wav   # songs in slots 1 and 2
```

**Factory grooves.** The firmware carries the sixteen grooves of `grooves/` (`tools/gen_songs.py`, in the order of
`grooves/factory.txt`; `docs/grooves.md` describes each) as a bank of their own, apart from your 16 slots: the SONGS
screen's FACTORY page, the pedal's PC 16..31. They are read-only and always there, so a fresh device or the emulator
has something to play at once, and sending your songs never overwrites them. Your songs go in the USER slots: from the
web editor's Setlist tab (one slot, or the whole set: song n in slot n, the slots after it erased) or with
`fm1_song.py --put`. The Setlist tab lists the grooves too (they come with the site, so no FM-1 is needed): play one, open
it in the editor, or add it to the set to make it a song of your own.

**A sampled kit of your own.** A folder of WAV files (any CC0 kit; `assets/samples-cc0/KIT` is one)
becomes the device's kit USR3+4: the files are sorted onto the 16 lanes by name, trimmed, cut to the
slots' 2 x 7.4 s and levelled:

```
python3 tools/mkkit.py ROCK path/to/wavs --image build/host/rock.img     # hear it: fm1_render.py --usrkit build/host/rock.img
python3 tools/mkkit.py ROCK path/to/wavs --load                           # into the FM-1 (USR3 and USR4)
```

An SFZ kit with velocity layers works too (`--sfz kit.sfz`: the hardest layer of each drum, FLAC decoded
with sox; `--layers` adds a soft layer for ghost and soft hits, `--hires HAT,PEDAL,RIM` keeps the bright short
sounds at 44.1 kHz); `docs/kits.md` has the kits tried, the chosen one (the Muldjord Kit, CC BY 4.0) and the recipes.
Songs then use that kit by its index (`"kit": 41` in the JSON, the kit after the built-in and SYN kits).
The songs live in the flash of the USR1 and USR2 sample slots (8 songs each, two safe copies of every song), which
the drummer gives up: the kit pair USR3+4 stays yours. With no song loaded the
pedal has no sections to play: the drum track's own pattern loops. **Fills** come in two kinds, one or the other per
section. *Embedded*, as an arranger keyboard's: marks on the hits of the section's pattern, a hit marked "only in a
fill" plays only during a fill (CC 21, a black key on the LIVE screen), one marked "not in a fill" rests then, from the
press to the section's end, where the marks sit; mark by mark in the editor's grid or lane by lane in the JSON
(`"fills"`); SLOOP's own whole-step conditions still work on top. *Extra bars*: the section's fill of its own, 1 to 4
bars (`"fillbar"`, the editor's Fill select, or the file's deviating bars through the importer), played whole from the
next bar line when asked, past the section's end if it must, then the pattern from its top: press in the bar before
you want it, as you would cue a drummer. A fill that belongs at a place in the phrase, or on part of a bar, is an
embedded one: **Merge into the pattern** turns a fill of its own into marks. Built for the Hotone Ampero II Stage (each footswitch sends up to three CC / PC messages), but any
pedalboard with a MIDI out does. With the Ampero as the MIDI clock master (CLOCK OUT(TRS) on, the FM-1's SETUP > PEDAL >
MIDI CLOCK IN on TRS) the drums play at the patch's tempo, and the Ampero's **looper stays in time with the drums**
(`docs/ampero-setup.md`). For looping over the drums with the Ampero set **SETUP > CLOCK > MIDI CLOCK TEMPO** (KNOB 1) to
**WHOLE BPM** and **WHOLE BPM TRIM** (KNOB 2) to **+115 PPM**, or a loop drifts away from them: its clock out runs slow of its own drums and looper (by 200 to 350 ppm, depending
on the tempo; measured), so drums that follow every pulse fall behind a loop by 12 to 21 ms a minute. WHOLE BPM takes
START, STOP and the tempo from the clock, rounds the tempo to the whole BPM and plays exactly that on the FM-1's own
time (through a gap in the clock too); the trim matches the Ampero's drums, which run 115 ppm fast at every tempo.
**EVERY PULSE** (the default) follows the clock pulse by pulse, for a master whose tempo is not a whole number.
For another master (or another FM-1), `python3 tools/fm1_clock_cal.py` measures the trim with both on a computer's USB
and the master's drums playing (its drums timed from its USB audio, or a microphone with `--audio`); `check` then
measures the drift left, BackBeat's notes against the master's drums.

## A tablet beside the FM-1

The editor's player can follow the pedal along with the FM-1 on a tablet or phone: its LIVE view a big screen on the
music stand, or its sound the drums. The FM-1 passes the pedal on over its own USB cable, so the tablet needs no MIDI
interface (verified on the first unit, 2026-10-22, with the Ampero II Stage and an Android tablet).

1. On the FM-1, **SETUP > MIDI 2 > TRS TO USB** (KNOB 3; kept through power-off):
   - **ON**: the FM-1 plays as always, and what its TRS jack receives (the footswitches' CCs and PCs, the MIDI clock)
     goes out over USB as well.
   - **BRIDGE ONLY**: it goes out over USB and nowhere else; the FM-1 plays nothing from the pedal (no section, song,
     fill, stop or clock), a plain TRS-to-USB MIDI interface. LIVE says **BRIDGE: PEDAL TO USB**; the FM-1's own keys
     still work (PLAY stops a song that was playing when you switched).
   - **OFF** (the default): nothing goes out.
   **SETUP > MIDI 2 > MIDI CLOCK OUT** (KNOB 4) makes the FM-1 the clock master on USB instead: the MIDI clock at
   its tempo, sent stopped too, START as the drums start (after a count-in: then) and STOP as they stop, for a looper
   or a DAW on the cable; off while MIDI CLOCK IN is USB or TRS (a BackBeat that follows a clock never sends one back).
2. The tablet on the FM-1's USB (an OTG cable on Android; the tablet powers the FM-1), the editor open in Chrome or Edge.
3. On the Play card: **MIDI in from** = **FM-1: its TRS jack**, **Listen to the pedal**, and **Follow its MIDI clock**
   when the pedalboard sends one (the Ampero: Global > MIDI > CLOCK OUT(TRS) on), so the player keeps the FM-1's tempo.
4. **Screen ahead** (ms, on the Play card, 50 by default, kept on the tablet): a screen shows a frame some tens of
   milliseconds after it is drawn, so the LIVE view runs that much ahead of the sound; set it by eye until the beat
   lights move with the FM-1.

With ON, both play: turn the tablet down for a screen only, or use BRIDGE ONLY to make the tablet the drummer. Measured on
the tablet: the FM-1 to the page in about 2 ms, the clock steady (within 1.5 ms), the player locked to it within about
1 ms; the tablet's own audio delay is accounted for. SysEx and song position are not passed on (the editor's own SysEx
shares the cable).

## On the device

Five screens, a button each. Every one of them was checked on the fm1-emu emulator and in the host tests; LIVE
has been played from the pedal on an FM-1 (2026-10-19); SECTIONS is in the host tests only so far.

<p align="center"><img src="assets/panel/backbeat-panel.svg" alt="The FM-1 panel with what every knob, button and key does in BackBeat: on LIVE, the knobs are tempo, the previous or next song, drum level and swing, ALGORITHM the previous or next song too, PRESETS the kit, SEL opens SONGS, OCT- and OCT+ the previous and next section, ENV NOTES, EDIT the SECTIONS screen, GLO SETUP, HOME LIVE, SEQ the grid, the white keys the sections, the black keys fills, on the next bar (F#4, G#4, A#4), the break, the ending and the tap tempo; under it, the same controls on SONGS, SECTIONS and EDIT" width="900"></p>

The panel in one picture (`tools/gen_panel.py`; also the web editor's Cheat sheet tab and a page of the site), then the buttons in detail:

| Button | Tapped | Held |
| --- | --- | --- |
| HOME | **LIVE**, the screen it starts on; on LIVE: its other layout, the bar big (kept across power-offs) | |
| OCT- / OCT+ | on LIVE (and NOTES): **PREV**, **NEXT** (the pedal's CC 25, 24, without a fill; a fill is a black key) | OCT+ with a white key: that section **on the next bar** |
| ENV | on LIVE: **NOTES**, the section's note and the song's as the editor's Song tab wrote them (KNOB 1 or ALGORITHM scrolls; KNOB 2 or PRESETS turns to another section's, to read: what plays stays, and the screen opens on the section playing); again or HOME: LIVE. LIVE's state line shows the section's first line while nothing else is announced. In a note, `@2` is section 2's name: written short, shown as the name | |
| SEL | **SONGS**, your songs and the grooves (on SONGS: the other page, USER / FACTORY; on SECTIONS: the section copied after itself) | |
| SAVE | nothing | on LIVE, SECTIONS or EDIT: the section into its song, with the song's tempo, kit, swing, drum level and reverb as the knobs left them |
| EDIT | **SECTIONS**, the song's shape (from SECTIONS: the grid); on SONGS: that row's song and its SECTIONS, or on an empty slot a new song | SLOOP's erase / mute / undo layer |
| SEQ | **EDIT**, the drum grid of the section playing (again: GRID / KIT) | the step layer, as SLOOP; its DIV knob (and the PATTERN page's) keeps the hits in their place on the beat: 1/16 to 1/8 drops the 16ths between, 1/8 to 1/16 puts an empty step between, the length follows (nudges, locks, conditions, marks and the section's fill bar with it; under the swing a hit the swing moves lands where it sounds, the screen says DIV: SWING KEPT; EDIT + OCT- undoes it; over 255 steps it is refused and the screen says so) |
| GLO | **SETUP** (again, HOME or OCT-: closed) | |
| LFO | on SONGS: FACTORY (ENV: USER); on LIVE with no song: the other page of its keys; with a song: nothing | |
| PLAY | start the section cued (the count-in first), or stop | |
| FX, ARP | FX: the filter, insert, delay and reverb pages | SLOOP's layers (throws, roll) |

**LIVE.** What plays, readable from the floor: the song and its slot, the tempo, the beat lights in the bar's
meter; the section in large letters with "BAR 3 / 8" and a progress ticked per bar ("FILL 1 / 2" while a fill plays
the section's fill bar of its own, "ENTRY 2 / 4" or "BREAK 1 / 1" while one plays: the bars counted are that
phrase's; "COUNT 2 / 8" during the count-in); what comes next, in colour (NEXT: CHORUS, FILL, FILL NEXT BAR, FILL > CHORUS for a fill into a change,
ENDING); the song's sections as tiles, four to a row as the white keys 1..16, as many rows as the song needs (up
to 4 sections the whole names, up to 8 a name each, 9..16 a line each: the number and the name cut; the one
playing lit, the one cued framed and blinking, the outro and any meter but 4/4 marked); and a footer with the kit, the pedal channel and a dot that lights when the pedal sends. The pedal's
messages ("SONG: BLACK", "NEXT: SOLO") show in the footer. HOME tapped on LIVE turns its other layout, **the bar
big**, for transitions: no tiles; the section in large letters, the bar of the section as "3/8" in digits five times
the small font's size (the fill bar's, entry's or break's own bars while one plays, its word beside; the count-in's
count, amber; dim when stopped), the progress under it,
and what comes in two lines, the word then the section in large letters (NEXT / CHORUS, FILL > / CHORUS); while
nothing is coming, the beat lights in its place. The white keys still change section; the layout is kept in the
settings. HOME again: the tiles. The white keys 1..16 change section when the one
playing ends, with OCT+ held on the next bar (the state line says KEY: ON THE NEXT BAR), with no fill of their own; the first black key (F#3) asks for a fill (as CC 21:
a fill of its own whole from the next bar line; embedded marks from now to the section's end, with OCT+ held from the next bar), the second (G#3) the fill from the next bar (the same as F#3 with a fill of its own),
the third (A#3) the **fill at the section's end** (as CC 21 value 2: the section plays through, then its fill of its own, then the pattern from its top or the section asked for),
the pair C#4 and D#4 the break (as CC 28: the section playing comes in again through its break when it ends); the pair C#5 and D#5 the **ending** (as CC 22 value 127: the song's outro once, its entry first, then the stop; with no outro the section cued, if one is, in its manner, else the section playing ends, then the stop); the last (F#5) the
**tap tempo** (as CC 26, song loaded or not), its light flashing the tempo (with PLAY while playing; stopped, at the
tempo, so a tap or a MIDI clock shows at once); the second octave's trio (F#4, G#4, A#4) is **on the next bar** like OCT+,
no fill: held while a white key is pressed, the change comes on the next bar; tapped alone, the next white key's change
does (the state line says KEY: ON THE NEXT BAR until then; a second tap takes it back); tapped while a change waits for
the section's end, that change moves to the next bar. So a plain change is one press, and a fill into the change is a black key then a white one,
as the pedal's CC 21 sent with its CC 20. OCT- and OCT+ tapped are the previous and next section
(without a fill; OCT+ held with a white key still puts that section on the next bar). ENV opens NOTES. KNOB 1 (and SELECT) the tempo, the section's own when it has one (turned fast it sweeps wider
, a detent at a time when turned slowly;
so every knob with a wide range), PRESETS the kit, KNOB 3 the drums' level, KNOB 4 the
swing. KNOB 2 and ALGORITHM scroll through the songs of the page shown on SONGS, USER or FACTORY, loading each one as it
goes (empty slots skipped, the ends stop; with a song of the other page loaded it starts from that page's edge). With no song loaded it says PICK A SONG and shows the 16 songs of the SONGS page shown (USER or FACTORY;
LFO switches, SEL opens SONGS), and the white keys 1..16 load them.

**SONGS.** SEL opens it (HOME: LIVE again). Two pages, as tabs in the header: **USER**, your 16 slots, and
**FACTORY**, the 16 grooves (read-only). SEL again switches to the other (the header's "sel: page"; ENV goes to USER
and LFO to FACTORY outright; "rec: load" at the bottom). It opens on the loaded song's page; with no song, on USER, or on FACTORY while your slots are
all empty. Each page lists 16 songs (9 rows at a time, the list scrolling with the row picked) with their name, tempo
and number of sections. KNOB 1 or
SELECT picks a row, REC or OCT+ loads it and goes back to LIVE; a white key 1..16 loads that song of the page at once.
The LIVE header names the song's bank: "song 3" or "factory 3". EDIT's SAVE held on a groove says FACTORY: READ-ONLY
(to change one, add it to the set in the web editor, edit it there and send it to a slot).

<p align="center"><img src="assets/screens/backbeat-songs.png" alt="SONGS: your 16 slots; LIVE with no song loaded, the white keys load one; a song loaded, its intro cued" width="720"></p>

**EDIT.** SLOOP's drum grid and kit page for the section playing; its header names the section and, stopped,
the song. The white keys set and clear the steps of the sound picked (OCT- held: a ghost hit, OCT+: a hard one), the
knobs are SOUND, STEP, HIT (off, ghost, soft, norm, hard: one knob for the hit and its level) and RATCHET (x1 to x4);
OCT- tapped gives the hit under the cursor a flam, OCT+ tapped turns its mark (always, fill only, not in a fill: the
web editor's marks, drawn as a black notch and an amber or red corner). The SEQ layer with a step held has the same
HIT knob. Then hold SAVE (stopped, on EDIT or on LIVE): a ring fills
for a second and the section is written back into its song in flash, with the song's tempo, kit, swing, drum level
and reverb as the knobs left them ("SAVED INTO THE SONG"; "SONG FULL" past 3800
bytes; nudges and parameter locks are not kept, SNG2 has no room for them, and the screen says so). With no song
loaded SAVE held has nothing to save into and says so. SEL opens SONGS; HOME brings LIVE back.

<p align="center"><img src="assets/screens/backbeat-edit.png" alt="EDIT: the drum grid of the section playing, and the kit page" width="480"></p>

**SECTIONS.** A notebook for a song's shape, to draft an idea at rehearsal and finish it in the web editor (the
editor keeps the authoring: names, time signatures, the entry, fill bar and break as grids, split and merge).
EDIT tapped on LIVE opens it: the song's sections as LIVE's tiles, the one picked framed, and above them its number
and name big with its steps, division, bars, meter and outro mark. The picked section is the one the grid edits:
stopped, KNOB 1 or a white key puts it in the drum track at once (a grid edited and not saved: the first move away
says UNSAVED: AGAIN TO DROP, the next within 3 s drops the edits; "edited" shows in amber meanwhile); playing, it
is cued for the section's end, as LIVE's keys cue. KNOB 2 sets its length in bars (in steps when a bar is not whole steps at its division), KNOB 3 its division (the hits keep their

place on the beat, as the SEQ layer's DIV), KNOB 4 the tempo. SEL copies the section after itself ("VERSE 2" when
the name has room; the copy is not the outro), ENV and LFO move it a place left or right, OCT+ makes it the outro or
takes the mark off (one outro at most), REC held for two seconds takes it out of the song (not the only one); each
of these writes the song to flash at once, the grid's edits with it (SAVE held writes the grid alone). Stopped
only, up to 16 sections, user songs only (a groove says FACTORY: READ-ONLY; add it to the set in the editor to
change it). EDIT again opens the grid, HOME LIVE. **A new song**: on SONGS, pick an empty USER slot and tap EDIT: a
song named SONG n with one section, PART 1, the pattern playing (whatever the grid holds, with its meter), at the
tempo, kit, swing, drum level and reverb as the knobs stand; it is loaded and its SECTIONS opens. EDIT on a row
with a song loads it and opens its SECTIONS.

**SETUP.** SLOOP's menu, its GLO pages and its mix layer in one place, a section at a time (SELECT), up to four
rows each on KNOB 1..4 (PRESETS moves the cursor, OCT+ acts): PEDAL (channel, count-in, load the last song at
start, MIDI clock in: OFF, USB or TRS, the tempo and START / STOP from a clock master such as the Ampero), MIDI (the
drums' channel, IN, other channels, OUT), MIDI 2 (MIDI LEARN, clear; TRS TO USB: what the TRS jack receives goes out
over USB as well, the pedal and the clock for a tablet's editor to follow; off by default; BRIDGE ONLY: out over USB
and nothing else, the FM-1 a TRS-to-USB MIDI interface that plays nothing, LIVE says BRIDGE: PEDAL TO USB), TEMPO (tempo, click,
tune), FEEL (swing, humanize), DRUMS (level, reverb, delay, pan), DRUMS 2 (KIT PAN: each drum's own place in the
stereo picture, OFF, DRUMMER (hats left, floor tom and ride right, kick and snare in the middle) or AUDIENCE, the
mirror; KNOB 1 or OCT+), MASTER, TEXTURE and TEXTURE 2, SCREEN (colour, zoom; SCREEN OFF: NEVER, 1, 5 or 15 minutes stopped and untouched, then
the screen and its backlight go dark; a button, key, knob or the pedal wakes it, and the press that wakes it does
nothing else), LIGHTS, AUDIO (speaker low cut, USB AUDIO, USB SERIAL; **USB HOST**: ON makes the USB-C port the host of
a USB-MIDI device, a pedalboard sending its footswitches over USB or a USB-MIDI-to-DIN box, MIDI in and the clock
out; the device needs its own power, or a powered hub, the FM-1 gives the port none; kept through
power-off, but switched on plugged into a computer the FM-1 stays a device for the editor and the update; the
Ampero II Stage's MIDI arrives this way),
LOAD (the audio's load and the drum voices), SYSTEM (calibration, ABOUT). The pedal settings are saved once the music stops.

<p align="center"><img src="assets/screens/backbeat-setup.png" alt="SETUP: the pedal (channel, count-in, the last song at start, MIDI clock in), MIDI, and MIDI 2 with TRS TO USB" width="720"></p>

**Humanize** (SETUP > FEEL: OFF, LIGHT, MORE; LIGHT out of the box): the sequencer plays each step a little early
or late (LIGHT up to 3 ms, MORE 6 ms; all the drums of a step together, so no flams) and each hit a little louder or
softer (up to about 1 and 2 dB), as a drummer does. The level moves after the hit's sample is picked, so an accent
or a soft hit keeps its own sound. It varies from bar to bar but is the same every time the song plays, so a render
is repeatable. The web editor's player does the same (its Humanize menu), and `tools/fm1_render.py --humanize`.

What else is on it, from SLOOP: one track, the drums (the kits: the
synthesised kits, SYN1..SYN4 from the editor's Drum synth, your own sampled kits on the user slots; and this fork's
MULDJORD), a pattern of
up to 255 steps (64 until 2026-11-08) over 16 lanes with levels, ratchets, nudges, parameter locks and fill conditions, rolls, erase and
mutes; the drum track's INSERT and FILTER, the delay and
reverb sends, the master (DUST, DUCK, the DJ filter, the limiter), TEXTURE; MIDI in, out, clock and learn. The web
editor (protocol v12) edits the pattern, the kits, the drum synth, the samples, songs and settings. (Gone
from SLOOP's screens: TRACKS, the visualiser, the GLO pages and layer, the HOME-held menu; gone since 2026-10-27,
JAM: SLOOP's sections A..D with their project slots, quick chain, song order and SONG screen, the SAVE layer that
held them, and the editor's Jam tab.)

## Build and test

```
./build.sh                   # build/felucca.bin, build/felucca.fwsc (toolchain and SDK: BUILDING.md)
sh tests/run_tests.sh        # the host tests (SOAK_MIN=1 for a short soak)
```

The TRS MIDI input is SLOOP's (`FELUCCA_UART=1`, in use since SLOOP 2.3). Install it as any Felucca
firmware ([BUILDING.md](BUILDING.md)): at your own risk.

## Layout

| Path | What |
| --- | --- |
| `docs/design.md` | the model, the pedal command map, milestones, flash budget, review notes, open questions |
| `docs/drums-only.md` | how SLOOP's synth side was taken out, stage by stage, and what each stage kept |
| `docs/recovery.md`, `tools/fm1_recover.py`, `tools/fm1_flash.sh` | installing safely: a backup of the unit first, the rescue screen, the ROM's download mode, the way back to stock |
| `docs/ampero-setup.md` | what to put into the Ampero II Stage's footswitches, the cable, what to check with the FM-1 |
| `docs/kits.md` | the drum kits: the chosen Muldjord Kit (CC BY 4.0, with Black Pearl's hats and Red Zeppelin's ride), the others tried, the recipes, the slot budget |
| `firmware/src/pedal.c` | the pedal: CC / PC from the MIDI in queue to section, song and transport requests |
| `firmware/src/sng.c` | songs: the packed form ("SNG2": a byte a hit, a meter per section), read in place from flash, a section into the drum track on the bar, the pedal settings |
| `firmware/src/ui_drummer.c` | LIVE and SONGS (on SLOOP's SONG page): the song playing, its sections, the keys as the pedal; the song list |
| `firmware/src/ui_menu.c` | SETUP: the pedal, MIDI, tempo, drums, master, texture, screen and system settings |
| `firmware/src/ui_studio.c`, `ui_input.c` | EDIT (SLOOP's drum grid and kit pages); the buttons, the layers and SAVE's hold (LIVE, the grid) |
| `tools/fm1_emu.py` | the firmware on the fm1-emu emulator, songs imported into its flash: a script of keys, knobs and pedal MIDI, screens and sound saved |
| `tools/fm1_song.py`, `song_examples/` | songs from JSON: check, pack, send, read back; `song_examples/` holds three original demo songs that show the features, each with its pedal plan in `docs/demos.md` (the factory songs are the grooves) |
| `grooves/`, `docs/grooves.md` | generic grooves, not songs (two sections, verse and chorus, 4-bar phrases, a fill at each phrase's end; each one's tempo, meter, verse, chorus and fill in `docs/grooves.md`): classic rock, blues, rock ballad, slow rock, punk, half-time shuffle, train beat, one drop, four on the floor, metal gallop, a 6/8 ballad, and some to spark ideas (7/8, a tom groove, linear funk, three over four, ride and kick only); the firmware's factory songs, slots 1..16 in `grooves/factory.txt`'s order |
| `web/editor.html` | the web editor (SLOOP's, drums only, protocol v12) with a Song editor tab (no FM-1 needed but to send and set the pedal): the pedal channel, Guitar Pro and MIDI file import (Pyodide), the section editor, a player; a Setlist tab: the device's sixteen slots; `web/test_web.mjs` tests it against the simulated FM-1 |
| `web/kit/` | the kit the editor serves (the Muldjord Kit with two velocity layers), the files `tools/mkkit.py` makes the device image from |
| `tools/gen_realkit.py`, `tools/realkit.json`, `assets/realkit/` | the built-in layered kit MULDJORD: the recipe, rendered once from the source kits into WAVs (layers, takes, levels, pans, pre-emphasis for the device's playback, fitted to 412 KB); `tools/gen_samples.py` builds them in as set REAL (a lookahead ADPCM encoder), the editor's player plays them (`web/realkit/`) |
| `tools/fm1_render.py`, `tests/song_render.c` | a song played by the pedal, rendered to a WAV on the host |
| `tools/gen_panel.py`, `assets/panel/` | the panel diagram above (SVG and PNG): every control's role on LIVE on the drawing, the other screens' in four columns under it; edit its tables and run it again |
| `tools/gen_screens.py`, `assets/screens/` | the screen pictures in this README, from the host tests' renders of every screen (`build/host/*.ppm`) |
| `tools/gp2song.py`, `tests/gp2song_test.py`, `tests/midi2song_test.py` | the drum track of a Guitar Pro file or a MIDI file into a song (markers, patterns, fills, levels, ratchets, flams); the MIDI reader is its own, the tests write their files |
| `tools/mkkit.py` | a sampled kit from a folder of WAVs or an SFZ kit onto USR3+4: lanes by name, two velocity layers, trim, cut, level; an image for the renderer, or the upload |
| `firmware/src/seq.c` | SLOOP's sequencer; the pedal hooks in its MIDI loop and `events_block` |
| `tests/pedal_test.c` | the pedal through the real sequencer: sections on the bar, fills, endings, next / previous, stop, tap |
| `tests/song_test.c` | songs through the real sequencer: the packed form's checks, PC, sections, the outro, back to A..D, a section packed again from the drum track (EDIT's save) |
| `tests/ui_pages_test.c` | the device's UI on a framebuffer: LIVE, SONGS, EDIT, SETUP, the layers, renders of every screen |
| everything else | SLOOP 2.6's drum side as forked |

## Licence

GPL-3.0-only, as SLOOP (see [LICENSE](LICENSE) and [LICENSING.md](LICENSING.md) for the assets).
M-VAVE and FM-1 are trademarks of their owners; this project is not affiliated with M-VAVE or Hotone.
