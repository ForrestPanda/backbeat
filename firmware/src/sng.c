/* SPDX-License-Identifier: GPL-3.0-only */
/* fm1-drummer: songs. A song is up to 16 named drum sections (8 until 2026-10-14) (intro, verse, chorus, bridge, solo,
 * outro...), each a drum pattern (16 lanes, 1..255 steps (64 until 2026-11-08), a level and a ratchet per hit, the fill
 * conditions), with the song's tempo, kit, swing, drum level and reverb. Up to 8 songs live in flash
 * (storage.c OBJ_SONG0.., A/B sectors 0xA0000..: the USR1 sample slot's place, given up: the drummer keeps
 * USR2 and the kit pair USR3+4; editor.c refuses sample uploads into USR1), packed; as the FM6 bank, a song is read in place through
 * the plain XIP window (the device has little RAM left): loading it only checks the packed form and keeps a
 * pointer and the sections' offsets. A section starts on the bar (seq.c live_block: sng_apply): the drum track
 * takes its pattern. The pedal's PC n loads song n (sng_req, taken by sng_poll in the
 * main loop: flash); stopped, the song's tempo and kit are set and its first section cued at once;
 * playing, they come with the next section.
 *
 * The packed song (little endian), "SNG2": a byte a hit, so that 8 sections of 64 steps fit in a sector (16 of the
 * usual 16..48 steps fit too; SNG_MAX is the limit, in bytes, not the sections)
 *   header (32)   "SNG2", name[12], bpm u16, kit, swing, drum level, drum reverb, nsec, flags (bit 0, since 2026-10-19:
 *                 the swing on the 8ths, SNG_H_SWING8, a shuffle: seq.c grid_den8; the other bits spare), rsv[8]
 *   per section   name[12], len (1..255; 64 until 2026-11-08, seq.c NSTEP), div (N_SDIV index), flags (bit 0: the outro), meter (0: 4/4; else the

 *                 numerator 1..16 in bits 0..4, the denominator in bits 5..6: SNG_DEN), size u16 (the section's
 *                 bytes, this header included); fill[(len + 3) / 4] (2 bits a step: FC_*); then each step: its lanes
 *                 u16, and a byte for each lane set, lowest first: level (bits 0..1, LV_*), ratchet (2..3: hits - 1),
 *                 mark (4..5: 1 only during a fill, 2 not during one: seq.c drum_fonly / drum_fno), flam (bit 6,
 *                 2026-10-17: a grace note before the hit, seq.c drum_flam / seq_flam; bit 7 spare)
 *   fill bar      (flags bit 1, since 2026-10-15) after the pattern's steps: its steps (a byte, 1..NSTEP, one bar of the
 *                 section's meter and division as packed), then each step as above (no marks: a fill plays it as it
 *                 is, instead of the bar the fill is in, its step i at the bar's step i: seq.c fb_dstep / drum_src)
 *   entry, break  (flags bit 2, bit 3, since 2026-10-18) after the fill bar, in that order: the same, a byte of steps
 *                 (1..NSTEP, whole bars of the section's meter) then the steps, played once before the section's
 *                 pattern as it comes in (the entry: from another section or from stopped; the break: the pedal's
 *                 CC 28), the pattern from its top after them (seq.c eb_dstep / sng_eb)
 *   tempo         (flags bit 5, since 2026-11-07) after the break, before the note: a byte, the section's own tempo
 *                 40..240. It lands with the section (sng_tempo: the song's tempo comes back with the next section
 *                 that has none); KNOB 1 and the tap then set this one, and SAVE held keeps it here, the song's in the
 *                 header (sng_pack_section)
 *   note          (flags bit 4, since 2026-11-02) last in the section: a byte, its length 1..255, then the text (Latin-1,
 *                 newlines allowed): how to play it, written in the editor; LIVE's state line shows its first line while
 *                 nothing else is announced, OCT- on LIVE the whole (ui_drummer.c notes_draw). The song's own note, the
 *                 same form, after the last section when the header's flags have bit 1 (SNG_H_NOTE). A firmware before
 *                 these refuses a song that has them (check 6); the same for a section's tempo.
 *   arrangement   (the header's flags bit 2, SNG_H_ARR, since 2026-11-28) last, after the song's note: a byte, its entries
 *                 1..SNG_ARR_MAX, then 3 bytes an entry: the section (bits 0..3) and the way into the next entry
 *                 (bits 4..5, SNG_AT_*: plain at the section's end, its fill at the end, its fill from a bar), the
 *                 times its pattern plays (1..255; 0: held, until the pedal's go, CC 29), the bar the fill starts on
 *                 (1..: SNG_AT_FILLBAR's; else 0). Then its fills (2026-11-30, asked: "a nested list of events for each
 *                 section with the possibility of filling at repetition X or repetition X, bar Y"): a byte, their
 *                 count 0..SNG_EVT_MAX, then 3 bytes a fill: its entry (0..), the repetition (1..255) or, bar's bit 7
 *                 set, every Nth one, the bar (bits 0..6: 0 none, the section's kind decides; 1.. from that bar). The
 *                 song played through (pedal.c arr_*): each entry's section its times, its fills on their repetitions,
 *                 then the next, the last one's end the stop. A firmware before it reads the song without it (the
 *                 bytes after the sections are not checked) and loops the sections as before
 * A section's meter is the bar the pedal counts while it plays (seq.c clk_meter): where a request lands, the fill
 * bar, the ending, the click and the count-in. (The first form, "SNG1", 10 or 14 bytes a step, never reached a
 * device: not read.)
 * tools/fm1_song.py writes one from a JSON file and sends it (EDITOR_PROTOCOL.md: BK_PUT object 16 + slot).
 * The pedal settings (the channel) are a small object of their own (OBJ_ARRSET, backup object 24).
 * Included from project.c (the firmware), or directly by the host tests. */
