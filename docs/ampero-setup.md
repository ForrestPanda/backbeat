# Setting up the Ampero II Stage for BackBeat

What to put into each footswitch's MIDI settings (Stomp mode; the switch's own function Effect Slot,
Scene or OFF; "FS MIDI settings" on the switch). Channel 16 is the drummer's default pedal channel
(`tools/fm1_song.py --pedal-channel` changes it). Every footswitch can send up to three messages, so
a scene change and a section change share one press.

How the Ampero sends them (tried with BackBeat on the first unit, Ampero firmware 1.6.5, 2026-10-22; when
each switch sends, corrected 2026-10-24):

- **Switches 1..5 send on the press**, when your foot goes down: the FM-1 hears them at once, so put the
  switches you time to the beat (sections, fills) here.
- **Switches 6 and 7 send on the release**, when your foot comes up, and only after a short press: **held
  longer than about 2 s, they send nothing** (the Ampero's own hold function takes over). Tap them quickly:
  the FM-1 acts when your foot leaves the switch.
- **The same messages on every press**, an effect slot's switch too (it does not alternate between an on and
  an off set): next, previous and tap count once a press on any switch.
- **CCs only** on a footswitch (up to three); a Program Change can be sent only by a patch change (below).
- **A channel per message**: set each one to the FM-1's pedal channel (16 by default).
- **A scene change sends no MIDI** by itself: what the FM-1 hears is the switch's own messages.

## The cable

The Ampero's MIDI OUT is a 3.5 mm TRS jack, Type A, and so is the FM-1's MIDI IN: a plain stereo
3.5 mm cable (tip to tip, ring to ring) is all it takes (verified 2026-10-19). Set the Ampero's jack
to OUT, not THRU.

## A song: one patch

Make one Ampero patch per song. Its footswitches:

