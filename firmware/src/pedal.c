/* SPDX-License-Identifier: GPL-3.0-only */
/* fm1-drummer: a pedalboard drives the song over MIDI (the TRS jack or USB, the same queue).
 * Commands on the pedal channel (pedal.ch: 1..16, 0 = off, 17 = any channel):
 *
 *   A section change brings no fill of its own (asked 2026-10-14): a fill is CC 21's, and a footswitch that
 *   wants a fill into the change sends CC 21 with its CC 20 (either order: the fill to the bar's end, the
 *   change on the bar after it, as an arranger's AUTO FILL IN). Not with CC 27: the next bar is the change's,
 *   a fill with it does not play (2026-11-11); a fill already playing ends there (2026-11-22).
 *   CC 20 n    go to section n (0..15, the song's) when the section playing ends: it plays its pattern out (its
 *              bars, from where it started); a one-bar section: the next bar. Stopped: start the loop with
 *              it. The section already playing asked for again (nothing else cued): nothing; with an
 *              ending pending it cancels the ending. A fill pending (asked before or after): on the bar
 *              after the fill instead
 *   CC 27 n    now: on the next bar, without waiting for the section's end, no fill of its own. The change wins
 *              the bar line (asked 2026-11-11: "the section transition takes precedence over the fill, and the
 *              fill does not play"; until then the change waited for the fill's end, as CC 20's): a fill
 *              pending is dropped, one sent with it (one switch, either order) never plays, and a fill asked for
 *              while it waits is ignored. A fill already playing plays out its bar and ends at that bar line,
 *              its bars after it gone (2026-11-22; until then it was dropped on the spot and the pattern came
 *              back for the rest of the bar: "it stops playing the fill and it plays the main pattern instead
 *              before the transition")
 *   CC 21 v    the fill, as an arranger's fill-in (2026-10-15, before: to the pattern's end): from now to
 *              the end of this bar (the FILL ONLY hits in, the NO FILL hits out; a section's fill bar of
 *              its own instead of the pattern's, its step i at the bar's step i, so the phrase is cut from
 *              the front), then the pattern again from its top on the next bar, or the section asked for.
 *              Asked for in the bar's last beat: the whole next bar is the fill (too late for less than a
 *              beat of it); in the last beat of a fill, the next bar is a fill too, straight on. A fill bar
 *              of more than one bar ends on the bar line that many bars on. Value 1 (asked 2026-10-16, for
 *              a fill bar that leads off its bar: its hits in its first beat, which the cut from the front
 *              never plays): the whole next bar, from anywhere in this one; playing a fill, the next bar a
 *              fill too, straight on. Value 2 (2026-11-08; after the end since 2026-11-09): the fill after the
 *              section's end: the section plays through, its fill bar of its own after its last bar, whole, then
 *              the pattern from its top or the section asked for; a section with no fill bar of its own (its fill
 *              in its marks): as value 1, the whole next bar (asked 2026-11-09). Any other value: from now, as above. SLOOP's fill-next-bar (fill_arm, the GLO layer's, gone) is not touched
 *   CC 22 n    ending: when the section playing ends (as CC 20; a fill pending: after it), section n (the
 *              outro) once, for the bars its longest pattern takes, then stop on the bar. n out of range or
 *              empty: the song's flagged outro; with none, the section cued, if one is, in the manner it was
 *              cued (on the next bar for a CC 27: one switch sending CC 27 n and CC 22 127 jumps to n and ends
 *              with it; 2026-11-22, until then the ending won and the section was dropped); with none the
 *              section playing ends, then stop (a fill pending: the stop after it). The outro cued already
 *              (CC 27 n first, or CC 22 n then CC 27 n): its manner kept, the ending with it. The outro
 *              playing already (nothing cued): it plays to its end, then stop.
 *   CC 28 n    the break (2026-10-18): section n through its break, the bars written to play before its pattern (sng.c),
 *              when the section playing ends, as CC 20 (a fill pending: after it, so one switch sends the fill and
 *              the break); the section playing too (it comes in again, through its break). n not a section (127):
 *              the section playing's (stopped: the one cued, else the first). No break written: its entry; neither:
 *              a bar of rest. Stopped: the loop starts with it. CC 20, 24, 25, 27 and 22 bring a section in
 *              through its entry, if it has one (from another section or from stopped; the section playing asked
 *              for again stays a no-op, so a switch sending a fill and its own section plays the fill alone)
 *   CC 23      stop now
 *   CC 24      next section (empty ones skipped, wraps), as CC 20; stopped: the first one
 *   CC 25      previous section; stopped: the last one
 *   CC 26      tap tempo
 *   CC 29      the go (2026-11-28): a song with an arrangement (sng.c, arr_* below) moves on to its next entry at the
 *              section's end, held or not, its way into it as written; stopped: the arrangement from its top. A song
 *              without one: as CC 24
 *
 * The count-in (pedal.count, a setting kept with the channel: 0 off, 1 or 2 bars): a section asked for
 * while stopped first clicks that many bars at the tempo (the metronome's voice, the first beat of each
 * bar accented), then the loop starts with the section; CC 23 cancels it, another section command only
 * changes what starts. Playing, nothing changes: sections land on the bar as before.
 *   PC n       load a song: 0..15 the user's slots 1..16, 16..31 the factory grooves 1..16; stopped, its tempo
 *              and kit now and its first section cued; playing, with the next section. n >= 32: no song
 *              (sng.c): the drum track's pattern loops, there are no sections (SLOOP's A..D went 2026-10-27)
 *
 * A fill is SLOOP's: the steps marked FILL ONLY play, the NO FILL steps rest; a pattern with no
 * conditions plays as usual through a fill. The value of CC 23..26 does not matter. Section and
 * ending commands are absolute, so a footswitch that sends its message on every press (both presses
 * of a toggle) does no harm; next / previous / tap count presses. A section asked for cancels an
 * ending asked for before.
 *
 * Called from events_block (the audio ISR) between two blocks, so it only sets what the sequencer
 * applies itself on the bar: live_req, pedal_fill / pedal_at_end / pedal_end_* (seq.c live_block) and
 * transport_req (the next block). Included from seq.c after the live section code (FELUCCA_DRUMMER). */