#ifndef UI_SMALL                 /* (compiled for size on the unit: core.h; a host test or the loader alone: nothing) */
#define UI_SMALL
#endif
#define SNG_MAGIC 0x32474E53u                    /* "SNG2" (SNG_SLOTS, SNG_SECTIONS: seq.c) */
#define SNG_NAME 12u
#define SNG_HDR 32u
#define SNG_SEC_HDR 18u
#define SNG_MAX 3800u                            /* a packed song (<= proj_tmp, the staging RAM; <= a sector's payload) */
#define SNG_F_OUTRO 1u
#define SNG_F_FILLBAR 2u                         /* the section carries a fill bar of its own (after its pattern) */
#define SNG_F_ENTRY 4u                           /* ..an entry (after the fill bar) */
#define SNG_F_BREAK 8u                           /* ..a break (after the entry) */
#define SNG_F_TAIL (SNG_F_FILLBAR | SNG_F_ENTRY | SNG_F_BREAK)   /* the blocks after the pattern, in this order */
#define SNG_F_NOTE 16u                           /* ..a note (last; 2026-11-02): its length, then the text */
#define SNG_F_BPM 32u                            /* ..a tempo of its own (a byte before the note; 2026-11-07) */
#define SNG_H_SWING8 1u                          /* the header's flags: the swing moves the 8ths, not the section's steps */
#define SNG_H_NOTE 2u                            /* ..a note of the song's after the last section (2026-11-02) */
#define SNG_H_ARR 4u                             /* ..an arrangement, last (2026-11-28) */
#define SNG_ARR_MAX 32u                          /* its entries, at most */
#define SNG_EVT_MAX 64u                          /* its fills (2026-11-30), at most */

typedef struct {
    const uint8_t *xip;                          /* the packed song: flash (XIP), or a RAM blob on the host */
    uint16_t off[SNG_SECTIONS];                  /* each section's offset in it (nsec of them) */
    uint16_t bpm;
    uint8_t kit, swing, swing8, drlvl, drrev, nsec, pend;   /* swing8: SNG_H_SWING8; pend: tempo and kit wait for the next section */
    uint8_t secbpm;                              /* the tempo heard is the section's own (SNG_F_BPM): bpm holds the song's
                                                  * meanwhile, as the knob left it (sng_tempo) */
    uint16_t arr;                                /* the arrangement's offset (its count byte), 0 none */
    uint8_t narr;                                /* its entries */
    uint8_t nevt;                                /* its fills (after the entries, a count byte first) */
} sng_t;
static sng_t sng;

static uint32_t sng_u16(const uint8_t *b) { return (uint32_t)b[0] | (uint32_t)b[1] << 8; }
/* n steps at q (each its lanes u16, then a byte a hit) walked: the offset after them; 0 when they run past end */
UI_SMALL static uint32_t sng_walk(const uint8_t *b, uint32_t q, uint32_t n, uint32_t end)
{
    uint32_t i;
    for (i = 0; i < n; i++) {
        uint32_t on;
        if (q + 2u > end)
            return 0;
        on = sng_u16(b + q);
        for (q += 2u; on; on &= on - 1u)
            q++;
    }
    return q > end ? 0u : q;
}

/* the packed song b (n bytes) checked and indexed into *out: 0 ok, else which check failed */
UI_SMALL static int sng_check(const uint8_t *b, uint32_t n, sng_t *out)
{
    uint32_t k, pos = SNG_HDR;
    if (n < SNG_HDR || n > SNG_MAX)
        return 1;
    if (sng_u16(b) != (SNG_MAGIC & 0xFFFFu) || sng_u16(b + 2) != (SNG_MAGIC >> 16))
        return 2;
    memset(out, 0, sizeof *out);
    out->xip = b;
    out->bpm = (uint16_t)sng_u16(b + 16);
    out->kit = b[18];
    out->swing = b[19];
    out->swing8 = b[23] & SNG_H_SWING8;
    out->drlvl = b[20];
    out->drrev = b[21];
    out->nsec = b[22];
    if (out->bpm < 40u || out->bpm > 240u || out->kit >= DRUM_KITS || out->swing > 100u ||
        !out->nsec || out->nsec > SNG_SECTIONS)
        return 3;
    for (k = 0; k < out->nsec; k++) {
        uint32_t len, i, q, end;
        if (pos + SNG_SEC_HDR > n)
            return 4;
        len = b[pos + 12];
        end = pos + sng_u16(b + pos + 16);
        if (!len || len > NSTEP || b[pos + 13] >= NDIV_STEP || (b[pos + 15] & 31u) > 16u || (b[pos + 15] & 0x80u) ||
            end > n)
            return 5;
        out->off[k] = (uint16_t)pos;
        q = sng_walk(b, pos + SNG_SEC_HDR + (len + 3u) / 4u, len, end);   /* every step walked: its hits inside the
                                                     * section (a hit's byte needs no check: any value is a level, a
                                                     * ratchet, a mark) */
        if (!q)
            return 6;
        for (i = SNG_F_FILLBAR; i <= SNG_F_BREAK; i <<= 1)   /* the fill bar of its own, the entry, the break: their
                                                     * steps after the pattern's */
            if (b[pos + 14] & i) {
                if (q >= end || !b[q] || b[q] > NSTEP)
                    return 7;
                q = sng_walk(b, q + 1u, b[q], end);
                if (!q)
                    return 7;
            }
        if (b[pos + 14] & SNG_F_BPM) {               /* its tempo (2026-11-07): a byte, 40..240 */
            if (q >= end || b[q] < 40u || b[q] > 240u)
                return 7;
            q++;
        }
        if (b[pos + 14] & SNG_F_NOTE) {              /* its note: the last bytes, as long as its length byte says */
            if (q >= end || !b[q] || q + 1u + b[q] != end)
                return 7;
            q = end;
        }
        if (q != end)
            return 6;
        pos = end;
    }
    if (b[23] & SNG_H_NOTE) {                    /* the song's note after the sections */
        if (pos >= n || !b[pos] || pos + 1u + b[pos] > n)
            return 8;
        pos += 1u + b[pos];
    }
    if (b[23] & SNG_H_ARR) {                     /* the arrangement, last (2026-11-28): every entry a section the song
                                                  * has, a way known, a fill's bar from 1 */
        uint32_t c = pos < n ? b[pos] : 0u, q = pos + 1u + 3u * c, ne;
        if (!c || c > SNG_ARR_MAX || q + 1u > n)
            return 9;
        for (k = 0; k < c; k++) {
            const uint8_t *e = b + pos + 1u + 3u * k;
            if ((e[0] & 15u) >= out->nsec || (e[0] >> 4) > SNG_AT_FILLBAR || ((e[0] >> 4) == SNG_AT_FILLBAR && !e[2]))
                return 9;
        }
        ne = b[q];                                /* its fills: each an entry's, a repetition from 1 */
        if (ne > SNG_EVT_MAX || q + 1u + 3u * ne > n)
            return 9;
        for (k = 0; k < ne; k++)
            if (b[q + 1u + 3u * k] >= c || !b[q + 2u + 3u * k])
                return 9;
        out->arr = (uint16_t)pos;
        out->narr = (uint8_t)c;
        out->nevt = (uint8_t)ne;
    }
    return 0;
}
static uint32_t sng_narr(void) { return sng_cur >= 0 && arr_mode ? sng.narr : 0u; }   /* the arrangement's entries
                                                  * played (arrangement mode: seq.c arr_mode), 0 none */
