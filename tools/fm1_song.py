#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""fm1-drummer: songs for the FM-1 from a JSON file (firmware/src/sng.c).

    tools/fm1_song.py song.json                     check it, print its sections and size
    tools/fm1_song.py song.json --out song.bin      the packed song (as the device stores it)
    tools/fm1_song.py song.json --put 0             pack and send it into song slot 0 (the FM-1 stopped, by USB)
    tools/fm1_song.py --get 0 --out song.bin        read slot 0 back (packed)
    tools/fm1_song.py --erase 0                     erase slot 0
    tools/fm1_song.py --pedal-channel 16            the pedal channel: 0 off, 1..16, 17 any (kept through power-off)
    tools/fm1_song.py --count-in 1                  bars of clicks before a section started from stopped: 0, 1, 2

The JSON (see docs/design.md):

    {"name": "MY SONG", "bpm": 120, "kit": 0, "swing": 0, "drum_level": 100, "drum_reverb": 20,
     "sections": [
       {"name": "VERSE", "steps": 16, "div": "1/16", "time": "4/4", "outro": false,
        "lanes": {"KICK": "x...x...x...x...", "SNARE": "....x.......x...", "HAT": "x.x.x.x.x.x.x.x."},
        "ratchets": {"SNARE": "............2..."},
        "flams": {"SNARE": "....f..........."},
        "fills": {"HITOM": "............FF..", "HAT": "............NNNN"},
        "fillbar": {"lanes": {"KICK": "x...x...x...x...", "SNARE": "....x...x.x.xxxx", "CRASH": "...............X"}},
        "entry": {"bars": 2, "lanes": {"KICK": "................................x"}},
        "break": {"lanes": {"CRASH": "X..............."}}}]}

