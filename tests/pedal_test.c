/* SPDX-License-Identifier: GPL-3.0-only */
/* fm1-drummer: a pedalboard's MIDI drives the sections (firmware/src/pedal.c) through the real
 * sequencer. Bytes go in through the TRS parser (midi_uart.c), as on the jack. The sections are a song's
 * (since 2026-10-27: SLOOP's slots A..D, JAM's, went): A, B, C, D, a bar of 16 steps each (D two bars later on),
 * told apart by one hit on step 0 (A the kick, B the snare, D the hat; C a hat on step 8), at 100 BPM (the tempo
 * the tap test leaves, so a reload does not move the bar). Checks: without a song the pedal does nothing; a
 * section from stopped starts the loop with it; a section while playing lands exactly on the next bar; next /
 * previous walk the sections and wrap; sections the song lacks, other channels and program changes of empty
 * slots are ignored; the pedal channel can be off or omni; tap tempo;
 * stop. Milestone 2: fills and endings. Since 2026-10-15 a fill (CC 21) is an arranger's fill-in: the rest
 * of this bar (asked in its last beat: the whole next bar), then the pattern from its top, or the section
 * asked for, which lands on the bar after the fill (CC 27: the change wins, no fill, 2026-11-11); CC 22 plays the outro once and stops on the bar (or
 * stops on the next bar with no outro), and a section asked for cancels an ending. */
#define FELUCCA_DRUMMER 1
#define main hostsim_main
#include "hostsim.c"
#undef main
#include <assert.h>
#define PROJ_HOST 1
#include "../firmware/src/project.c"
static struct { uint8_t force; } ui;
static uint8_t sync_reload;
static uint8_t blob[SNG_ALL][3800];              /* the flash slots, then the grooves (the image's) */
static uint32_t blob_n[SNG_ALL];
#define SNG_HOST_FETCH 1
static const uint8_t *sng_fetch(uint32_t slot, uint32_t *len)
{
    *len = slot < SNG_ALL ? blob_n[slot] : 0u;
    return *len ? blob[slot] : 0;
}
#include "../firmware/src/sng.c"
#include "songbuild.h"

static void build_song(uint32_t d_len)          /* slot 0: A B C D; D of d_len steps (16: a bar, 32: two) */
{
    uint32_t pos = song_hdr(blob[0], "PEDAL", 100, 0, 4);
    pos = song_sec(blob[0], pos, "A", 16, 2, 0, "x...............", 0, 0, 0);
    pos = song_sec(blob[0], pos, "B", 16, 2, 0, 0, "x...............", 0, 0);
    pos = song_sec(blob[0], pos, "C", 16, 2, 0, 0, 0, "........x.......", 0);
    pos = song_sec(blob[0], pos, "D", d_len, 2, 0, 0, 0, d_len == 16u ? "x..............." : "x...............................", 0);
    blob_n[0] = pos;
}
static int lane_on(const dstep_t *d, uint32_t l) { return (d->on[(l >> 3) & 1u] >> (l & 7u)) & 1u; }
#define IS_A() (lane_on(&TDRUM->dstep[0], 0) && !lane_on(&TDRUM->dstep[0], 2) && !lane_on(&TDRUM->dstep[0], 4))
#define IS_B() (lane_on(&TDRUM->dstep[0], 2) && !lane_on(&TDRUM->dstep[0], 0))
#define IS_D() (lane_on(&TDRUM->dstep[0], 4) && !lane_on(&TDRUM->dstep[8], 4))

static void cc(uint32_t ch, uint32_t num, uint32_t val)   /* ch 1..16, as on the wire */
{
    um_byte(0xB0u | (ch - 1u)); um_byte(num); um_byte(val);
}
static void pc(uint32_t ch, uint32_t n) { um_byte(0xC0u | (ch - 1u)); um_byte(n); }

static int32_t out[CTL * 2];
static uint32_t now;                     /* samples rendered */
static uint32_t t0;                      /* when the loop last started (its bar 0) */
static uint32_t jumped;                  /* when live_sec last changed */
static uint32_t stopped;                 /* when the transport last stopped */

static void advance(uint32_t samples)    /* render, watching the transport and the section */
{
    uint32_t end = now + samples;
    while (now < end) {
        int8_t sec = live_sec;
        uint8_t playing = song.playing;
        mix_block(out, CTL);
        if (!playing && song.playing) t0 = now;
        if (sec != live_sec) jumped = now;
        if (playing && !song.playing) stopped = now;
        now += CTL;
    }
}
static uint32_t since_start(void) { return jumped - t0; }

