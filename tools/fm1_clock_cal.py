#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Measure what SETUP > CLOCK wants for a MIDI clock master: MIDI CLOCK TEMPO and WHOLE BPM TRIM (seq.c mclk_whole,
mclk_trim; design.md, "Open questions", 2026-11-28). Prints the settings; writes nothing to the FM-1.

    tools/fm1_clock_cal.py [all]       the FM-1's audio rate, the master's clock, the master's drums: the settings
    tools/fm1_clock_cal.py fm1-rate    the FM-1's audio rate against the laptop's clock (its USB audio)
    tools/fm1_clock_cal.py clock       the master's MIDI clock against the laptop's clock
    tools/fm1_clock_cal.py drums       the master's drums (its kicks) against the laptop's clock
    tools/fm1_clock_cal.py check       BackBeat (its MIDI notes) against the master's drums, the drift left
    options: --master NAME (part of its MIDI port and sound card names; default Ampero), --audio DEVICE (an ALSA
             capture device for the drums in place of the master's, e.g. the laptop's microphone: hw:2,0),
             --bpm N (the tempo set on the master; default the clock's, rounded), --seconds S (each measurement)

Why: a master's MIDI clock need not keep time with its own drums and looper. The Ampero II Stage's clock runs 87 to
234 ppm slow depending on the tempo, its drums a constant 115 ppm fast (66, 94, 100, 120 BPM), so BackBeat following
every pulse fell behind its drums by 12 to 21 ms a minute. WHOLE BPM plays the whole tempo on the FM-1's own time,
corrected in the firmware for the first unit's audio rate (FM1_RATE_PPM10, +449.8 ppm); the trim adds the master's
drums' error. The trim printed is that error, less what this FM-1's rate differs from the firmware's constant, so it
is right for another unit too.

The setup: the master and the FM-1 on this computer's USB, the master's drums playing at the tempo of the song, the
FM-1 following its clock (SETUP > PEDAL > MIDI CLOCK IN, TRS or USB). The master's drums are timed from its USB
audio (its output must reach USB: the channel pair with the most signal is taken; the FM-1's sound kept out of it)
or a microphone (--audio). The master's MIDI clock is read from its USB MIDI port, or from the FM-1's when the
master has none (SETUP > MIDI 2 > TRS TO USB = ON). `check` needs SETUP > MIDI > OUT = SEQ (BackBeat's hits on USB).
The laptop's clock is the reference: keep it synchronised (NTP). Measured over USB: on stage the master's audio
runs on its own crystal, a few ppm apart. Run at two tempos to see the drums' error is the same at both.
Needs: mido, python-rtmidi, numpy, scipy; alsa-utils (arecord)."""
import argparse, re, subprocess, sys, threading, time

FIRMWARE_FM1_PPM = 449.8          # seq.c FM1_RATE_PPM10 / 10: the FM-1's audio rate the firmware takes off
NOMINAL_FS = 44100.0
KICK_LP_HZ = 120.0                # the kicks: the band below it
KICK_GAP_S = 0.1                  # two kicks never closer


# ---- analysis (pure: tests/clock_cal_test.py) ----

def line_fit(x, y):
    """y = a + b x by least squares: (a, b)"""
    import numpy as np
    b, a = np.polyfit(np.asarray(x, float), np.asarray(y, float), 1)
    return a, b


def ppm(measured, nominal):
    return (measured / nominal - 1.0) * 1e6


def clock_bpm(pulse_times):
    """the tempo of 24-a-beat pulses (their arrival times, s): a line through all of them (USB bunching averages out)"""
    import numpy as np
    _, per = line_fit(np.arange(len(pulse_times)), pulse_times)
    return 60.0 / (per * 24.0)


def kick_onsets(x, fs):
    """the kicks' starts (s) in a mono signal: low-passed, its envelope over a threshold, one per KICK_GAP_S"""
    import numpy as np
    from scipy.signal import lfilter
    k = np.exp(-2 * np.pi * KICK_LP_HZ / fs)
    lp = lfilter([1 - k], [1, -k], lfilter([1 - k], [1, -k], x))
    e = np.exp(-1.0 / (0.002 * fs))
    env = lfilter([1 - e], [1, -e], np.abs(lp))
    top = np.percentile(env, 99.5)
    if top <= 0:
        return np.array([])
    above = env > 0.3 * top
    idx = np.flatnonzero(above[1:] & ~above[:-1]) + 1
    on = []
    for i in idx:
        if not on or i - on[-1] > KICK_GAP_S * fs:
            on.append(i)
    return np.array(on) / fs


def grid_fit(t, bpm0):
    """events (s) on a 16th grid near bpm0: (t0, the 16th's length, the residuals). The grid is found by rounding
    to bpm0's 16th, then refined; a drift of a few ms a minute never moves an event to the next 16th"""
    import numpy as np
    t = np.asarray(t, float)
    p0 = 15.0 / bpm0
    n = np.round((t - t[0]) / p0)
    for _ in range(4):
        t0, p = line_fit(n, t)
        n = np.round((t - t0) / p)
    return t0, p, t - (t0 + n * p)


def grid_phase_ms(t, t0, p):
    """where events (s) fall on a grid (t0, p), in ms, -p/2 .. p/2"""
    import numpy as np
    ph = ((np.asarray(t, float) - t0) / p) % 1.0
    ph[ph > 0.5] -= 1.0
    return ph * p * 1000.0


def suggest_trim(drums_ppm, fm1_ppm=None):
    """WHOLE BPM TRIM: the master's drums' error, less this FM-1's audio rate's difference from the firmware's
    constant (it plays fm1 - FIRMWARE_FM1_PPM fast before any trim)"""
    t = drums_ppm - ((fm1_ppm - FIRMWARE_FM1_PPM) if fm1_ppm is not None else 0.0)
    return int(round(max(-999.0, min(999.0, t))))


# ---- capture ----

def need(mod):
    try:
        return __import__(mod)
    except ImportError:
        sys.exit(f"fm1_clock_cal.py: needs {mod} (pip install {'python-rtmidi mido' if mod == 'mido' else mod})")


def alsa_card(name):
    """hw:N,0 of the first capture card whose name has `name`"""
    out = subprocess.run(["arecord", "-l"], capture_output=True, text=True).stdout
    for line in out.splitlines():
        m = re.match(r"card (\d+): (\S+) \[([^\]]*)\], device (\d+)", line)
        if m and (name.lower() in m.group(2).lower() or name.lower() in m.group(3).lower()):
            return f"hw:{m.group(1)},{m.group(4)}"
    return None


def hw_params(dev):
    """(channels, rate, format) the device takes as it is (no conversion: plughw would resample)"""
    out = subprocess.run(["arecord", "-D", dev, "--dump-hw-params", "-d", "1", "/dev/null"],
                         capture_output=True, text=True).stderr

    def field(n):
        m = re.search(rf"^{n}:\s*(.+)$", out, re.M)
        return m.group(1).strip() if m else ""

    def pick(v, want):
        nums = [int(x) for x in re.findall(r"\d+", v)]
        if not nums:
            return want
        if v.startswith("["):
            return want if nums[0] <= want <= nums[-1] else nums[-1]
        return want if want in nums else nums[0]
    fmts = field("FORMAT").split()
    fmt = "S32_LE" if "S32_LE" in fmts else "S16_LE" if "S16_LE" in fmts else (fmts[0] if fmts else "S16_LE")
    ch_field = field("CHANNELS")
    ch = pick(ch_field, 2) if ch_field.startswith("[") else (int(re.findall(r"\d+", ch_field)[0]) if ch_field else 2)
    return ch, pick(field("RATE"), 44100), fmt


class Recorder:
    """arecord from a device, raw, its frames counted against the laptop's clock: (data, the frames' rate measured,
    the laptop's time of frame 0)"""

    def __init__(self, dev):
        self.dev = dev
        self.ch, self.rate, self.fmt = hw_params(dev)
        self.bps = 4 if self.fmt == "S32_LE" else 2
        self.chunks, self.pts, self.frames = [], [], 0

    def start(self):
        self.p = subprocess.Popen(["arecord", "-q", "-D", self.dev, "-f", self.fmt, "-c", str(self.ch),
                                   "-r", str(self.rate), "-t", "raw", "--buffer-size=4096", "--period-size=512"],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.th = threading.Thread(target=self._read, daemon=True)
        self.th.start()

    def _read(self):
        fb = self.bps * self.ch
        while True:
            b = self.p.stdout.read(512 * fb)
            if not b:
                break
            self.chunks.append(b)
            self.frames += len(b) // fb
            self.pts.append((time.monotonic(), self.frames))

    def stop(self):
        import numpy as np
        self.p.terminate()
        self.th.join(2)
        err = self.p.stderr.read().decode(errors="replace").strip()
        if not self.chunks:
            sys.exit(f"fm1_clock_cal.py: nothing recorded from {self.dev}" + (f": {err}" if err else ""))
        dt = np.dtype("<i4" if self.bps == 4 else "<i2")
        a = np.frombuffer(b"".join(self.chunks), dtype=dt).reshape(-1, self.ch).astype(float) / (2 ** (8 * self.bps - 1))
        pts = self.pts[len(self.pts) // 20:]             # (the first moments: the buffers filling)
        t0, per_frame = line_fit([f for _, f in pts], [t for t, _ in pts])
        return a, 1.0 / per_frame, t0


class Midi:
    """MIDI input ports read together: clock pulses and note-ons with the laptop's time of arrival"""

    def __init__(self, names):
        mido = need("mido")
        self.ports = {}
        for key, part in names.items():
            hits = [n for n in mido.get_input_names() if part.lower() in n.lower()]
            if hits:
                self.ports[key] = mido.open_input(hits[0])
        self.clock = {k: [] for k in self.ports}
        self.notes = {k: [] for k in self.ports}

    def flush(self, s=2.0):                              # (what waited in the buffers is not on time)
        end = time.monotonic() + s
        while time.monotonic() < end:
            for p in self.ports.values():
                for _ in p.iter_pending():
                    pass
            time.sleep(0.001)

    def close(self):                                    # (open ports' callback threads once deadlocked the analysis
        for p in self.ports.values():                    #  after them, all threads waiting: closed before it, 2026-11-28)
            p.close()
        self.ports = {}

    def poll(self):
        now = time.monotonic()
        for k, p in self.ports.items():
            for m in p.iter_pending():
                if m.type == "clock":
                    self.clock[k].append(now)
                elif m.type == "note_on" and m.velocity:
                    self.notes[k].append(now)


def run_for(seconds, midi=None, label=""):
    end = time.monotonic() + seconds
    shown = -1
    while time.monotonic() < end:
        if midi:
            midi.poll()
        left = int(end - time.monotonic())
        if left % 10 == 0 and left != shown:
            shown = left
            print(f"\r  {label}: {left:3d} s left ", end="", file=sys.stderr, flush=True)
        time.sleep(0.0002)
    print("\r" + " " * 40 + "\r", end="", file=sys.stderr)


# ---- the measurements ----

def m_fm1_rate(a):
    dev = alsa_card("Felucca") or alsa_card("BackBeat")
    if not dev:
        print("FM-1 audio: not found (its USB audio, a card named Felucca): skipped")
        return None
    r = Recorder(dev)
    r.start()
    run_for(a.seconds_rate, label="the FM-1's audio rate")
    _, rate, _ = r.stop()
    p = ppm(rate, r.rate)
    print(f"FM-1 audio: {rate:.2f} Hz, {p:+.1f} ppm against {r.rate} (the firmware takes off {FIRMWARE_FM1_PPM:+.1f})")
    return p


def master_clock_port(midi):
    return "master" if midi.clock.get("master") and len(midi.clock["master"]) > 48 else "fm1"


def m_clock(a):
    midi = Midi({"master": a.master, "fm1": "Felucca"})
    if not midi.ports:
        sys.exit("fm1_clock_cal.py: no MIDI port of the master or the FM-1")
    midi.flush()
    run_for(a.seconds_clock, midi, "the master's clock")
    midi.close()
    k = master_clock_port(midi)
    pul = midi.clock.get(k) or []
    if len(pul) < 48:
        sys.exit("fm1_clock_cal.py: no MIDI clock (the master's clock out on; through the FM-1: TRS TO USB = ON)")
    bpm = clock_bpm(pul)
    nominal = a.bpm or round(bpm)
    print(f"master clock ({'its USB' if k == 'master' else 'through the FM-1'}): {bpm:.4f} BPM, "
          f"{ppm(bpm, nominal):+.0f} ppm against {nominal:g}")
    return bpm, nominal


def record_drums(a, seconds, midi=None, label="the master's drums"):
    dev = a.audio or alsa_card(a.master)
    if not dev:
        sys.exit(f"fm1_clock_cal.py: no capture card named {a.master}: --audio hw:N,0 (a microphone will do)")
    r = Recorder(dev)
    r.start()
    run_for(seconds, midi, label)
    data, rate, t0 = r.stop()
    return data, rate, t0, r.rate


def drum_times(data, rate, t0):
    """the kicks on the laptop's clock, from the channel pair with the most signal"""
    import numpy as np
    lv = np.sqrt((data ** 2).mean(axis=0))
    c = int(np.argmax(lv))
    pair = c - 1 if c % 2 else c
    x = data[:, pair] + data[:, min(pair + 1, data.shape[1] - 1)]
    if np.sqrt((x ** 2).mean()) < 1e-5:
        sys.exit("fm1_clock_cal.py: the drums' recording is silent (the master's output to USB, or --audio)")
    return t0 + kick_onsets(x, rate), pair             # (the onsets in s at the rate measured)


def report_drums(t, nominal):
    import numpy as np
    if len(t) < 20:
        sys.exit(f"fm1_clock_cal.py: {len(t)} kicks found: too few (louder, longer, or a kick in the pattern)")
    t0, p, res = grid_fit(t, nominal)
    bpm = 15.0 / p
    print(f"master drums: {len(t)} kicks over {t[-1] - t[0]:.0f} s, {bpm:.4f} BPM, {ppm(bpm, nominal):+.1f} ppm "
          f"against {nominal:g} (the kicks off the grid: sd {np.std(res) * 1000:.1f} ms)")
    return ppm(bpm, nominal), (t0, p)


def m_drums(a, nominal):
    data, rate, t0, fs = record_drums(a, a.seconds_drums)
    print(f"master audio: {rate:.2f} Hz, {ppm(rate, fs):+.1f} ppm against {fs} (the drums timed on the laptop's clock)")
    t, pair = drum_times(data, rate, t0)
    return report_drums(t, nominal)[0]


def m_check(a):
    import numpy as np
    midi = Midi({"master": a.master, "fm1": "Felucca"})
    if "fm1" not in midi.ports:
        sys.exit("fm1_clock_cal.py: the FM-1's MIDI port not found")
    midi.flush()
    data, rate, t0, _ = record_drums(a, a.seconds_check, midi, "BackBeat against the master's drums")
    midi.close()
    pul = midi.clock[master_clock_port(midi)]
    nominal = a.bpm or (round(clock_bpm(pul)) if len(pul) > 48 else None)
    if not nominal:
        sys.exit("fm1_clock_cal.py: no MIDI clock to tell the tempo: --bpm N")
    t, _ = drum_times(data, rate, t0)
    dppm, (g0, gp) = report_drums(t, nominal)
    tb = np.array(midi.notes["fm1"])
    if len(tb) < 20:
        sys.exit("fm1_clock_cal.py: no notes from BackBeat (SETUP > MIDI > OUT = SEQ, the drums playing)")
    _, pb, _ = grid_fit(tb, nominal)
    rel = ppm(15.0 / pb, 15.0 / gp)
    print(f"BackBeat: {len(tb)} notes, {15.0 / pb:.4f} BPM: {rel:+.1f} ppm against the master's drums, "
          f"{rel * 60e-3:+.2f} ms a minute ({'ahead' if rel > 0 else 'behind'})")
    ph = grid_phase_ms(tb, g0, gp)
    T = tb - tb[0]
    for w in range(0, int(T[-1]) + 1, 60):
        m = (T >= w) & (T < w + 60)
        if m.any():
            print(f"  {w:4d}-{w + 60:4d} s: BackBeat on the drums' grid {np.median(ph[m]):+7.2f} ms "
                  "(the constant is the two paths' latency; it should not move)")
    if abs(rel) >= 5:
        print(f"WHOLE BPM TRIM: {'+' if rel < 0 else '-'}{abs(rel):.0f} ppm from what it is now "
              "(with MIDI CLOCK TEMPO = WHOLE BPM)")
    else:
        print("in time: under 5 ppm (0.3 ms a minute)")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("what", nargs="?", default="all", choices=["all", "fm1-rate", "clock", "drums", "check"])
    ap.add_argument("--master", default="Ampero", help="part of the master's MIDI port and sound card names")
    ap.add_argument("--audio", help="the ALSA capture device for the drums (default: the master's card)")
    ap.add_argument("--bpm", type=float, help="the tempo set on the master (default: its clock's, rounded)")
    ap.add_argument("--seconds", type=float, help="each measurement's length (defaults: 60 rate, 90 clock, "
                    "180 drums, 300 check)")
    a = ap.parse_args()
    sys.stdout.reconfigure(line_buffering=True)        # (each result as it comes, into a file or a pipe too)
    for m in ("numpy", "scipy"):
        need(m)
    s = a.seconds
    a.seconds_rate, a.seconds_clock, a.seconds_drums, a.seconds_check = (s, s, s, s) if s else (60, 90, 180, 300)
    if a.what == "fm1-rate":
        m_fm1_rate(a)
    elif a.what == "clock":
        m_clock(a)
    elif a.what == "drums":
        nominal = a.bpm or m_clock(a)[1]
        m_drums(a, nominal)
    elif a.what == "check":
        m_check(a)
    else:
        fm1 = m_fm1_rate(a)
        _, nominal = m_clock(a)
        d = m_drums(a, a.bpm or nominal)
        trim = suggest_trim(d, fm1)
        print()
        print("SETUP > CLOCK on the FM-1:")
        print("  MIDI CLOCK TEMPO  WHOLE BPM")
        print(f"  WHOLE BPM TRIM    {trim:+d} PPM")
        print("Then: the master at another tempo, `drums` again (the same ppm: the trim holds at every tempo), "
              "and `check` with the settings in (SETUP > MIDI > OUT = SEQ).")


if __name__ == "__main__":
    main()