#define PEDAL_CC_SECTION 20u
#define PEDAL_CC_FILL    21u
#define PEDAL_CC_ENDING  22u
#define PEDAL_CC_STOP    23u
#define PEDAL_CC_NEXT    24u
#define PEDAL_CC_PREV    25u
#define PEDAL_CC_TAP     26u
#define PEDAL_CC_SECTION_NOW 27u
#define PEDAL_CC_BREAK   28u
#define PEDAL_CC_GO      29u
#define PEDAL_CH_OMNI    17u
#ifndef PEDAL_CH_DEFAULT
#define PEDAL_CH_DEFAULT 16u
#endif

#define PEDAL_COUNT_MAX  2u                       /* bars of count-in, at most */

static struct {
    uint8_t ch;                                   /* the pedal channel, 1..16; 0 off; 17 omni */
    uint8_t count;                                /* the count-in: bars of clicks before a start from stopped (0: none) */
    uint8_t tap_n;
    uint32_t clock;                               /* samples rendered (the tap clock, playing or not) */
    uint32_t tap[4];
} pedal = {PEDAL_CH_DEFAULT, 0, 0, 0, {0, 0, 0, 0}};

static volatile uint32_t pedal_seen_ms;        /* fm1_ms of the last message on the pedal channel */

static void pedal_elapse(uint32_t n) { pedal.clock += n; }

static int pedal_listens(uint32_t ch)            /* ch: 0..15 as on the wire */
{
    return pedal.ch == PEDAL_CH_OMNI || (pedal.ch && ch + 1u == (uint32_t)pedal.ch);
}

/* the sections the pedal plays: the song's (sng.c); none without a song (JAM's A..D gone 2026-10-27) */
static uint32_t pedal_nsec(void) { return SNG_SECTIONS; }
static uint32_t pedal_ready(void) { return sng_cur >= 0 ? sng_ready() : 0u; }
static uint32_t pedal_bars(uint32_t s) { return sng_bars(s); }
static int pedal_section_ok(uint32_t s)
{
    return s < pedal_nsec() && ((pedal_ready() >> s) & 1u) != 0u;
}
static void pedal_name(uint32_t s, char *out)    /* the section's name for the screen: the song's */
{
    sng_name(s, out);
}