int main(void)
{
    uint32_t i, k, bar, lb;
    setvbuf(stdout, 0, _IONBF, 0);
    host_tracks_init();
    for (i = 0; i < NTRK; i++) {
        trk[i].p[P_SLEN] = 16;
        trk[i].p[P_SDIV] = 2;
        trk[i].p[P_AMODE] = 0;
        trk[i].p[P_LEVEL] = 90;
    }
    assert(pedal.ch == 16u);
    /* no song: the pedal's sections do nothing (JAM's A..D went 2026-10-27); PC 0 loads the song, cued, stopped */
    assert(!pedal_ready());
    cc(16, 20, 0); cc(16, 24, 0); advance(CTL * 3u);
    assert(!song.playing && live_req == -1);
    build_song(16);
    pc(16, 0); advance(CTL); sng_poll();
    assert(sng_cur == 0 && sng_ready() == 0xFu && !song.playing && live_sec == 0 && IS_A());
    bar = 4u * 60u * FS / (uint32_t)song.g[G_BPM];
    assert(song.g[G_BPM] == 100);

    /* the song cued, stopped: NEXT starts A (the first) */
    cc(16, 24, 0);
    advance(CTL * 3u);
    assert(song.playing && live_sec == 0 && live_req == -1 && IS_A());   /* (A was cued already: no jump to see) */
    printf("pedal: no song: nothing; NEXT from stopped starts A at %u PASS\n", t0);

    /* STOP */
    cc(16, 23, 0);
    advance(CTL * 2u);
    assert(!song.playing);

    /* stopped: section B starts the loop with B */
    cc(16, 20, 1);
    advance(CTL * 3u);
    assert(song.playing && live_sec == 1 && IS_B() && jumped == t0);
    printf("pedal: section B from stopped starts with B PASS\n");

    /* playing: A asked for in bar 1 (1.5 bars in) lands exactly on bar 2 */
    advance(bar + bar / 2u - (now - t0));
    cc(16, 20, 0);
    advance(CTL);
    assert(live_req == 0 && live_sec == 1);              /* pending, not yet */
    advance(bar);
    assert(live_sec == 0 && live_req == -1 && IS_A());
    assert(since_start() >= 2u * bar && since_start() < 2u * bar + CTL);
    printf("pedal: A on the bar (%u) PASS\n", since_start());

    /* a section the song does not have, another channel, a program change of an empty slot: ignored */
    cc(16, 20, 4); advance(CTL);
    assert(live_req == -1);
    cc(5, 20, 1); advance(CTL);
    assert(live_req == -1);
    pc(16, 3); advance(CTL); sng_poll();
    assert(live_req == -1 && song.playing && live_sec == 0 && sng_cur == 0);
    cc(16, 20, 9); advance(CTL);
    assert(live_req == -1);
    printf("pedal: section 5, channel 5, PC of an empty slot, section 9 ignored PASS\n");

    /* NEXT: A -> B -> C -> D -> A (wrap); PREV: A -> D */
    cc(16, 24, 0); advance(bar);
    assert(live_sec == 1 && since_start() % bar < CTL);
    cc(16, 24, 0); advance(bar);
    assert(live_sec == 2 && since_start() % bar < CTL);
    cc(16, 24, 0); advance(bar);
    assert(live_sec == 3 && IS_D() && since_start() % bar < CTL);
    cc(16, 24, 0); advance(bar);
    assert(live_sec == 0 && since_start() % bar < CTL);
    cc(16, 25, 0); advance(bar);
    assert(live_sec == 3 && since_start() % bar < CTL);
    /* two presses in one bar: the last one counts (a toggle switch sending twice: the second is a no-op) */
    cc(16, 25, 0); cc(16, 20, 1); advance(bar);
    assert(live_sec == 1);
    printf("pedal: NEXT and PREV walk the song's sections and wrap, last request wins PASS\n");

    /* the channel: off ignores all, omni takes any */
    pedal.ch = 0;
    cc(16, 20, 0); advance(bar);
    assert(live_sec == 1);
    pedal.ch = 17;
    cc(3, 20, 0); advance(bar);
    assert(live_sec == 0);
    pedal.ch = 16;
    printf("pedal: channel off / omni PASS\n");

    /* tap tempo: four taps at 120 BPM */
    for (i = 0; i < 4u; i++) {
        cc(16, 26, 127);
        advance(60u * FS / 120u);
    }
    assert(song.g[G_BPM] >= 119 && song.g[G_BPM] <= 121);
    /* a pause of more than 2 s, then two taps at 100 BPM: a new count */
    advance(3u * FS);
    cc(16, 26, 0); advance(60u * FS / 100u);
    cc(16, 26, 0); advance(CTL);
    assert(song.g[G_BPM] >= 99 && song.g[G_BPM] <= 101);
    printf("pedal: tap tempo 120 then 100 PASS\n");

    /* STOP, then STOP again (a toggle): harmless; section while stopped starts again */
    cc(16, 23, 0); advance(CTL * 2u);
    assert(!song.playing);
    cc(16, 23, 0); advance(CTL * 2u);
    assert(!song.playing);
    cc(16, 20, 3); advance(CTL * 3u);
    assert(song.playing && live_sec == 3 && jumped == t0);
    cc(16, 23, 0); advance(CTL * 2u);
    printf("pedal: stop, stop again, restart with D PASS\n");

    /* ---- milestone 2: fills and endings ---- */
    bar = 4u * 60u * FS / (uint32_t)song.g[G_BPM];     /* (the tap test left 100 BPM) */
    /* a section asked for mid-bar: the rest of the bar is a fill, the new section's bar 0 is not */
    cc(16, 20, 0); advance(CTL * 3u);                     /* stopped: starts A, no fill */
    assert(song.playing && live_sec == 0 && !fill_now && !pedal_fill);
    advance(bar / 2u - (now - t0) % bar);                  /* half a bar in */
    assert(!fill_now);
    cc(16, 20, 1); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
    assert(!pedal_fill && !fill_now && live_sec == 0 && live_req == 1);   /* no fill of its own (2026-10-14) */
    advance(bar / 2u);                                     /* past the bar: B started */
    assert(live_sec == 1 && !pedal_fill && !fill_now && since_start() % bar < CTL);
    printf("pedal: section on the next bar of a 1-bar section, no fill PASS\n");

    /* CC 27: the section on the next bar, no fill (a fill is CC 21's) */
    {
        uint32_t jB = jumped;
        advance(bar / 4u);
        cc(16, 27, 3); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
        assert(!fill_now && !pedal_at_end && live_req == 3 && live_sec == 1);
        advance(bar);                                      /* the next bar: D, no fill */
        assert(live_sec == 3 && !fill_now && jumped - jB <= bar + CTL && (jumped - t0 + CTL / 2u) % bar < CTL);   /* (on
                                                            * the bar line, within the block) */
        advance(bar);                                      /* (the phase the tests below count on) */
    }
    printf("pedal: CC 27: the section on the next bar, no fill PASS\n");


    /* CC 21 (the fill) in D, on its second beat: the rest of this bar is the fill (a 1-bar section with no fill bar of
     * its own: fill mode to its end, this bar), over at the bar line, D on from its top, its bar count with it (no
     * restart since 2026-10-17: a section without a fill bar goes on; before, the pattern from its top as after a
     * fill bar); the section stays */
    advance(bar / 4u);
    cc(16, 21, 0); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
    assert(fill_now && pedal_fill && pedal_fill_bars == 1u && !pedal_fill_wait && !fill_arm);
    lb = live_bar;
    advance(bar - (now - t0) % bar + CTL);                 /* into the next bar: over, D goes on */
    assert(!fill_now && !pedal_fill && live_sec == 3 && live_bar == lb + 1u && TDRUM->seq_idx < 2u);
    cc(16, 21, 0); advance(CTL * 2u);                      /* asked again at once (its first beat): this bar */
    assert(fill_now && pedal_fill);
    cc(16, 21, 0); advance(CTL * 2u);                      /* ..and again while it plays: nothing new */
    assert(fill_now && pedal_fill && pedal_fill_bars == 1u && !pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);
    assert(!fill_now && !pedal_fill);
    /* asked again in a fill's last beat: the next bar is a fill too, straight on (two presses, a two-bar fill), the
     * pattern on after both */
    cc(16, 21, 0); advance(CTL * 2u);                      /* (the bar's first beat: this bar) */
    assert(fill_now && pedal_fill);
    lb = live_bar;
    advance(3u * bar / 4u + CTL * 2u);                     /* its last beat */
    cc(16, 21, 0); advance(CTL * 2u);
    assert(fill_now && pedal_fill && pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);                 /* the next bar: still a fill, no restart between */
    assert(fill_now && pedal_fill && !pedal_fill_wait && pedal_fill_bars == 1u && live_bar == lb + 1u);
    advance(bar / 2u);
    assert(fill_now);
    advance(bar - (now - t0) % bar + CTL);                 /* over after the second bar: D on */
    assert(!fill_now && !pedal_fill && live_bar == lb + 2u);
    /* asked for in the bar's last beat: the whole next bar is the fill (too late for less than a beat of it) */
    advance(3u * bar / 4u + CTL * 2u);                     /* the last beat */
    cc(16, 21, 0); advance(CTL * 2u);
    assert(!fill_now && !pedal_fill && pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);                 /* the next bar: the fill, whole */
    assert(fill_now && pedal_fill && !pedal_fill_wait && pedal_fill_bars == 1u);
    advance(bar / 2u);
    assert(fill_now);
    advance(bar - (now - t0) % bar + CTL);                 /* over */
    assert(!fill_now && !pedal_fill && live_sec == 3 && live_bar == lb + 4u);
    printf("pedal: the fill: the rest of this bar, then the pattern on (no fill bar: no restart); in the last beat, the next bar PASS\n");

    /* CC 21 value 1 (2026-10-16, a fill bar whose hits lead off the bar): the whole next bar from anywhere in this
     * one, as a press in its last beat; in a fill, the next bar a fill too; a section with it lands on the bar after
     * the fill bar; any other value is the fill from now (LIVE's keys send 127) */
    advance(bar / 4u);                                     /* D's second beat */
    lb = live_bar;
    cc(16, 21, 1); advance(CTL * 2u);
    assert(!fill_now && !pedal_fill && pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);                 /* the next bar: the fill, whole */
    assert(fill_now && pedal_fill && !pedal_fill_wait && pedal_fill_bars == 1u && live_bar == lb + 1u);
    cc(16, 21, 1); advance(CTL * 2u);                      /* value 1 in the fill's first beat: the next bar a fill too */
    assert(fill_now && pedal_fill && pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);
    assert(fill_now && pedal_fill && !pedal_fill_wait && pedal_fill_bars == 1u && live_bar == lb + 2u);   /* (no
                                                            * restart between) */
    advance(bar - (now - t0) % bar + CTL);                 /* over after the second: D on */
    assert(!fill_now && !pedal_fill && live_sec == 3 && live_bar == lb + 3u);
    advance(bar / 4u);
    cc(16, 21, 1); cc(16, 20, 0); advance(CTL * 2u);       /* with a section: A on the bar after the fill bar */
    assert(!pedal_fill && pedal_fill_wait && live_req == 0 && !pedal_at_end);
    advance(bar - (now - t0) % bar + CTL);                 /* the fill bar first, still D */
    assert(fill_now && pedal_fill && live_sec == 3 && live_req == 0);
    advance(bar - (now - t0) % bar + CTL);                 /* then A */
    assert(!fill_now && !pedal_fill && live_sec == 0 && live_req < 0);
    cc(16, 27, 3); advance(bar - (now - t0) % bar + CTL);  /* D again (on the next bar), from its top */
    assert(live_sec == 3 && live_bar == 0 && !pedal_fill);
    advance(bar / 4u);
    cc(16, 21, 127); advance(CTL * 2u);                    /* any other value: from now */
    assert(fill_now && pedal_fill && !pedal_fill_wait);
    advance(bar - (now - t0) % bar + CTL);
    assert(!fill_now && !pedal_fill && live_sec == 3 && live_bar == 1);
    advance(bar);                                          /* (one bar more: seven bar lines above, and the tests after
                                                            * count on the bar lines' phase against the blocks, a half
                                                            * block a bar) */
    printf("pedal: CC 21 value 1: the whole next bar from anywhere; in a fill, another; a section after the fill bar PASS\n");

    /* CC 20 with the section playing (D), nothing cued: nothing (it was a fill before 2026-10-14), D goes on; CC 27
     * the same */
    advance(bar / 4u);
    cc(16, 20, 3); advance(CTL * 2u);
    assert(!fill_now && !pedal_fill && live_req == -1);
    advance(bar - (now - t0) % bar + CTL);                 /* into the next bar */
    assert(!fill_now && live_sec == 3 && live_bar >= 1);  /* (no restart: the bar count goes on) */
    advance(bar);
    assert(!fill_now && live_sec == 3);
    cc(16, 27, 3); advance(CTL * 2u);
    assert(!fill_now && live_req == -1);
    advance(bar - (now - t0) % bar + CTL);
    assert(!fill_now && live_sec == 3);
    advance(bar);
    assert(!fill_now);
    /* ..but with another section cued it is a request as any other (the last one wins) */
    cc(16, 20, 1); cc(16, 20, 3); advance(CTL * 2u);
    assert(live_req == 3 && !pedal_fill);
    advance(bar - (now - t0) % bar + CTL);                 /* into the next bar (the same phase as above: the tests
                                                            * after this one count on it) */
    assert(live_sec == 3 && live_req == -1 && !fill_now);
    advance(bar);
    printf("pedal: the section playing asked for again: nothing PASS\n");

    /* CC 22 with an outro: A once (1 bar), stop on the bar; no fill */
    advance(bar / 3u);
    cc(16, 22, 0); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
    assert(!fill_now && live_req == 0 && pedal_end_req == 1);
    advance(bar);
    assert(live_sec == 0 && song.playing && !fill_now && pedal_end_bars == 1);
    advance(bar);
    assert(!song.playing && stopped - jumped >= bar && stopped - jumped < bar + CTL);
    printf("pedal: ending with the outro A: A once, stop on the bar (%u) PASS\n", stopped - jumped);

    /* CC 22 with no outro: stop on the next bar */
    cc(16, 20, 1); advance(CTL * 3u);
    assert(song.playing && live_sec == 1);
    advance(bar + bar / 2u - (now - t0) % bar);
    {
        uint32_t at = now;
        cc(16, 22, 9); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
        assert(!fill_now && live_req == -1 && pedal_end_bars == live_bar + 1u);  /* (B is 1 bar: the next bar is its end) */
        advance(bar);
        assert(!song.playing && stopped - at >= bar / 2u - CTL && stopped - at < bar / 2u + CTL);
    }
    printf("pedal: ending with no outro: stop on the next bar PASS\n");

    /* the outro asked for again while it plays the ending: not a fill, the ending cancelled (the outro loops) */
    cc(16, 20, 1); advance(CTL * 3u);
    advance(bar / 3u - (now - t0) % bar);
    cc(16, 22, 0); advance(bar + CTL * 2u);
    assert(song.playing && live_sec == 0 && pedal_end_bars == 1);
    cc(16, 20, 0); advance(CTL * 2u);
    assert(live_req == 0 && !pedal_fill && !pedal_end_req);
    advance(bar * 2u);
    assert(song.playing && live_sec == 0 && !pedal_end_bars);
    cc(16, 23, 0); advance(CTL * 2u);
    assert(!song.playing);
    printf("pedal: the outro asked for again cancels the ending PASS\n");

    /* a section asked for after an ending cancels it */
    cc(16, 20, 0); advance(CTL * 3u);
    advance(bar / 2u - (now - t0) % bar);
    cc(16, 22, 3); cc(16, 20, 1); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
    assert(live_req == 1 && pedal_end_req == 0);
    advance(bar * 3u);
    assert(song.playing && live_sec == 1 && !pedal_end_bars);
    /* ..and an ending after a section, no outro flagged: the section cued is the ending's, at B's end, once, then the
     * stop (2026-11-22; until then the ending won: B ended, then the stop, D dropped) */
    lb = sng_bars(3);                                               /* (D's bars: the ending's) */
    cc(16, 20, 3); cc(16, 22, 9); advance(CTL * 2u);                /* (fill_now is read before the MIDI loop: one block more) */
    assert(live_req == 3 && pedal_at_end && !pedal_nextbar && pedal_end_req == lb && !pedal_end_bars);
    advance(bar + CTL);                                             /* (a 1-bar section: its end is the next bar) */
    assert(live_sec == 3 && pedal_end_bars == lb && song.playing);
    advance(bar * lb + CTL);
    assert(!song.playing && stopped - jumped >= bar * lb - CTL && stopped - jumped < bar * lb + CTL);
    printf("pedal: a section cancels an ending, an ending takes the section cued PASS\n");
    /* a section on the next bar with the ending, one switch: CC 27 3 and CC 22 127 (asked 2026-11-22, jumping from a
     * solo to the outro: "both a transition mid section (cc27) and playing the ending"): no outro flagged, the section
     * cued is the ending's: D on the next bar, once (its bars), then the stop. Until then the ending won: B played to
     * its end and stopped, D never came. The other order, the outro cued for the ending asked for again: the same */
    for (k = 0; k < 2u; k++) {
        cc(16, 20, 1); advance(CTL * 3u);                  /* B from stopped */
        advance(bar / 2u);
        if (k) { cc(16, 22, 3); cc(16, 27, 3); } else { cc(16, 27, 3); cc(16, 22, 127); }
        advance(CTL * 2u);
        assert(live_req == 3 && pedal_nextbar && !pedal_at_end && pedal_end_req == lb && !pedal_end_bars && song.playing);
        advance(bar + CTL);                                /* the next bar line passed: D, its bars then the stop */
        assert(live_sec == 3 && pedal_end_bars == lb && !pedal_end_req && song.playing && jumped - t0 < bar + CTL);
        advance(bar * lb + CTL);
        assert(!song.playing && stopped - jumped >= bar * lb - CTL && stopped - jumped < bar * lb + CTL);
    }
    printf("pedal: CC 27 with CC 22 127 (either order): the section cued on the next bar is the ending's, once, then the stop PASS\n");

    /* the count-in (a setting): a section from stopped clicks a bar (two) first, then starts with it;
     * CC 23 cancels it; another section during it only changes what starts; playing: nothing changes */
    assert(!song.playing && !ci_on);
    pedal.count = 1;
    {
        uint32_t at = now;
        cc(16, 20, 0); advance(CTL * 3u);
        assert(!song.playing && ci_on && ci_pedal == 4u && live_req == 0 && str_eq(sng_ui_next, "A"));
        advance(bar / 2u);
        assert(!song.playing && ci_on && ci_beat == 2u);
        advance(bar / 2u + CTL * 2u);
        assert(song.playing && live_sec == 0 && !ci_on && !ci_pedal);
        assert(t0 - at >= bar && t0 - at < bar + CTL * 4u);
        cc(16, 20, 1); advance(bar + CTL * 2u);                /* playing: on the next bar, as before */
        assert(song.playing && live_sec == 1 && !ci_on);
        cc(16, 23, 0); advance(CTL * 2u);
        assert(!song.playing);
    }
    pedal.count = 2;
    {
        uint32_t at;
        cc(16, 20, 1); advance(CTL * 2u);
        assert(!song.playing && ci_on && ci_pedal == 8u);
        cc(16, 23, 0); advance(CTL * 2u);                      /* stop during the count-in: cancelled */
        assert(!song.playing && !ci_on && !ci_pedal);
        advance(bar * 2u);
        assert(!song.playing);
        at = now;
        cc(16, 20, 1); advance(bar + CTL);                     /* two bars of clicks.. */
        assert(!song.playing && ci_on && ci_beat == 4u);
        cc(16, 20, 3); advance(CTL * 2u);                      /* ..another section asked for meanwhile */
        assert(!song.playing && ci_on && live_req == 3);
        advance(bar);
        assert(song.playing && live_sec == 3 && !ci_on);
        assert(t0 - at >= 2u * bar && t0 - at < 2u * bar + CTL * 4u);
        cc(16, 23, 0); advance(CTL * 2u);
        assert(!song.playing);
    }
    pedal.count = 0;
    cc(16, 20, 0); advance(CTL * 3u);
    assert(song.playing && live_sec == 0 && !ci_on);           /* off again: at once */
    cc(16, 23, 0); advance(CTL * 2u);
    printf("pedal: the count-in: one bar, two bars, cancelled by stop, the section changed meanwhile PASS\n");

    /* a 2-bar section (D, 32 steps): a section asked for waits for D's end (no fill; with CC 21: the fill to the end).
     * The song written again with D of 32 steps and loaded again (stopped: cued, A in the drum track, the tempo its own) */
#define NEXT_BAR() advance(bar - (now - t0) % bar + CTL)   /* just past the next bar line */
    build_song(32);
    pc(16, 0); advance(CTL); sng_poll();
    assert(sng_cur == 0 && !song.playing && song.g[G_BPM] == 100 && sng_bars(3) == 2u && sng_bars(0) == 1u);
    cc(16, 20, 3); advance(CTL * 3u);                      /* D from stopped */
    assert(song.playing && live_sec == 3 && live_bar == 0);
    advance(bar / 4u);
    cc(16, 20, 0); advance(CTL * 2u);                      /* A asked for in D's first bar: cued, no fill yet */
    assert(live_req == 0 && pedal_at_end && !pedal_fill && !fill_now);
    NEXT_BAR();                                            /* D's second bar, its last: no fill of its own */
    assert(live_sec == 3 && live_req == 0 && !fill_now);
    NEXT_BAR();                                            /* D's end: A */
    assert(live_sec == 0 && live_req == -1 && !fill_now && !pedal_at_end);
    assert(since_start() >= 2u * bar && since_start() < 2u * bar + CTL);
    printf("pedal: a section waits for the 2-bar section's end, no fill (%u) PASS\n", since_start());
    /* asked for during the last bar: the section on the bar after (as a 1-bar section) */
    cc(16, 20, 3); NEXT_BAR();                             /* A (1 bar) -> D on the next bar */
    assert(live_sec == 3 && live_bar == 0);
    NEXT_BAR();                                            /* D's last bar */
    advance(bar / 4u);
    {
        uint32_t jD = jumped;
        cc(16, 20, 1); advance(CTL * 2u);
        assert(live_req == 1 && !fill_now && pedal_at_end);
        NEXT_BAR();
        assert(live_sec == 1 && !fill_now && jumped - jD >= 2u * bar && jumped - jD < 2u * bar + CTL);
    }
    printf("pedal: asked for in the last bar: the section on the bar PASS\n");
    /* CC 27 does not wait for the section's end: the section on the next bar */
    cc(16, 20, 3); NEXT_BAR();                             /* B (1 bar) -> D */
    assert(live_sec == 3 && live_bar == 0);
    advance(bar / 4u);
    cc(16, 27, 0); advance(CTL * 2u);
    assert(live_req == 0 && !fill_now && !pedal_at_end);
    NEXT_BAR();
    assert(live_sec == 0 && !fill_now && live_req == -1);   /* (D's first bar only: A) */
    NEXT_BAR();
    assert(live_sec == 0 && !fill_now);
    printf("pedal: CC 27 does not wait for the section's end PASS\n");
    /* the ending with no outro: D plays to its end, then the stop */
    cc(16, 20, 3); NEXT_BAR();
    assert(live_sec == 3 && live_bar == 0);
    advance(bar / 4u);
    cc(16, 22, 9); advance(CTL * 2u);
    assert(pedal_end_bars == 2u && pedal_at_end && !fill_now && live_req == -1);
    NEXT_BAR();
    assert(song.playing && live_sec == 3 && !fill_now);
    NEXT_BAR();
    assert(!song.playing);
    printf("pedal: the ending with no outro waits for the section's end PASS\n");
    /* CC 21 and CC 20 sent together (a footswitch's two messages, either order): the fill, the change on the bar after
     * it (an arranger's AUTO FILL IN). D has no fill bar of its own: fill mode to D's end (2026-10-17), its second bar
     * the fill too, A at D's end (before, the fill to the bar's end and A on the next bar) */
    {
        uint32_t order;
        for (order = 0; order < 2u; order++) {
            cc(16, 20, 3); advance(CTL * 3u);              /* D (2 bars) from stopped */
            advance(bar / 4u);
            if (order) { cc(16, 20, 0); cc(16, 21, 0); } else { cc(16, 21, 0); cc(16, 20, 0); }
            advance(CTL * 2u);
            assert(fill_now && !pedal_at_end && live_req == 0 && pedal_fill_bars == 2u);
            NEXT_BAR();
            assert(live_sec == 3 && fill_now && pedal_fill && live_req == 0 && live_bar == 1);   /* D's second bar, the fill */
            NEXT_BAR();
            assert(live_sec == 0 && !fill_now && !pedal_fill && live_bar == 0);   /* A at D's end, the fill over */
            cc(16, 23, 0); advance(CTL * 2u);
        }
        /* in the bar's last beat: the next bar the fill (whole), then the change */
        cc(16, 20, 3); advance(CTL * 3u);
        advance(3u * bar / 4u + CTL * 2u);                 /* D's first bar, its last beat */
        cc(16, 21, 0); cc(16, 20, 0); advance(CTL * 2u);
        assert(!fill_now && pedal_fill_wait && live_req == 0 && !pedal_at_end);
        NEXT_BAR();
        assert(live_sec == 3 && fill_now && pedal_fill && live_req == 0);   /* D's second bar, the fill */
        NEXT_BAR();
        assert(live_sec == 0 && !fill_now && !pedal_fill);   /* then A */
        cc(16, 23, 0); advance(CTL * 2u);
        /* a section cued first (at D's end), the fill asked for later: the change comes with the fill's end (here D's
         * end as well: no fill bar) */
        cc(16, 20, 3); advance(CTL * 3u);
        advance(bar / 4u);
        cc(16, 20, 0); advance(CTL * 2u);
        assert(live_req == 0 && pedal_at_end && !fill_now);
        advance(bar / 4u);
        cc(16, 21, 0); advance(CTL * 2u);
        assert(live_req == 0 && !pedal_at_end && fill_now);
        NEXT_BAR();
        assert(live_sec == 3 && fill_now && live_req == 0);   /* D's second bar, the fill */
        NEXT_BAR();
        assert(live_sec == 0 && !fill_now);                /* A at D's end */
        cc(16, 23, 0); advance(CTL * 2u);
        /* CC 27 with a fill (asked 2026-11-11: "the section transition takes precedence over the fill, and the fill
         * does not play"; until then the change came on the bar after the fill, as CC 20's): a fill playing plays out
         * its bar and A comes on the next bar line, the fill's second bar never (2026-11-22; until then the fill was
         * dropped on the spot and the pattern came back for the rest of the bar: "it stops playing the fill and it
         * plays the main pattern instead before the transition"); a fill asked for meanwhile is ignored; sent first,
         * the fills asked for after it are ignored; on one switch, either order, no fill */
        cc(16, 20, 3); advance(CTL * 3u);
        advance(bar / 4u);
        cc(16, 21, 0); advance(CTL * 2u);
        assert(fill_now && pedal_fill && pedal_fill_bars == 2u);
        advance(bar / 4u);                                 /* a beat into the fill */
        cc(16, 27, 0); advance(CTL * 2u);
        assert(live_req == 0 && !pedal_at_end && fill_now && pedal_fill && pedal_fill_bars == 1u && !pedal_fill_wait &&
               pedal_nextbar);
        cc(16, 21, 0); cc(16, 21, 1); cc(16, 21, 2); advance(CTL * 2u);   /* a fill asked for meanwhile: ignored */
        assert(fill_now && pedal_fill_bars == 1u && !pedal_fill_wait);
        advance(bar / 4u);
        assert(fill_now && pedal_fill);                    /* the fill still, to the bar line */
        NEXT_BAR();
        assert(live_sec == 0 && !fill_now && !pedal_fill && !pedal_nextbar && live_bar == 0);   /* A on the next bar:
                                                            * D's second bar, the fill's, never comes */
        cc(16, 23, 0); advance(CTL * 2u);
        /* a fill from its bar line (CC 21 value 1), CC 27 right after it: heard, so out to the bar line */
        cc(16, 20, 3); advance(CTL * 3u);
        advance(bar / 4u);
        cc(16, 21, 1); advance(CTL * 2u);
        assert(pedal_fill_wait == 1u && !pedal_fill);
        NEXT_BAR();
        assert(fill_now && pedal_fill && pedal_fill_bars == 1u && live_bar == 1);   /* D's second bar, the fill */
        cc(16, 27, 0); advance(CTL * 2u);
        assert(live_req == 0 && fill_now && pedal_fill && pedal_fill_bars == 1u);
        advance(bar / 2u);
        assert(fill_now && pedal_fill);
        NEXT_BAR();
        assert(live_sec == 0 && !fill_now && !pedal_fill && live_bar == 0);
        cc(16, 23, 0); advance(CTL * 2u);
        cc(16, 20, 3); advance(CTL * 3u);
        advance(bar / 4u);
        cc(16, 27, 0); advance(CTL * 2u);
        cc(16, 21, 0); advance(CTL * 2u);                  /* the fill now: ignored */
        assert(live_req == 0 && !pedal_at_end && !fill_now && !pedal_fill && !pedal_fill_wait);
        cc(16, 21, 1); cc(16, 21, 2); advance(CTL * 2u);   /* the next bar, at the end: ignored too */
        assert(!pedal_fill && !pedal_fill_wait && !fill_now);
        NEXT_BAR();
        assert(live_sec == 0 && !fill_now && !pedal_fill);
        cc(16, 23, 0); advance(CTL * 2u);
        for (order = 0; order < 4u; order++) {             /* one switch, either order: the fill on the next bar (value 1)
                                                            * or from now (value 0, the same instant as the CC 27: dropped
                                                            * unheard, pedal_nextbar_take) */
            uint32_t v = order >> 1;
            cc(16, 20, 3); advance(CTL * 3u);
            advance(bar / 4u);
            if (order & 1u) { cc(16, 27, 0); cc(16, 21, v); } else { cc(16, 21, v); cc(16, 27, 0); }
            advance(CTL * 2u);
            assert(live_req == 0 && !pedal_at_end && !fill_now && !pedal_fill && !pedal_fill_wait);
            NEXT_BAR();
            assert(live_sec == 0 && !fill_now && !pedal_fill && live_bar == 0);
            cc(16, 23, 0); advance(CTL * 2u);
        }
    }
    printf("pedal: CC 21 with CC 20 (either order, before or after): the fill, the change on the bar after it; with CC 27: the change on the next bar, a fill playing out to it, one with it unheard PASS\n");
    /* the ending with the outro A: after D's end (no fill), A once, the stop */
    cc(16, 20, 3); advance(CTL * 3u);                      /* D from stopped */
    advance(bar / 4u);
    cc(16, 22, 0); advance(CTL * 2u);
    assert(live_req == 0 && pedal_end_req == 1u && pedal_at_end && !fill_now);
    NEXT_BAR();
    assert(live_sec == 3 && !fill_now);
    NEXT_BAR();
    assert(live_sec == 0 && pedal_end_bars == 1u && !fill_now && song.playing);
    NEXT_BAR();
    assert(!song.playing);
    printf("pedal: the ending with an outro waits for the section's end PASS\n");
    /* CC 21 in the 2-bar D (no fill bar of its own): fill mode from the press to D's end (2026-10-17): asked in its
     * first bar, both bars; in its last, the rest of it; then D on from its top, its bar count with it (no restart;
     * before, the rest of the bar and the pattern from its top, as a fill bar still does) */
    cc(16, 20, 3); advance(CTL * 3u);                      /* D from stopped */
    advance(bar / 4u);
    cc(16, 21, 0); advance(CTL * 2u);
    assert(fill_now && pedal_fill && pedal_fill_bars == 2u && live_sec == 3 && live_bar == 0);
    NEXT_BAR();
    assert(fill_now && pedal_fill && pedal_fill_bars == 1u && live_bar == 1);   /* D's second bar, the fill still */
    NEXT_BAR();
    assert(!fill_now && !pedal_fill && live_sec == 3 && live_bar == 2 && TDRUM->seq_idx < 2u);   /* over at D's end: D
                                                            * on from its top, its count on */
    NEXT_BAR();
    assert(!fill_now && live_bar == 3);                    /* D's last bar */
    advance(bar / 4u);
    cc(16, 21, 0); advance(CTL * 2u);
    assert(fill_now && pedal_fill && pedal_fill_bars == 1u && live_bar == 3);   /* the rest of it */
    NEXT_BAR();
    assert(!fill_now && live_sec == 3 && live_bar == 4 && song.playing);
    /* the ending with no outro, asked for before a fill: the stop at the fill's end (D's end here) */
    advance(bar / 4u);
    cc(16, 22, 9); advance(CTL * 2u);
    assert(pedal_end_bars == 6u && pedal_at_end && !fill_now);
    cc(16, 21, 0); advance(CTL * 2u);
    assert(fill_now && pedal_end_bars);
    NEXT_BAR();
    assert(song.playing && fill_now);
    NEXT_BAR();
    assert(!song.playing);
    /* ..and asked for during a fill: the same */
    cc(16, 20, 3); advance(CTL * 3u);
    advance(bar / 4u);
    cc(16, 21, 0); advance(CTL * 2u);
    cc(16, 22, 9); advance(CTL * 2u);
    assert(fill_now && pedal_end_bars);
    NEXT_BAR();
    assert(song.playing && fill_now);
    NEXT_BAR();
    assert(!song.playing);
    /* the ending with the outro A, asked for with a fill: A after the fill (D's end), once, then the stop */
    cc(16, 20, 3); advance(CTL * 3u);
    advance(bar / 4u);
    cc(16, 21, 0); cc(16, 22, 0); advance(CTL * 2u);
    assert(fill_now && live_req == 0 && pedal_end_req == 1u && !pedal_at_end);
    NEXT_BAR();
    assert(live_sec == 3 && fill_now && live_req == 0);
    NEXT_BAR();
    assert(live_sec == 0 && !fill_now && pedal_end_bars == 1u && song.playing);
    NEXT_BAR();
    assert(!song.playing);
    printf("pedal: the fill in a 2-bar section with no fill bar: to its end, no restart; an ending or an outro after it PASS\n");

    /* LIVE's keys (ui_drummer.c): a section with no fill of its own, on the next bar (PS_BAR) or when the one playing
     * ends (PS_END); a fill asked for first (CC 21) goes on into the change */
    {
        uint32_t k, filled = 0, t;
        cc(16, 20, 3); advance(CTL * 3u);                  /* D from stopped */
        advance(bar / 4u);
        t = now;
        pedal_section(0, PS_BAR);
        for (k = 0; k < 2u * bar / CTL && live_sec == 3; k++) { advance(CTL); filled |= fill_now; }
        assert(live_sec == 0 && !filled && now - t < bar && since_start() % bar < 2u * CTL);   /* the next bar: A */
        advance(bar / 4u);
        pedal_section(3, PS_END);
        assert(pedal_at_end && !pedal_fill && live_req == 3);
        for (k = 0; k < 16u * bar / CTL && live_sec == 0; k++) { advance(CTL); filled |= fill_now; }
        assert(live_sec == 3 && !filled && since_start() % bar < 2u * CTL && live_bar == 0);   /* A played out: D, no fill */
        advance(bar / 4u);
        cc(16, 21, 0); advance(CTL * 2u);
        pedal_section(0, PS_END);
        assert(fill_now && !pedal_at_end && live_req == 0);
        for (k = 0; k < 16u * bar / CTL && live_sec == 3; k++) { advance(CTL); assert(fill_now || live_sec != 3); }
        assert(live_sec == 0 && since_start() % bar < 2u * CTL);   /* the fill to D's end, then A */
        pedal_section(0, PS_END); advance(CTL * 2u);
        assert(live_req < 0 && !pedal_fill);              /* the section playing again: nothing, no fill */
        cc(16, 23, 0); advance(CTL * 2u);
    }
    printf("pedal: LIVE's keys: a section on the next bar or at the end with no fill; a fill first goes into it PASS\n");

    /* the ending asked for while its outro plays already (nothing cued): the outro plays to its end, then the stop */
    cc(16, 20, 3); advance(CTL * 3u);                      /* D (2 bars) from stopped */
    advance(bar / 4u);
    cc(16, 22, 3); advance(CTL * 2u);                      /* the outro: D, the one playing */
    assert(live_req == -1 && pedal_at_end && pedal_end_bars == 2u && song.playing);
    NEXT_BAR();
    assert(song.playing && live_sec == 3);                 /* D's last bar */
    NEXT_BAR();
    assert(!song.playing);                                 /* D's end: the stop */
    printf("pedal: the ending while its outro plays: the outro to its end, then the stop PASS\n");
    return 0;
}
