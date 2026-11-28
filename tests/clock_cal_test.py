#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""tools/fm1_clock_cal.py's analysis on made-up captures of known error: drums (kicks, snares, hats, noise) at
+115 ppm, a clock -234 ppm delivered in USB bunches, the trim's arithmetic, the phase on a grid."""
import os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import fm1_clock_cal as cc

fails = 0


def check(ok, what):
    global fails
    print(f"clock_cal: {what:<70} {'ok' if ok else 'FAILED'}")
    fails += not ok


def drums(bpm, err_ppm, seconds, fs=44100, seed=1):
    """a groove: kicks on 1 and the and of 2 and 3, snares on 2 and 4, hats on the 8ths, a little human timing on
    each hit (2 ms sd), noise under it"""
    rng = np.random.default_rng(seed)
    x = rng.normal(0, 1e-4, int(seconds * fs))
    beat = 60.0 / (bpm * (1 + err_ppm * 1e-6))
    t_kick = np.arange(int(0.12 * fs)) / fs
    kick = np.sin(2 * np.pi * 55 * t_kick) * np.exp(-t_kick / 0.05) * 0.5
    snare = rng.normal(0, 0.2, int(0.08 * fs)) * np.exp(-np.arange(int(0.08 * fs)) / (0.02 * fs))
    hat = rng.normal(0, 0.05, int(0.03 * fs)) * np.exp(-np.arange(int(0.03 * fs)) / (0.005 * fs))
    hat = np.diff(hat, prepend=0)                           # (high: no kick band)
    kicks = []
    for b in range(int(seconds / beat) - 1):
        bar_beat = b % 4
        for at, snd, is_kick in ((0.0, kick, bar_beat in (0, 2)), (0.5, kick, bar_beat == 1),
                                 (0.0, snare, bar_beat in (1, 3)), (0.0, hat, True), (0.5, hat, True)):
            if not is_kick and snd is kick:
                continue
            t = (b + at) * beat + rng.normal(0, 0.002)
            i = int(t * fs)
            if i < 0 or i + len(snd) > len(x):
                continue
            x[i:i + len(snd)] += snd
            if snd is kick:
                kicks.append(t)
    return x, np.array(kicks)


x, truth = drums(100, 115, 180)
on = cc.kick_onsets(x, 44100)
check(abs(len(on) - len(truth)) <= 1, f"the kicks found: {len(on)} of {len(truth)}, no snare or hat taken")
t0, p, res = cc.grid_fit(on, 100)
got = cc.ppm(15.0 / p, 100)
check(abs(got - 115) < 5, f"drums at 100, +115 ppm, 3 minutes: {got:+.1f} ppm")
x, truth = drums(66, 115, 180, seed=2)
t0, p, _ = cc.grid_fit(cc.kick_onsets(x, 44100), 66)
check(abs(cc.ppm(15.0 / p, 66) - 115) < 5, f"drums at 66: {cc.ppm(15.0 / p, 66):+.1f} ppm")
x, _ = drums(120, -300, 180, seed=3)
t0, p, _ = cc.grid_fit(cc.kick_onsets(x, 44100), 120)
check(abs(cc.ppm(15.0 / p, 120) + 300) < 5, f"drums at 120, -300 ppm: {cc.ppm(15.0 / p, 120):+.1f} ppm")

# the clock: pulses 234 ppm slow at 94, read in USB packets every ~2 ms, sometimes two in one
rng = np.random.default_rng(4)
per = 60.0 / 94 / 24 * (1 + 234e-6)
send = np.arange(3384) * per
arrive = np.ceil((send + rng.uniform(0, 0.0005, len(send))) / 0.002) * 0.002
got = cc.clock_bpm(arrive)
check(abs(cc.ppm(got, 94) + 234) < 3, f"a clock at 94, -234 ppm, in USB packets: {cc.ppm(got, 94):+.1f} ppm")

check(cc.suggest_trim(115.0, 449.8) == 115, "trim: the first unit (its rate as the firmware's): the drums' +115")
check(cc.suggest_trim(115.0, 470.0) == 95, "trim: an FM-1 20 ppm faster than the firmware's constant: +95")
check(cc.suggest_trim(115.0, None) == 115, "trim: the FM-1's rate not measured: the drums' error alone")
check(cc.suggest_trim(5000.0, 449.8) == 999 and cc.suggest_trim(-5000.0, 449.8) == -999, "trim: held to +-999")

ph = cc.grid_phase_ms(np.array([0.0, 0.151, 0.299, 0.150 * 70 - 0.004]), 0.0, 0.150)
check(np.allclose(ph, [0.0, 1.0, -1.0, -4.0], atol=1e-6), "the phase on a grid: ms either side of the nearest 16th")

sys.exit(1 if fails else 0)