static uint32_t sng_has_arr(void) { return sng_cur >= 0 ? sng.narr : 0u; }   /* ..the song's, the mode aside */
static const uint8_t *sng_arr(uint32_t i)        /* entry i (< sng_narr): section | way << 4, times, the fill's bar */
{
    return sng.xip + sng.arr + 1u + 3u * (i % SNG_ARR_MAX);
}
static uint32_t sng_nevt(void) { return sng_narr() ? sng.nevt : 0u; }   /* the arrangement's fills (2026-11-30) */
static const uint8_t *sng_evt(uint32_t i)        /* fill i (< sng_nevt): its entry, N, its bar | SNG_EV_EVERY */
{
    return sng.xip + sng.arr + 2u + 3u * sng.narr + 3u * (i % SNG_EVT_MAX);
}

static const uint8_t *sng_sec(uint32_t k) { return sng.xip + sng.off[k % SNG_SECTIONS]; }
/* the block (flag f: SNG_F_FILLBAR, _ENTRY, _BREAK) of section s, checked: its offset in s (its steps byte), 0 none */
UI_SMALL static uint32_t sng_block(const uint8_t *s, uint32_t f)
{
    uint32_t size = sng_u16(s + 16), q = sng_walk(s, SNG_SEC_HDR + ((uint32_t)s[12] + 3u) / 4u, s[12], size), i;
    for (i = SNG_F_FILLBAR; q && i <= SNG_F_BREAK; i <<= 1)
        if (s[14] & i) {
            if (i == f)
                return q;
            q = sng_walk(s, q + 1u, s[q], size);
        }
    return 0;
}
/* n packed steps at q into d (and their flams), as written (a hit's mark bits, if any, mean nothing there) */
UI_SMALL static void sng_steps(const uint8_t *q, uint32_t n, dstep_t *d, uint16_t *flam)
{
    uint32_t i, l;
    for (i = 0; i < n && i < NSTEP; i++) {
        uint32_t on = sng_u16(q);
        memset(&d[i], 0, sizeof(dstep_t));
        flam[i] = 0;
        for (q += 2, l = 0; on; on >>= 1, l++) {
            uint32_t v;
            if (!(on & 1u))
                continue;
            v = *q++;
            dstep_set(&d[i], l, v, v >> 2);
            flam[i] |= (uint16_t)((v >> 6 & 1u) << l);
        }
    }
}
UI_SMALL static uint32_t sng_ready(void)
{
    return sng_cur >= 0 ? (1u << sng.nsec) - 1u : 0u;
}
static uint32_t sng_meter(uint32_t k)            /* section k's meter byte (0: 4/4; seq.c meter_*) */
{
    return sng_cur >= 0 && k < sng.nsec ? sng_sec(k)[15] : 0u;
}
static uint32_t sng_bars(uint32_t k)             /* the bars its pattern takes, in its meter
                                                  * (in 1/48 of a beat: every step and bar is a whole number of them) */
{
    const uint8_t *s;
    uint32_t len, u, b, bars;
    if (sng_cur < 0 || k >= sng.nsec)
        return 1;
    s = sng_sec(k);
    len = s[12];
    u = div_units((uint32_t)s[13] % NDIV_STEP) / (BEAT_U / 48u);
    b = 12u * meter_b16(s[15]);
    bars = (len * u + b - 1u) / b;
    return !bars ? 1u : bars > 255u ? 255u : bars;
}
/* what follows section s's blocks (the tail walked, checked at the load): the offset of its tempo byte (2026-11-07)
 * or, without one, of its note's length byte (2026-11-02); 0 none */
UI_SMALL static uint32_t sng_tail_off(const uint8_t *s)
{
    uint32_t size = sng_u16(s + 16), q, i;
    if (!(s[14] & (SNG_F_NOTE | SNG_F_BPM)))
        return 0;
    q = sng_walk(s, SNG_SEC_HDR + ((uint32_t)s[12] + 3u) / 4u, s[12], size);
    for (i = SNG_F_FILLBAR; q && i <= SNG_F_BREAK; i <<= 1)
        if (s[14] & i)
            q = sng_walk(s, q + 1u, s[q], size);
    return q;
}
UI_SMALL static uint32_t sng_bpm_off(const uint8_t *s)   /* its tempo byte's offset, 0 none */
{
    return s[14] & SNG_F_BPM ? sng_tail_off(s) : 0u;
}
UI_SMALL static uint32_t sng_note_off(const uint8_t *s)  /* its note's length byte's offset, 0 none */
{
    uint32_t q = s[14] & SNG_F_NOTE ? sng_tail_off(s) : 0u;
    return q && (s[14] & SNG_F_BPM) ? q + 1u : q;
}
/* section k's own tempo, 0: none (the song's) */
UI_SMALL static uint32_t sng_sec_bpm(uint32_t k)
{
    const uint8_t *s = sng_cur >= 0 && k < sng.nsec ? sng_sec(k) : 0;
    uint32_t q = s ? sng_bpm_off(s) : 0u;
    return q ? s[q] : 0u;
}
/* the tempo heard is the section playing's own (LIVE's "bpm" label; the knob and the tap set that one) */
static int sng_sec_tempo(void) { return sng_cur >= 0 && sng.secbpm; }
/* the tempo as section k lands (sng_apply; the pedal cueing it from stopped, so the count-in clicks at it): its own
 * when it has one, the song's back when it has none and the one before had its own; else as the knob left it (a
 * song without any: the tempo set on LIVE goes on through the sections, as before). The song's tempo is kept
 * meanwhile as the knob left it too: a tempo set on LIVE in a section without its own is not lost through one with */
UI_SMALL static void sng_tempo(uint32_t k)
{
    uint32_t v = sng_sec_bpm(k);
    if (v) {
        if (!sng.secbpm)
            sng.bpm = (uint16_t)song.g[G_BPM];
        song.g[G_BPM] = (int16_t)clamp((int32_t)v, GP[G_BPM].min, GP[G_BPM].max);
        sng.secbpm = 1;
    } else if (sng.secbpm) {
        song.g[G_BPM] = (int16_t)clamp((int32_t)sng.bpm, GP[G_BPM].min, GP[G_BPM].max);
        sng.secbpm = 0;
    }
}
/* the note of section k (k < 0: the song's) into d, n bytes with its end (cut when longer); empty: none. LIVE shows its
 * first line, the NOTES screen the whole (ui_drummer.c). "@2" in the text is section 2's name (2026-11-06, the user:
 * "some sort of shorthand for the sections names"): "@" and a section's number, 1 to nsec, ended by a non-digit; the
 * number is the pedal's and SECTIONS', and the text follows a rename; anything else ("@0", "@9" of five, "@" alone)
 * as typed. The editor renumbers them when sections come or go (SED.renum), and its player shows them the same */