/* CC 21: the fill. A section with a fill bar of its own: the fill bar whole, from the next bar line, the pattern again
 * from its top after it (live_block), or the section asked for meanwhile, which waits for the fill's end instead of
 * the pattern's. Past the section's end when fewer bars are left than it has (2026-10-30, option A of two the user
 * weighed: a fill bar is a block placed by ear, like a section; a fill that belongs at a place in the phrase, or on
 * part of a bar, is merged into the pattern as marks. From 2026-10-15 it was an arranger's fill-in from the press to
 * the bar line, cut from the front, and from 2026-10-20 a fill of several bars ended on the section's last bar line,
 * waiting or cut, which lost a two-bar fill asked in the last bar). A section without one (its fill in its marks and
 * conditions, or none at all; 2026-10-17): fill mode from now to the section's end (fill_bars_from), the marks heard
 * where they sit, the pattern on from its top with no restart, the section asked for at that end; asked for in the
 * bar's last beat (as Yamaha's last beat; the BeatBuddy's last half beat): the whole next bar (in the section's last
 * bar: the whole next cycle). A fill playing asked for again: nothing new (it ends at its bar line), except in the
 * last beat of its last bar: then another one follows, straight on (asked 2026-10-16: a two-bar fill from two presses).
 * next (CC 21 value 1; LIVE's black keys and SEL with OCT+ held; asked 2026-10-16 for a fill bar whose hits lead off
 * the bar): as asked in the last beat, from anywhere in this one; with a fill bar of its own the same as a plain
 * press since 2026-10-30. The user has an Ampero patch a song, so the switch says which.
 * end (CC 21 value 2; asked 2026-11-08: "an option to play the fill after the section runs through"): the section
 * plays through to its end, then its fill bar of its own, whole, as extra bars, then the pattern from its top or the
 * section asked for: pedal_fill_wait counts the bar lines to the section's end (the pattern's bars left; an entry or
 * break playing: its bars left, then the pattern's), which live_block counts down; the fill starts there as a plain
 * press's would, and the restart after a fill bar puts the pattern at its top. Asked in the last bar: one bar line,
 * as a plain press. A section without one (its fill in its marks): as value 1, fill mode from the next bar line to the
 * section's end (the user, 2026-11-09: "if the section does not have fill bars ... CC 21 2 behaves the same as CC 21
 * 1"; a plain press, from now, until then). Until 2026-11-09 the fill bar sat on the section's last bars instead (the fill ending with the section);
 * the user: "the fill should happen after the section reaches its end, it seems it's replacing its last few bars" */
enum { PF_NOW, PF_NEXT, PF_END };
static void pedal_nextbar_take(void)              /* a change on the next bar (CC 27; LIVE's F#4, G#4, A#4 and OCT+ held;
                                                   * 2026-11-11): the change takes the bar line. A fill pending goes; one
                                                   * playing ends there, its bars after it gone (2026-11-22), unless it
                                                   * began within a 32nd, one switch sending CC 21 and CC 27 together:
                                                   * that one is dropped unheard, as asked 2026-11-11 */
{
    if (pedal_fill && clk_abs() - pedal_fill_at >= BEAT_U / 8u) {
        pedal_fill_bars = 1;                      /* heard already: out to the bar line, where the change lands */
    } else {
        pedal_fill = 0;
        pedal_fill_bars = 0;
    }
    pedal_fill_wait = 0;
    pedal_nextbar = 1;
}
static int pedal_nextbar_cued(void)              /* a change waits for the next bar line alone (CC 27): live_block
                                                   * lands it there; a fill asked for meanwhile is ignored */
{
    return pedal_nextbar && live_req >= 0;
}
static void pedal_fill_req(uint32_t mode)
{
    uint32_t b16 = meter_b16(clk_meter), beat = 16u / meter_den(clk_meter), at = clk_16th() % b16;
    if (!song.playing)
        return;
    if (pedal_nextbar_cued())
        return;                                   /* a change cued for the next bar (CC 27): it wins, no fill (2026-11-11) */
    if (mode == PF_END && fb_bars && !pedal_fill && !pedal_fill_wait) {
        uint32_t n = sng_cur >= 0 && live_sec >= 0 ? sng_bars((uint32_t)live_sec) : 1u;   /* the pattern's bars */
        uint32_t bar = live_bar == 0xFFFFFFFFu ? 0u : live_bar;
        uint32_t w = eb_bars ? eb_bars - bar % eb_bars + n : n - bar % n;   /* bar lines to the section's end: the entry's
                                                   * or break's left, then the pattern's (1 in the last bar) */
        pedal_fill_wait = (uint8_t)(w > 255u ? 255u : w);   /* (live_block counts them down, the fill bar from there) */
        if (live_req >= 0)
            pedal_at_end = 0;                     /* a section cued: on the bar after the fill */
        pedal_say(PU_FILL, "END");                /* (the toast: FILL AT THE END, ui_draw.c) */
        return;
    }
    if (mode != PF_NOW)
        at = b16 - 1u;                            /* as asked in the bar's last beat (value 2 without a fill bar of its
                                                   * own, or in a fill: as value 1; 2026-11-09) */
    if (!pedal_fill && !pedal_fill_wait) {
        if (fb_bars || at + beat >= b16) {        /* a fill bar of its own: whole, from the next bar line; none, in the
                                                   * bar's last beat: the next bar, whole */
            pedal_fill_wait = 1;
        } else {
            eb_cut();                             /* (an entry or break playing: the fill cuts it) */
            pedal_fill = 1;
            pedal_fill_bars = (uint8_t)fill_bars_from(live_bar);
            pedal_fill_at = clk_abs();            /* (a CC 27 with it drops it; later, it ends at the bar line) */
        }
    } else if (pedal_fill && pedal_fill_bars <= 1u && at + beat >= b16) {
        pedal_fill_wait = 1;                      /* the fill's last beat: another one next bar (live_block chains it) */
    }
    if (live_req >= 0)
        pedal_at_end = 0;                         /* a section cued: on the bar after the fill (live_block) */
    pedal_say(PU_FILL, "");
}