| Switch                                       | Channel | Command | Data                                           | What the FM-1 does                                                                                                                     |
| -------------------------------------------- | ------- | ------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| (the patch change)                           | 16      | PC      | the song: 0..15 a slot, 16..31 a groove        | loads the song: tempo, kit, the intro cued                                                                                             |
| 1                                            | 16      | CC 20   | 0                                              | INTRO (or whatever section 0 is): starts the song from stopped (after the count-in's clicks, if that setting is on); playing: when the section playing ends |
| 2                                            | 16      | CC 20   | 1                                              | VERSE when the section playing has played its pattern out (no fill: add CC 21 to the switch for one)                                  |
| 3                                            | 16      | CC 20   | 2                                              | CHORUS                                                                                                                                 |
| 4                                            | 16      | CC 20   | 3                                              | SOLO (set the scene to the lead sound on the same switch)                                                                              |
| 5                                            | 16      | CC 22   | the outro's number (or 127: the flagged outro) | ending: the section playing ends, the outro once, stop on the bar                                                                      |
| 6                                            | 16      | CC 23   | 0                                              | stop now                                                                                                                               |

The data value of CC 20 is the section's number in the song's JSON (0 = the first). `tools/gp2song.py`
prints the numbers; `tools/fm1_song.py song.json` lists them.

**Fills, of two kinds (2026-10-30).** A section change brings no fill of its own. A switch with only CC 21 is a
fill. A section with a fill of its own (extra bars, the section editor's Fill select, or the file's deviating bars
through the importer) plays it whole, from the next bar line, past the section's end if fewer bars are left, then the
pattern again from its top: press in the bar before you want it, as you would cue a drummer. A section without one, its
fill embedded in the pattern as marks (an arranger keyboard's fill), fills from the press to the section's end, the
marks heard where they sit; pressed in the bar's last beat, the whole next bar, as on a Yamaha. Pressed again in the
last beat of a fill, another one follows straight on: two presses, two fills. For a fill into a change, put two
messages on the switch: CC 21 (value 0) and the CC 20. Their order doesn't matter: the fill, the new section on the bar
after it (Auto Fill In on an arranger). Pressing the switch of the section already playing does nothing.

**CC 21 with value 1 is the fill on the next bar** (since 2026-10-16): with an embedded fill, the whole next bar from
anywhere in this one, as a press in the last beat (a fill whose marks lead off the bar); pressed during a fill, the next
bar is a fill too. With a fill of its own it is the same as value 0. Any other value is the fill from now. With a CC 20
on the same switch, the new section lands on the bar after the fill.

A section pressed early in a 4-bar verse (no fill) lets the verse play its four bars and switches after
them; pressed during the fourth bar, the switch is on the next bar. (A 1-bar section switches on the next
bar.) With a fill on the switch it never waits: the fill, then the change.

Variants: CC 27 with the section's number does not wait for the section's end: the section on the next
bar (with CC 21 on the same switch: the rest of this bar the fill); CC 24 / CC 25 go to the next /
previous section (wrapping; stopped: the first / the last), no fill either; CC 26 is tap tempo.

## Entries and breaks: a switch a section

The layout this was made for (2026-10-18): switches 1..5 the song's sections (CC 20, each with its Ampero scene), 6
and 7 start and stop. A silent bar or a break between two sections needs no section and no switch of its own: write it
into the section that comes after it.

- **The entry** (the editor's Entry select, or `"entry"` in the JSON) plays whenever the section comes in from another
  one or from stopped: the switch stays a plain CC 20. one song's way from P3-SYNTH into the ride
  groove (the GP file's bars 166-169: toms, a hit, a silent bar, the pickup: 4 bars between two 3-bar phrases) can be
  P3-GUITAR's 4-bar entry, or P3-SYNTH's break with P3-GUITAR pressed during it: the groove from its top at 170.
- **The break** (`"break"`) is a second way into a section, for the same section too: **CC 28** with the section's
  number, or **CC 28 127** for the section playing, which serves every song from one switch. With CC 21 on the same
  switch, the fill first, then the break (that song's bar 204 then 205-207). A section with no break plays its entry,
  and with neither a bar of rest.

| Switch | Channel | Command | Data | What the FM-1 does |
| --- | --- | --- | --- | --- |
| 1..5 | 16 | CC 20 | the section's number | that section when the one playing ends, through its entry if it has one |
| 6 | 16 | CC 21, CC 28 | 0, 127 | a fill, then the section playing again through its break |
| 7 | 16 | CC 23 | 0 | stop |

Pressing the switch of the section already playing still does nothing, so a switch with CC 21 and its own section's
CC 20 is a fill in that section (one song's crash fills in the chorus).

## Five switches

With five switches free for the drummer, a song of any length (up to 16 sections) still fits:

| Switch | Channel | Command | Data | What the FM-1 does |
| --- | --- | --- | --- | --- |
| 1 | 16 | CC 24 | 0 | next section (stopped: the first one starts the song); the sections in song order |
| 2 | 16 | CC 25 | 0 | previous section (back to the verse after the solo, a second chorus) |
| 3 | 16 | CC 21, CC 20 | 0, the chorus's number | the chorus from anywhere, with a fill into it |
| 4 | 16 | CC 21, CC 22 | 0, 127 | ending: a fill to the section's end, the flagged outro once, stop on the bar |
| 5 | 16 | CC 23 | 0 | stop now |

Switches 1 and 2 can carry CC 21 too, for a fill into every change. Switch 3 is the one to spend
differently if the song needs it: CC 21 alone for a fill in any section (value 1 when the song's fill
leads off its bar), or CC 20 with the section you jump to most. Songs authored for this layout keep their sections in playing
order and flag the outro (`"outro": true` in the JSON; the editor's Outro box).

## A song played through: the go (CC 29)

A song with an arrangement (the editor's Song tab, Arrangement; `"arrangement"` in the JSON; the importer writes the
file's order) plays through by itself in **ARRANGEMENT mode: hold HOME on the FM-1's song screen** until it says
ARRANGEMENT ON (the ARR badge by the song's number fills in). The FM-1 starts in LIVE mode at every power-on, and no
MIDI message turns the mode: set it before the first song. The parts then follow each other as written, each its
times through and its fills, and the last one's end is the stop. One switch is enough to play the song:

| Switch | Channel | Command | Data | What the FM-1 does |
| --- | --- | --- | --- | --- |
| 1 | 16 | CC 29 | 0 | the go. Stopped: the song from its first part (after the count-in, if set). In a held part (a solo: LIVE says HOLD and GO > the next part's name): on to the next part when the section playing ends, through the part's own fill if it has one. In a counted part: the same, without waiting for its count |
| 2 | 16 | CC 21 | 0 | a fill of your own, where none is written |
| 3 | 16 | CC 21, CC 22 | 0, 127 | ending now: a fill, the flagged outro once, stop |
| 4 | 16 | CC 23 | 0 | stop now |

The go lands at the section's end, so it is not a switch to time to the beat: switches 6 and 7 (which send on the
release) do for it. A go that comes too late for the part's written fill (in or past the bar it starts in) lets the
section play once more, so the fill is heard. Every other switch keeps its meaning: a section asked for (CC 20, 27,
24, 25, 28) lands as always and the arrangement goes on from that section's next place in the order; a section that
is not in the order plays until the go, which starts the arrangement from its top.

In LIVE mode, or with a song that has no arrangement, CC 29 is the next section (as CC 24): the same switch serves
both kinds of song. Not tried yet with the Ampero (written 2026-12-29 from the firmware's tests).

## A set: patches in song order

With one patch per song and the patch change sending PC n, stepping through the Ampero's patches walks
through the set; the drummer loads each song as its patch comes up (stopped: at once, with the intro
cued; playing: with the next section). Songs live in slots 0..15 (`tools/fm1_song.py song.json --put n`): a set of 16.

A patch change can send up to six messages, each on its own channel, a PC among them: the PC n on channel 16
loads the song, and a CC 20 after it can cue a section other than the first. **Verified on the unit 2026-10-24**
(the user): the patch change's PC loads the song. Not tried yet: the messages' order (a CC 20 after the PC), and
whether they go out when the Ampero powers up on that patch.

## The Ampero's tempo: MIDI clock (for loops in time with the drums)

The Ampero can be the clock master over the same TRS cable (its manual, firmware V1.4.1, Global > MIDI):

| Where | Setting | Value |
| --- | --- | --- |
| Ampero, Global > MIDI | CLOCK SOURCE | Internal (or the default Mixed; TRS Only / USB Only switch the clock out off) |
| Ampero, Global > MIDI | CLOCK OUT(TRS) | On (off by default; CLOCK OUT(USB) can stay off) |
| FM-1, SETUP > PEDAL | MIDI CLOCK IN | TRS (the web editor's Pedal card: MIDI clock in) |
| FM-1, SETUP > CLOCK | MIDI CLOCK TEMPO | WHOLE BPM (the Ampero's clock out runs slow of its own drums and looper, 2026-11-28: below) |
| FM-1, SETUP > CLOCK | WHOLE BPM TRIM | +115 PPM (the Ampero's drums run that much fast at every tempo, measured on the user's) |

The FM-1 then plays at the Ampero's tempo (LIVE shows `ext`), and its START / STOP start the drums from the top
(no count-in: the master counts) and stop them. The tempo sent is the patch's, or GLOBAL TEMPO if that is on
(Global > Controls), so give each song's patch the song's tempo: the song's own tempo is not used while the clock
runs. MIDI CLOCK IN OFF: the drums keep their own tempo whatever comes in.

**Tried 2026-10-22** (the user, Ampero firmware 1.6.5): BackBeat on the FM-1 followed the Ampero's tempo over the
TRS cable, and so did the web editor's player on a tablet (Follow its MIDI clock), fed the same clock through a
TRS-to-MIDI adapter. Not tried yet: the Ampero's START / STOP starting and stopping the drums.

**The looper in time with the drums** (the user, 2026-10-24): with the clock on as above, the Ampero's looper and
BackBeat's drums stay in sync, so loops can be layered over the drummer. (First written from the manual, which says
the looper syncs only to the Ampero's own drum machine, as a free-length loop that would drift against the drums.)

## The Ampero on the FM-1's USB (USB HOST)

**Tried 2026-12-31** (the user): the Ampero is found and its MIDI messages arrive ("midi messages are working
now"). With the Ampero sending its footswitches' MIDI over USB as well, one USB cable between the two can stand in
for the TRS cable:

| Where | Setting | Value |
| --- | --- | --- |
| FM-1, SETUP > AUDIO | USB HOST | ON (KNOB 4 right, or OCT+ on the row), once: it is kept through power-off (2026-12-31; run on the unit that day, "working correctly"). Switched on plugged into a computer, the FM-1 stays a device for the editor and the update (the row: ON: A COMPUTER HAS IT) |
| FM-1, SETUP > PEDAL | PEDAL CHANNEL | the footswitches' channel, as over TRS |
| FM-1, SETUP > PEDAL | MIDI CLOCK IN | USB, to follow the Ampero's clock (CLOCK OUT(USB) on the Ampero); TRS and OFF as before |
| FM-1, SETUP > MIDI 2 | MIDI CLOCK OUT | ON, to make the FM-1 the clock master instead (the Ampero's CLOCK SOURCE: USB Only or Mixed) |

Then plug the cable. The header's HOST is dim while the FM-1 waits and lit once the Ampero is found; the screen
says USB MIDI READY, or USB NO MIDI DEVICE when what answers has no USB-MIDI interface (unplug and plug again to
retry). A device that goes says USB DEVICE LOST and is looked for again.

- **Power.** The FM-1 puts no 5 V on the port. The Ampero, on its own supply, answered all the same (2026-12-31).
  Another device may wait for 5 V on the cable: the row then says NOTHING ON THE LINE, and a powered USB hub (or a
  powered OTG adapter) between the two is the way.
- **The row says how far it got**: ON: NOTHING ON THE LINE, ON: NO ANSWER, ON: DEVICE, or `NO MIDI S4 I07 M1 P20
  E2-0200`: the step that failed and what the descriptors held (usb_host.c `dstep`, usb_host_desc.h `d_*`). The first
  build turned the Ampero away (NO MIDI IN IT): its MIDI endpoints name a packet size of 512, the high-speed one,
  to a full-speed host too; taking that as 64 let it in.
- **MIDI only, no audio over this cable.** The Ampero's USB audio is 8 channels at 44.1 kHz or more, sized for a
  high-speed host; the FM-1's port is full speed and cannot carry it (design.md has the figures). The drums go to
  the Ampero on an audio cable, as before.
- **A computer later.** A host FM-1 plugged into a computer is not seen by it: turn USB HOST OFF (the computer has
  it at once; ON again afterwards), or switch the FM-1 off and on with the computer's cable in (the setting stays
  ON for the next start without one).
- **What the FM-1 takes**: channel messages (the switches' CCs 20..29, Program Changes, notes) and the clock with
  START / STOP, as from a computer. SysEx is ignored.
- **What it sends**: the clock and START / STOP with MIDI CLOCK OUT on, the drums' notes with SETUP > MIDI > OUT on
  SEQ. Nothing else.
- **Away while HOST is on**: the web editor, USB audio to a computer, the update over USB, TRS TO USB. USB HOST OFF,
  or a power cycle, brings them back. The TRS jack works as always, so both cables may stay in: with the same
  switches arriving on both, each press would be taken twice: use one.

## A tablet on the FM-1's USB

The FM-1 can pass the Ampero on to a tablet over its own USB cable, no TRS-to-MIDI adapter (verified 2026-10-22,
Ampero firmware 1.6.5, an Android tablet): **SETUP > MIDI 2 > TRS TO USB** ON (the FM-1 plays and passes the
footswitches and the clock on) or **BRIDGE ONLY** (it passes them on and plays nothing: LIVE says BRIDGE: PEDAL TO USB).
On the tablet, the editor's Play card: MIDI in from **FM-1: its TRS jack**, Listen to the pedal, Follow its MIDI clock
(with CLOCK OUT(TRS) on, above), and **Screen ahead** set by eye so the LIVE view moves with the FM-1. The README's "A
tablet beside the FM-1" has the steps.

## Still to try on the unit

- **USB HOST with the Ampero** (above; its MIDI arrives, 2026-12-31), the rest: a patch change loading a song; the
  Ampero's clock followed over USB (MIDI CLOCK IN = USB) and the FM-1's clock out reaching the Ampero; unplugging
  and plugging again; USB HOST OFF and the editor connecting again.
- The patch change: the song it loads (above).
- The go (CC 29) from a footswitch in ARRANGEMENT mode: a song played through, a held part left on the go (above;
  the mode itself works on the unit, the user, 2026-12-31).
- The MIDI clock's START / STOP, and a loop against the drums (above).
- **A slow drift of the loops against the drums** (the user, 2026-11-25, the 2026-11-22 build; the loops of
  2026-10-24 stayed in time): open, not investigated on the unit. First look at LIVE while it drifts (`ext`: the
  clock is followed; `bpm`: MIDI CLOCK IN is off and the FM-1 plays its own tempo), then whether each pass of the
  loop shifts by the same amount (the loop's length, not the clock). design.md, "Open questions", has the notes.
  **Measured 2026-11-28**: the Ampero's clock out runs 87 ppm slow of its own audio at 100 BPM and about 181 at 94;
  BackBeat followed the pulses exactly, so it fell behind the Ampero's drums and looper. The Ampero's drums run
  +115 ppm fast at 66, 94, 100 and 120 alike. SETUP > CLOCK > MIDI CLOCK TEMPO = WHOLE BPM with WHOLE BPM TRIM =
  +115 PPM plays its drums' tempo on the FM-1's time. Measured on the unit at 66: 0.1 ms a minute against the
  Ampero's drums (was 12 to 21 following the pulses); the user, a few minutes with the looper: "still sounds in
  sync"; the settings kept through a power-off. **The Ampero's TRS MIDI out once stopped sending anything** (no
  clock, no footswitch; its USB clock went on; 2026-11-28, after cables were re-patched): the FM-1 showed no `ext`,
  TRS TO USB passed nothing on, the FM-1 followed the same clock fed over USB (MIDI CLOCK IN USB, the laptop
  forwarding the Ampero's USB MIDI). Resetting the Ampero brought it back. To measure again (another Ampero, another FM-1): `tools/fm1_clock_cal.py` (the Ampero and the FM-1 on a
  computer's USB, the Ampero's drums playing, the FM-1's sound kept out of the Ampero), `check` for the drift left.

The LIVE screen's footer says what the FM-1 received: "NEXT: CHORUS", "SONG: FIRST LIGHT", "ENDING: OUTRO",
"STOP", "NO SONG 3". The LIVE screen shows the section playing, the one coming and the fill.