UI_SMALL static void sng_note(int32_t k, char *d, uint32_t n)
{
    const uint8_t *p = 0;
    uint32_t len, i, o;
    d[0] = 0;
    if (sng_cur < 0 || !sng.xip || !sng.nsec)
        return;
    if (k < 0) {
        const uint8_t *s = sng_sec(sng.nsec - 1u);
        if (sng.xip[23] & SNG_H_NOTE)
            p = s + sng_u16(s + 16);
    } else if ((uint32_t)k < sng.nsec) {
        const uint8_t *s = sng_sec((uint32_t)k);
        uint32_t q = sng_note_off(s);
        if (q)
            p = s + q;
    }
    if (!p)
        return;
    len = p[0];
    for (i = 1, o = 0; i <= len && o + 1u < n; ) {   /* (the text's bytes are p[1..len]) */
        uint32_t j = i + 1u, v = 0;
        if (p[i] == '@') {
            while (j <= len && p[j] >= '0' && p[j] <= '9' && v < 100u)
                v = v * 10u + (p[j++] - '0');
            if (v >= 1u && v <= sng.nsec && (j > len || p[j] < '0' || p[j] > '9')) {
                const uint8_t *s = sng_sec(v - 1u);
                uint32_t m;
                for (m = 0; m < SNG_NAME && s[m] && o + 1u < n; m++)
                    d[o++] = (char)s[m];
                i = j;
                continue;
            }
        }
        d[o++] = (char)p[i++];
    }
    d[o] = 0;
}
UI_SMALL static void sng_name(uint32_t k, char *out)      /* (the names are ASCII, 0-padded in the packed form) */
{
    const uint8_t *s = sng_cur >= 0 && k < sng.nsec ? sng_sec(k) : 0;
    uint32_t i;
    for (i = 0; i < SNG_NAME && s && s[i]; i++)
        out[i] = (char)s[i];
    out[i] = 0;
}
static int sng_pending(void) { return sng.pend != 0u; }
UI_SMALL static uint32_t sng_outro(void)
{
    uint32_t k;
    if (sng_cur >= 0)
        for (k = 0; k < sng.nsec; k++)
            if (sng_sec(k)[14] & SNG_F_OUTRO)
                return k;
    return 0xFFu;
}

UI_SMALL static void sng_globals(void)                    /* the song's tempo, kit, swing, drum level and reverb */
{
    song.g[G_BPM] = (int16_t)clamp((int32_t)sng.bpm, GP[G_BPM].min, GP[G_BPM].max);
    song.g[G_SWING] = (int16_t)clamp((int32_t)sng.swing, GP[G_SWING].min, GP[G_SWING].max);
    seq_swing8 = sng.swing8;
    song.g[G_DRLVL] = (int16_t)clamp((int32_t)sng.drlvl, GP[G_DRLVL].min, GP[G_DRLVL].max);
    song.g[G_DRREV] = (int16_t)clamp((int32_t)sng.drrev, GP[G_DRREV].min, GP[G_DRREV].max);
    TDRUM->p[P_E0] = (int16_t)clamp((int32_t)sng.kit, DRUM_KIT_DESC.min, DRUM_KIT_DESC.max);
    sng.pend = 0;
    sng.secbpm = 0;
}

/* section k into the drum track: at an audio-block boundary (live_block, on the bar), or from the main
 * loop with the IRQ off (sng_poll, stopped). The synth tracks are not touched. */
UI_SMALL static void sng_apply(uint32_t k)
{
    track_t *t = TDRUM;
    const uint8_t *s, *q;
    uint32_t len, nf, i, l;
    if (sng_cur < 0 || k >= sng.nsec)
        return;
    s = sng_sec(k);
    len = s[12];
    nf = (len + 3u) / 4u;
    seq_release(t);
    locks_clear(t);                              /* (no lock, no nudge, no condition: then the section's) */
    undo.valid = 0;                              /* (EDIT + OCT- would bring the section before back) */
    memcpy(t->fill, s + SNG_SEC_HDR, nf);
    drum_fill_masks_clear();
    q = s + SNG_SEC_HDR + nf;
    for (i = 0; i < len; i++) {                   /* each step: its lanes, then a byte a hit (level, ratchet, mark) */
        uint32_t on = sng_u16(q);
        memset(&t->dstep[i], 0, sizeof(dstep_t));
        for (q += 2, l = 0; on; on >>= 1, l++) {
            uint32_t v;
            if (!(on & 1u))
                continue;
            v = *q++;
            dstep_set(&t->dstep[i], l, v, v >> 2);
            drum_fonly[i] |= (uint16_t)((v >> 4 & 1u) << l);
            drum_fno[i] |= (uint16_t)((v >> 5 & 1u) << l);
            drum_flam[i] |= (uint16_t)((v >> 6 & 1u) << l);
        }
    }
    if (s[14] & SNG_F_FILLBAR) {                  /* its fill bar of its own (seq.c drum_src plays it) */
        uint32_t fl = *q++;
        sng_steps(q, fl, fb_dstep, fb_flam);
        fb_len = (uint8_t)(fl <= NSTEP ? fl : NSTEP);
        fb_phrase(s[13], s[15]);                  /* the phrase's bars: a bar of the section's meter in its steps (seq.c) */
    }
    clk_meter = s[15];
    t->p[P_SLEN] = (int16_t)len;
    t->p[P_SDIV] = (int16_t)(s[13] % NDIV_STEP);
    sng_name(k, sng_ui_name);
    if (sng.pend)
        sng_globals();
    sng_tempo(k);                                /* its own tempo, or the song's back (2026-11-07) */
    sync_reload = 1;
    ui.force = 1;
}

/* the entry (brk 0) or the break of section k armed before its pattern, as it lands (live_block, after the reset:
 * eb_dstep's step i at the drum track's step i). A break asked for where none is written: the entry; neither: a bar of
 * rest */
static __attribute__((noinline)) void sng_eb(uint32_t k, uint32_t brk)
{
    const uint8_t *s = sng_cur >= 0 && k < sng.nsec ? sng_sec(k) : 0;
    uint32_t at = s ? sng_block(s, brk ? SNG_F_BREAK : SNG_F_ENTRY) : 0u;
    eb_len = 0;
    eb_brk = (uint8_t)brk;                        /* (the screen's word for it: BREAK, even the entry standing in) */
    if (!at && brk && s)
        at = sng_block(s, SNG_F_ENTRY);
    if (at) {
        sng_steps(s + at + 1u, s[at], eb_dstep, eb_flam);
        eb_arm(s[at]);
    } else if (brk) {
        eb_rest();                                /* a bar of rest */
    }
}