/* how a section comes in, with no fill of its own: when the section playing ends (CC 20, 24, 25, 22; LIVE's white
 * keys 1..16, ENV, LFO) or on the next bar (CC 27; LIVE's white keys with OCT+ held) */
enum { PS_END, PS_BAR };
/* section s: how (PS_*), through its break (brk: CC 28) or its entry; stopped: the loop starts with it on its bar 0
 * (seq_start resets the bar count, live_block then applies the request at once). An empty section (no song: every
 * one) is ignored. */
static void pedal_section_to(uint32_t s, uint32_t how, uint32_t brk)
{
    if (!pedal_section_ok(s))
        return;
    if (song.playing && live_req < 0 && (int32_t)s == live_sec && !pedal_end_req && !pedal_end_bars && !brk &&
        !sng_pending())                           /* (a song just loaded waits for a section: its own, not this one's) */
        return;                                   /* the section playing, asked for again: it plays already */
    if (!((int32_t)s == live_req && pedal_end_req)) {   /* an ending asked for before: the section wins (its outro asked
                                                   * for again: still the ending, in this manner; 2026-11-22) */
        pedal_end_req = 0;
        pedal_end_bars = 0;
        pedal_end_eb = 0;
    }
    live_req = (int8_t)s;
    live_req_brk = (uint8_t)brk;                  /* (the last asked for wins: its break or not) */
    if (!song.playing) {
        char b[13];
        pedal_fill = 0;
        sng_tempo(s);                             /* its own tempo now, or the song's back: the count-in clicks at it,
                                                   * LIVE shows it (2026-11-07) */
        pedal_name(s, b);
        str_cpy(sng_ui_next, b, sizeof sng_ui_next);   /* (the screen: cued, in amber, until it starts) */
        if (pedal.count && !ci_on && !mclk_on()) {   /* the count-in: the clicks, the start after them
                                                   * (events_block; not with a MIDI clock master) */
            ci_meter = (uint8_t)sng_meter(s);     /* (the section's meter: its bars of clicks) */
            ci_pedal = (uint8_t)(meter_num(ci_meter) * (uint32_t)pedal.count);
            ci_on = 1;
            ci_u = 0;
            ci_beat = 0;
            click_on(1);
            pedal_say(PU_COUNT, b);
        } else if (!ci_pedal) {
            transport_req = 1;
        }                                         /* (a count-in running: it starts the section now cued) */
        return;
    }
    if (how == PS_BAR)
        pedal_nextbar_take();                     /* the next bar is the change's: a fill pending goes, one playing ends
                                                   * there (2026-11-11, 2026-11-22) */
    else
        pedal_nextbar = 0;                        /* (a CC 20 after a CC 27: the last asked for wins, fills with it) */
    pedal_at_end = (uint8_t)(how == PS_END && !pedal_fill && !pedal_fill_wait);   /* (a fill pending: this lands on the
                                                   * bar after it, live_block) */
    {
        char b[13];
        pedal_name(s, b);
        pedal_say(brk ? PU_BREAK : PU_NEXT, b);
        str_cpy(sng_ui_next, b, sizeof sng_ui_next);   /* (shown until it starts) */
    }
}
static void pedal_section(uint32_t s, uint32_t how) { pedal_section_to(s, how, 0); }

/* CC 28: section s through its break; s not a section: the section playing's (stopped: the one cued, else the
 * first ready) */