A lane string has one character a step: '.' rest, 'g' ghost, 's' soft, 'x' normal, 'X' hard. A ratchet
string: '.' or 1, or 2..4 repeats inside the step. A flam string (2026-10-17): 'f' where the hit is a flam, a
grace note of the same drum, a ghost, about 25 ms before it (a drummer's flam, whatever the tempo; a quarter of
the step at most), the hit itself on the grid. "fills" marks a lane's hits one by one: '.' plays
always, 'F' only during a fill (the pedal's CC 21, or the LIVE screen's black keys and SEL), 'N' never
during one. The older "fill" string does the same for a whole step, every lane at once. "fillbar" (2026-10-15) is a
fill bar of the section's own: one bar (of its time and div; "steps" inside it to say otherwise, 1..255) of "lanes",
"ratchets" and "flams" that a fill plays instead of the bar it is in, as it is (no marks there): from the press to the
bar's end, its step i at the bar's step i (an arranger's fill-in), then the pattern from its top, or the change.
"entry" and "break" (2026-10-18) are bars written to play before the section's pattern ("bars", default 1, of its time
and div; or "steps", whole bars, 1..255 in all; "lanes", "ratchets", "flams", as written, no marks; no lanes at all:
silence), the pattern from its top after them (a change asked for meanwhile lands at their end): the entry when
the section comes in from another one or from stopped, the break on the pedal's CC 28 (docs/design.md).
"notes" (2026-11-02), on the song and on a section: free text, how to play it ("3rd time: bridge a bar early"); up to
255 bytes each (Latin-1, the device's font; newlines kept, trailing blanks dropped). The device shows the section's
first line on LIVE's state line while nothing else is announced (the song's when the section has none), and the whole
on ENV (NOTES); the editor's Song tab writes them. "@2" in the text is section 2's name when shown (the pedal's
number; past the count, 0 or alone: as typed), kept as "@2" in the file. A firmware before 2026-11-02 refuses a
song with notes.
"bpm" on a section (2026-11-07): a tempo of its own, 40..240; left out, the section plays at the song's. It takes
effect as the section lands (on the bar, or at once from stopped, the count-in clicking at it), and the song's tempo
comes back with the next section that has none. On the device, KNOB 1 and the tap then move the section's own tempo
(LIVE's "bpm" label amber), and SAVE held keeps it with the section. The editor's section editor has a BPM box per
section (blank: the song's); the importer sets one from a tempo change in the file that falls on a section's first
bar. A firmware before 2026-11-07 refuses a song with one.
"arrangement" (2026-11-28): the song played through, an order of up to 32 entries, the device moving on by itself:

    "arrangement": [{"section": "INTRO"}, {"section": "VERSE", "times": 2, "fill": "end"},
                    {"section": "SOLO", "times": "hold", "fill": 3}, {"section": "OUTRO"}]

"section" a section's name (case does not matter) or its number from 0 (the pedal's CC 20 n); "times" how often its
pattern plays (1..255, default 1), or "hold": until the pedal's go (CC 29), for a solo whose length is decided on
stage; "fill" the way into the next entry: left out, plain at the section's end; "end", the section's fill after its
last time through (its fill bar after its last bar, as CC 21 value 2; without one, fill mode in its last bar); a
number b, the fill from bar b of its last time through (a 2-bar fill bar from bar 3 of a 4-bar section ends with it),
the next entry after the fill. The last entry's end is the stop. The pedal keeps every meaning: a section asked for
lands as it does and the arrangement goes on from that section's next place in it. A firmware before 2026-11-28 plays
the song without it (the sections looping as before).
An entry's "fills" (2026-11-30): fills inside it, without a change, each {"rep": X} or {"every": N}, and "bar": Y
if wanted, e.g. {"section": "VERSE", "times": 4, "fills": [{"rep": 2}, {"every": 4, "bar": 3}]}, counted through a
held part too. As the section's own kind of fill: with its fill in its marks, fill mode from bar Y (none: its last
bar) to the end of that time through, the bars replaced; with a fill bar of its own, the fill bar after that time
through (no bar: extra bars, then the next), or inserted before bar Y (the pattern goes on from bar Y after it, the
time through longer by the fill's bars). On the last time through the entry's own "fill" (the way into the next)
comes instead, if it has one; up to 64 fills a song.
Lanes:
KICK, KICK2, SNARE, CLAP, HAT, OPENHAT, PEDAL, RIM, SNARE2, LOWTOM, MIDTOM, HITOM, CRASH, RIDE, SHAKER, COWBELL
(MIDTOM since 2026-10-14, where the conga was: "CONGA" still reads as it; spaces and case do not matter). div: 1/4 1/8 1/16 1/32 8T 16T 1/2 1BAR 2BAR. time: the section's meter,
n/d with n 1..16 and d 2, 4, 8 or 16 (none: 4/4); the pedal's bars, the click and the count-in follow it. A section is
whole bars of its time (a change waits for the bar line): a pickup is a short bar, a 4-step intro of 1/16 "1/4";
a section that is not gets a warning with the signature that fits. kit: the
index in the device's KIT list (0 MULDJORD, 1 808 .., as the web editor shows them since 2026-10-15; before, 0..4
were the GM-sampled kits ACOUSTIC..DUST, gone, and MULDJORD was 46). swing: 0 straight .. 100 (MPC 75 %), on every
second step of a section's grid; "swing_grid": "1/8" (since 2026-10-19) moves the 8ths instead, the 16ths or 32nds inside
each sharing them: a shuffle for a 1/16 pattern with its hats on the 8ths (seq.c grid_den8; "1/16" is the default and
left out). Up to 16 sections; the packed song
("SNG2": a section header of 18 bytes, the fill conditions, then a step: 2 bytes of lanes and a byte a hit) must
stay under 3800 bytes: 64 steps of three hits take about 340 bytes, so 8 sections of 4 bars fit, and 16 of the usual

16..48 steps (about 60..150 bytes each).