/* song k's packed form, read in place (0: none): a user slot (0..15) its current copy in flash, a slot never written
 * or erased empty; a groove (16..31) from the firmware image (tools/gen_songs.py, grooves/factory.txt's order) */
#if FELUCCA_FLASH
#include "felucca_songs.h"
static const uint8_t *sng_fetch(uint32_t slot, uint32_t *len)
{
    st_hdr_t h;
    int c;
    *len = 0;
    if (slot >= SNG_FAC0) {
        if (slot >= SNG_FAC0 + SNG_NFACTORY || slot >= SNG_ALL)
            return 0;
        *len = SNG_FACTORY[slot - SNG_FAC0].n;
        return SNG_FACTORY[slot - SNG_FAC0].b;
    }
    if (!flash_ok)
        return 0;
    c = st_current(sng_obj(slot), &h);
    if (c < 0 || !h.len)
        return 0;
    *len = h.len;
    return fm1_xip_ptr(st_sector(sng_obj(slot), (uint32_t)c) + ST_PAYLOAD_OFF);
}
#elif !defined(SNG_HOST_FETCH)
static const uint8_t *sng_fetch(uint32_t slot, uint32_t *len) { (void)slot; *len = 0; return 0; }
#endif
UI_SMALL static void sng_lib_refresh(void)                /* seq.c sng_lib: every song read again (the UI's loop) */
{
    uint32_t k, n, i;
    sng_t tmp;
    if (!sng_lib_dirty)
        return;
    sng_lib_dirty = 0;
    for (k = 0; k < SNG_ALL; k++) {
        sng_lib_t *e = &sng_lib[k];
        const uint8_t *p = sng_fetch(k, &n);
        memset(e, 0, sizeof *e);
        if (!p || sng_check(p, n, &tmp))
            continue;
        for (i = 0; i < SNG_NAME && p[4 + i]; i++)
            e->name[i] = (char)p[4 + i];
        if (!i)
            e->name[i++] = '?';                  /* (a song with no name is still there) */
        e->name[i] = 0;
        e->nsec = tmp.nsec;
        e->bpm = tmp.bpm;
    }
}

/* ---- a section edited on the device (EDIT, SAVE held) back into its song: the reverse of sng_apply */
/* n packed steps at q (a block's: the fill bar's, the entry's, the break's) re-gridded from division od to nd into out
 * (room bytes): the count byte, then the steps; the section's division changed on the device (seq.c pattern_rediv: the
 * pattern's own steps were re-gridded in RAM, the same rule, rediv_map: the new grid's step j takes the old step at its
 * written time, or the one the swing has sounding there, else it is empty); the whole bars that fit (bar: a bar's
 * steps at nd, 0 when not whole). The bytes written, 0: no room */
UI_SMALL static uint32_t sng_pack_rediv(const uint8_t *q, uint32_t n, uint32_t od, uint32_t nd, uint32_t bar, uint8_t *out, uint32_t room)
{
    uint16_t off[NSTEP];
    uint32_t uo = div_u48(od), un = div_u48(nd), i, j, m = rediv_len(n, uo, un), w = 1;
    if (!n || n > NSTEP || !room)
        return 0;
    for (i = 0, j = 0; i < n; i++) {             /* each old step's offset */
        off[i] = (uint16_t)j;
        j += 2u + (uint32_t)__builtin_popcount(sng_u16(q + j));
    }
    if (m > NSTEP)
        m = bar && bar <= NSTEP ? NSTEP - NSTEP % bar : NSTEP;
    rediv_map(n, m, od, nd, trk_swing(TDRUM));
    for (j = 0; j < m; j++) {
        uint32_t s = rediv_src_of[j];
        uint32_t sz = s != RD_NONE ? 2u + (uint32_t)__builtin_popcount(sng_u16(q + off[s])) : 2u;
        if (w + sz > room)
            return 0;
        if (s != RD_NONE)
            memcpy(out + w, q + off[s], sz);
        else
            out[w] = out[w + 1] = 0;
        w += sz;
    }
    out[0] = (uint8_t)m;
    return w;
}
/* the song loaded, packed again with its header as the knobs left it (tempo, kit, swing, drum level and reverb) and
 * section k taken from the drum track (its hits, levels, ratchets and marks, its
 * length, division and fill conditions; its name, flags and meter kept; its fill bar of its own, entry and break kept
 * as they are, or on the new grid when the division changed: sng_pack_rediv), into out (room bytes): its size, 0 = it
 * does not fit (SNG_MAX). Nudges and locks are not kept: SNG2 has no room for them (sng_lossy says so) */
/* the song's header bytes 16..21 as the knobs left them (2026-10-29: LIVE's tempo, kit, drum level and swing were
 * never saved; the name and the swing grid as they were). The tempo heard being the section's own, the song's is the
 * one kept meanwhile (sng_tempo), the section's goes to the section (sng_pack_section) */
UI_SMALL static void sng_pack_knobs(uint8_t *out)
{
    uint32_t bpm = sng.secbpm ? sng.bpm : (uint32_t)song.g[G_BPM];
    out[16] = (uint8_t)bpm;
    out[17] = (uint8_t)(bpm >> 8);
    out[18] = (uint8_t)clamp(TDRUM->p[P_E0], 0, DRUM_KITS - 1);
    out[19] = (uint8_t)clamp(song.g[G_SWING], 0, 100);
    out[20] = (uint8_t)clamp(song.g[G_DRLVL], 0, 127);
    out[21] = (uint8_t)clamp(song.g[G_DRREV], 0, 127);
}
/* a hit's byte: its level, ratchet, and the song's marks (fill only, not in a fill, flam) */
UI_SMALL static uint32_t sng_pack_hit(const dstep_t *d, uint32_t i, uint32_t l)
{
    return dstep_lvl(d, l) | dstep_rat(d, l) << 2 | ((drum_fonly[i] >> l) & 1u) << 4 | ((drum_fno[i] >> l) & 1u) << 5 |
           ((drum_flam[i] >> l) & 1u) << 6;
}
/* the drum track as a packed section at out + n (its name, flags and meter given): the header, the conditions, the
 * steps; its size written (a caller appending a tail writes it again). The new end, 0: no room */