static void pedal_break(uint32_t s)
{
    if (!pedal_section_ok(s)) {
        uint32_t ready = pedal_ready();
        s = song.playing && live_sec >= 0 ? (uint32_t)live_sec : live_req >= 0 ? (uint32_t)live_req :
            live_sec >= 0 && ((ready >> live_sec) & 1u) ? (uint32_t)live_sec : ready ? (uint32_t)__builtin_ctz(ready) : 0u;
    }
    pedal_section_to(s, PS_END, 1);
}

static void pedal_step(int dir, uint32_t how)     /* the next / previous ready section, wrapping; how: PS_* */
{
    uint32_t ready = pedal_ready(), n = pedal_nsec(), i, s;
    if (!ready)
        return;
    s = live_req >= 0 ? (uint32_t)live_req : song.playing && live_sec >= 0 ? (uint32_t)live_sec :
        dir > 0 ? n - 1u : 0u;                    /* stopped (nothing cued): next = the first, previous = the last */
    for (i = 0; i < n; i++) {
        s = (s + n + (uint32_t)dir) % n;
        if ((ready >> s) & 1u) {
            pedal_section(s, how);
            return;
        }
    }
}

/* the ending: the outro s once (its bars: sng_bars), then stop;
 * no outro, or the outro playing already: the section playing ends, then stop */
static void pedal_ending(uint32_t s)
{
    if (!song.playing)
        return;
    if (!pedal_section_ok(s) && sng_cur >= 0)
        s = sng_outro();                          /* the song's own outro, if one is flagged */
    if (!pedal_section_ok(s) && live_req >= 0)
        s = (uint32_t)live_req;                   /* none flagged, a section cued: it is the ending's (2026-11-22, asked:
                                                   * a switch sending CC 27 n and CC 22 127 to jump from a solo to the
                                                   * outro, "both a transition mid section (cc27) and playing the
                                                   * ending"; until then the ending won and the section was dropped) */
    if (pedal_section_ok(s) && !(live_req < 0 && (int32_t)s == live_sec)) {   /* (the outro playing already, nothing
                                                   * cued: as no outro below, it plays out, then the stop) */
        char b[13];
        if ((int32_t)s != live_req)
            pedal_section(s, PS_END);             /* (cued already: in its manner, the next bar for a CC 27) */
        pedal_end_req = (uint8_t)pedal_bars(s);
        pedal_name(s, b);
        pedal_say(PU_ENDING, b);
    } else {
        pedal_say(PU_ENDING, "");
        str_cpy(sng_ui_next, "STOP", sizeof sng_ui_next);
        live_req = -1;                            /* (a section asked for before: the ending wins) */
        pedal_end_req = 0;
        {                                         /* the section playing ends, then the stop (a fill pending: the
                                                   * stop at its end, live_block) */
            uint32_t n = live_sec_bars();
            pedal_at_end = 1;
            pedal_end_bars = (live_bar / n + 1u) * n;
        }
    }
}

/* ---- the arrangement (asked 2026-11-28: "specify section repetition counts and section transitions, with the added
 * option of waiting for a transition request ... for long running improvisations, solos"). A song's order of entries
 * (sng.c SNG_H_ARR), each a section, its times (0: held) and its way into the next. The entry's last time through
 * (its count, or the cycle a go asked for) cues the next entry as CC 20 does, at the section's end, and its fill as the
 * way says: at the end (CC 21 value 2: its fill bar after its last bar; none of its own: fill mode in its last bar),
 * or from bar b (the fill starts on that bar line; a fill bar of more bars than are left runs past the end); the
 * change then lands after the fill, as CC 21 with CC 20. The last entry's end is the stop. The pedal keeps every
 * meaning: a section asked for (CC 20, 27, 24, 25, 28) lands as it does, and the arrangement follows from there (the
 * entry naming it next after the one playing, wrapping; none: the arrangement waits, -1); an ending (CC 22) or a
 * section cued by the pedal takes the place of the entry's own change. A fill already asked for is the way out (no
 * second fill). */
