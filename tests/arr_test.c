/* SPDX-License-Identifier: GPL-3.0-only */
/* fm1-drummer: a song's arrangement played through (sng.c SNG_H_ARR, pedal.c arr_*, 2026-11-28), by the real
 * sequencer, the pedal's bytes through the TRS parser as in pedal_test.c. The song: IN (1 bar), VERSE (2 bars, no fill
 * bar of its own), SOLO (4 bars, a 2-bar fill bar of its own), OUT (1 bar); its arrangement: IN x2, VERSE x2 its fill
 * at the end, SOLO held its fill from bar 3, OUT x1. Checks: the go (CC 29) from stopped starts it; each entry its
 * times, the next on its bar; the fill at the end without a fill bar is fill mode in the last bar; the held SOLO loops
 * until the go, whose fill starts on bar 3 of that cycle and the change after it; the last entry's end is the stop. A
 * go past the fill's bar: the next cycle. A jump (CC 20) follows: the arrangement from there. The packed form: a bad
 * entry refused, the SECTIONS screen's edits renumber the entries; a song without one loops as before; CC 29 without
 * one is CC 24. */
#define FELUCCA_DRUMMER 1
#define main hostsim_main
#include "hostsim.c"
#undef main
#include <assert.h>
#define PROJ_HOST 1
#include "../firmware/src/project.c"
static struct { uint8_t force; } ui;
static uint8_t sync_reload;
static uint8_t blob[SNG_ALL][3800];
static uint32_t blob_n[SNG_ALL];
#define SNG_HOST_FETCH 1
static const uint8_t *sng_fetch(uint32_t slot, uint32_t *len)
{
    *len = slot < SNG_ALL ? blob_n[slot] : 0u;
    return *len ? blob[slot] : 0;
}
#include "../firmware/src/sng.c"
#include "songbuild.h"

static char pat[4][257];
static const char *one(uint32_t len, uint32_t k)    /* a pattern of len steps, one hit on step 0 (k: its buffer) */
{
    memset(pat[k], '.', len);
    pat[k][len] = 0;
    pat[k][0] = 'x';
    return pat[k];
}
/* slot s: IN 16, VERSE 32, SOLO 64 (+ a 32-step fill bar), OUT 16 steps at 1/16; arr: entries (n of them), 0 none;
 * ev: fills inside entries (ne of them: entry, N, bar | SNG_EV_EVERY; 2026-11-30) */
static void build_ev(uint32_t s, const uint8_t (*arr)[3], uint32_t n, const uint8_t (*ev)[3], uint32_t ne)
{
    uint8_t *b = blob[s];
    uint32_t pos = song_hdr(b, "ARR", 120, 0, 4), p0, i;
    pos = song_sec(b, pos, "IN", 16, 2, 0, one(16, 0), 0, 0, 0);
    pos = song_sec(b, pos, "VERSE", 32, 2, 0, 0, one(32, 0), 0, 0);
    p0 = pos;
    pos = song_sec(b, pos, "SOLO", 64, 2, 0, 0, 0, one(64, 0), 0);
    {
        const char *lane[DRUM_LANES] = {one(32, 1), 0, one(32, 2)};
        pos = song_fb(b, p0, pos, 32, lane);
    }
    pos = song_sec(b, pos, "OUT", 16, 2, 0, one(16, 0), 0, one(16, 3), 0);
    if (n) {
        b[23] |= SNG_H_ARR;
        b[pos++] = (uint8_t)n;
        for (i = 0; i < n; i++) {
            memcpy(b + pos, arr[i], 3);
            pos += 3;
        }
        b[pos++] = (uint8_t)ne;
        for (i = 0; i < ne; i++) {
            memcpy(b + pos, ev[i], 3);
            pos += 3;
        }
    }
    blob_n[s] = pos;
}
static void build(uint32_t s, const uint8_t (*arr)[3], uint32_t n) { build_ev(s, arr, n, 0, 0); }
#define E(sec, way, rep, bar) {(uint8_t)((sec) | (way) << 4), rep, bar}
static const uint8_t ARR[4][3] = {
    E(0, SNG_AT_PLAIN, 2, 0), E(1, SNG_AT_FILLEND, 2, 0), E(2, SNG_AT_FILLBAR, 0, 3), E(3, SNG_AT_PLAIN, 1, 0)};

static void cc(uint32_t num, uint32_t val) { um_byte(0xBFu); um_byte(num); um_byte(val); }   /* channel 16 */
static void pc(uint32_t n) { um_byte(0xCFu); um_byte(n); }