UI_SMALL static uint32_t sng_pack_track(uint8_t *out, uint32_t n, uint32_t room, const uint8_t *name, uint32_t flags, uint32_t meter)
{
    const track_t *t = TDRUM;
    uint32_t len = (uint32_t)clamp(t->p[P_SLEN], 1, NSTEP), nf = (len + 3u) / 4u, at = n, i;
    if (n + SNG_SEC_HDR + nf > room)
        return 0;
    memcpy(out + n, name, SNG_NAME);
    out[n + 12] = (uint8_t)len;
    out[n + 13] = (uint8_t)(t->p[P_SDIV] % NDIV_STEP);
    out[n + 14] = (uint8_t)flags;
    out[n + 15] = (uint8_t)meter;
    memcpy(out + n + SNG_SEC_HDR, t->fill, nf);
    n += SNG_SEC_HDR + nf;
    for (i = 0; i < len; i++) {                  /* each step: its lanes, then a byte a hit */
        const dstep_t *d = &t->dstep[i];
        uint32_t on = dstep_mask(d), l;
        if (n + 2u + (uint32_t)__builtin_popcount(on) > room)
            return 0;
        out[n++] = (uint8_t)on;
        out[n++] = (uint8_t)(on >> 8);
        for (l = 0; on; on >>= 1, l++)
            if (on & 1u)
                out[n++] = (uint8_t)sng_pack_hit(d, i, l);
    }
    out[at + 16] = (uint8_t)(n - at);
    out[at + 17] = (uint8_t)((n - at) >> 8);
    return n;
}
UI_SMALL static uint32_t sng_pack_section(uint32_t k, uint8_t *out, uint32_t room)
{
    const track_t *t = TDRUM;
    uint32_t j, n = SNG_HDR;
    if (room > SNG_MAX)
        room = SNG_MAX;
    if (sng_cur < 0 || k >= sng.nsec || room < SNG_HDR)
        return 0;
    memcpy(out, sng.xip, SNG_HDR);
    sng_pack_knobs(out);
    for (j = 0; j < sng.nsec; j++) {
        const uint8_t *s = sng_sec(j);
        uint32_t size = sng_u16(s + 16), at = n;
        if (j != k) {                            /* the other sections as they are */
            if (n + size > room)
                return 0;
            memcpy(out + n, s, size);
            n += size;
            continue;
        }
        n = sng_pack_track(out, n, room, s, s[14], s[15]);   /* its name, flags (the outro, the tail's) and meter */
        if (!n)
            return 0;
        if (s[14] & (SNG_F_TAIL | SNG_F_NOTE | SNG_F_BPM)) {   /* its fill bar of its own, entry and break, as they are
                                                  * (the device edits the pattern), or on the new grid; its tempo and
                                                  * note as they are */
            uint32_t from = sng_walk(s, SNG_SEC_HDR + ((uint32_t)s[12] + 3u) / 4u, s[12], size);
            uint32_t odiv = s[13] % NDIV_STEP, ndiv = (uint32_t)t->p[P_SDIV] % NDIV_STEP;
            if (!from || from >= size)
                return 0;
            if (odiv == ndiv) {
                if (n + size - from > room)
                    return 0;
                memcpy(out + n, s + from, size - from);
                n += size - from;
            } else {                             /* the division changed on the device: each block re-gridded */
                uint32_t f, un = div_u48(ndiv), b = 12u * meter_b16(s[15]), bar = b % un ? 0u : b / un;
                for (f = SNG_F_FILLBAR; f <= SNG_F_BREAK; f <<= 1) {
                    uint32_t w;
                    if (!(s[14] & f))
                        continue;
                    w = sng_pack_rediv(s + from + 1u, s[from], odiv, ndiv, bar, out + n, room - n);
                    if (!w)
                        return 0;
                    n += w;
                    from = sng_walk(s, from + 1u, s[from], size);   /* (checked at the load) */
                }
                if (s[14] & (SNG_F_NOTE | SNG_F_BPM)) {   /* the tempo and the note after them, as they are */
                    if (!from || n + size - from > room)
                        return 0;
                    memcpy(out + n, s + from, size - from);
                    n += size - from;
                }
            }
        }
        out[at + 16] = (uint8_t)(n - at);        /* its size, the tail counted */
        out[at + 17] = (uint8_t)((n - at) >> 8);
        if ((s[14] & SNG_F_BPM) && sng.secbpm && (int32_t)k == live_sec) {   /* its own tempo as the knob left it
                                                  * (2026-11-07; the song's: sng_pack_knobs) */
            uint32_t o = sng_bpm_off(out + at);
            if (o)
                out[at + o] = (uint8_t)clamp(song.g[G_BPM], 40, 240);
        }
    }
    {                                            /* the song's note after the sections (2026-11-02) and its arrangement
                                                  * (2026-11-28), as they are */
        const uint8_t *s = sng_sec(sng.nsec - 1u), *q = s + sng_u16(s + 16);
        uint32_t len = sng.narr ? (uint32_t)(sng.xip + sng.arr + 2u + 3u * sng.narr + 3u * sng.nevt - q) :
                       (sng.xip[23] & SNG_H_NOTE) ? 1u + q[0] : 0u;
        if (n + len > room)
            return 0;
        memcpy(out + n, q, len);
        n += len;
    }
    return n;
}
/* the drum track still is section k as packed (the SECTIONS screen: a pick away from it would drop its edits;
 * nudges and locks are not a section's, sng_lossy) */
UI_SMALL static int sng_same(uint32_t k)
{
    const track_t *t = TDRUM;
    const uint8_t *s, *q;
    uint32_t len, nf, i;
    if (sng_cur < 0 || k >= sng.nsec)
        return 1;
    s = sng_sec(k);
    len = s[12];
    nf = (len + 3u) / 4u;
    if (len != (uint32_t)clamp(t->p[P_SLEN], 1, NSTEP) || s[13] % NDIV_STEP != (uint32_t)t->p[P_SDIV] % NDIV_STEP ||
        memcmp(t->fill, s + SNG_SEC_HDR, nf))
        return 0;
    q = s + SNG_SEC_HDR + nf;
    for (i = 0; i < len; i++) {
        const dstep_t *d = &t->dstep[i];
        uint32_t on = sng_u16(q), l;
        if (on != dstep_mask(d))
            return 0;
        for (q += 2, l = 0; on; on >>= 1, l++)
            if ((on & 1u) && *q++ != sng_pack_hit(d, i, l))
                return 0;
    }
    i = sng_bpm_off(s);                          /* its own tempo moved by the knob or the tap (2026-11-07; not under
                                                  * a MIDI clock, whose tempo is the master's) */
    if (i && !mclk_on() && (uint32_t)song.g[G_BPM] != s[i])
        return 0;
    return 1;
}