Sending needs mido (pip install mido python-rtmidi); the transfer is the editor protocol's backup PUT
(EDITOR_PROTOCOL.md: object 16 + slot; the pedal settings: object 24)."""
import argparse
import json
import struct
import sys
import time
import zlib

HDR = [0x7D, 0x46, 0x4C]
BK_LIST, BK_GET, BK_PUT = 34, 35, 36
OBJ_SONG0, OBJ_ARRSET, OBJ_SONG8 = 16, 24, 40     # editor.c's backup objects: songs 1..8, the pedal settings, songs 9..16
SLOTS = 16


def song_obj(slot):
    if not 0 <= slot < SLOTS:
        sys.exit(f"a song slot is 0..{SLOTS - 1}")
    return OBJ_SONG0 + slot if slot < 8 else OBJ_SONG8 + slot - 8
SNG_MAGIC = b"SNG2"
SWING_GRIDS = ["1/16", "1/8"]                   # the header's flags byte, bit 0 (sng.c SNG_H_SWING8)
SNG_HDR, SEC_HDR = 32, 18
SNG_MAX = 3800
KIT_DEFAULT = 0                                      # drums.c DRUM_REAL: MULDJORD, the layered kit, first (46 until 2026-10-15)
SNG_SECTIONS = 16                                    # seq.c SNG_SECTIONS (8 until 2026-10-14)
NSTEP = 255                                   # steps a pattern, a fill bar, an entry or a break holds (seq.c NSTEP; 64 until 2026-11-08)
LANES = ["KICK", "KICK2", "SNARE", "CLAP", "HAT", "OPENHAT", "PEDAL", "RIM",
         "SNARE2", "LOWTOM", "MIDTOM", "HITOM", "CRASH", "RIDE", "SHAKER", "COWBELL"]
DIVS = ["1/4", "1/8", "1/16", "1/32", "8T", "16T", "1/2", "1BAR", "2BAR"]
LEVELS = {"x": 0, "g": 1, "s": 2, "X": 3}            # LV_NORM, LV_GHOST, LV_SOFT, LV_HARD
CONDS = {".": 0, "F": 1, "N": 2}                     # FC_NORM, FC_FILL, FC_NOFILL
DENS = [4, 8, 2, 16]                                 # the meter byte's denominator code
STEP_U = {"1/4": 48, "1/8": 24, "1/16": 12, "1/32": 6, "8T": 16, "16T": 8, "1/2": 96, "1BAR": 192, "2BAR": 384}
                                                     # a step in 1/48 of a beat (core.h div_units / 48)


def lane_index(name):
    key = "".join(ch for ch in name.upper() if ch.isalnum())
    if key == "CONGA":                               # (lane 14 was the conga until 2026-10-14: an old song's congas on it)
        if not getattr(lane_index, "warned", False):
            print("note: lane CONGA is the mid tom now (MIDTOM); the song's conga hits play it", file=sys.stderr)
            lane_index.warned = True
        key = "MIDTOM"
    if key not in LANES:
        sys.exit(f"unknown lane {name!r}; lanes: {' '.join(LANES)}")
    return LANES.index(key)


def meter_byte(t, name):
    """a section's "time" ("7/8"; none: 4/4) as the section header's meter byte: 0 = 4/4, else the numerator
    (1..16) in bits 0..4 and the denominator's code (DENS) in bits 5..6"""
    if t is None or t == "":
        return 0
    try:
        num, den = (int(x) for x in str(t).split("/"))
    except ValueError:
        sys.exit(f"{name}: time {t!r} is not n/d")
    if not 1 <= num <= 16 or den not in DENS:
        sys.exit(f"{name}: time {t}: n 1..16, d 2, 4, 8 or 16")
    return 0 if (num, den) == (4, 4) else num | DENS.index(den) << 5


def meter_str(v):
    return None if not v & 31 else f"{v & 31}/{DENS[(v >> 5) & 3]}"


def bar_fit(steps, div, time):
    """a section is whole bars of its time signature (the device counts bars: a change waits for the bar line).
    None when it is; else (its length in bars, a Fraction, and the signature whose one bar is the pattern, "1/4",
    or None if no n/d fits)"""
    from fractions import Fraction
    num, den = (int(x) for x in str(time).split("/")) if time else (4, 4)
    length = steps * STEP_U[div]                     # in 1/48 of a beat
    bar = 192 * num // den
    if length % bar == 0:
        return None
    for d in [den] + [x for x in (4, 8, 16, 2) if x != den]:
        if length * d % 192 == 0 and 1 <= length * d // 192 <= 16:
            return Fraction(length, bar), f"{length * d // 192}/{d}"
    return Fraction(length, bar), None


def bar_warnings(spec):
    """one line per section that is not whole bars of its signature, with the signature that fits"""
    out = []
    for i, sec in enumerate(spec.get("sections", [])):
        name = str(sec.get("name", f"PART {i + 1}"))[:12]
        time = sec.get("time") or "4/4"
        try:
            fit = bar_fit(int(sec.get("steps", 16)), sec.get("div", "1/16"), time)
        except (KeyError, ValueError, ZeroDivisionError):
            continue                                 # (pack_section reports a bad div or time)
        if fit:
            bars, sig = fit
            n = f"{bars} of a {time} bar" if bars < 1 else f"{float(bars):g} bars of {time}"
            out.append(f"{name}: {sec.get('steps', 16)} steps of {sec.get('div', '1/16')} is {n}: a change waits for the "
                       f"bar line" + (f'; set "time": "{sig}" (one bar = the pattern)' if sig else ""))
    return out