static int32_t out[CTL * 2];
static uint32_t now, t0, bar, stop_bar;
static struct { uint32_t bar; int32_t sec; } land[64];
static uint32_t nland, fill_on[64], nfill;
static uint32_t bar_of(uint32_t t) { return (t - t0) / bar; }
static void advance(uint32_t samples)
{
    uint32_t end = now + samples;
    while (now < end) {
        int8_t sec = live_sec;
        uint8_t playing = song.playing, fill = pedal_fill;
        mix_block(out, CTL);
        if (!playing && song.playing) {
            t0 = now;
            nland = nfill = 0;
            stop_bar = 0;
            land[nland].bar = 0;
            land[nland++].sec = live_sec;
        } else if (song.playing && sec != live_sec && nland < 64u) {
            land[nland].bar = bar_of(now);
            land[nland++].sec = live_sec;
        }
        if (song.playing && !fill && pedal_fill && nfill < 64u)
            fill_on[nfill++] = bar_of(now);
        if (playing && !song.playing)
            stop_bar = bar_of(now);
        now += CTL;
    }
}
static void to_bar(uint32_t b, uint32_t frac4)      /* to bar b of the loop, frac4 quarters into it */
{
    uint32_t t = t0 + b * bar + frac4 * bar / 4u;
    if (t > now)
        advance(t - now);
}
static void show(void)
{
    uint32_t i;
    for (i = 0; i < nland; i++)
        printf("  bar %u: %d\n", land[i].bar, land[i].sec);
    for (i = 0; i < nfill; i++)
        printf("  fill at bar %u\n", fill_on[i]);
}