static void arr_reset(void)
{
    arr_pos = -1;
    arr_cyc = 0xFFu;
    arr_last = 0xFFu;
    arr_cued = 0;
    arr_same = 0;
    arr_seek = 0xFFu;
    arr_nocount = 0;
    arr_defer = 0;
}
static void arr_set(uint32_t j)                   /* entry j plays: its cycles from the next cycle start */
{
    uint32_t rep = sng_arr(j)[1];
    arr_pos = (int8_t)j;
    arr_cyc = 0xFFu;
    arr_last = (uint8_t)(rep ? rep - 1u : 0xFFu);
    arr_cued = 0;
    arr_same = 0;
    arr_seek = 0xFFu;
    arr_nocount = 0;
    arr_defer = 0;
}
static void arr_land(uint32_t s)                  /* section s landed: the entry naming it next after the one playing */
{
    uint32_t n = sng_narr(), i;
    for (i = 1; i <= n; i++) {
        uint32_t j = (uint32_t)((int32_t)arr_pos + (int32_t)i + (int32_t)n) % n;
        if ((sng_arr(j)[0] & 15u) == s) {
            arr_set(j);
            return;
        }
    }
    arr_reset();
}
static void arr_next_name(char *b)                /* the screen's word for what comes next: the next entry's section, STOP */
{
    if ((uint32_t)arr_pos + 1u < sng_narr())
        pedal_name(sng_arr((uint32_t)arr_pos + 1u)[0] & 15u, b);
    else
        str_cpy(b, "STOP", 13);
}
static void arr_cue(void);
/* a fill of the entry's on this time through (2026-11-30; at its top), as the section's own kind of fill has it (the
 * user: "either it's built into the section and replaces the original pattern bars, or it plays after"): its fill in
 * its marks (no fill bar of its own), fill mode from bar b (0: its last bar) to the time through's end, the bars
 * replaced; a fill bar of its own after the time through (b 0), extra bars, the pattern from its top after it (the next
 * time through), or inserted before bar b, the pattern going on from bar b after it (live_block, seq_seek_bar), the
 * time through longer by the fill's bars */
static void arr_fill_arm(uint32_t b)
{
    uint32_t n = live_sec_bars(), y;
    if (!fb_bars) {
        y = b && b - 1u < n ? b - 1u : n - 1u;
    } else if (!b) {
        pedal_fill_wait = (uint8_t)(n > 255u ? 255u : n);   /* (its bar lines to the end: there, the fill bar) */
        return;
    } else {
        y = b - 1u < n ? b - 1u : n - 1u;
        arr_seek = (uint8_t)y;
    }
    if (!y) {                                     /* from this bar line (the top): as live_block starts a waiting fill */
        pedal_fill = 1;
        pedal_fill_bars = (uint8_t)fill_bars_from(live_bar);
        pedal_fill_at = clk_abs() - BEAT_U;
    } else {
        pedal_fill_wait = (uint8_t)y;
    }
}
/* the entry's fill for this time through, if one names it (the repetition, or every Nth; the first that does). Not
 * with a fill asked for already */
static void arr_event(void)
{
    uint32_t r = (uint32_t)arr_cyc + 1u, i, ne = sng_nevt();
    if (pedal_fill || pedal_fill_wait || arr_seek != 0xFFu)
        return;
    for (i = 0; i < ne; i++) {
        const uint8_t *v = sng_evt(i);
        if (v[0] != (uint32_t)arr_pos || !v[1])
            continue;
        if ((v[2] & SNG_EV_EVERY) ? r % v[1] == 0u : r == v[1]) {
            arr_fill_arm(v[2] & 0x7Fu);
            return;
        }
    }
}
/* the entry's last cycle (mid: a go in the middle of it; else at its first bar line): its fill armed, the next entry
 * cued or the stop. A fill from a bar the cycle is past (or in, for a go): the next cycle is the last instead */