def fillbar_steps(sec):
    """the steps of one bar of the section's time at its div, or None when a bar is not a whole number of them"""
    num, den = (int(x) for x in str(sec.get("time") or "4/4").split("/"))
    bar, su = 192 * num // den, STEP_U[sec.get("div", "1/16")]
    return bar // su if bar % su == 0 and 1 <= bar // su <= NSTEP else None


def parse_hits(obj, steps, name):
    """the hit table of a pattern ("lanes", "ratchets", "flams"): each lane's hit byte (level, ratchet << 2, flam << 6)
    or None a step"""
    hit = [[None] * 16 for _ in range(steps)]
    for lane, s in obj.get("lanes", {}).items():
        k = lane_index(lane)
        s = str(s)
        if len(s) > steps:
            sys.exit(f"{name}: lane {lane} has {len(s)} characters for {steps} steps")
        for i, ch in enumerate(s):
            if ch == ".":
                continue
            if ch not in LEVELS:
                sys.exit(f"{name}: lane {lane}: '{ch}' is not one of . g s x X")
            hit[i][k] = LEVELS[ch]
    for lane, s in obj.get("ratchets", {}).items():
        k = lane_index(lane)
        for i, ch in enumerate(str(s)):
            if ch in ".1":
                continue
            if ch not in "234":
                sys.exit(f"{name}: ratchets {lane}: '{ch}' is not . 1 2 3 4")
            if i < steps and hit[i][k] is not None:
                hit[i][k] |= (int(ch) - 1) << 2
    for lane, s in obj.get("flams", {}).items():
        k = lane_index(lane)
        for i, ch in enumerate(str(s)):
            if ch == ".":
                continue
            if ch != "f":
                sys.exit(f"{name}: flams {lane}: '{ch}' is not . f")
            if i < steps and hit[i][k] is not None:
                hit[i][k] |= 1 << 6
    return hit


def note_bytes(text, name):
    """a "notes" string as the packed form carries it (the same in web/editor.html SNG.noteBytes): newlines kept, tabs
    spaces, trailing blanks and empty edge lines dropped, Latin-1 with '?' for the rest, 1..255 bytes; b"" for none"""
    if text is None:
        return b""
    s = str(text).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    s = "\n".join(line.rstrip() for line in s.split("\n")).strip("\n")
    if not s:
        return b""
    b = s.encode("latin-1", "replace")
    if len(b) > 255:
        sys.exit(f"{name}: notes: {len(b)} bytes; at most 255")
    if any(c < 32 and c != 10 for c in b):
        sys.exit(f"{name}: notes: control characters")
    if len(s.split("\n")[0]) > 36:
        print(f"warning: {name}: notes: the device shows the first line cut to its width (about 36 characters)", file=sys.stderr)
    return b


def pack_steps(hit):
    """the steps of a hit table: 2 bytes of lanes, then a byte a hit"""
    body = bytearray()
    for row in hit:
        on = sum(1 << k for k in range(16) if row[k] is not None)
        body += struct.pack("<H", on) + bytes(h for h in row if h is not None)
    return body