int main(void)
{
    uint32_t i;
    sng_t tmp;
    setvbuf(stdout, 0, _IONBF, 0);
    host_tracks_init();
    for (i = 0; i < NTRK; i++) {
        trk[i].p[P_SLEN] = 16;
        trk[i].p[P_SDIV] = 2;
        trk[i].p[P_AMODE] = 0;
        trk[i].p[P_LEVEL] = 90;
    }

    /* the packed form */
    build(0, ARR, 4);
    assert(!sng_check(blob[0], blob_n[0], &tmp) && tmp.narr == 4u);
    blob[0][blob_n[0] - 4u] = 4;                       /* (OUT's entry naming a fifth section; the fills' count after it) */
    assert(sng_check(blob[0], blob_n[0], &tmp) == 9);
    build(0, ARR, 4);
    blob[0][blob_n[0] - 7u + 2u] = 0;                  /* (SOLO's fill from bar 0) */
    assert(sng_check(blob[0], blob_n[0], &tmp) == 9);
    build(0, ARR, 4);
    printf("arr: packed, a bad entry refused PASS\n");

    /* arrangement mode off (LIVE, as at power-on): the song with one loops as any, CC 29 is the next section */
    assert(!arr_mode);
    pc(0); advance(CTL); sng_poll();
    assert(sng_cur == 0 && !sng_narr() && sng_has_arr() == 4u && live_sec == 0);
    bar = 4u * 60u * FS / (uint32_t)song.g[G_BPM];
    cc(20, 1); advance(CTL * 3u);
    to_bar(6, 1);
    assert(song.playing && nland == 1u && live_sec == 1 && arr_pos < 0);   /* VERSE loops, nothing moves on */
    cc(29, 0); advance(2u * bar);
    assert(live_sec == 2);                             /* the go: the next section (CC 24) */
    printf("arr: mode off: the arrangement ignored, CC 29 the next section PASS\n");
    /* turned on while playing: SOLO (landed at bar 8) is its entry, held, counted from its next top (bar 12); the go
     * there cues OUT after its fill from bar 3; turned off: the cue dropped, SOLO loops on */
    to_bar(8, 1);
    assert(live_sec == 2);
    arr_mode_set(1);
    assert(arr_mode && arr_pos == 2 && arr_cyc == 0xFFu);
    to_bar(12, 1);
    assert(arr_cyc == 0u);
    cc(29, 0); advance(CTL * 2u);
    assert(arr_cued && live_req == 3 && pedal_fill_wait == 2u);
    arr_mode_set(0);
    assert(!arr_mode && arr_pos < 0 && live_req < 0 && !sng_ui_next[0]);
    {
        uint32_t n0 = nland;
        to_bar(22, 1);
        assert(live_sec == 2 && nland == n0 && song.playing);
    }
    cc(23, 0); advance(CTL * 2u);
    printf("arr: mode on while playing follows the section; off drops its cue PASS\n");
    /* turned on stopped: the first entry's section cued (IN) */
    cc(20, 2); advance(CTL * 3u); cc(23, 0); advance(CTL * 2u);
    assert(!song.playing && live_sec == 2);
    arr_mode_set(1);
    assert(live_sec == 0 && sng_narr() == 4u);
    printf("arr: mode on stopped: the arrangement's first section cued PASS\n");
    pc(0); advance(CTL); sng_poll();
    assert(sng_cur == 0 && sng_narr() == 4u && live_sec == 0 && !song.playing);
    bar = 4u * 60u * FS / (uint32_t)song.g[G_BPM];

    /* the go from stopped: IN x2, VERSE x2 (fill mode in its 4th bar), SOLO held */
    cc(29, 0); advance(CTL * 3u);
    assert(song.playing && live_sec == 0 && arr_pos == 0);
    to_bar(13, 2);
    show();
    assert(nland == 3u && land[1].bar == 2u && land[1].sec == 1 && land[2].bar == 6u && land[2].sec == 2);
    assert(nfill == 1u && fill_on[0] == 5u);          /* VERSE's last bar: fill mode (no fill bar of its own) */
    assert(arr_pos == 2 && arr_last == 0xFFu && live_req < 0);   /* SOLO held: two cycles, nothing cued */
    printf("arr: go starts it, IN x2, VERSE x2 with its fill at the end, SOLO holds PASS\n");

    /* the go in SOLO's bar 1 (bar 14): its fill bar from bar 3 (bars 16, 17), OUT at 18, the stop at 19 */
    to_bar(14, 1);
    cc(29, 0); advance(CTL * 2u);
    assert(live_req == 3 && !pedal_at_end && pedal_fill_wait == 2u);
    to_bar(20, 1);
    show();
    assert(nfill == 2u && fill_on[1] == 16u);
    assert(nland == 4u && land[3].bar == 18u && land[3].sec == 3);
    assert(!song.playing && stop_bar == 19u);
    printf("arr: the go: SOLO's fill on bar 3, OUT after it, the stop at its end PASS\n");

    /* a jump: CC 20 2 from stopped starts SOLO (the arrangement from its entry); a go in its last bar is past bar 3:
     * the next cycle's bar 3 has the fill (bar 6), OUT at 8 */
    cc(20, 2); advance(CTL * 3u);
    assert(song.playing && live_sec == 2 && arr_pos == 2);
    to_bar(3, 1);
    cc(29, 0); advance(CTL * 2u);
    assert(live_req < 0 && arr_last == 1u);
    to_bar(9, 1);
    show();
    assert(nfill == 1u && fill_on[0] == 6u && nland == 2u && land[1].bar == 8u && land[1].sec == 3);
    assert(!song.playing && stop_bar == 9u);
    printf("arr: a go past the fill's bar: the next cycle; a jump follows PASS\n");

    /* a jump while it plays: IN x2 running, CC 20 3 (OUT) lands at bar 1's end, the arrangement there: OUT is the last
     * entry, the stop after it */
    cc(29, 0); advance(CTL * 3u);
    assert(song.playing && live_sec == 0);
    cc(20, 3); advance(bar / 2u);
    to_bar(3, 1);
    show();
    assert(nland == 2u && land[1].bar == 1u && land[1].sec == 3 && !song.playing && stop_bar == 2u);
    printf("arr: a jump to OUT mid-arrangement: its entry, the stop PASS\n");

    /* the SECTIONS screen's edits: VERSE moved right (SOLO, VERSE), then SOLO taken out (its entry goes) */
    {
        static uint8_t img[3800];
        uint32_t n = blob_n[0], at, a;
        memcpy(img, blob[0], n);
        n = sng_image_edit(img, n, sizeof img, SE_RIGHT, 1, &at);
        assert(n && !sng_check(img, n, &tmp));
        a = sng_img_arr(img);
        assert(img[a] == 4u && (img[a + 4] & 15u) == 2u && (img[a + 7] & 15u) == 1u && img[a + 9] == 3u);
        n = sng_image_edit(img, n, sizeof img, SE_DEL, 1, &at);
        assert(n && !sng_check(img, n, &tmp) && tmp.nsec == 3u && tmp.narr == 3u);
        a = sng_img_arr(img);
        assert((img[a + 1] & 15u) == 0u && (img[a + 4] & 15u) == 1u && (img[a + 7] & 15u) == 2u);
        n = sng_image_edit(img, n, sizeof img, SE_DUP, 0, &at);
        a = sng_img_arr(img);
        assert(n && !sng_check(img, n, &tmp) && tmp.nsec == 4u && (img[a + 1] & 15u) == 0u &&
               (img[a + 4] & 15u) == 2u && (img[a + 7] & 15u) == 3u);
        printf("arr: SECTIONS' move, take out, copy renumber the entries PASS\n");
    }

    /* the section saved on the device (SAVE held): the arrangement kept */
    {
        static uint8_t img[3800];
        uint32_t n = sng_pack_section((uint32_t)live_sec, img, sizeof img);   /* (OUT: the drum track holds it) */
        assert(n == blob_n[0] && !memcmp(img + n - 14u, blob[0] + n - 14u, 14u));
        printf("arr: a section saved keeps the arrangement PASS\n");
    }

    /* the fill at the end of a section with a fill bar of its own (CC 21 value 2's): SOLO's 4 bars, its 2 fill bars
     * after them, OUT at 6, the stop at 7 */
    {
        static const uint8_t a2[2][3] = {E(2, SNG_AT_FILLEND, 1, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        build(2, a2, 2);
        pc(2); advance(CTL); sng_poll();
        assert(sng_cur == 2 && live_sec == 2);
        cc(29, 0); advance(CTL * 3u);
        to_bar(8, 1);
        show();
        assert(nfill == 1u && fill_on[0] == 4u && nland == 2u && land[1].bar == 6u && land[1].sec == 3);
        assert(!song.playing && stop_bar == 7u);
        printf("arr: the fill at the end, a fill bar of its own: after the section, the next after it PASS\n");
    }
    /* the same section twice in a row (IN x1, then IN x2 its fill from bar 1): no landing, the entry taken at the
     * cycle's top; the fill on bar 2 (fill mode, IN has no fill bar), OUT at 3, the stop at 4 */
    {
        static const uint8_t a3[3][3] = {E(0, SNG_AT_PLAIN, 1, 0), E(0, SNG_AT_FILLBAR, 2, 1), E(3, SNG_AT_PLAIN, 1, 0)};
        build(3, a3, 3);
        pc(3); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(1, 1);
        assert(arr_pos == 1 && live_sec == 0);
        to_bar(5, 1);
        show();
        assert(nfill == 1u && fill_on[0] == 2u && nland == 2u && land[1].bar == 3u && land[1].sec == 3);
        assert(!song.playing && stop_bar == 4u);
        printf("arr: the same section twice in a row, its fill from bar 1 PASS\n");
    }

    /* fills inside an entry (2026-11-30), as the section's own kind of fill */
#define EV(entry, n, bar, every) {(uint8_t)(entry), (uint8_t)(n), (uint8_t)((bar) | ((every) ? SNG_EV_EVERY : 0u))}
    {   /* E1: VERSE (marks, no fill bar) x3: rep 2's fill in its last bar (bar 3); rep 3's from its bar 2 (bar 5, the
         * last time through, plain: the change after it), OUT at 6, the stop at 7 */
        static const uint8_t a[2][3] = {E(1, SNG_AT_PLAIN, 3, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[2][3] = {EV(0, 2, 0, 0), EV(0, 3, 2, 0)};
        build_ev(4, a, 2, ev, 2);
        pc(4); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(8, 1);
        show();
        assert(nfill == 2u && fill_on[0] == 3u && fill_on[1] == 5u && nland == 2u && land[1].bar == 6u && land[1].sec == 3);
        assert(!song.playing && stop_bar == 7u);
        printf("arr: fills in marks: rep 2's last bar, rep 3 from bar 2, the change after PASS\n");
    }
    {   /* E2: SOLO (a 2-bar fill bar of its own) x2, rep 1's fill after it: rep 1 bars 0-3, the fill 4-5, rep 2 6-9,
         * OUT at 10 */
        static const uint8_t a[2][3] = {E(2, SNG_AT_PLAIN, 2, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[1][3] = {EV(0, 1, 0, 0)};
        build_ev(4, a, 2, ev, 1);
        pc(4); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(12, 1);
        show();
        assert(nfill == 1u && fill_on[0] == 4u && nland == 2u && land[1].bar == 10u && !song.playing && stop_bar == 11u);
        printf("arr: a fill bar of its own after rep 1: extra bars, then rep 2 PASS\n");
    }
    {   /* E3: SOLO x2, rep 1's fill inserted before bar 2: bar 0 its bar 1, the fill 1-2, its bars 2-4 at 3-5 (the
         * pattern on from bar 2: its step 16 at bar 3), rep 2 6-9, OUT at 10 */
        static const uint8_t a[2][3] = {E(2, SNG_AT_PLAIN, 2, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[1][3] = {EV(0, 1, 2, 0)};
        build_ev(4, a, 2, ev, 1);
        pc(4); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(3, 0); advance(bar / 8u);              /* (an 8th of the bar in: its step 18, away from a step's edge) */
        assert(!pedal_fill && TDRUM->seq_idx >= 17u && TDRUM->seq_idx <= 18u && arr_cyc == 0u);   /* its bar 2, rep 1 */
        to_bar(12, 1);
        show();
        assert(nfill == 1u && fill_on[0] == 1u && nland == 2u && land[1].bar == 10u && !song.playing && stop_bar == 11u);
        printf("arr: a fill bar inserted before bar 2: the pattern on from bar 2, rep 1 longer PASS\n");
    }
    {   /* E4: SOLO x1, its fill inserted before bar 4 on the last time through (plain): bars 0-2 its 1-3, the fill 3-4,
         * its bar 4 at 5, OUT at 6 (the change after the whole time through), the stop at 7 */
        static const uint8_t a[2][3] = {E(2, SNG_AT_PLAIN, 1, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[1][3] = {EV(0, 1, 4, 0)};
        build_ev(4, a, 2, ev, 1);
        pc(4); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(8, 1);
        show();
        assert(nfill == 1u && fill_on[0] == 3u && nland == 2u && land[1].bar == 6u && !song.playing && stop_bar == 7u);
        printf("arr: an inserted fill on the last time through: the change after the whole of it PASS\n");
    }
    {   /* E5: SOLO held, every 2nd time a fill inserted before bar 1: rep 1 0-3, rep 2's fill 4-5 then its bars 6-9 (the
         * same time: not counted again), rep 3 10-13, rep 4's fill 14-15, bars 16-19, rep 5 from 20; the go in bar 21:
         * OUT at 24 */
        static const uint8_t a[2][3] = {E(2, SNG_AT_PLAIN, 0, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[1][3] = {EV(0, 2, 1, 1)};
        build_ev(4, a, 2, ev, 1);
        pc(4); advance(CTL); sng_poll();
        cc(29, 0); advance(CTL * 3u);
        to_bar(12, 1);
        assert(arr_cyc == 2u && !pedal_fill);                 /* rep 3 (from 0) */
        to_bar(21, 1);
        assert(arr_cyc == 4u);
        cc(29, 0); advance(CTL * 2u);
        to_bar(26, 1);
        show();
        assert(nfill == 2u && fill_on[0] == 4u && fill_on[1] == 14u && nland == 2u && land[1].bar == 24u &&
               !song.playing && stop_bar == 25u);
        printf("arr: a held part, every 2nd time a fill before bar 1, counted through, the go PASS\n");
    }
    {   /* the packed fills through the SECTIONS screen: VERSE taken out takes its entry's fill; SOLO's renumbered */
        static uint8_t img[3800];
        static const uint8_t a[3][3] = {E(1, SNG_AT_PLAIN, 2, 0), E(2, SNG_AT_PLAIN, 2, 0), E(3, SNG_AT_PLAIN, 1, 0)};
        static const uint8_t ev[2][3] = {EV(0, 1, 0, 0), EV(1, 2, 3, 1)};
        uint32_t n, at, x;
        sng_t t2;
        build_ev(4, a, 3, ev, 2);
        memcpy(img, blob[4], blob_n[4]);
        n = sng_image_edit(img, blob_n[4], sizeof img, SE_DEL, 1, &at);
        assert(n && !sng_check(img, n, &t2) && t2.narr == 2u && t2.nevt == 1u);
        x = sng_img_arr(img) + 1u + 3u * 2u;
        assert(img[x] == 1u && img[x + 1u] == 0u && img[x + 2u] == 2u && img[x + 3u] == (3u | SNG_EV_EVERY) && x + 4u == n);
        printf("arr: SECTIONS' take out drops its entry's fills, renumbers the others PASS\n");
    }

    /* no arrangement: the song loops as before, CC 29 is CC 24 */
    build(1, 0, 0);
    pc(1); advance(CTL); sng_poll();
    assert(sng_cur == 1 && !sng_narr());
    cc(20, 0); advance(CTL * 3u);
    to_bar(4, 1);
    assert(song.playing && live_sec == 0 && nland == 1u);
    cc(29, 0); advance(bar);
    assert(live_sec == 1);
    cc(23, 0); advance(CTL * 2u);
    printf("arr: no arrangement: loops, CC 29 is next PASS\n");
    return 0;
}