/* ---- the SECTIONS screen (ui_drummer.c, 2026-10-29): the song's shape drafted on the device. project.c sng_edit
 * stages the song as packed (sng_pack_section: the section playing as the drum track holds it) and changes the image
 * in place: a section copied after itself ("NAME 2" when that fits; the copy is not the outro), taken out (not the
 * only one), moved a place left or right, made the outro or no longer (one at most). b: the image, n bytes in room;
 * *at: the section's index after. The new size, 0: refused (no room, 16 sections, the ends) */
UI_SMALL static uint32_t sng_img_off(const uint8_t *b, uint32_t k)   /* section k's offset in an image */
{
    uint32_t pos = SNG_HDR;
    while (k--)
        pos += sng_u16(b + pos + 16);
    return pos;
}
UI_SMALL static void sng_img_rev(uint8_t *b, uint32_t i, uint32_t j)   /* b[i..j) reversed (two neighbours swapped: three of these) */
{
    while (i + 1u < j) {
        uint8_t t = b[i];
        b[i++] = b[j - 1u];
        b[--j] = t;
    }
}
UI_SMALL static uint32_t sng_image_sec(uint8_t *b, uint32_t n, uint32_t room, uint32_t op, uint32_t k, uint32_t *at)
{
    uint32_t nsec = b[22], off, size, i;
    if (room > SNG_MAX)
        room = SNG_MAX;
    if (k >= nsec || n > room)
        return 0;
    off = sng_img_off(b, k);
    size = sng_u16(b + off + 16);
    *at = k;
    switch (op) {
    case SE_DUP:
        if (nsec >= SNG_SECTIONS || n + size > room)
            return 0;
        memmove(b + off + size, b + off, n - off);    /* (the section stays where it is: the copy is it, moved up) */
        b[off + size + 14] &= (uint8_t)~SNG_F_OUTRO;
        for (i = 0; i < SNG_NAME && b[off + size + i]; i++)
            ;
        if (i + 2u <= SNG_NAME) {
            b[off + size + i] = ' ';
            b[off + size + i + 1u] = '2';
        }
        b[22] = (uint8_t)(nsec + 1u);
        *at = k + 1u;
        return n + size;
    case SE_DEL:
        if (nsec < 2u)
            return 0;
        memmove(b + off, b + off + size, n - off - size);
        b[22] = (uint8_t)(nsec - 1u);
        *at = k + 1u < nsec ? k : nsec - 2u;
        return n - size;
    case SE_LEFT:
    case SE_RIGHT:
        if (op == SE_LEFT ? !k : k + 1u >= nsec)
            return 0;
        {
            uint32_t a = op == SE_LEFT ? off - sng_u16(b + sng_img_off(b, k - 1u) + 16) : off;
            uint32_t s0 = sng_u16(b + a + 16), s1 = sng_u16(b + a + s0 + 16);
            sng_img_rev(b, a, a + s0);
            sng_img_rev(b, a + s0, a + s0 + s1);
            sng_img_rev(b, a, a + s0 + s1);
        }
        *at = op == SE_LEFT ? k - 1u : k + 1u;
        return n;
    case SE_OUTRO:
        for (i = 0, off = SNG_HDR; i < nsec; off += sng_u16(b + off + 16), i++)
            b[off + 14] = (uint8_t)(i == k ? b[off + 14] ^ SNG_F_OUTRO : b[off + 14] & ~SNG_F_OUTRO);
        return n;
    default:
        return 0;
    }
}
/* the arrangement's offset in an image (its count byte, after the song's note), 0: none */
UI_SMALL static uint32_t sng_img_arr(const uint8_t *b)
{
    uint32_t pos;
    if (!(b[23] & SNG_H_ARR))
        return 0;
    pos = sng_img_off(b, b[22]);
    if (b[23] & SNG_H_NOTE)
        pos += 1u + b[pos];
    return pos;
}
/* the arrangement of an image of n bytes after op on section k (sng_image_sec, done): its entries name the sections
 * where they are now. Copied: the ones after k move up (the copy is no entry's). Taken out: k's entries go, with their
 * fills (the others' renumbered), the ones after it move down, none left: no arrangement. Moved: k and its neighbour
 * swap. The new size (the arrangement is last) */
UI_SMALL static uint32_t sng_img_arr_edit(uint8_t *b, uint32_t n, uint32_t op, uint32_t k)
{
    uint8_t map[SNG_ARR_MAX];
    uint32_t a = sng_img_arr(b), c, i, w = 0, eo, ne, m = 0, dst;
    (void)n;
    if (!a)
        return n;
    c = b[a];
    eo = a + 1u + 3u * c;
    for (i = 0; i < c; i++) {
        const uint8_t *e = b + a + 1u + 3u * i;
        uint32_t s = e[0] & 15u, rep = e[1], fb = e[2], way = e[0] & 0xF0u;
        map[i] = 0xFFu;
        if (op == SE_DEL && s == k)
            continue;
        map[i] = (uint8_t)w;
        if ((op == SE_DUP && s > k) || (op == SE_LEFT && s + 1u == k) || (op == SE_RIGHT && s == k))
            s++;
        else if ((op == SE_DEL && s > k) || (op == SE_LEFT && s == k) || (op == SE_RIGHT && s == k + 1u))
            s--;
        b[a + 1u + 3u * w] = (uint8_t)(way | s);
        b[a + 2u + 3u * w] = (uint8_t)rep;
        b[a + 3u + 3u * w] = (uint8_t)fb;
        w++;
    }
    if (!w) {                                    /* (every entry the section taken out: the song loops again) */
        b[23] &= (uint8_t)~SNG_H_ARR;
        return a;
    }
    b[a] = (uint8_t)w;
    ne = b[eo];                                  /* the fills after the entries, a removed entry's gone */
    dst = a + 1u + 3u * w;
    for (i = 0; i < ne; i++) {
        uint32_t en = b[eo + 1u + 3u * i], nn = b[eo + 2u + 3u * i], bb = b[eo + 3u + 3u * i];
        if (en >= c || map[en] == 0xFFu)
            continue;
        b[dst + 1u + 3u * m] = map[en];
        b[dst + 2u + 3u * m] = (uint8_t)nn;
        b[dst + 3u + 3u * m] = (uint8_t)bb;
        m++;
    }
    b[dst] = (uint8_t)m;
    return dst + 1u + 3u * m;
}
UI_SMALL static uint32_t sng_image_edit(uint8_t *b, uint32_t n, uint32_t room, uint32_t op, uint32_t k, uint32_t *at)
{
    uint32_t m = sng_image_sec(b, n, room, op, k, at);
    return m && op != SE_OUTRO ? sng_img_arr_edit(b, m, op, k) : m;
}
/* a new song for slot (SONGS, an empty slot, EDIT tapped): "SONG n", the header as the knobs stand, one section
 * PART 1 of the drum track's pattern (the meter playing). The bytes, 0: no room */