static void arr_final(uint32_t mid)
{
    const uint8_t *e = sng_arr((uint32_t)arr_pos);
    uint32_t n = live_sec_bars(), bar = live_bar == 0xFFFFFFFFu ? 0u : live_bar, c = bar % n, way = e[0] >> 4,
             f = 0xFFu;
    if (pedal_fill || pedal_fill_wait)
        way = SNG_AT_PLAIN;                       /* (a fill asked for already: it is the way out) */
    if (way == SNG_AT_FILLEND && !fb_bars)
        f = n - 1u;                               /* (no fill bar of its own: fill mode in its last bar) */
    else if (way == SNG_AT_FILLBAR)
        f = e[2] - 1u < n ? e[2] - 1u : n - 1u;
    if (f != 0xFFu && (c > f || (mid && c == f))) {
        char b[13];
        arr_last = (uint8_t)(arr_cyc + 1u);       /* too late for its fill: the next time through */
        arr_next_name(b);
        str_cpy(sng_ui_next, b, sizeof sng_ui_next);
        return;
    }
    if (way == SNG_AT_FILLEND && fb_bars) {
        pedal_fill_req(PF_END);                   /* its fill bar after its last bar */
    } else if (f == c) {                          /* the fill from this bar line (the cycle's first bar): as live_block
                                                   * starts a fill waiting for it */
        pedal_fill = 1;
        pedal_fill_bars = (uint8_t)fill_bars_from(bar);
        pedal_fill_at = clk_abs() - BEAT_U;
    } else if (f != 0xFFu) {
        pedal_fill_wait = (uint8_t)(f - c);       /* (live_block counts the bar lines down to it) */
    }
    arr_cued = 1;
    if (arr_seek != 0xFFu) {                      /* a fill of the entry's inserted in this time through: the change
                                                   * after the whole of it, the fill's bars added (arr_bar cues it) */
        char b[13];
        arr_defer = 1;
        arr_next_name(b);
        str_cpy(sng_ui_next, b, sizeof sng_ui_next);
        return;
    }
    arr_cue();
}
/* the entry's change cued: the next entry (the same section: taken at the next cycle start, no landing), or the stop */
static void arr_cue(void)
{
    uint32_t n = live_sec_bars(), bar = live_bar == 0xFFFFFFFFu ? 0u : live_bar;
    if ((uint32_t)arr_pos + 1u < sng_narr()) {
        uint32_t s = sng_arr((uint32_t)arr_pos + 1u)[0] & 15u;
        if ((int32_t)s == live_sec) {             /* the same section again: no landing, the entry taken at the next
                                                   * cycle start (after the fill) */
            char b[13];
            arr_same = 1;
            arr_next_name(b);
            str_cpy(sng_ui_next, b, sizeof sng_ui_next);
        } else {
            pedal_section(s, PS_END);             /* (a fill armed: on the bar after it) */
        }
    } else {                                      /* the last entry: its end is the stop (a fill: at the fill's end) */
        pedal_say(PU_ENDING, "");
        str_cpy(sng_ui_next, "STOP", sizeof sng_ui_next);
        pedal_at_end = (uint8_t)(!pedal_fill && !pedal_fill_wait);
        pedal_end_bars = (bar / n + 1u) * n;
    }
}
/* live_block, each bar line (after a landing, the ending, a fill's end): a section landed (landed >= 0: the entry
 * naming it), the cycles of the entry counted at its pattern's top (an entry or break playing, or a fill crossing
 * the top: not yet), and the last one's change cued */
static void arr_bar(int32_t landed)
{
    if (!sng_narr())
        return;
    if (landed >= 0)
        arr_land((uint32_t)landed);
    if (arr_defer && arr_pos >= 0 && !pedal_fill && !pedal_fill_wait && arr_seek == 0xFFu) {
        arr_defer = 0;                            /* the inserted fill over: the change at the section's end */
        arr_cue();
    }
    if (arr_pos < 0 || eb_bars || pedal_fill || live_bar % live_sec_bars())
        return;
    if (arr_nocount) {                            /* (the top after a fill inserted before bar 1: the same time) */
        arr_nocount = 0;
        return;
    }
    if (arr_same) {
        if (pedal_fill_wait)
            return;
        arr_set((uint32_t)arr_pos + 1u);          /* the next entry, its section playing on */
        sng_ui_next[0] = 0;
    } else if (arr_cued) {
        return;
    }
    if (arr_cyc != 0xFEu)
        arr_cyc++;                                /* (0xFF: the first) */
    {
        uint32_t last = arr_cyc == arr_last && arr_last != 0xFFu && live_req < 0 && !pedal_end_req && !pedal_end_bars;
        if (!last || (sng_arr((uint32_t)arr_pos)[0] >> 4) == SNG_AT_PLAIN)
            arr_event();                          /* its fill for this time (the last one's way, if a fill, instead) */
        if (last)
            arr_final(0);
    }
}
/* arrangement mode turned (HOME held, ui_drummer.c; the IRQ off). On: the arrangement from the section playing (its
 * entry, counted from its pattern's next top), or stopped, its first entry's section cued. Off: LIVE, what the
 * arrangement cued (the next entry, the stop) dropped; a fill it armed plays */