def pack_section(sec, index):
    name = str(sec.get("name", f"PART {index + 1}"))[:12]
    steps = int(sec.get("steps", 16))
    div = sec.get("div", "1/16")
    if not 1 <= steps <= NSTEP:
        sys.exit(f"{name}: steps must be 1..{NSTEP}")
    if div not in DIVS:
        sys.exit(f"{name}: div must be one of {' '.join(DIVS)}")
    meter = meter_byte(sec.get("time"), name)
    hit = parse_hits(sec, steps, name)               # each lane's hit byte: level, ratchet << 2, mark << 4, flam << 6
    for lane, v in sec.get("fills", {}).items():    # a lane's own marks: F only during a fill, N not during one
        k = lane_index(lane)
        v = str(v)
        if len(v) > steps:
            sys.exit(f"{name}: fills {lane} has {len(v)} characters for {steps} steps")
        for i, ch in enumerate(v):
            if ch == ".":
                continue
            if ch not in "FN":
                sys.exit(f"{name}: fills {lane}: '{ch}' is not . F N")
            if hit[i][k] is not None:
                hit[i][k] |= (1 if ch == "F" else 2) << 4
    fill = bytearray((steps + 3) // 4)
    cond = str(sec.get("fill", ""))
    if len(cond) > steps:
        sys.exit(f"{name}: fill has {len(cond)} characters for {steps} steps")
    for i, ch in enumerate(cond):
        if ch not in CONDS:
            sys.exit(f"{name}: fill: '{ch}' is not . F N")
        fill[i // 4] |= CONDS[ch] << (2 * (i % 4))
    body = bytearray(fill) + pack_steps(hit)
    flags = 1 if sec.get("outro") else 0
    fb = sec.get("fillbar")
    if fb is not None:                               # the fill bar of its own: its steps, then them as above
        if not isinstance(fb, dict):
            sys.exit(f"{name}: fillbar must be an object of lanes, ratchets and flams")
        if "fills" in fb or "fill" in fb:
            sys.exit(f"{name}: fillbar: no fill marks there (a fill plays it as it is)")
        n = fb.get("steps")
        if n is None:
            n = fillbar_steps(sec)
            if n is None:
                sys.exit(f"{name}: fillbar: a bar of {sec.get('time') or '4/4'} at {div} is not a whole number of steps: "
                         f"give it \"steps\"")
        n = int(n)
        if not 1 <= n <= NSTEP:
            sys.exit(f"{name}: fillbar: steps must be 1..{NSTEP}")
        body += bytes([n]) + pack_steps(parse_hits(fb, n, f"{name} fillbar"))
        flags |= 2
    for key, bit in (("entry", 4), ("break", 8)):  # its entry and break: the same, after the fill bar, in this order
        eb = sec.get(key)
        if eb is None:
            continue
        if not isinstance(eb, dict):
            sys.exit(f"{name}: {key} must be an object of bars, lanes, ratchets and flams")
        if "fills" in eb or "fill" in eb:
            sys.exit(f"{name}: {key}: no fill marks there (it plays as written)")
        bar = fillbar_steps(sec)
        n = eb.get("steps")
        if n is None:
            if bar is None:
                sys.exit(f"{name}: {key}: a bar of {sec.get('time') or '4/4'} at {div} is not a whole number of steps: "
                         f"give it \"steps\"")
            n = int(eb.get("bars", 1)) * bar
        n = int(n)
        if not 1 <= n <= NSTEP:
            sys.exit(f"{name}: {key}: {n} steps; 1..{NSTEP} (whole bars: {NSTEP // bar if bar else 1} at most here)")
        if bar and n % bar:
            sys.exit(f"{name}: {key}: {n} steps is not whole bars of {bar}")
        body += bytes([n]) + pack_steps(parse_hits(eb, n, f"{name} {key}"))
        flags |= bit
    if sec.get("bpm") is not None:                 # its own tempo (2026-11-07): a byte before the note
        bpm = int(sec["bpm"])
        if not 40 <= bpm <= 240:
            sys.exit(f"{name}: bpm must be 40..240 (or left out: the song's)")
        body += bytes([bpm])
        flags |= 32
    note = note_bytes(sec.get("notes"), name)      # its note, last (2026-11-02)
    if note:
        body += bytes([len(note)]) + note
        flags |= 16
    size = SEC_HDR + len(body)
    out = bytearray(name.encode("ascii", "replace").ljust(12, b"\0"))
    out += bytes([steps, DIVS.index(div), flags, meter]) + struct.pack("<H", size)
    return bytes(out + body)


WAYS = {"plain": 0, "end": 1}                     # an entry's way into the next (sng.c SNG_AT_*; 2: from a bar)
ARR_MAX = 32
EVT_MAX = 64                                         # the fills inside entries, a song (sng.c SNG_EVT_MAX)


def pack_arrangement(spec, secs):
    """the arrangement's bytes (sng.c SNG_H_ARR: a count, then section | way << 4, times (0 held), the fill's bar), or b"" """
    arr = spec.get("arrangement")
    if not arr:
        return b""
    if not isinstance(arr, list) or len(arr) > ARR_MAX:
        sys.exit(f"arrangement: a list of 1 to {ARR_MAX} entries")
    names = [str(s.get("name", f"PART {i + 1}"))[:12].upper() for i, s in enumerate(secs)]
    out = bytearray([len(arr)])
    evts = bytearray()
    for i, e in enumerate(arr):
        if not isinstance(e, dict):
            e = {"section": e}
        sec = e.get("section")
        if isinstance(sec, int) and not isinstance(sec, bool):
            k = sec
        elif str(sec).upper() in names:
            k = names.index(str(sec).upper())
        else:
            sys.exit(f"arrangement {i + 1}: no section {sec!r}")
        if not 0 <= k < len(secs):
            sys.exit(f"arrangement {i + 1}: section {k} past the song's {len(secs)}")
        times = e.get("times", 1)
        times = 0 if times in ("hold", 0) else int(times)
        if not 0 <= times <= 255:
            sys.exit(f"arrangement {i + 1}: times must be 1..255 or \"hold\"")
        fill = e.get("fill", "plain")
        if fill is None or fill is False:
            fill = "plain"
        if isinstance(fill, int) and not isinstance(fill, bool):
            if not 1 <= fill <= 255:
                sys.exit(f"arrangement {i + 1}: a fill's bar is 1..255")
            way, bar = 2, fill
        elif str(fill) in WAYS:
            way, bar = WAYS[str(fill)], 0
        else:
            sys.exit(f"arrangement {i + 1}: fill must be \"end\", a bar number, or left out")
        out += bytes([k | way << 4, times, bar])
        for f in e.get("fills") or []:               # its fills, without a change (2026-11-30)
            if not isinstance(f, dict) or ("rep" in f) == ("every" in f):
                sys.exit(f"arrangement {i + 1}: a fill is {{\"rep\": X}} or {{\"every\": N}}, with \"bar\" if wanted")
            nth = int(f.get("rep", f.get("every")))
            fbar = int(f.get("bar", 0) or 0)
            if not 1 <= nth <= 255 or not 0 <= fbar <= 127:
                sys.exit(f"arrangement {i + 1}: a fill's repetition (or N) is 1..255, its bar 1..127")
            evts += bytes([i, nth, fbar | (0x80 if "every" in f else 0)])
    if len(evts) // 3 > EVT_MAX:
        sys.exit(f"arrangement: at most {EVT_MAX} fills a song")
    return bytes(out) + bytes([len(evts) // 3]) + bytes(evts)


def pack(spec):
    secs = spec.get("sections", [])
    if not 1 <= len(secs) <= SNG_SECTIONS:
        sys.exit(f"a song has 1 to {SNG_SECTIONS} sections")
    bpm = int(spec.get("bpm", 120))
    if not 40 <= bpm <= 240:
        sys.exit("bpm must be 40..240")
    kit = int(spec.get("kit", KIT_DEFAULT))
    swing = int(spec.get("swing", 0))                # 0 straight .. 100 the most (MPC 50 .. 75 %): seq.c swing_units
    if not 0 <= swing <= 100:
        sys.exit("swing must be 0..100")
    swing_grid = str(spec.get("swing_grid", "1/16") or "1/16")   # what the swing moves: "1/16", every second step of the
    if swing_grid not in SWING_GRIDS:                  # section's grid (SLOOP's), or "1/8", a shuffle: the 8ths, the 16ths inside
        sys.exit(f"swing_grid must be one of {' '.join(SWING_GRIDS)}")   # each sharing them (seq.c grid_den8, since 2026-10-19)
    name = str(spec.get("name", "SONG"))[:12].encode("ascii", "replace").ljust(12, b"\0")
    note = note_bytes(spec.get("notes"), "song")      # the song's note, after the sections (2026-11-02)
    arr = pack_arrangement(spec, secs)                 # the arrangement, last (2026-11-28)
    hdr = SNG_MAGIC + name + struct.pack("<HBBBBBB", bpm, kit, swing, int(spec.get("drum_level", 100)),
                                          int(spec.get("drum_reverb", 20)), len(secs),
                                          SWING_GRIDS.index(swing_grid) | (2 if note else 0) | (4 if arr else 0)) + bytes(8)
    body = b"".join(pack_section(s, i) for i, s in enumerate(secs))
    if note:
        body += bytes([len(note)]) + note
    body += arr
    for w in bar_warnings(spec):                     # (a warning: the device plays it, but times it in whole bars)
        print(f"warning: {w}", file=sys.stderr)
    blob = hdr + body
    if len(blob) > SNG_MAX:
        sys.exit(f"the packed song is {len(blob)} bytes; at most {SNG_MAX} (fewer or shorter sections)")
    return blob


def sections(blob):
    """the packed song's sections: (name, steps, div, flags, meter, offset of the steps, size), as sng.c walks them"""
    nsec = blob[22]
    pos = SNG_HDR
    out = []
    for _ in range(nsec):
        steps, div, flags, meter = blob[pos + 12:pos + 16]
        size = blob[pos + 16] | blob[pos + 17] << 8
        out.append((blob[pos:pos + 12].rstrip(b"\0").decode("ascii", "replace"), steps, div, flags, meter,
                    pos + SEC_HDR + (steps + 3) // 4, size))
        pos += size
    return out


def describe(blob):
    name = blob[4:16].rstrip(b"\0").decode("ascii", "replace")
    bpm, kit, swing, lvl, rev, nsec = struct.unpack("<HBBBBB", blob[16:23])
    print(f"{name}: {bpm} BPM, kit {kit}, swing {swing}{' on the 8ths' if blob[23] & 1 else ''}, drums {lvl} / reverb {rev}, {nsec} sections, {len(blob)} bytes")
    for k, (sname, steps, div, flags, meter, q, size) in enumerate(sections(blob)):
        hits = 0
        for _ in range(steps):
            n = bin(blob[q] | blob[q + 1] << 8).count("1")
            hits += n
            q += 2 + n
        tail = ""
        for bit, what in ((2, "a fill bar"), (4, "an entry"), (8, "a break")):   # the blocks after the pattern
            if flags & bit:
                tail += f"  + {what} of {blob[q]} steps"
                q = walk(blob, q + 1, blob[q])
        if flags & 32:                               # its own tempo (2026-11-07), before the note
            tail += f"  at {blob[q]} BPM"
            q += 1
        print(f"  {k}: {sname:12s} {steps:2d} steps {DIVS[div]:5s} {meter_str(meter) or '4/4':5s} {hits:3d} hits {size:4d} bytes"
              f"{'  OUTRO' if flags & 1 else ''}{tail}")
        if flags & 16:                               # its note (2026-11-02), last
            print("     notes: " + blob[q + 1:q + 1 + blob[q]].decode("latin-1").replace("\n", " / "))
    q = SNG_HDR + sum(s[6] for s in sections(blob))
    if blob[23] & 2:
        print("  notes: " + blob[q + 1:q + 1 + blob[q]].decode("latin-1").replace("\n", " / "))
        q += 1 + blob[q]
    if blob[23] & 4:                                 # the arrangement (2026-11-28)
        names = [s[0] for s in sections(blob)]
        parts = []
        ne_at = q + 1 + 3 * blob[q]
        evts = [blob[ne_at + 1 + 3 * k:ne_at + 4 + 3 * k] for k in range(blob[ne_at])]
        for i in range(blob[q]):
            a, times, bar = blob[q + 1 + 3 * i:q + 4 + 3 * i]
            way = a >> 4
            fills = [(f"every {n}" if b & 0x80 else f"rep {n}") + (f" bar {b & 0x7F}" if b & 0x7F else "")
                     for en, n, b in evts if en == i]
            parts.append(f"{names[a & 15] if (a & 15) < len(names) else a & 15} "
                         f"{'HOLD' if not times else f'x{times}'}"
                         f"{' [fills: ' + ', '.join(fills) + ']' if fills else ''}"
                         f"{' fill at the end' if way == 1 else f' fill from bar {bar}' if way == 2 else ''}")
        print("  arrangement: " + ", ".join(parts) + ", stop")


def walk(blob, q, n):
    """the offset after n packed steps at q"""
    for _ in range(n):
        q += 2 + bin(blob[q] | blob[q + 1] << 8).count("1")
    return q


def pack7(b):
    out = []
    for i in range(0, len(b), 7):
        g = b[i:i + 7]
        out.append(sum(((x >> 7) & 1) << j for j, x in enumerate(g)))
        out += [x & 0x7F for x in g]
    return out


def unpack7(a):
    out = bytearray()
    i = 0
    while i < len(a):
        top = a[i]
        g = a[i + 1:i + 8]
        out += bytes(x | ((top >> j) & 1) << 7 for j, x in enumerate(g))
        i += 8
    return bytes(out)


def u35(v):
    return [(v >> (7 * i)) & 127 for i in range(5)]


class Link:
    def __init__(self):
        try:
            import mido
        except ImportError:
            sys.exit("needs mido: pip install mido python-rtmidi")
        self.mido = mido
        names = ("Felucca", "SLOOP", "FM-1")
        outs = [n for n in mido.get_output_names() if any(x in n for x in names)]
        ins = [n for n in mido.get_input_names() if any(x in n for x in names)]
        if not outs or not ins:
            sys.exit("no MIDI port of the FM-1: connect it by USB (a data cable)")
        self.o = mido.open_output(outs[0])
        self.i = mido.open_input(ins[0])
        for _ in range(3):
            try:
                self.req(1, [], 1.0)
                break
            except TimeoutError:
                pass

    def req(self, cmd, args, timeout=3.0):
        for _ in self.i.iter_pending():
            pass
        self.o.send(self.mido.Message("sysex", data=HDR + [cmd] + list(args)))
        t0 = time.time()
        while time.time() - t0 < timeout:
            for m in self.i.iter_pending():
                if m.type == "sysex" and list(m.data[:4]) == HDR + [cmd]:
                    return list(m.data[4:])
            time.sleep(0.002)
        raise TimeoutError(f"no reply to cmd {cmd}")

    def put(self, obj, blob):
        """the backup PUT: begin, data in 256-byte pieces, commit (rc 0 ok)"""
        r = self.req(BK_PUT, [0, obj] + u35(len(blob)) + u35(zlib.crc32(blob)))
        if r[2]:
            sys.exit(f"begin refused: rc {r[2]} (3: stop the song first)")
        for off in range(0, len(blob), 256):
            r = self.req(BK_PUT, [1, obj] + u35(off) + pack7(blob[off:off + 256]))
            if r[2]:
                sys.exit(f"data refused at {off}: rc {r[2]}")
        r = self.req(BK_PUT, [2, obj], 8.0)
        return r[2]

    def get(self, obj):
        self.req(BK_LIST, [], 8.0)
        out = bytearray()
        off = 0
        while True:
            r = self.req(BK_GET, [obj] + u35(off) + [256 & 127, 256 >> 7])
            if r[1] == 1 and off:
                break                                   # past the end
            if r[1]:
                sys.exit(f"GET refused: rc {r[1]} (an empty slot?)")
            n = r[7] | r[8] << 7
            data = unpack7(r[9:])[:n]
            out += data
            off += n
            if n < 256:
                break
        return bytes(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("json", nargs="?", help="the song (JSON)")
    ap.add_argument("--out", help="write the packed song here")
    ap.add_argument("--put", type=int, metavar="SLOT", help="send it into song slot 0..15")
    ap.add_argument("--get", type=int, metavar="SLOT", help="read song slot 0..15 back")
    ap.add_argument("--erase", type=int, metavar="SLOT", help="erase song slot 0..15")
    ap.add_argument("--pedal-channel", type=int, metavar="CH", help="0 off, 1..16, 17 any")
    ap.add_argument("--count-in", type=int, metavar="BARS", help="bars of clicks before a start from stopped: 0, 1, 2")
    a = ap.parse_args()
    blob = None
    if a.json:
        with open(a.json) as f:
            blob = pack(json.load(f))
        describe(blob)
    if a.get is not None:
        blob = Link().get(song_obj(a.get))
        if not blob.startswith(SNG_MAGIC):
            sys.exit("not a song")
        describe(blob)
    if a.out and blob:
        with open(a.out, "wb") as f:
            f.write(blob)
        print(f"wrote {a.out}")
    if a.put is not None:
        if blob is None:
            sys.exit("--put needs the JSON")
        rc = Link().put(song_obj(a.put), blob)
        print("sent" if rc == 0 else f"refused: rc {rc} (2: not a valid song, 3: stop the song first, 4: flash)")
    if a.erase is not None:
        rc = Link().put(song_obj(a.erase), b"")
        print("erased" if rc == 0 else f"refused: rc {rc}")
    if a.pedal_channel is not None or a.count_in is not None:
        if a.pedal_channel is not None and not 0 <= a.pedal_channel <= 17:
            sys.exit("the pedal channel is 0..17")
        if a.count_in is not None and not 0 <= a.count_in <= 2:
            sys.exit("the count-in is 0, 1 or 2 bars")
        link = Link()
        try:
            cur = link.get(OBJ_ARRSET)                       # the settings as they are (the other one kept)
        except SystemExit:
            cur = b""
        ch, count = (cur[4], cur[5]) if cur[:4] == b"ARS1" and len(cur) >= 6 else (16, 0)
        if a.pedal_channel is not None:
            ch = a.pedal_channel
        if a.count_in is not None:
            count = a.count_in
        rest = cur[6:16] if cur[:4] == b"ARS1" and len(cur) >= 16 else bytes(10)   # (SETUP's autoload and last song kept)
        rc = link.put(OBJ_ARRSET, b"ARS1" + bytes([ch, count]) + rest)
        print(f"pedal channel {ch}, count-in {count} bar(s): set" if rc == 0 else f"refused: rc {rc}")
    if not any(x is not None for x in (a.json, a.get, a.erase, a.pedal_channel, a.count_in)):
        ap.print_help()


if __name__ == "__main__":
    main()