UI_SMALL static uint32_t sng_pack_new(uint32_t slot, uint8_t *out, uint32_t room)
{
    uint8_t nm[SNG_NAME];
    if (room > SNG_MAX)
        room = SNG_MAX;
    if (room < SNG_HDR)
        return 0;
    memset(out, 0, SNG_HDR);
    out[0] = (uint8_t)SNG_MAGIC;
    out[1] = (uint8_t)(SNG_MAGIC >> 8);
    out[2] = (uint8_t)(SNG_MAGIC >> 16);
    out[3] = (uint8_t)(SNG_MAGIC >> 24);
    str_cpy((char *)out + 4, "SONG ", 6);
    fmt_int((char *)out + 9, (int32_t)(slot % SNG_SLOTS) + 1);
    sng_pack_knobs(out);
    out[22] = 1;
    out[23] = (uint8_t)(seq_swing8 ? SNG_H_SWING8 : 0u);
    memset(nm, 0, sizeof nm);
    memcpy(nm, "PART 1", 6);
    return sng_pack_track(out, SNG_HDR, room, nm, 0, clk_meter);
}
UI_SMALL static int sng_lossy(void)                       /* the drum track holds what a packed section cannot keep */
{
    const track_t *t = TDRUM;
    uint32_t i;
    for (i = 0; i < NSTEP; i++)
        if (t->micro[i])
            return 1;
    for (i = 0; i < NLOCK; i++)
        if (t->lock[i].step != LOCK_FREE)
            return 1;
    return 0;
}

/* a song (0..15 a user slot, 16..31 a groove) loaded, or none (SNG_ALL and on): the main loop, for sng_req; also
 * the host tests */
UI_SMALL static int sng_load(uint32_t slot)
{
    sng_t tmp;
    const uint8_t *p;
    uint32_t n;
    if (slot >= SNG_ALL) {
        fm1_irq_off();
        sng_unload();                            /* no song: the drum track keeps its pattern, no sections */
        sng.pend = 0;
        fm1_irq_on();
        pedal_say(PU_NOSONG, "");
        return 0;
    }
    p = sng_fetch(slot, &n);
    if (!p || sng_check(p, n, &tmp)) {
        char b[4];
        b[0] = 'F';                              /* "NO SONG 12": the slot as the screens count it, 1..16 (it said
                                                  * '0' + slot: 0-based, and ':' and on past 9); a groove "F12" */
        fmt_int(b + (slot >= SNG_FAC0), (int32_t)(slot % SNG_SLOTS) + 1);
        pedal_say(PU_NOSONG, b);
        return 1;
    }
    fm1_irq_off();
    sng = tmp;
    sng_cur = (int8_t)slot;
    live_req = -1;                               /* a section asked for before: it was the old song's */
    pedal_end_req = 0;
    sng_ui_next[0] = 0;
    {
        uint32_t i;
        for (i = 0; i < SNG_NAME && p[4 + i]; i++)
            sng_ui_song[i] = (char)p[4 + i];
        sng_ui_song[i] = 0;
    }
    arr_reset();                                 /* (its arrangement, if any, from its first entry) */
    if (!song.playing) {                         /* cued: its tempo and kit now, its first section in the drum track
                                                  * (the arrangement's first entry's, 2026-11-28) */
        uint32_t first = sng_narr() ? sng_arr(0)[0] & 15u : 0u;
        sng_globals();
        sng_apply(first);
        live_sec = (int8_t)first;
    } else {
        sng.pend = 1;                            /* with the next section, on the bar */
    }
    fm1_irq_on();
    sng_lib_dirty = 1;                           /* (the SONGS list: its copy may have moved, editor.c BK_PUT) */
    if (sng_autoload && sng_last != slot + 1u) {
        sng_last = (uint8_t)(slot + 1u);         /* (the one to load at the next start: saved once stopped) */
        arrset_dirty = 1;
    }
    pedal_say(PU_SONG, sng_ui_song);
    return 0;
}
UI_SMALL static void sng_poll(void)                       /* main loop */
{
    uint32_t r;
    if (!sng_req)
        return;
    fm1_irq_off();                               /* (a PC landing between the read and the clear is kept) */
    r = sng_req;
    sng_req = 0;
    fm1_irq_on();
    (void)sng_load(r == 0xFFu ? SNG_ALL : r - 1u);
}

/* ---- the pedal settings: a small object of their own (OBJ_ARRSET), set by the tool (backup object 24) */
#define ARRSET_MAGIC 0x31535241u                 /* "ARS1" */
typedef struct {
    uint32_t magic;
    uint8_t pedal_ch;                            /* 0 off, 1..16, 17 omni */
    uint8_t count_in;                            /* bars of count-in before a start from stopped: 0, 1, 2 */
    uint8_t autoload;                            /* SETUP: the last song loaded at start (0 in the tool's and the editor's) */
    uint8_t last;                                /* that song + 1 (a groove 17..32), 0 none */
    uint8_t rsv[8];
} arrset_t;
UI_SMALL static int arrset_valid(const arrset_t *a)
{
    return a->magic == ARRSET_MAGIC && a->pedal_ch <= PEDAL_CH_OMNI && a->count_in <= PEDAL_COUNT_MAX;
}
UI_SMALL static void arrset_fill(arrset_t *a)
{
    memset(a, 0, sizeof *a);
    a->magic = ARRSET_MAGIC;
    a->pedal_ch = pedal.ch;
    a->count_in = pedal.count;
    a->autoload = sng_autoload;
    a->last = sng_last;
}
UI_SMALL static void arrset_take(const arrset_t *a)
{
    pedal.ch = a->pedal_ch;
    pedal.count = a->count_in;
    sng_autoload = (uint8_t)(a->autoload == 1u);
    sng_last = (uint8_t)(a->last <= SNG_ALL ? a->last : 0u);
}
#if FELUCCA_FLASH
static void arrset_boot(void)                    /* the pedal settings; the last song asked for (sng_poll loads it) */
{
    arrset_t a;
    if (flash_ok && st_load(OBJ_ARRSET, &a, sizeof a) == (int)sizeof a && arrset_valid(&a))
        arrset_take(&a);
    if (sng_autoload && sng_last)
        sng_req = sng_last;
}
UI_SMALL static void arrset_save(void)                    /* main loop, stopped (project.c sections_flush) */
{
    arrset_t a;
    arrset_fill(&a);
    if (flash_ok)
        (void)st_save(OBJ_ARRSET, &a, sizeof a);
}
#endif