static void arr_mode_set(uint32_t on)
{
    if (!on) {
        if (arr_cued && !arr_same && live_req >= 0) {
            live_req = -1;                        /* (its cue: the section playing goes on looping) */
            pedal_at_end = 0;
            sng_ui_next[0] = 0;
        } else if (arr_cued && !arr_same && pedal_end_bars && !pedal_end_req) {
            pedal_end_bars = 0;                   /* (its stop, the last entry's) */
            pedal_at_end = 0;
            sng_ui_next[0] = 0;
        }
        if (arr_same)
            sng_ui_next[0] = 0;
        arr_mode = 0;
        arr_reset();
        return;
    }
    arr_mode = 1;
    arr_reset();
    if (!sng_narr())
        return;
    if (song.playing) {
        if (live_sec >= 0 && live_req < 0)
            arr_land((uint32_t)live_sec);
    } else if (live_req < 0 && !ci_pedal) {
        uint32_t f = sng_arr(0)[0] & 15u;
        if ((int32_t)f != live_sec) {
            sng_apply(f);                         /* (stopped: the main loop's, as sng_load) */
            live_sec = (int8_t)f;
        }
    }
}
/* CC 29, the go (2026-11-28): the entry playing ends at its section's end, held or not (its fill as its way says),
 * then the next entry. An entry or break playing: its pattern once, then on. Stopped: the arrangement from its first
 * entry (the count-in first, if set). A song with no arrangement: CC 24's next section */
static void pedal_go(void)
{
    if (!sng_narr()) {
        pedal_step(1, PS_END);
        return;
    }
    if (!song.playing || arr_pos < 0) {
        if (!song.playing)
            arr_reset();
        if (live_req < 0 || !song.playing)
            pedal_section(sng_arr(0)[0] & 15u, PS_END);
        return;
    }
    if (arr_cued || live_req >= 0 || pedal_end_req || pedal_end_bars)
        return;                                   /* (its change cued already, the pedal's own, an ending) */
    if (eb_bars || arr_cyc == 0xFFu) {
        arr_last = 0;                             /* its pattern once (counted at its top), then on */
        return;
    }
    arr_last = arr_cyc;
    arr_final(1);
}

static void pedal_tap(void)                       /* the beat from the last taps, on the sample clock */
{
    uint32_t now = pedal.clock, i, n, sum = 0;
    if (pedal.tap_n && now - pedal.tap[(pedal.tap_n - 1u) & 3u] > 2u * FS)
        pedal.tap_n = 0;                          /* a pause: a new count */
    pedal.tap[pedal.tap_n & 3u] = now;
    pedal.tap_n++;
    if (pedal.tap_n < 2u)
        return;
    n = pedal.tap_n - 1u > 3u ? 3u : pedal.tap_n - 1u;
    for (i = 0; i < n; i++)
        sum += pedal.tap[(pedal.tap_n - 1u - i) & 3u] - pedal.tap[(pedal.tap_n - 2u - i) & 3u];
    if (sum)
        song.g[G_BPM] = (int16_t)clamp((int32_t)((60u * FS * n + sum / 2u) / sum), 40, 240);
}

/* a pedal's control change (CC 20..29, value d2): from the MIDI in queue, or the song screen's keys (ui_drummer.c,
 * with the IRQ off) */
static void pedal_cc(uint32_t d1, uint32_t d2)
{
    switch (d1) {
    case PEDAL_CC_SECTION:         pedal_section(d2, PS_END); break;
    case PEDAL_CC_SECTION_NOW:     pedal_section(d2, PS_BAR); break;
    case PEDAL_CC_FILL:            pedal_fill_req(d2 == 1u ? PF_NEXT : d2 == 2u ? PF_END : PF_NOW); break;

    case PEDAL_CC_ENDING:          pedal_ending(d2); break;
    case PEDAL_CC_STOP:            transport_req = 2; pedal_say(PU_STOP, ""); break;
    case PEDAL_CC_NEXT:            pedal_step(1, PS_END); break;
    case PEDAL_CC_PREV:            pedal_step(-1, PS_END); break;
    case PEDAL_CC_TAP:             pedal_tap(); break;
    case PEDAL_CC_BREAK:           pedal_break(d2); break;
    case PEDAL_CC_GO:              pedal_go(); break;
    default: break;
    }
}

/* a control or program change on the pedal channel, from the MIDI in queue (events_block) */
static void pedal_msg(uint32_t st, uint32_t ch, uint32_t d1, uint32_t d2)
{
    if (!pedal_listens(ch))
        return;
    pedal_seen_ms = fm1_ms;                       /* (the LIVE screen's MIDI dot) */
    if (st == 0xC0u)                              /* PC: a song, 16..31 a groove (sng.c, loaded by the main loop) */
        sng_req = (uint8_t)(d1 < SNG_ALL ? d1 + 1u : 0xFFu);
    else if (st == 0xB0u)
        pedal_cc(d1, d2);
}
