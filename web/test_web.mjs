// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments
//
// Node checks of the web pages' JS (no browser, no hardware). Run from the repo root:
//   node web/test_web.mjs
// - editor.html: the protocol section (between PROTO-BEGIN/END) against its mock device, a v11 drums-only FM-1
//   (fm1-drummer: one track, no engine; the commands of SLOOP's synth side unanswered), live pushes, the drum lanes,
//   locks, nudges, fill conditions, backup / restore (SLOOP's objects left out), the drum kit and synth pages, the
//   songs and the player, its tab layout and ja/en strings, and the user-sample pipeline byte for byte against
//   tools/sampleio.py
// - fm1pkg.js: productOf and logicalImage on build/felucca.fwsc (skipped without a build)
// - fm1ota.js: a full install and an unplug during the write against a simulated FM-1

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { logicalImage, productOf } from "./fm1pkg.js";
import { Updater, pack7, unpack7, FM1_PORT } from "./fm1ota.js";

let failed = 0;
const ok = (cond, what) => { console.log(`${what.padEnd(64)} ${cond ? "ok" : "FAIL"}`); if (!cond) failed++; };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const PYTHON = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const py = (code, ...args) => execFileSync(PYTHON, ["-c", code, ...args], { maxBuffer: 1 << 26 });
const HERE = fileURLToPath(new URL(".", import.meta.url));

/* ------------------------------------------------------------ editor protocol --- */
const html = readFileSync(join(HERE, "editor.html"), "utf8");
const proto = html.slice(html.indexOf("/*PROTO-BEGIN*/"), html.indexOf("/*PROTO-END*/"));
const E = vm.runInNewContext(proto + `
;({ frame, unframe, parse, req, Link, parseWav, resample, normalize, rootFromName, buildSlot, makeMockDevice, CMD, PROTO, SMP,
   wavFile, zipStore, crc32, startWatch, fmtValue, F, DRUM_LANES, LV_NAMES, emptyDrum, lockable, MICRO, FC, fillGet, fillSet, pack7, unpack7,
   parseNote, backupCapture, backupRestore, backupObjects, b64enc, b64dec, BK, KIT, KIT_SONGS, kitOptions, kitPad, kitZones, kitLen, kitBytes,
   kitFit, kitSplit, kitLaneOf, kitPlace, zipRead, mockSettings, DSYN, DSYN_MOCK_NAMES, DSYN_MOCK_KITS, SetGate, bkProjFormat, bkProjOk,
   bkFwAtLeast, SNG, PLAY, SED, PEDALIN, PCLK, SET, BLEMIDI })`,
{ setTimeout, clearTimeout, setInterval, clearInterval, console, TextEncoder, TextDecoder, Blob, Response, DecompressionStream });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (x) => JSON.stringify(x);
/* a mock + Link pair; counts frames sent per cmd and timeouts reported */
function attachMock(opt, linkOpt = {}) {
  const m = E.makeMockDevice({ auto: false, ...opt });
  const inp = [...m.access.inputs.values()][0], out = [...m.access.outputs.values()][0];
  const sent = {}, ev = { timeouts: 0, unknown: [], pushes: [] };
  const link = new E.Link((d) => { sent[d[4]] = (sent[d[4]] || 0) + 1; out.send(d); }, {
    timeout: 300, onTimeout: () => ev.timeouts++, onUnknown: (f) => ev.unknown.push(f),
    onPush: (f) => ev.pushes.push({ ...f, pending: link.cur ? link.cur.cmd : 0 }), ...linkOpt });
  inp.onmidimessage = (e) => link.receive(e.data);
  const rq = (r, o) => link.request(r, o);
  return { m, link, rq, sent, ev, done: () => { link.close(); m.stop(); } };
}
/* a request expected to get no reply (the command is gone, or not for this one track) */
const noReply = (rq, r) => rq(r, { timeout: 60, retries: 0, quiet: true }).then(() => false, (e) => /^timeout/.test(e.message));
const fw = (f) => readFileSync(join(HERE, "../firmware/src/" + f), "utf8");

/* the device v11: INFO, the parameters, DUMP / SET, a sample, the commands that are gone (PROJECT among them) */
async function editorMock() {
  const C = E.CMD;
  const { rq, ev, done } = attachMock({});
  const info = E.parse[C.INFO](await rq(E.req.info()));
  ok(info.nengines === 0 && !info.engines.length && info.ntrk === 1 && info.proto === 12 && E.PROTO === 12 && info.pcount === 71 && info.gcount === 45
    && info.pe0 === 63 && info.nstep === 255, "editor: INFO v12: no engine, one track, protocol 12, 255 steps (71 / 45 / pe0 63)");
  let descs = 0;
  for (let i = 0; i < info.pcount; i++) if (E.parse[C.DESC](await rq(E.req.desc(0, i))).label) descs++;
  ok(descs === info.pcount, "editor: DESC for every parameter");
  {   /* the drum track's P_E0 is its kit, P_E1..P_E7 nothing (params.c e_desc / E_NONE); G_DRCH is "CH" */
    const pc = fw("params.c");
    const e = [];
    for (let i = 0; i < 8; i++) e.push(E.parse[C.DESC](await rq(E.req.desc(0, info.pe0 + i))));
    const ch = E.parse[C.DESC](await rq(E.req.desc(1, 24)));
    ok(e[0].label === "KIT" && e.slice(1).every((d) => d.label === "-" && d.min === 0 && d.max === 0) && ch.label === "CH" && ch.def === 10
      && /static const param_desc_t E_NONE = PD\("-", F_INT, 0, 0, 0\);/.test(pc) && /\[G_DRCH\] = PE\("CH", N_MCH, 10\)/.test(pc)
      && /is_drum\(t\) && id == P_E0 \? &DRUM_KIT_DESC : &E_NONE/.test(pc), "editor: KIT on P_E0, P_E1..7 nothing, the drums' channel CH (mock == params.c)");
  }
  const dump = E.parse[C.DUMP](await rq(E.req.dump()), info);
  ok(dump.engine === 0 && dump.preset === 0 && dump.p.length === info.pcount && dump.g.length === info.gcount && dump.p[info.pe0] === 5,
    "editor: DUMP (engine byte 0 = the number of engines: the drum track; kit 808)");
  const set = E.parse[C.SET](await rq(E.req.set(0, 50, 500)));
  const eng = E.parse[C.SET](await rq(E.req.set(1, 20, 3)));
  ok(set.value === 63 && eng.value === 0, "editor: SET clamps to the range; G_ENGSEL stays (no engine to change)");
  ok(C.PROJECT === undefined && await noReply(rq, [9, [2, 0]]) && !/case ED_PROJECT:/.test(fw("editor.c")) && /ED_PRESET, ED_PROJECT, ED_NAMES,/.test(fw("editor.c")),
    "editor: PROJECT (9) is gone with JAM (no reply; the number reserved in editor.c's enum)");
  /* sample upload as smpUpload() does it, into USR3; USR1 and USR2 hold the songs: refused (rc 4) */
  const s = Int16Array.from({ length: 3000 }, (_, i) => Math.round(8000 * Math.sin(i / 7)));
  const { hdr, data } = E.buildSlot("test", [{ s, root: 60 }]);
  let rc = E.parse[C.SMP_BEGIN](await rq(E.req.smpBegin(2), { timeout: 1000, retries: 0 })).rc;
  for (let off = 0; off < data.length && !rc; off += 256) {
    rc = E.parse[C.SMP_WRITE](await rq(E.req.smpWrite(2, E.SMP.DATA_OFF + off, data.subarray(off, off + 256)), { timeout: 1000 })).rc;
  }
  rc = rc || E.parse[C.SMP_END](await rq(E.req.smpEnd(2, hdr), { timeout: 2000, retries: 0 })).rc;
  const si = E.parse[C.SMP_INFO](await rq(E.req.smpInfo()));
  ok(rc === 0 && si.slots[2].zones === 1 && si.slots[2].name === "TEST", "editor: sample upload (CRC checked by the mock)");
  const u1 = [];
  for (const k of [0, 1])
    u1.push(E.parse[C.SMP_BEGIN](await rq(E.req.smpBegin(k))).rc, E.parse[C.SMP_ERASE](await rq(E.req.smpErase(k))).rc,
      E.parse[C.SMP_WRITE](await rq(E.req.smpWrite(k, 512, data.subarray(0, 256)))).rc);
  const ec = fw("editor.c");
  ok(js(E.SMP.SONGS) === js([0, 1]) && u1.join() === "4,4,4,4,4,4" && !si.slots[0].zones && !si.slots[1].zones && /#define SNG_SMP_TAKEN\(k\) \(\(k\) < 2u\)/.test(fw("seq.c"))
    && (ec.match(/if \(SNG_SMP_TAKEN\(a\[0\]\)\) \{/g) || []).length === 2, "editor: USR1 and USR2 (the songs' flash) refuse sound: rc 4 (editor.c), listed empty");
  /* PRESET 8, NAMES 10, UP_LIST..UP_ERASE 16..21, FM6_GET..FM6_ERASE 68..71: gone, no reply */
  const gone = [];
  for (const [cmd, args] of [[8, [0, 0]], [10, [0]], [16, [0, 16]], [17, [0]], [19, [0, 65, 0]], [20, [0]], [21, [0]], [68, [0, 0]], [70, []], [71, [0]]])
    gone.push(await noReply(rq, [cmd, args]));
  ok(gone.every(Boolean) && ev.timeouts === 0 && !("PRESET" in C) && !("NAMES" in C) && !("UP_LIST" in C) && !("FM6_GET" in C)
    && !E.req.preset && !E.req.names && !E.req.upList && !E.req.fm6Get, "editor: PRESET, NAMES, UP_*, FM6_*: no reply, none in the editor");
  /* a device that never answers */
  const dead = new E.Link(() => {}, { timeout: 30 });
  const err = await dead.request(E.req.info(), { retries: 1 }).then(() => null, (e) => e.message);
  ok(/^timeout/.test(err || ""), "editor: no reply -> timeout after the retries");
  {   /* a device that stops answering (2026-11-01): three misses in a row and nothing received for 3 s make the link
         silent; a frame of its own, a reply or a push, ends that; the page then lets the device go and waits for it,
         connecting again by itself (reconnectTick, connect(true): no "Connecting", no "not found" meanwhile), the
         button Stop waiting, the LED blinking, both languages */
    const now = Date.now();
    ok(dead.misses === 1 && !dead.silent(3000, now), "editor: one request timed out: one miss, not silent yet");
    await dead.request(E.req.ping(), { retries: 0 }).catch(() => {});
    await dead.request(E.req.ping(), { retries: 0 }).catch(() => {});
    ok(dead.misses === 3 && dead.silent(3000, now + 3001) && !dead.silent(3000, dead.lastRecv + 2999), "editor: three misses in a row: silent once 3 s passed since the last frame received");
    dead.receive(E.frame(C.PING, []).slice());
    const live = new E.Link((d) => setTimeout(() => live.receive(E.frame(C.PING, [])), 1), { timeout: 30 });
    for (let i = 0; i < 3; i++) await live.request(E.req.ping(), { retries: 0 });
    ok(live.misses === 0 && live.lastRecv > 0 && !live.silent(0, Date.now() + 10), "editor: a reply resets the misses and stamps lastRecv");
    const thrower = new E.Link(() => { throw new Error("The port is disconnected"); }, { timeout: 30 });
    for (let i = 0; i < 3; i++) await thrower.request(E.req.ping(), { retries: 0 }).catch(() => {});
    ok(thrower.misses === 3 && thrower.silent(3000, Date.now() + 3001), "editor: a send that throws (the port gone) is a miss as well");
    ok(/else if \(dev\.link\.silent\(\)\) disconnect\("lostSilent"\);/.test(html)
      && /if \(\[dev\.input, dev\.output\]\.some\(\(p\) => p\.state === "disconnected"\)\) disconnect\("lost"\);/.test(html)
      && /async function freshAccess\(\)/.test(html) && /async function reopen\(p\)/.test(html) && /await within\(p\.open\(\), 1000\)/.test(html) && /await reopen\(pr\.input\);[^\n]*\n\s*await reopen\(pr\.output\);\s*pr\.input\.onmidimessage = /.test(html)
      && /if \(p\.connection === "open" && p\.close\) await within\(p\.close\(\), 1000\);/.test(html) && /if \(p\.state !== "disconnected" && p\.connection === "open" && p\.close\) p\.close\(\)\.catch/.test(html) && /await freshAccess\(\);\s*if \(!dev && wantConnected && !connecting && fm1Ports\(access\)\.length\) await connect\(true\);/.test(html)
      && /if \(a && a !== access\) \{ access = a; access\.onstatechange = onState; \}/.test(html)
      && /setInterval\(reconnectTick, 1500\);/.test(html) && /onState\.tm = setTimeout\(\(\) => \{ if \(!dev && wantConnected\) connect\(true\); \}, 800\);/.test(html)
      && /if \(!quiet\) \{ \$\("connect"\)\.disabled = true; sayK\("connecting"\); \}/.test(html) && /if \(!quiet\) sayK\("nodevice"\)/.test(html) && /if \(quiet\) sayK\("back"\);/.test(html)
      && /t\(dev \? "disconnect" : wantConnected \? "stopWaiting" : "connect"\)/.test(html) && /\.led\.wait \{[^}]*animation: ledwait/.test(html)
      && /lostSilent: "The FM-1 stopped answering/.test(html) && /lostSilent: "FM-1 が応答しなくなりました/.test(html) && /stopWaiting: "Stop waiting"/.test(html) && /stopWaiting: "待機をやめる"/.test(html)
      && /waiting: "Waiting for the FM-1/.test(html) && /back: "The FM-1 is back"/.test(html),
      "editor: the page waits for a device gone silent or unplugged and connects again by itself; Stop waiting; both languages");
  }
  done();
  /* a SLOOP (protocol 10 and before): INFO says so, nothing else answers; the page stops there and says why */
  const o = attachMock({ proto: 10 });
  const oi = E.parse[C.INFO](await o.rq(E.req.info()));
  const od = await noReply(o.rq, E.req.dump());
  const page = html.slice(html.indexOf("async function load(d)"), html.indexOf("async function getDescOrNull"));
  ok(oi.proto === 10 && oi.nengines === 12 && oi.ntrk === 4 && od && /if \(!\(d\.info\.proto >= PROTO\)\)/.test(page)
    && page.indexOf("proto >= PROTO") < page.indexOf("getDescOrNull(0, i)") && /sayK\("fwRefused", e\.refused\)/.test(html)
    && /fwRefused: "[^"]*BackBeat[^"]*12/.test(html) && (html.match(/fwRefused: "/g) || []).length === 2,
    "editor: a device below protocol 12 (0.9.4, SLOOP): refused right after INFO, said in both languages");
  o.done();
}

/* live pushes: CHANGED, RELOAD, STEP_CHANGED; WATCH kept on by PING; SETs coalesced */
async function editorLive() {
  const C = E.CMD;
  const { m, link, rq, sent, ev, done } = attachMock({ watchMs: 250 });
  const info = E.parse[C.INFO](await rq(E.req.info()));
  ok(await E.startWatch(rq), "live: WATCH on");

  /* a push between a request and its reply */
  const pend = rq(E.req.dump());
  const kn = m.sim.knob(50, 4);
  const dump = E.parse[C.DUMP](await pend, info);
  const ch = ev.pushes.find((f) => f.cmd === C.CHANGED);
  const cv = ch && E.parse[C.CHANGED](ch.a);
  ok(dump.p.length === 71 && ch && ch.pending === C.DUMP && cv.scope === 0 && cv.id === 50 && cv.value === kn.value && !ev.unknown.length,
    "live: CHANGED while DUMP waits -> push handler, reply still matched");
  m.sim.reload();
  m.sim.step(3);
  const pend2 = rq(E.req.drumStep(7));
  const s7 = E.parse[C.DRUM_STEP](await pend2);
  await sleep(10);
  const r = ev.pushes.find((f) => f.cmd === C.RELOAD), sc = ev.pushes.find((f) => f.cmd === C.STEP_CHANGED);
  ok(s7.index === 7 && r && js(E.parse[C.RELOAD](r.a)) === js({ engine: 0, preset: 0, track: 0 }) && sc && E.parse[C.STEP_CHANGED](sc.a).index === 3,
    "live: RELOAD (0, 0, track 0) and STEP_CHANGED routed");
  const nr = ev.pushes.filter((f) => f.cmd === C.RELOAD).length;
  {   /* a restore the editor asked for (BK_PUT of the settings, object 1, as the backup writes it back) */
    const L = E.parse[C.BK_LIST](await rq(E.req.bkList(), { timeout: 5000, retries: 0 })), it = L.items.find((x) => x.id === 1);
    const d = E.parse[C.BK_GET](await rq(E.req.bkGet(1, 0, it.len), { timeout: 1500 })).data;
    await rq(E.req.bkBegin(1, d.length, E.crc32(d)), { timeout: 1500 });
    await rq(E.req.bkData(1, 0, d), { timeout: 1500 });
    const rc = E.parse[C.BK_PUT](await rq(E.req.bkCommit(1), { timeout: 5000, retries: 0 })).rc;
    ok(rc === 0, "live: the settings written back (rc 0)");
  }
  await rq(E.req.drumStep(9, { ...E.emptyDrum(), on: 1 }));
  await sleep(10);
  ok(ev.pushes.filter((f) => f.cmd === C.RELOAD).length === nr + 1 && !ev.pushes.some((f) => f.cmd === C.STEP_CHANGED && f.a[0] === 9),
    "live: RELOAD after a restore the editor asked for too (editor.c sync_reload), nothing after its DRUM_STEP");
  const lv = m.sim.level(77);
  await sleep(10);
  const lc = ev.pushes.filter((f) => f.cmd === C.CHANGED).map((f) => E.parse[C.CHANGED](f.a)).find((c) => c.scope === 1);
  ok(lc && lc.id === 25 && lc.value === lv, "live: the drums' level turned on the device: CHANGED of G_DRLVL");

  /* PING keeps the watch on; without requests it ends */
  for (let i = 0; i < 4; i++) { await sleep(120); await rq(E.req.ping()); }
  let n0 = ev.pushes.length;
  m.sim.knob();
  await sleep(10);
  ok(ev.pushes.length === n0 + 1, "live: PING keeps WATCH on");
  await sleep(320);
  n0 = ev.pushes.length;
  m.sim.knob();
  await sleep(10);
  ok(ev.pushes.length === n0, "live: WATCH ends by itself without requests");

  /* a slider drag: 40 values at once -> one SET in flight + one coalesced, the last value wins */
  const before = sent[C.SET] || 0;
  const all = [];
  for (let v = 0; v < 40; v++) all.push(rq(E.req.set(0, 50, v - 20), { key: "0:50" }));
  await Promise.all(all);
  ok((sent[C.SET] || 0) - before === 2 && m.state.p[50] === 19 && link.idle, "live: drag SETs coalesce (2 frames for 40 values, latest kept)");
  ok(ev.timeouts === 0 && E.req.watch(1)[1].join() === "1" && E.req.watch(0)[1].join() === "0", "live: no timeouts; WATCH asks for pushes only (no TRACK_CHANGED: one track)");
  done();
}

/* ------------------------------- editor 2.6: SET coalescing per control (SetGate) --- */
/* userSet as editor.html has it, on the mock: one SET per control in flight, the same value not queued again */
async function editorSetGate() {
  const C = E.CMD;
  const { rq, link, sent, done } = attachMock({});
  const info = E.parse[C.INFO](await rq(E.req.info()));
  let div = -1;
  for (let i = 0; i < info.pcount && div < 0; i++) if (E.parse[C.DESC](await rq(E.req.desc(0, i))).label === "DIV") div = i;
  const gate = new E.SetGate(), k = "0:" + div;
  const pending = (key) => link.hasQueued(key) || (!!link.cur && link.cur.key === key);
  const user = (v) => {                               /* editor.html userSet / sendSet */
    if (!gate.user(k, v, pending(k), Date.now())) return null;
    gate.get(k).sent = v;
    return rq(E.req.set(0, div, v), { key: k });
  };
  const divNow = async () => E.parse[C.DUMP](await rq(E.req.dump()), info).p[div];
  const d0 = await divNow(), want = d0 === 1 ? 2 : 1;
  await user(want);
  const n0 = sent[C.SET] || 0;
  const p = user(want);                               /* answered: the same value is sent again (a knob may have moved it) */
  if (p) await p;
  ok(div === 30 && (await divNow()) === want && sent[C.SET] === n0 + 1, "SetGate: DIV set; the same value again once answered: sent");
  gate.clear();
  ok(gate.get(k) === undefined, "SetGate: clear() forgets every control (a reload, another FM-1)");
  /* a drag: while a SET is pending, the same value is not queued again; a new one replaces the queued one */
  const a = user(5), b = user(5), c = user(6), d = user(6);
  ok(a && b === null && c && d === null, "SetGate: pending: the same value skipped, a new value sent (queued)");
  await Promise.all([a, c]);
  ok((await divNow()) === 6, "SetGate: the last value wins");
  await rq(E.req.set(0, div, d0));
  done();
}

/* ------------------------- fm1-drummer: the arrangement, a song played through (2026-11-28) --- */
function editorArrangement() {
  const tmp = mkdtempSync(join(tmpdir(), "arr-"));
  const ex = JSON.parse(readFileSync(join(HERE, "../tests/example-arrangement.json"), "utf8"));
  execFileSync(PYTHON, [join(HERE, "../tools/fm1_song.py"), join(HERE, "../tests/example-arrangement.json"), "--out", join(tmp, "a.bin")], { stdio: "ignore" });
  const b = E.SNG.pack(ex);
  ok(eq([...new Uint8Array(readFileSync(join(tmp, "a.bin")))], [...b]), "arrangement: SNG.pack == tools/fm1_song.py (names resolved)");
  const h = E.SNG.check(b);
  ok(h && h.bytes === b.length && h.arr.length === 4 && h.arr[2].times === 0 && h.arr[2].way === 2 && h.arr[2].bar === 3 && h.arr[1].way === 1,
    "arrangement: SNG.check reads the entries");
  const back = E.SNG.unpack(b);
  ok(js(back.arrangement) === js([{ section: 0, times: 2 }, { section: 1, times: 2, fill: "end", fills: [{ rep: 1 }] }, { section: 2, times: "hold", fill: 3, fills: [{ every: 2, bar: 2 }] }, { section: 3, times: 1 }])
    && eq([...E.SNG.pack(back)], [...b]), "arrangement: unpacked by number, packed again the same");
  let bad = 0;
  for (const a of [[{ section: "NOPE" }], [{ section: 9 }], [{ section: 0, times: 300 }], [{ section: 0, fill: 0 }], Array(33).fill({ section: 0 })])
    try { E.SNG.pack({ ...ex, arrangement: a }); } catch (e) { bad++; }
  ok(bad === 5, "arrangement: a bad entry refused (no such section, times, a fill's bar 0, 33 entries)");
  const c = b.slice(); c[c.length - 3] = 9;
  ok(!E.SNG.check(c), "arrangement: SNG.check refuses an entry past the sections");

  /* the player against the firmware (tests/arr_test.c, the same song and the same bars) */
  const one = (n) => "x" + ".".repeat(n - 1);
  const song = { name: "ARR", bpm: 120, sections: [
    { name: "IN", steps: 16, div: "1/16", lanes: { KICK: one(16) } },
    { name: "VERSE", steps: 32, div: "1/16", lanes: { SNARE: one(32) } },
    { name: "SOLO", steps: 64, div: "1/16", lanes: { HAT: one(64) }, fillbar: { steps: 32, lanes: { KICK: one(32), SNARE: one(32) } } },
    { name: "OUT", steps: 16, div: "1/16", lanes: { KICK: one(16), HAT: one(16) } }] };
  /* ticks until the stop (or max bars), a callback at each tick before it; landings and fills by bar */
  const run = (spec, start, at = () => {}, maxBars = 40, mode = true) => {
    const st = E.PLAY.create(spec, 0, mode), land = [], fills = [];
    start(st);
    let u = 0, sec = -2, fill = false, stop = -1;
    while (u < maxBars * 192) {
      at(st, u / 192);
      const ev = E.PLAY.tick(st);
      if (!ev) { stop = u / 192; break; }
      if (ev.sec !== sec) { land.push(`${Math.floor(u / 192)}:${ev.sec}`); sec = ev.sec; }
      if (ev.fill && !fill) fills.push(Math.floor(u / 192));
      fill = ev.fill;
      u += 12;
    }
    return { land: land.join(" "), fills: fills.join(" "), stop, st };
  };
  const ARR = [{ section: 0, times: 2 }, { section: 1, times: 2, fill: "end" }, { section: 2, times: "hold", fill: 3 }, { section: 3 }];
  {
    let held = null;
    const r = run({ ...song, arrangement: ARR }, (st) => E.PLAY.go(st), (st, bar) => {
      if (bar === 13.5) held = E.PLAY.arrInfo(st);
      if (bar === 14.25) E.PLAY.go(st);
    });
    ok(r.land === "0:0 2:1 6:2 18:3" && r.fills === "5 16" && r.stop === 19,
      `arrangement: the player as the firmware (IN x2, VERSE x2 its fill, SOLO held, the go, OUT, the stop: ${r.land} / ${r.fills} / ${r.stop})`);
    ok(held && held.part === "PART 3/4" && held.time === "HOLD" && held.go === "OUT", "arrangement: the view's words while SOLO holds (PART 3/4, HOLD, GO > OUT)");
  }
  {
    const r = run({ ...song, arrangement: ARR }, (st) => E.PLAY.request(st, 2), (st, bar) => { if (bar === 3.25) E.PLAY.go(st); });
    ok(r.land === "0:2 8:3" && r.fills === "6" && r.stop === 9, `arrangement: a go past the fill's bar: the next time through; a start on SOLO follows (${r.land} / ${r.fills})`);
  }
  {
    const r = run({ ...song, arrangement: ARR }, (st) => E.PLAY.go(st), (st, bar) => { if (bar === 0.25) E.PLAY.request(st, 3); });
    ok(r.land === "0:0 1:3" && r.stop === 2, "arrangement: a jump to OUT: its entry, the stop after it");
  }
  {
    const r = run({ ...song, arrangement: [{ section: 2, fill: "end" }, { section: 3 }] }, (st) => E.PLAY.go(st));
    ok(r.land === "0:2 6:3" && r.fills === "4" && r.stop === 7, "arrangement: the fill at the end with a fill bar of its own, after the section");
  }
  {
    const r = run({ ...song, arrangement: [{ section: 0 }, { section: 0, times: 2, fill: 1 }, { section: 3 }] }, (st) => E.PLAY.go(st));
    ok(r.land === "0:0 3:3" && r.fills === "2" && r.stop === 4, "arrangement: the same section twice in a row, its fill from bar 1");
  }
  {
    const r = run(song, (st) => E.PLAY.request(st, 0), (st, bar) => { if (bar === 4.25) E.PLAY.go(st); }, 8);
    ok(r.land === "0:0 5:1" && r.stop < 0, "arrangement: none: the song loops, the go is the next section");
  }
  /* fills inside an entry (2026-11-30), as the section's own kind: the bars of tests/arr_test.c's E1..E5 */
  {
    const E1 = run({ ...song, arrangement: [{ section: 1, times: 3, fills: [{ rep: 2 }, { rep: 3, bar: 2 }] }, { section: 3 }] }, (st) => E.PLAY.go(st));
    ok(E1.land === "0:1 6:3" && E1.fills === "3 5" && E1.stop === 7, `arrangement: fills in marks: rep 2's last bar, rep 3 from bar 2 (${E1.land} / ${E1.fills} / ${E1.stop})`);
    const E2 = run({ ...song, arrangement: [{ section: 2, times: 2, fills: [{ rep: 1 }] }, { section: 3 }] }, (st) => E.PLAY.go(st));
    ok(E2.land === "0:2 10:3" && E2.fills === "4" && E2.stop === 11, `arrangement: a fill bar of its own after rep 1, extra bars (${E2.land} / ${E2.fills})`);
    let step3 = -1;
    const E3 = run({ ...song, arrangement: [{ section: 2, times: 2, fills: [{ rep: 1, bar: 2 }] }, { section: 3 }] }, (st) => E.PLAY.go(st),
      (st, bar) => { if (bar === 3.125) step3 = st.step % 64; });   /* (an 8th of the bar in: step 18) */
    ok(E3.land === "0:2 10:3" && E3.fills === "1" && E3.stop === 11 && step3 >= 16 && step3 < 20,
      `arrangement: a fill bar inserted before bar 2, the pattern on from bar 2 (${E3.land} / ${E3.fills} / step ${step3})`);
    const E4 = run({ ...song, arrangement: [{ section: 2, times: 1, fills: [{ rep: 1, bar: 4 }] }, { section: 3 }] }, (st) => E.PLAY.go(st));
    ok(E4.land === "0:2 6:3" && E4.fills === "3" && E4.stop === 7, `arrangement: an inserted fill on the last time: the change after the whole (${E4.land} / ${E4.fills})`);
    const E5 = run({ ...song, arrangement: [{ section: 2, times: "hold", fills: [{ every: 2, bar: 1 }] }, { section: 3 }] }, (st) => E.PLAY.go(st),
      (st, bar) => { if (bar === 21.25) E.PLAY.go(st); });
    ok(E5.land === "0:2 24:3" && E5.fills === "4 14" && E5.stop === 25, `arrangement: a held part, every 2nd time a fill before bar 1, the go (${E5.land} / ${E5.fills})`);
  }
  /* arrangement mode (2026-11-28; the device's HOME held): off, the song loops, the go is the next section; turned on
     while playing it follows the section playing; turned off it drops its cue */
  {
    const r = run({ ...song, arrangement: ARR }, (st) => E.PLAY.request(st, 1), (st, bar) => { if (bar === 6.25) E.PLAY.go(st); }, 12, false);
    ok(r.land === "0:1 8:2" && r.stop < 0, `arrangement: mode off: VERSE loops, the go is the next section (${r.land})`);
  }
  {
    let cued = null, dropped = null;
    const r = run({ ...song, arrangement: ARR }, (st) => E.PLAY.request(st, 2), (st, bar) => {
      if (bar === 0.25) E.PLAY.arrModeSet(st, true);
      if (bar === 4.25) { E.PLAY.go(st); cued = st.req; }
      if (bar === 4.5) { E.PLAY.arrModeSet(st, false); dropped = st.req; }
    }, 16, false);
    ok(cued === 3 && dropped === -1 && r.land === "0:2" && r.stop < 0, `arrangement: mode on mid-play follows SOLO, the go cues OUT; off drops it (${r.land})`);
  }
  {
    const st = E.PLAY.create({ ...song, arrangement: ARR }, 0, false);
    E.PLAY.arrModeSet(st, true);
    ok(st.arr.length === 4 && !st.playing, "arrangement: mode on stopped: its entries (the view cues the first's section)");
  }
  /* the Song tab's edits: the entries follow their sections */
  {
    const sp = { sections: [{}, {}, {}, {}], arrangement: [{ section: 0 }, { section: 1 }, { section: 2 }, { section: 3 }] };
    E.SED.arrRenum(sp, 4, (n) => n > 2 ? n + 1 : n);                       /* a copy of section 2 after it */
    ok(js(sp.arrangement.map((e) => e.section)) === "[0,1,3,4]", "arrangement: a section copied: the ones after it move up");
    E.SED.arrRenum(sp, 5, (n) => n === 2 ? "B" : n > 2 ? n - 1 : n);       /* section 2 deleted */
    ok(js(sp.arrangement.map((e) => e.section)) === "[0,2,3]", "arrangement: a section deleted: its entries go, the ones after move down");
    E.SED.arrRenum(sp, 4, (n) => n === 3 ? 4 : n === 4 ? 3 : n);           /* sections 3 and 4 swapped */
    ok(js(sp.arrangement.map((e) => e.section)) === "[0,3,2]", "arrangement: sections moved: the entries swap");
    const one1 = { sections: [{}], arrangement: [{ section: 0 }] };
    E.SED.arrRenum(one1, 1, () => "X");
    ok(!("arrangement" in one1), "arrangement: none left: no arrangement");
    ok(js(E.SED.arrNorm({ sections: [{ name: "A" }, { name: "Verse" }], arrangement: ["verse", { section: "A", times: "hold" }] }))
      === js([{ section: 1, times: 1 }, { section: 0, times: "hold" }]), "arrangement: names resolved to numbers for the editor");
  }
  {   /* the Song tab's rows act on the entry as it is (2026-11-28: copies kept from the last redraw were written back,
         undoing a times or section set meanwhile, and a row's buttons left the list undrawn in Firefox) */
    const f = html.slice(html.indexOf("function sedArrRender"), html.indexOf('$("sed-arr-add").disabled'));
    ok(!/\{ \.\.\.e,|const \{ fill, \.\.\.rest \} = e\b|sp\.arrangement\.splice/.test(f) && (f.match(/set\(i, \(c\) =>/g) || []).length >= 5
      && !/if \(rows\.contains\(document\.activeElement\)\) return;/.test(f)
      && /const sec = sp\.sections\[e\.section\]/.test(f) && /\.sedfills|"sedfills"/.test(f),   /* (2026-11-30: the fills' rows read sec, undefined there:
                                                                 the list drew nothing; seen in Firefox, not here) */
      "arrangement: the Song tab's rows read the entry when they act; a click redraws them");
  }
  ok(E.PEDALIN.route([0xBF, 29, 0], 16).kind === "go" && E.PEDALIN.say({ kind: "go" }, null) === "GO", "arrangement: CC 29 on the pedal input is the go");
  ok(html.includes('id="play-go"') && html.includes('id="sed-arr-rows"') && html.includes('id="pl-arr"') && html.includes('id="play-arr"'),
    "arrangement: the Go button, the ARR mode badge, the Song tab's rows, the view's place");
}

/* ------------------------- fm1-drummer: songs (the Song and Setlist tabs) --- */
async function editorSongs() {
  const C = E.CMD;
  /* the packer: byte for byte what tools/fm1_song.py writes */
  const spec = JSON.parse(readFileSync(join(HERE, "../tests/example-song.json"), "utf8"));
  const tmp = mkdtempSync(join(tmpdir(), "sng-"));
  execFileSync("python3", [join(HERE, "../tools/fm1_song.py"), join(HERE, "../tests/example-song.json"), "--out", join(tmp, "e.bin")], { stdio: "ignore" });
  const py = new Uint8Array(readFileSync(join(tmp, "e.bin")));
  const js = E.SNG.pack(spec);
  ok(js.length === py.length && js.every((v, i) => v === py[i]), `songs: SNG.pack == tools/fm1_song.py (${js.length} bytes)`);
  const h = E.SNG.check(js);
  ok(h && h.name === "EXAMPLE" && h.bpm === 112 && h.nsec === 5 && h.sections[4].outro && h.sections[1].steps === 32 && h.bytes === js.length, "songs: SNG.check reads the header and the sections");
  const back = E.SNG.unpack(js);
  ok(JSON.stringify(E.SNG.pack(back)) === JSON.stringify(js) && back.sections[0].lanes.KICK === spec.sections[0].lanes.KICK && back.sections[1].ratchets.SNARE === spec.sections[1].ratchets.SNARE
    && back.sections[1].fill === spec.sections[1].fill && back.sections[1].flams.SNARE === spec.sections[1].flams.SNARE && !("flams" in back.sections[0]),
    "songs: unpack -> pack gives the same bytes (lanes, ratchets, flams, fill conditions)");
  {   /* the notes (2026-11-02): the song's and a section's, packed as the tool packs them (the parity above), read back;
       * a length byte that does not meet the section's size, or runs past the song, refused; over 255 refused; a
       * section's note goes with it through the section editor's normalisation */
    const nh = h.sections.find((s) => s.note), nk = h.sections.indexOf(nh);
    ok(nh && nk === 1 && (js[23] & 2) && back.notes === spec.notes && back.sections[1].notes === "3rd time: bridge a bar early" && back.sections[4].notes === spec.sections[4].notes
      && !("notes" in back.sections[0]) && h.noteOff != null && h.bytes === js.length, "songs: notes: the header's and the sections' flags, read back as written");
    const bad1 = Uint8Array.from(js); bad1[nh.noteOff]--;
    const bad2 = Uint8Array.from(js); bad2[h.noteOff] = 200;
    const long = (() => { try { E.SNG.pack({ ...spec, notes: "x".repeat(256) }); return false; } catch (e) { return /notes: 256/.test(e.message); } })();
    ok(!E.SNG.check(bad1) && !E.SNG.check(bad2) && long && E.SNG.noteBytes("  a line  \r\n\n", "t").length === 8 && E.SNG.noteBytes("\n \n", "t").length === 0
      && E.SNG.noteBytes("é→", "t").join() === "233,63", "songs: notes: a wrong length is refused, over 255 refused, trailing blanks dropped, Latin-1 with ? for the rest");
    const nn = E.SED.norm({ ...spec.sections[1], notes: " keep me " });
    ok(nn.notes === " keep me " && !("notes" in E.SED.norm({ ...spec.sections[1], notes: "  " })) && E.SED.norm(spec.sections[0]).notes == null,
      "songs: the section editor keeps a section's notes (blank: none)");
    {   /* "@n" (2026-11-06): section n's name when shown (SNG.noteShow, as sng.c sng_note), the number rewritten when the
         * sections change (SED.renum): one in, after the first; the second out, its name in its place; the second
         * split in two; the second and third merged */
      const sn = ["INTRO", "VERSE", "CHORUS"].map((name) => ({ name }));
      const sp = { notes: "go @2 then @3; @9 @0 @ @12x @1@2", sections: [{ ...sn[0], notes: "@3 twice" }, sn[1], sn[2]] };
      const after = (count, f) => { const c = { ...sp, sections: sp.sections.map((x) => ({ ...x })) }; E.SED.renum(c, count, f); return c.notes + " | " + c.sections[0].notes; };
      ok(E.SNG.noteShow(sp.notes, sp.sections) === "go VERSE then CHORUS; @9 @0 @ @12x INTROVERSE" && E.SNG.noteShow("", sp.sections) === ""
        && after(3, (n) => n > 1 ? n + 1 : n) === "go @3 then @4; @9 @0 @ @12x @1@3 | @4 twice"
        && after(3, (n) => n === 2 ? "VERSE" : n > 2 ? n - 1 : n) === "go VERSE then @2; @9 @0 @ @12x @1VERSE | @2 twice"
        && after(3, (n) => n > 2 ? n + 1 : n) === "go @2 then @4; @9 @0 @ @12x @1@2 | @4 twice"
        && after(3, (n) => n === 3 ? 2 : n > 3 ? n - 1 : n) === "go @2 then @2; @9 @0 @ @12x @1@2 | @2 twice",
        "songs: notes: @n is section n's name when shown, past the count or malformed as typed; renumbered when sections come or go");
      ok((html.match(/SED\.renum\(SONGED\.spec, a\.length/g) || []).length === 5
        && /sed-del[^\n]*const name = a\[k\]\.name; a\.splice\(k, 1\); SED\.renum\(SONGED\.spec, a\.length \+ 1, \(n\) => n === k \+ 1 \? name : n > k \+ 1 \? n - 1 : n\)/.test(html)
        && /sed-merge[^\n]*a\.splice\(k, 2, m\); SED\.renum\(SONGED\.spec, a\.length \+ 1, \(n\) => n === k \+ 2 \? k \+ 1 : n > k \+ 2 \? n - 1 : n\)/.test(html)
        && /sed-(dup|new|split)[^\n]*SED\.renum\(SONGED\.spec, a\.length - 1, \(n\) => n > k \+ 1 \? n \+ 1 : n\)/.test(html),
        "songs: notes: Duplicate, New section, Delete, Split and Merge renumber the notes' @n");
      ok(/<div class="sednote-prev dim" id="sed-notes-prev" hidden><\/div>/.test(html) && /<div class="sednote-prev dim" id="sed-secnotes-prev" hidden><\/div>/.test(html)
        && /function sedNotePrev\(\)/.test(html) && /show = !!sp && \/@\/\.test\(str\)/.test(html) && /str\.split\(\/\(@\\d\+\)\/\)/.test(html)
        && /el\("b", \{ title: x \}, sp\.sections\[n - 1\]\.name\) : el\("s", \{ title: t\("sedNotesNoSec"\) \}, x\)/.test(html)
        && (html.match(/sedNotePrev\(\)/g) || []).length === 4 && /\.sednote-prev b \{ color: var\(--t3\)/.test(html) && /\.sednote-prev s \{ color: var\(--red\)/.test(html),
        "songs: notes: a preview under each field while the note has an @ (the names in colour, @n as the tooltip; one naming no section struck), refreshed on input and on a render (2026-11-06)");
    }
  }
  {   /* a tempo per section (2026-11-07): "bpm" on a section, a byte before its note (flag bit 5), packed as the tool
       * packs it, read back; out of range refused; the section editor keeps it; the player switches as the section
       * lands (the count-in at it too), the song's back with one that has none, the box's value through sections
       * without; the box and the player's label */
    const sn = spec.sections;
    const tp = { ...spec, sections: [{ ...sn[0], bpm: 92 }, { ...sn[1], notes: "slow burn" }, { ...sn[2], bpm: 150, notes: "fast, @1 next" }, sn[3], sn[4]] };
    writeFileSync(join(tmp, "t.json"), JSON.stringify(tp));
    execFileSync("python3", [join(HERE, "../tools/fm1_song.py"), join(tmp, "t.json"), "--out", join(tmp, "t.bin")], { stdio: "ignore" });
    const tpy = new Uint8Array(readFileSync(join(tmp, "t.bin"))), tjs = E.SNG.pack(tp), th = E.SNG.check(tjs), tb = E.SNG.unpack(tjs);
    ok(tjs.length === tpy.length && tjs.every((v, i) => v === tpy[i]) && th && th.sections[0].bpm && th.sections[0].bpmVal === 92 && !th.sections[1].bpm && th.sections[2].bpmVal === 150
      && (tjs[th.sections[2].off + 14] & 48) === 48 && tjs[th.sections[2].noteOff - 1] === 150 && tb.sections[0].bpm === 92 && !("bpm" in tb.sections[1]) && tb.sections[2].bpm === 150
      && tb.sections[2].notes === "fast, @1 next" && JSON.stringify(E.SNG.pack(tb)) === JSON.stringify(tjs),
      "songs: a section's bpm: SNG.pack == tools/fm1_song.py, the byte before the note, read back as written");
    const bad = (v) => { try { E.SNG.pack({ ...spec, sections: [{ ...sn[0], bpm: v }] }); return false; } catch (e) { return /bpm must be 40\.\.240/.test(e.message); } };
    const tw = Uint8Array.from(tjs); tw[th.sections[0].off + th.sections[0].size - 1] = 39;
    ok(bad(39) && bad(241) && bad("x") && !E.SNG.check(tw), "songs: a section's bpm out of range refused by the packer and the check");
    ok(E.SED.norm({ ...sn[0], bpm: "110" }).bpm === 110 && !("bpm" in E.SED.norm({ ...sn[0], bpm: "" })) && !("bpm" in E.SED.norm({ ...sn[0], bpm: 300 }))
      && E.SED.split({ ...sn[1], bpm: 70 }, 1)[1].bpm === 70 && E.SED.merge({ ...sn[0], bpm: 70 }, sn[1]).bpm === 70,
      "songs: the section editor keeps a section's bpm (blank or out of range: none), through split and merge");
    {
      const st = E.PLAY.create({ ...tp, bpm: 112 });
      E.PLAY.request(st, 1);                        /* a section without its own, from stopped: the song's */
      ok(st.bpm === 112 && !st.secBpm, "play: a section without its own tempo starts at the song's");
      st.bpm = 118;                                 /* the box: the song's tempo as the knob leaves it */
      const toBar = (k) => { E.PLAY.request(st, k, true); let n = 0; while (st.sec !== k && n++ < 200) E.PLAY.tick(st); };
      toBar(0);
      ok(st.sec === 0 && st.bpm === 92 && st.secBpm && st.songBpm === 118, "play: the section's own tempo as it lands (the box's value kept as the song's)");
      st.bpm = 96;                                  /* the box: this section's own now */
      toBar(2);
      ok(st.bpm === 150 && st.secBpm, "play: another with its own: its tempo");
      toBar(1);
      ok(st.bpm === 118 && !st.secBpm, "play: one without: the song's back, as the box left it");
      toBar(3);
      ok(st.bpm === 118, "play: and on through sections without their own");
      toBar(0);
      ok(st.bpm === 92, "play: the box's edit of a section's own tempo is not kept (as the device's unsaved knob)");
      E.PLAY.stop(st);
      const ci = E.PLAY.create(tp, 1);
      E.PLAY.request(ci, 2);
      const t0 = E.PLAY.tick(ci);
      ok(ci.counting === 3 && ci.bpm === 150 && ci.secBpm && Math.abs(t0.secs - 60 / 150) < 1e-9, "play: cued from stopped with a count-in: the section's tempo at once, the clicks at it");
      const ld = E.PLAY.create({ ...tp, bpm: 112 });
      E.PLAY.request(ld, 0); E.PLAY.tick(ld);
      E.PLAY.load(ld, { ...tp, bpm: 100, sections: [sn[1], { ...sn[0], bpm: 80 }] });   /* a song loaded while playing: its tempo with
                                                        its first section, the section's own over it */
      E.PLAY.request(ld, 1, true); let n = 0; while (ld.cur && n++ < 200) E.PLAY.tick(ld);
      ok(!ld.cur && ld.sec === 1 && ld.bpm === 80 && ld.songBpm === 100 && ld.secBpm, "play: a song loaded while playing: its tempo, then the section's own");
    }
    ok(/<label>BPM <input id="sed-secbpm" type="number" min="40" max="240"/.test(html) && /\$\("sed-secbpm"\)\.addEventListener\("change"/.test(html)
      && /function sedBpmLive\(\)/.test(html) && /\$\("pl-bpm-unit"\)\.classList\.toggle\("own", !!\(st && st\.secBpm && !ext\)\)/.test(html)
      && /#pl-bpm-unit\.own \{ color: var\(--t3\); \}/.test(html) && /s\.bpm \? "  " \+ s\.bpm :/.test(html) && /sedSecBpm:/.test(html) && /playOwnBpm:/.test(html),
      "songs: the section editor's BPM box (the song's as its placeholder), the player's amber BPM label and the tiles' tempo");
  }
  {   /* a flam (2026-10-17): the hit byte's bit 6, the JSON's "flams" ('.' or 'f', only where the lane hits); the fill
       * bar's too; bit 7 still refused by the check */

    const f = E.SNG.pack({ name: "F", bpm: 120, sections: [{ name: "A", steps: 4, lanes: { SNARE: "x.x.", KICK: "x..." }, flams: { SNARE: "f...", KICK: "...f" },
                                                             fillbar: { steps: 4, lanes: { SNARE: "xxxx" }, flams: { SNARE: "...f" } } }] });
    const hf = E.SNG.check(f), bf = E.SNG.unpack(f);
    ok(hf && bf.sections[0].flams.SNARE === "f..." && !("KICK" in bf.sections[0].flams) && bf.sections[0].fillbar.flams.SNARE === "...f"
      && (() => { try { E.SNG.pack({ name: "F", bpm: 120, sections: [{ name: "A", steps: 4, lanes: { SNARE: "x..." }, flams: { SNARE: "F..." } }] }); return false; } catch (e) { return /flams SNARE/.test(e.message); } })(),
      "songs: a flam packs as bit 6, unpacks to \"flams\" (a flam with no hit dropped); the fill bar's too; 'F' is not a flam");
    const bad = Uint8Array.from(f); bad[hf.sections[0].off + E.SNG.SEC_HDR + 1 + 2] |= 0x80;
    ok(E.SNG.check(bad) === null, "songs: a hit byte with bit 7 set is still refused");
  }
  ok(h.sections[2].fillbar && h.sections[2].fbSteps === 16 && !h.sections[1].fillbar && back.sections[2].fillbar.steps === 16
    && back.sections[2].fillbar.lanes.SNARE === spec.sections[2].fillbar.lanes.SNARE && back.sections[2].fillbar.lanes.CRASH === "...............X" && !("fillbar" in back.sections[1])
    && E.SNG.hits(js, h) > 0, "songs: the CHORUS's fill bar of its own: in the header's flag, packed as the tool packs it, unpacked to the same strings");
  let bad = 0;
  for (const x of [{ ...spec, bpm: 300 }, { ...spec, sections: [] }, { ...spec, sections: [{ ...spec.sections[0], steps: 256 }] },
                   { ...spec, sections: [{ ...spec.sections[0], lanes: { KICK: "x...q" } }] }, { ...spec, sections: [{ ...spec.sections[0], div: "1/3" }] }]) {
    try { E.SNG.pack(x); } catch (e) { bad++; }
  }
  ok(bad === 5 && !E.SNG.check(js.subarray(0, js.length - 1)) && !E.SNG.check(Uint8Array.from([1, 2, 3])), "songs: bad JSON refused; a truncated or alien blob is not a song");
  /* the device: send, list, read back, erase; the pedal channel */
  const { rq, done } = attachMock({});
  let rows = await E.SNG.summaries(rq);
  ok(rows.length === 16 && rows.every((r) => r === null), "songs: a new device has 16 empty slots");
  {   /* the Song tab works without an FM-1: only the pedal settings and Send are the device's; the slots are the Setlist tab's */
    const panel = (/<section class="panel" id="p-songs"[^>]*>/.exec(html) || [""])[0];
    const songs = html.slice(html.indexOf('id="p-songs"'), html.indexOf('id="p-kits"'));
    ok(!/data-dev\b/.test(panel) && (songs.match(/ data-devonly>/g) || []).length === 3 && /\$\("songs-offline"\)\.hidden = ready/.test(html)
      && /<span data-devonly><label><span data-t="gpiSlot"><\/span> <select id="gpi-slot">/.test(html) && /<span data-devonly><label><span data-t="gpiSlot"><\/span> <select id="sed-slot">/.test(html)
      && /<section class="panel" id="p-setlist" data-tab="setlist" hidden>/.test(html) && !songs.includes('id="songslots"')
      && !/tabSong: /.test(html) && /tabSongs: "Song editor"/.test(html) && /tabSetlist: "Setlist"/.test(html) && /songsOffline: "No FM-1 connected/.test(html),
      "songs: the Song editor tab without an FM-1 (import, editor, player), the pedal and Send with one; the slots in Setlist; Song editor, Setlist (no Jam)");
    ok(/`\$\{k \+ 1\}: \$\{x\.name\}/.test(html) && /`\$\{SONGED\.sel \+ 1\}: \$\{sedSec\(\)\.name\}/.test(html) && /sp\.swing \?\? 0;/.test(html),
      "sed: the sections numbered 1..16 as on the device; a song without swing shows 0");
  }
  ok(/el\("b", \{ text: String\(i \+ 1\) \}\)/.test(html) && (html.match(/text: String\(i \+ 1\) \}\)\);/g) || []).length === 2
    && /replace\("\{n\}", slot \+ 1\)/.test(html) && /NO SONG \$\{slot \+ 1\}/.test(html) && /fmt_int\(b \+ \(slot >= SNG_FAC0\), \(int32_t\)\(slot % SNG_SLOTS\) \+ 1\)/.test(fw("sng.c")),
    "songs: the slots numbered 1..16 as the device shows them (cards, pickers, dialogs, NO SONG n)");
  ok((await E.SNG.put(rq, 2, js)) === 0, "songs: PUT into slot 2 (begin, data, commit) ok");
  rows = await E.SNG.summaries(rq);
  ok(rows[2] && rows[2].name === "EXAMPLE" && rows[2].sections.map((x) => x.name).join() === "INTRO,VERSE,CHORUS,SOLO,OUTRO" && rows[2].bytes === js.length && !rows[0] && !rows[3],
    "songs: the summary of slot 2 (name, sections) from the header and the section headers");
  const got = await E.SNG.get(rq, 2);
  ok(got && got.length === js.length && got.every((v, i) => v === js[i]), "songs: GET gives the bytes back");
  ok((await E.SNG.put(rq, 2, Uint8Array.from([9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]))) === 2, "songs: a blob that is not a song: rc 2, the slot keeps its song");
  ok((await E.SNG.get(rq, 2)).length === js.length, "songs: ..kept");
  ok((await E.SNG.put(rq, 2, new Uint8Array(0))) === 0 && (await E.SNG.summaries(rq))[2] === null, "songs: an empty PUT erases the slot");
  ok((await E.SNG.getPedal(rq)) === 16 && (await E.SNG.setPedal(rq, 17)) === 0 && (await E.SNG.getPedal(rq)) === 17, "songs: the pedal channel read (16) and set (any)");
  {   /* the count-in (bars of clicks before a start from stopped) rides in the same object; 3 bars is refused */
    const was = await E.SNG.getPedalSet(rq);
    ok(was.ch === 17 && was.count === 0 && (await E.SNG.setPedal(rq, 16, 2)) === 0 && JSON.stringify(await E.SNG.getPedalSet(rq)) === JSON.stringify({ ch: 16, count: 2 })
      && E.SNG.arrsetRead(E.SNG.arrsetBlob(16, 2))?.count === 2 && E.SNG.arrsetRead(Uint8Array.from([0x41, 0x52, 0x53, 0x31, 16, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])) === null,
      "songs: the count-in read (0) and set (2 bars) with the channel; 3 bars is not a setting");
  }
  const L = E.parse[C.BK_LIST](await rq(E.req.bkList(), { timeout: 5000, retries: 0 }));
  ok([16, 23, 24, 40, 47].every((id) => L.items.some((it) => it.id === id)) && !L.items.some((it) => it.id >= 48), "songs: the songs and the pedal settings in BK_LIST (since 2026-10-21), not the factory grooves");
  done();
}

/* ------------------------------------- fm1-drummer: the player's rules (PLAY) --- */
function editorPlay() {
  const P = E.PLAY;
  const spec = { name: "T", bpm: 120, sections: [
    { name: "A", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x...", HAT: "x.x.x.x.x.x.x.x." }, fill: "............FFFF" },
    { name: "B", steps: 32, div: "1/16", lanes: { SNARE: "....x.......x.......x.......x...", CRASH: "x..............................." } },
    { name: "OUT", steps: 16, div: "1/16", outro: true, lanes: { KICK: "x..............." } }] };
  spec.sections[0].lanes.HITOM = "............x.x.";   /* FILL ONLY steps 13..16 carry the toms */
  const st = P.create(spec);
  ok(P.tick(st) === null && !st.playing, "play: stopped: no steps");
  P.request(st, 0);
  let ev = P.tick(st);
  ok(st.playing && st.sec === 0 && ev.sec === 0 && ev.step === 0 && ev.hits.map((h) => h.lane).sort().join() === "0,4" && Math.abs(ev.secs - 0.125) < 1e-9,
    "play: a section from stopped starts at once: step 0 kick + hat, a 1/16 at 120 BPM = 125 ms");
  for (let i = 1; i < 12; i++) ev = P.tick(st);          /* steps 1..11 */
  ok(!ev.fill && st.bar === 0, "play: no fill before a request");
  {   /* swing as the device (seq.c trk_grid): every second step of a straight grid starts swing x step / 200 late */
    const sp = { ...spec, swing: 50 }, w = P.create(sp);
    P.request(w, 0);
    const t = Array.from({ length: 4 }, () => P.tick(w).secs);
    ok(Math.abs(t[0] - 0.15625) < 1e-9 && Math.abs(t[1] - 0.09375) < 1e-9 && Math.abs(t[2] - 0.15625) < 1e-9,
      "play: swing 50 on 1/16 at 120 BPM: the even steps 156 ms, the odd 94 ms (the odd step a quarter of a step late)");
    const z = P.create({ ...spec, swing: 0 }); P.request(z, 0);
    ok(Math.abs(P.tick(z).secs - 0.125) < 1e-9 && Math.abs(P.tick(z).secs - 0.125) < 1e-9, "play: swing 0: straight (the default now)");
    const tr = P.create({ name: "T", bpm: 120, swing: 100, sections: [{ name: "T", steps: 12, div: "8T", lanes: { KICK: "x" } }] });
    P.request(tr, 0);
    ok(Math.abs(P.tick(tr).secs - P.tick(tr).secs) < 1e-12, "play: no swing on the triplet grids (as the device)");
    sp.swing = 0;                                            /* (edited while playing: at once) */
    ok(Math.abs(P.tick(w).secs - 0.125) < 1e-9, "play: the song's swing edited while playing applies at once");
    /* swing on the 8ths ("swing_grid": "1/8", since 2026-10-19, for Money's shuffle): under 1/16 the 8ths go long-short and the
       two 16ths inside each share it, so the hats on the 8ths move; the header's flags byte carries it (bit 0) */
    const e8 = P.create({ ...spec, swing: 100, swing_grid: "1/8" }); P.request(e8, 0);
    const t8 = Array.from({ length: 8 }, () => P.tick(e8).secs);
    ok(t8.every((v, i) => Math.abs(v - (i % 4 < 2 ? 0.1875 : 0.0625)) < 1e-9), "play: swing 100 on the 8ths under 1/16 at 120 BPM: 188, 188, 62, 62 ms in each beat");
    const e16 = P.create({ ...spec, swing: 100, swing_grid: "1/16" }); P.request(e16, 0);
    ok(Math.abs(P.tick(e16).secs - 0.1875) < 1e-9 && Math.abs(P.tick(e16).secs - 0.0625) < 1e-9, "play: swing_grid 1/16 (the default): as before, every second 16th late");
    const e8t = P.create({ name: "T", bpm: 120, swing: 100, swing_grid: "1/8", sections: [{ name: "T", steps: 8, div: "1/8", lanes: { KICK: "x" } }] }); P.request(e8t, 0);
    ok(Math.abs(P.tick(e8t).secs - 0.375) < 1e-9 && Math.abs(P.tick(e8t).secs - 0.125) < 1e-9, "play: swing on the 8ths under a 1/8 grid is the plain swing");
    const p8 = E.SNG.pack({ name: "S8", bpm: 120, swing: 67, swing_grid: "1/8", sections: [spec.sections[0]] }), p16 = E.SNG.pack({ name: "S", bpm: 120, sections: [spec.sections[0]] });
    ok(p8[23] === 1 && E.SNG.unpack(p8).swing_grid === "1/8" && E.SNG.unpack(p8).swing === 67 && p16[23] === 0 && !("swing_grid" in E.SNG.unpack(p16)),
      "songs: the swing's grid in the header's flags byte (bit 0: the 8ths), unpacked back; 1/16, the default, leaves it 0 and out of the JSON");
    let badGrid = false; try { E.SNG.pack({ name: "S", bpm: 120, swing_grid: "8T", sections: [spec.sections[0]] }); } catch (e) { badGrid = true; }
    ok(badGrid, "songs: a swing_grid other than 1/16 or 1/8 is refused");
  }
  ok(/"swing": 0,/.test(readFileSync(join(HERE, "../tests/example-song.json"), "utf8")) && /swing = Math\.round\(spec\.swing == null \? 0/.test(html)
    && /"swing": 0, "drum_level"/.test(readFileSync(join(HERE, "../tools/gp2song.py"), "utf8")),
    "songs: straight by default (swing 0: the example, the editor's packer, the importer)");
  ok(ev.pos === 11 * 12 && ev.req === -1 && !ev.wait && !ev.end && Math.floor((ev.pos % P.barU(spec.sections[0])) / 48) === 2,
    "play: each step carries what the LIVE view shows: its place (step 11 = beat 3), nothing cued, no fill, no ending");
  ok(/id="play-live"/.test(html) && /id="pl-beats"/.test(html) && /id="pl-prog"/.test(html) && /function playLive\(\)/.test(html)
    && /const now = PCLK\.heard\(ctx, performance\.now\(\), performance\.now\(\)\) \+ LIVE_LEAD\.ms \/ 1000;[^\n]*\n[^\n]*\n\s*while \(q\.length && q\[0\]\.at <= now\)/.test(html)
    && /const LIVE_LEAD = \{ key: "backbeat-live-lead", ms: 50 \};/.test(html) && /id="live-lead"/.test(html),
    "play: the LIVE view (beats, bar, progress, what comes, tiles) follows the audio clock as heard, ahead by the screen's delay (Screen ahead, 50 ms)");
  ok(/const PLAY_AHEAD = 0\.05, PLAY_PUMP_MS = 10;/.test(html) && /SPLAY\.next < ctx\.currentTime \+ PLAY_AHEAD/.test(html) &&
     /for \(const s of SPLAY\.srcs \|\| \[\]\) if \(s\.t0 > SPLAY\.ctx\.currentTime\)/.test(html),
    "play: steps scheduled 50 ms ahead (150 until 2026-10-22: a pedal message that late), a stop cancels the hits not yet heard");
  ok(/const pen = \{ n: "x", h: "X", s: "s", g: "g", x: "" \}/.test(html) && /\["s", "soft", "s"\]/.test(html) && /sedKeys: "Keys: n normal, h hard, s soft,/.test(html)
    && E.SNG.LEVELS.s === 2 && !("o" in E.SNG.LEVELS) && E.SNG.LEVEL_CHAR === "xgsX" && /\.sedgrid button\.c\.hs \{/.test(html),
    "section editor: the pen's keys are their first letters (n normal, h hard, s soft, g ghost; x erase); soft is 's' in a song (no 'o')");
  ok(/id="pedal-clock"/.test(html) && /function syncId\(\) \{ return dev && dev\.gdesc \? dev\.gdesc\.findIndex\(\(d\) => d && d\.label === "SYNC"\)/.test(html)
    && /userSet\(1, gi, \+\$\("pedal-clock"\)\.value, true\)/.test(html) && /\{"MIDI CLOCK IN", RK_MI, MI_CLOCK\}/.test(fw("ui_menu.c"))
    && /N_SYNC\[\] = \{"INT", "USB", "TRS"\}/.test(fw("params.c")),
    "pedal card: MIDI clock in (off, TRS, USB) writes the FM-1's SYNC global (0 off, 1 USB, 2 TRS), as SETUP > PEDAL > MIDI CLOCK IN");
  ok(/\/\^\(\?:Digit\|Numpad\)\(\[1-8\]\)\$\/\.exec\(e\.code\)/.test(html) && /e\.key === "f"\) PLAY\.fillNext/.test(html) && /data-t="playKeys"/.test(html)
    && /e\.key === "F"\) PLAY\.fillNext\(SPLAY\.st, true\)/.test(html) && /e\.key === "g"\) PLAY\.fillNext\(SPLAY\.st, "end"\)/.test(html)
    && /id="play-fillend" data-t="playFillEnd"/.test(html) && /<td>CC 21 2<\/td><td data-t="playC21e">/.test(html)
    && /@media \(max-width: 600px\) \{/.test(html) && /body\.live #grvcard, body\.live #play-bar p\.bar \{ display: none; \}/.test(html)
    && /\.sedgrid \{ --cell: 26px; \}/.test(html) && /cols\.push\("var\(--cell, 18px\)"\)/.test(html)
    && /playKeys: "keys: 1–8 a section \(0: switches to 9–16/.test(html) && /SPLAY\.bank = SPLAY\.bank \? 0 : 1/.test(html)
    && /\+ 8 \* \(SPLAY\.bank \|\| 0\)/.test(html) && /plive-tiles rows-\$\{Math\.max\(1, Math\.ceil\(n \/ 4\)\)\}/.test(html),
    "play: keys 1..8 by the key (shift and the keypad too; 0: sections 9..16), f the fill, the tiles in rows of four as the device");
  P.fillNext(st); P.request(st, 1);                       /* CC 21 with CC 20 on A's step 12, the bar's last beat: the next
                                                              bar (A again) is the fill, whole, then B on the bar after it */
  ok(st.fillWait && !st.fill && !st.atEnd, "play: the fill asked in the bar's last beat: the next bar; B after it");
  for (let i = 12; i < 16; i++) ev = P.tick(st);
  ok(!ev.fill && st.fill && st.sec === 0 && st.req === 1, "play: fill and B asked in A's last beat: not this bar (the next one the fill), B waits");
  const fillHits = [];
  for (let i = 0; i < 16; i++) { ev = P.tick(st); if (i >= 12) fillHits.push(ev.hits.some((h) => h.lane === E.SNG.laneIndex("HITOM"))); }
  ok(ev.fill && ev.sec === 0 && fillHits.join() === "true,false,true,false" && ev.newBar, "play: ..A again as the fill: its FILL ONLY toms on 13 and 15");
  ev = P.tick(st);
  ok(st.sec === 1 && ev.sec === 1 && ev.step === 0 && !ev.fill && ev.hits.some((h) => h.lane === E.SNG.laneIndex("CRASH")) && st.req < 0, "play: B on the bar with its crash, the fill over");
  for (let i = 1; i < 16; i++) ev = P.tick(st);
  ok(ev.newBar && st.bar === 1 && st.sec === 1, "play: B's second bar (32 steps = 2 bars)");
  {   /* a section asked for waits for the one playing to end its pattern: B (2 bars) asked for in its first bar plays
       * its second (the fill), the section lands after it; asked for in the last bar: the rest of it the fill */
    const w = P.create(spec);
    P.request(w, 1); for (let i = 0; i < 4; i++) P.tick(w);          /* B, 4 steps into its first bar */
    P.request(w, 0);
    ok(w.req === 0 && w.atEnd && !w.fill, "play: asked for in B's first bar: cued, no fill");
    let e; for (let i = 4; i < 16; i++) e = P.tick(w);
    ok(e.newBar && w.sec === 1 && w.bar === 1 && !w.fill && w.req === 0, "play: ..B's second bar, no fill of its own, the request waits");
    for (let i = 0; i < 16; i++) e = P.tick(w);
    ok(w.sec === 0 && w.step === 0 && !w.fill && !w.atEnd && w.req < 0, "play: ..the section lands at B's end");
    P.request(w, 1); for (let i = 0; i < 16; i++) P.tick(w);          /* A (1 bar) -> B on the next bar */
    for (let i = 0; i < 20; i++) P.tick(w);                          /* 4 steps into B's second bar */
    P.request(w, 2);
    ok(w.sec === 1 && w.bar === 1 && !w.fill && w.atEnd, "play: asked for in B's last bar: cued, no fill");
    for (let i = 20; i < 32; i++) P.tick(w);
    ok(w.sec === 2 && w.bar === 0, "play: ..the section on the bar");
    P.request(w, 1); for (let i = 0; i < 16; i++) P.tick(w);          /* OUT (1 bar) -> B */
    for (let i = 0; i < 4; i++) P.tick(w);
    P.ending(w, null);                                               /* the outro after B's end */
    ok(w.req === 2 && w.atEnd && !w.fill && w.endReq === 1, "play: the ending waits for B's end too");
    for (let i = 4; i < 32; i++) P.tick(w);
    ok(w.sec === 2 && w.endBars === 1, "play: ..the outro after it");
    {   /* the outro with an entry (2026-10-28, the firmware's bug too: the outro's bars counted from the landing, the
         * stop came as the entry ended): the entry, the pattern once, the stop; a fill in the entry: the stop at its end */
      const es = JSON.parse(JSON.stringify(spec)); es.sections[2].entry = { bars: 1, lanes: { CRASH: "X..............." } };
      const u = P.create(es);
      P.request(u, 0); for (let i = 0; i < 4; i++) P.tick(u);          /* A, 4 steps in */
      P.ending(u, null);
      ok(u.req === 2 && u.atEnd && u.endReq === 1, "play: the ending, the outro has an entry: cued after A's end");
      for (let i = 4; i < 16; i++) P.tick(u);
      ok(u.sec === 2 && !!u.eb && u.ebB === 1 && u.endEb && !u.endBars && u.endReq === 1, "play: ..the outro lands through its entry, its bars not counted yet");
      for (let i = 0; i < 16; i++) P.tick(u);
      ok(u.playing && u.sec === 2 && !u.eb && u.endBars === 1 && !u.endReq && u.bar === 0, "play: ..the entry over: the pattern, its bar counted from here");
      for (let i = 0; i < 16; i++) P.tick(u);
      ok(!u.playing, "play: ..the pattern once, then the stop");
      const f = P.create(es);
      P.request(f, 0); for (let i = 0; i < 4; i++) P.tick(f);
      P.ending(f, null); for (let i = 4; i < 20; i++) P.tick(f);        /* the outro's entry, 4 steps in */
      ok(f.sec === 2 && !!f.eb && f.endEb, "play: the outro's entry playing");
      P.fillNext(f);
      ok(f.fill && !f.eb && !f.endEb && f.endBars === 1 && !f.endReq, "play: a fill in the outro's entry cuts it, the stop at the fill's end");
      for (let i = 4; i < 16; i++) P.tick(f);
      ok(!f.playing, "play: ..the stop at the fill's end");
    }
    const v = P.create({ name: "N", bpm: 100, sections: [spec.sections[1]] });
    P.request(v, 0); for (let i = 0; i < 4; i++) P.tick(v);
    P.ending(v, null);
    ok(v.endBars === 2 && v.atEnd && !v.fill && v.req < 0, "play: an ending with no outro: B's end, no fill");
    for (let i = 4; i < 16; i++) P.tick(v);
    ok(v.playing && !v.fill, "play: ..the last bar");
    for (let i = 0; i < 16; i++) P.tick(v);
    ok(!v.playing, "play: ..then the stop");
  }
  {   /* CC 27 with a fill (2026-11-11, asked: "the section transition takes precedence over the fill, and the fill does
       * not play"): a fill waiting is dropped, one playing plays out its bar and ends at the bar line, where the section
       * comes (2026-11-22; until then it was dropped on the spot, the pattern back for the rest of the bar); one asked for
       * at the same step as the CC 27 (one switch) is unheard; a fill asked for while a CC 27 waits is ignored; CC 20
       * keeps the fill, the change on the bar after it (below) */
    const q = P.create(spec);
    P.request(q, 1); for (let i = 0; i < 4; i++) P.tick(q);   /* B (2 bars, no fill bar of its own), its second beat */
    P.fillNext(q);
    ok(q.fill && q.fillBars === 2, "play: CC 27 over a fill: a fill playing in B");
    for (let i = 4; i < 8; i++) ev = P.tick(q);              /* a beat into the fill */
    ok(ev.fill, "play: ..the fill heard");
    P.request(q, 0, true);
    ok(q.req === 0 && !q.atEnd && q.fill && q.fillBars === 1 && !q.fillWait && q.nextBar, "play: ..CC 27: the fill out to the bar line, A cued there");
    P.fillNext(q); P.fillNext(q, true); P.fillNext(q, "end");
    ok(q.fill && q.fillBars === 1 && !q.fillWait, "play: ..a fill asked for meanwhile: ignored");
    for (let i = 8; i < 15; i++) ev = P.tick(q);
    ok(ev.fill && q.fill && q.sec === 1, "play: ..the fill to the bar's last step");
    P.tick(q);
    ok(q.sec === 0 && q.req < 0 && !q.fill && !q.nextBar && q.bar === 0, "play: ..A on the next bar, B's second bar never comes");
    for (let i = 0; i < 4; i++) P.tick(q);
    P.fillNext(q); P.request(q, 1, true);
    ok(q.req === 1 && !q.fill && !q.fillWait, "play: one switch, the fill from now then CC 27: unheard");
    for (let i = 4; i < 16; i++) P.tick(q);
    ok(q.sec === 1 && !q.fill, "play: ..B on the next bar");
    for (let i = 0; i < 4; i++) P.tick(q);
    P.request(q, 0, true); P.fillNext(q);
    ok(q.req === 0 && !q.fill && !q.fillWait, "play: one switch, CC 27 then the fill from now: ignored");
    for (let i = 4; i < 16; i++) P.tick(q);
    ok(q.sec === 0 && q.req < 0 && !q.fill && q.bar === 0, "play: ..A on the next bar");
    for (let i = 0; i < 4; i++) P.tick(q);
    P.request(q, 1, true); P.fillNext(q); P.fillNext(q, true); P.fillNext(q, "end");
    ok(q.req === 1 && !q.atEnd && !q.fill && !q.fillWait, "play: CC 27 first: the fills asked for after it ignored (now, the next bar, at the end)");
    for (let i = 4; i < 16; i++) P.tick(q);
    ok(q.sec === 1 && !q.fill && !q.fillWait, "play: ..B on the next bar, no fill");
    for (let i = 0; i < 4; i++) P.tick(q);
    P.fillNext(q, true); P.request(q, 0, true);
    ok(q.req === 0 && !q.fill && !q.fillWait, "play: one switch, the fill on the next bar then CC 27: no fill");
    for (let i = 4; i < 16; i++) P.tick(q);
    ok(q.sec === 0 && !q.fill, "play: ..A on the next bar");
    for (let i = 0; i < 4; i++) P.tick(q);
    P.fillNext(q); P.request(q, 1);
    ok(q.req === 1 && !q.atEnd && q.fill, "play: CC 20 keeps its way: the fill, then the change at its end");
  }
  P.request(st, 0, true);                                  /* CC 27: on the next bar, without waiting for B's end, no fill */
  ok(!st.atEnd && !st.fill && st.req === 0, "play: CC 27: cued for the next bar, no fill");
  for (let i = 0; i < 16; i++) ev = P.tick(st);            /* the rest of bar 2 */
  ok(st.sec === 0 && !st.fill && st.req < 0, "play: ..the section on the next bar");
  for (let i = 0; i < 16; i++) ev = P.tick(st);            /* (a bar of A) */
  P.fillNext(st);                                          /* CC 21 at the start of A's second bar (not in its last beat): the
                                                              rest of this bar is the fill (A: 1 bar, no fill bar of its own, so
                                                              fill mode to its end is this bar; 2026-10-17: no restart after) */
  ok(st.fill && st.fillBars === 1 && !st.fillWait, "play: the fill asked at a bar's start: this bar");
  for (let i = 0; i < 8; i++) ev = P.tick(st);
  ok(ev.fill && st.fill, "play: ..the fill through the bar");
  for (let i = 8; i < 16; i++) ev = P.tick(st);
  ok(ev.fill && ev.newBar && !st.fill && !st.fillBars && st.sec === 0 && st.bar === 2 && st.step === 32, "play: ..over at the bar line, A on (its bar count too: no restart without a fill bar)");
  {   /* the bar the player's screen counts (PLAY.barLabel, as seq.c live_bar_now; 2026-11-12): the pattern's; a fill playing
       * the fill bar of its own, that phrase's bars; an entry's or break's, named */
    const s2 = { name: "X", time: "4/4", div: "1/16", steps: 16, lanes: {}, fillbar: { steps: 32, lanes: {} } };   /* a 2-bar fill bar */
    const L = (e, s) => { const l = P.barLabel(e, s); return `${l.word} ${l.bar + 1} / ${l.bars}`; };
    ok(L({ bar: 5, fill: false, fillBars: 0, ebB: 0 }, spec.sections[1]) === "BAR 2 / 2", "play: the bar label: the pattern's bar");
    ok(L({ bar: 7, fill: true, fillBars: 2, ebB: 0 }, s2) === "FILL 1 / 2" && L({ bar: 8, fill: true, fillBars: 1, ebB: 0 }, s2) === "FILL 2 / 2",
       "play: ..a fill playing the fill bar of its own: the phrase's bars");
    ok(L({ bar: 1, fill: true, fillBars: 1, ebB: 0 }, spec.sections[1]) === "BAR 2 / 2", "play: ..a fill without one: the pattern's bar still");
    ok(L({ bar: 2, fill: false, ebB: 4, ebBrk: false }, s2) === "ENTRY 3 / 4" && L({ bar: 0, fill: false, ebB: 1, ebBrk: true }, s2) === "BREAK 1 / 1",
       "play: ..an entry's and a break's bars, named");
    const w = P.create(spec);
    P.request(w, 1); for (let i = 0; i < 4; i++) P.tick(w);
    P.fillNext(w); const e = P.tick(w);                   /* (B: no fill bar; the event carries the bars left and no entry) */
    ok(e.fill && e.fillBars === 2 && e.ebB === 0 && !e.ebBrk, "play: ..the event carries the fill's bars left");
  }
  {   /* in B (2 bars, no fill bar of its own): fill mode from the press to B's end (2026-10-17): asked in its first bar,
       * both bars; in its last, the rest of it; then B on from its top, no restart. Asked in a bar's last beat: the
       * whole next bar (B's last bar: the next cycle); with a section (before or after it): the section at the fill's
       * end, B's end */
    const h = P.create(spec);
    P.request(h, 1); for (let i = 0; i < 4; i++) P.tick(h);
    P.fillNext(h);
    ok(h.fill && h.fillBars === 2, "play: fill in B's first bar: to B's end, both bars");
    for (let i = 4; i < 16; i++) P.tick(h);
    ok(h.fill && h.fillBars === 1 && h.bar === 1 && h.sec === 1, "play: ..B's second bar, the fill still");
    for (let i = 16; i < 32; i++) P.tick(h);
    ok(!h.fill && h.bar === 2 && h.step === 32 && h.sec === 1, "play: ..over at B's end, B on from its top, its count on");
    for (let i = 0; i < 20; i++) P.tick(h);                           /* into B's last bar */
    P.fillNext(h);
    ok(h.fill && h.fillBars === 1 && h.bar === 3, "play: fill in B's last bar: the rest of it");
    for (let i = 20; i < 32; i++) P.tick(h);
    ok(!h.fill && h.bar === 4 && h.step === 64, "play: ..over at B's end, no restart");
    for (let i = 0; i < 12; i++) P.tick(h);                           /* the last beat of B's first bar */
    P.fillNext(h);
    ok(!h.fill && h.fillWait, "play: fill asked in the bar's last beat: not this bar");
    for (let i = 12; i < 16; i++) P.tick(h);
    ok(h.fill && !h.fillWait && h.fillBars === 1 && h.bar === 5, "play: ..the next bar the fill, whole (B's last: the rest is one bar)");
    P.fillNext(h);
    ok(h.fill && h.fillBars === 1 && !h.fillWait, "play: ..asked again while it plays: nothing new");
    for (let i = 0; i < 12; i++) P.tick(h);                           /* the fill's last beat */
    P.fillNext(h);
    ok(h.fill && h.fillWait, "play: ..asked again in the fill's last beat: another one next bar");
    for (let i = 12; i < 16; i++) P.tick(h);
    ok(h.fill && !h.fillWait && h.fillBars === 2 && h.bar === 6 && h.step === 96, "play: ..the next cycle (B's two bars) a fill too, straight on, no restart between");
    for (let i = 0; i < 16; i++) P.tick(h);
    ok(h.fill && h.fillBars === 1 && h.bar === 7, "play: ..its second bar still the fill");
    for (let i = 0; i < 16; i++) P.tick(h);
    ok(!h.fill && h.bar === 8 && h.step === 128, "play: ..over after it, B on");
    P.fillNext(h); P.request(h, 0);
    ok(h.fill && h.fillBars === 2 && h.req === 0 && !h.atEnd, "play: a fill with a section: the section at the fill's end (B's end: no fill bar)");
    for (let i = 0; i < 16; i++) P.tick(h);
    ok(h.sec === 1 && h.fill && h.req === 0, "play: ..B's second bar, the fill, A waits");
    for (let i = 0; i < 16; i++) P.tick(h);
    ok(h.sec === 0 && !h.fill && h.req < 0 && h.step === 0, "play: ..A at B's end");
    P.request(h, 1); for (let i = 0; i < 16; i++) P.tick(h);          /* B again, after A's bar */
    for (let i = 0; i < 4; i++) P.tick(h);
    P.request(h, 0);
    ok(h.req === 0 && h.atEnd, "play: a section cued at B's end..");
    P.fillNext(h);
    ok(h.req === 0 && !h.atEnd && h.fill && h.fillBars === 2, "play: ..then a fill: the change at the fill's end (B's end as well)");
    for (let i = 4; i < 32; i++) P.tick(h);
    ok(h.sec === 0 && h.bar === 0, "play: ..A at B's end");
    const v = P.create({ name: "N", bpm: 100, sections: [spec.sections[1]] });
    P.request(v, 0); for (let i = 0; i < 4; i++) P.tick(v);
    P.fillNext(v); P.ending(v, null);
    {   /* CC 21 value 1 (fillNext(st, true), 2026-10-16): the whole next bar from anywhere in this one; in a fill, the
         * next bar a fill too; with a section, the section on the bar after the fill bar */
      const n = P.create(spec);
      P.request(n, 1); for (let i = 0; i < 4; i++) P.tick(n);         /* B's first bar, its second beat */
      P.fillNext(n, true);
      ok(!n.fill && n.fillWait, "play: the fill on the next bar asked mid-bar: not this bar");
      for (let i = 4; i < 16; i++) P.tick(n);
      ok(n.fill && !n.fillWait && n.fillBars === 1 && n.bar === 1, "play: ..the next bar the fill, whole");
      P.fillNext(n, true);
      ok(n.fill && n.fillWait, "play: ..asked again in the fill's first beat: another one next bar");
      for (let i = 0; i < 16; i++) P.tick(n);
      ok(n.fill && !n.fillWait && n.fillBars === 2 && n.bar === 2, "play: ..the next cycle a fill too (no fill bar: to B's end), straight on, no restart between");
      for (let i = 0; i < 16; i++) P.tick(n);
      ok(n.fill && n.fillBars === 1 && n.bar === 3, "play: ..its second bar still");
      for (let i = 0; i < 16; i++) P.tick(n);
      ok(!n.fill && n.bar === 4 && n.step === 64 && n.sec === 1, "play: ..over after it, B on");
      for (let i = 0; i < 4; i++) P.tick(n);
      P.fillNext(n, true); P.request(n, 0);
      ok(n.fillWait && n.req === 0 && !n.atEnd, "play: the fill on the next bar with a section: the section on the bar after the fill bar");
      for (let i = 4; i < 16; i++) P.tick(n);
      ok(n.fill && n.fillBars === 1 && n.sec === 1 && n.req === 0, "play: ..the fill first (B's last bar), still B");
      for (let i = 0; i < 16; i++) P.tick(n);
      ok(!n.fill && n.sec === 0 && n.req < 0 && n.step === 0, "play: ..then A");
    }
    ok(v.fill && v.fillBars === 2 && v.endBars === 2 && v.atEnd && v.req < 0, "play: an ending with no outro, a fill playing (to B's end: no fill bar)");
    for (let i = 4; i < 16; i++) P.tick(v);
    ok(v.playing && v.fill, "play: ..B's second bar, the fill");
    for (let i = 0; i < 16; i++) P.tick(v);
    ok(!v.playing, "play: ..the stop at the fill's end, B's end");
  }
  P.ending(st, null);                                      /* the flagged outro */
  ok(st.req === 2 && st.endReq === 1 && !st.fill, "play: the ending takes the outro, no fill");
  for (let i = 0; i < 16; i++) ev = P.tick(st);
  ok(st.sec === 2 && st.endBars === 1 && st.playing, "play: the outro plays its bar");
  for (let i = 0; i < 16; i++) ev = P.tick(st);
  ok(!st.playing && st.stopped && P.tick(st) === null, "play: ..then the stop on the bar");
  {   /* the count-in (the device's setting mirrored): clicks first, the section after them; stop cancels; playing: unchanged */
    const c1 = P.create(spec, 1);
    P.request(c1, 1);
    const evs = [];
    for (let i = 0; i < 4; i++) evs.push(P.tick(c1));
    ok(c1.playing && evs.every((e) => e.hits.length === 0 && e.sec < 0) && evs.map((e) => e.click).join() === "2,1,1,1" && evs.map((e) => e.count).join() === "4,3,2,1"
      && Math.abs(evs[0].secs - 0.5) < 1e-9 && evs[3].newBar && !evs[2].newBar && c1.sec === 1 && c1.counting === 0,
      "play: count-in of a bar: four clicks a beat, the first accented, counted 4..1, nothing else");
    const e5 = P.tick(c1);
    ok(e5.sec === 1 && e5.step === 0 && e5.hits.some((h) => h.lane === E.SNG.laneIndex("CRASH")) && c1.req < 0, "play: ..then the section from its first step (B with its crash)");
    const c2 = P.create(spec, 2);
    P.request(c2, 0);
    { const e0 = P.tick(c2); ok(e0.ci === 1 && e0.ciN === 8 && e0.ciNum === 4 && e0.req === 0, "play: the count-in's steps carry COUNT 1 / 8 for the view"); }
    P.request(c2, 2);
    ok(c2.playing && c2.counting === 7 && c2.req === 2 && c2.sec < 0, "play: two bars; a section asked for during the count only changes what starts");
    P.stop(c2);
    ok(!c2.playing && c2.counting === 0 && P.tick(c2) === null, "play: stop during the count-in cancels it");
    const c3 = P.create(spec, 1);
    P.request(c3, 0);
    for (let i = 0; i < 5; i++) P.tick(c3);
    P.request(c3, 1);
    ok(c3.sec === 0 && !c3.fill && c3.req === 1 && !c3.counting, "play: playing, a section lands on the bar as before (no count-in)");
    ok(P.create(spec).countIn === 0 && (P.request(P.create(spec), 0), true), "play: without the setting nothing changes");
  }
  {   /* the section playing asked for again: nothing, not a restart (a fill before 2026-10-14); with an ending pending it
       * cancels the ending as any section; next / previous step through the sections, wrapping, the first / last from
       * stopped */
    const a = P.create(spec);
    P.request(a, 0);
    for (let i = 0; i < 5; i++) P.tick(a);
    P.request(a, 0);
    ok(a.sec === 0 && a.req < 0 && !a.fill && !a.fillBars, "play: the section playing pressed again: nothing, nothing cued");
    for (let i = 5; i < 16; i++) P.tick(a);
    const e1 = P.tick(a);
    ok(e1.sec === 0 && !e1.fill && e1.bar === 1 && e1.step === 0, "play: ..the section goes on (bar 2, not a restart)");
    P.request(a, 2); P.request(a, 0);
    ok(a.req === 0 && !a.fill, "play: with another section cued it is a request as any other");
    for (let i = 1; i < 16; i++) P.tick(a);
    P.ending(a, 2);
    P.request(a, 0);
    ok(a.req === 0 && a.endReq === 0 && !a.fillBars, "play: with an ending pending the same section cancels the ending instead");
    const b = P.create(spec);
    P.step(b, 1);
    ok(b.playing && b.sec === 0, "play: next from stopped starts with the first section");
    P.step(b, 1); P.step(b, 1);
    ok(b.req === 2 && !b.fill, "play: next twice in a bar: the last one counts (2), no fill");
    for (let i = 0; i < 16; i++) P.tick(b);
    P.step(b, 1);
    ok(b.sec === 2 && b.req === 0, "play: next wraps to the first");
    for (let i = 0; i < 16; i++) P.tick(b);
    P.step(b, -1);
    ok(b.sec === 0 && b.req === 2, "play: previous wraps to the last");
    const c = P.create(spec);
    P.step(c, -1);
    ok(c.sec === 2, "play: previous from stopped starts with the last section");
    const d = P.create({ name: "ONE", bpm: 120, sections: [spec.sections[0]] });
    P.step(d, 1); for (let i = 0; i < 3; i++) P.tick(d); P.step(d, 1);
    ok(d.sec === 0 && d.req < 0 && !d.fill && !d.fillBars, "play: next with a single section lands on it: nothing");
  }
  {   /* the player's default kit: web/kit/LANE_note.wav as the page fetches them (PLAY_NOTE in editor.html) */
    const notes = JSON.parse((/const PLAY_NOTE = (\{[^}]*\})/.exec(html) || [])[1].replace(/(\w+):/g, '"$1":'));
    const have = E.SNG.LANES.filter((l) => existsSync(join(HERE, "kit", `${l}_${notes[l]}.wav`)));
    ok(have.length === 16 && existsSync(join(HERE, "kit", "ATTRIBUTION.txt")), `play: the kit served next to the editor: ${have.length} lanes (Muldjord), with its attribution`);
    ok(/kitPreload\(\)/.test(html) && /kitPreloaded:/.test(html), "kits: the Drum kit page preloads the served kit onto empty pads");
    ok(readFileSync(join(HERE, "gp2song.py"), "utf8") === readFileSync(join(HERE, "../tools/gp2song.py"), "utf8"), "gpi: web/gp2song.py is tools/gp2song.py (the page fetches it next to the editor)");
  }
  {   /* the ending while the flagged outro plays already (nothing cued): it plays to its end, then the stop (pedal.c) */
    const o = P.create(spec), k = P.outro(spec);
    P.request(o, k); for (let i = 0; i < 4; i++) P.tick(o);
    P.ending(o, null);
    ok(o.req < 0 && o.atEnd && o.endBars === P.bars(spec, k) && o.playing, "play: the ending while its outro plays: to the outro's end");
    for (let i = 4; i < 16 * P.bars(spec, k) + 1; i++) P.tick(o);
    ok(!o.playing, "play: ..then the stop");
  }
  {   /* a section on the next bar with the ending (shift-k then the ending, one switch sending CC 27 n and CC 22 127;
       * 2026-11-22): no outro flagged, the section cued is the ending's, in its manner: on the next bar, once, then the
       * stop; the other order the same (its outro asked for again keeps the ending) */
    const nspec = { name: "N", bpm: 100, sections: spec.sections.map((s) => ({ ...s, outro: false })) };
    for (const order of [0, 1]) {
      const n = P.create(nspec);
      P.request(n, 1); for (let i = 0; i < 6; i++) P.tick(n);   /* B (2 bars), mid-bar */
      if (order) { P.ending(n, 2); P.request(n, 2, true); } else { P.request(n, 2, true); P.ending(n, null); }
      ok(n.req === 2 && n.nextBar && !n.atEnd && n.endReq === P.bars(nspec, 2) && !n.endBars, `play: CC 27 with the ending (order ${order}): the section cued is the ending's, on the next bar`);
      for (let i = 6; i < 16; i++) P.tick(n);
      ok(n.sec === 2 && n.bar === 0 && n.endBars === P.bars(nspec, 2) && n.playing, "play: ..on the next bar, once");
      for (let i = 0; i < 16 * P.bars(nspec, 2); i++) P.tick(n);
      ok(!n.playing, "play: ..then the stop");
    }
  }
  const st2 = P.create({ name: "N", bpm: 100, sections: [spec.sections[0]] });
  P.request(st2, 0); P.tick(st2); P.ending(st2, null);
  ok(st2.endBars === 1 && !st2.fill && st2.req < 0, "play: an ending with no outro: stop on the next bar, no fill");
  for (let i = 0; i < 16; i++) P.tick(st2);
  ok(!st2.playing, "play: ..stopped");
}

/* ------------------------------------- fm1-drummer: the section editor's operations (SED) --- */
function editorSed() {
  const S = E.SED;
  {   /* a section is whole bars of its time (the FM-1 counts bars): one that is not is flagged, with the signature that
       * fits (tools/fm1_song.py bar_fit, the same rule) */
    const intro = { ...S.blank("INTRO", 4) }, fit = S.barFit(intro);
    ok(fit && fit.bars === 0.25 && fit.sig === "1/4" && !S.barFit(S.setTime(intro, fit.sig)), "sed: 4 steps of 1/16 in 4/4 flagged, \"1/4\" fits (then no flag)");
    ok(!S.barFit(S.blank("VERSE", 32)) && S.barFit(S.blank("V", 20)).sig === "5/4" && !S.barFit(S.setTime(S.blank("S", 14), "7/8")),
      "sed: whole bars not flagged; 20 steps: \"5/4\"; 14 sixteenths of 7/8 whole");
    ok(/id="sed-barwarn"/.test(html) && /id="sed-barfix"/.test(html) && /sedBarFix: "Set time to \{sig\}"/.test(html) && /sedBarFix: "拍子を \{sig\} に"/.test(html),
      "sed: the warning and its fix button in the page, English and Japanese");
  }
  let sec = S.blank("VERSE", 32);
  ok(sec.steps === 32 && sec.div === "1/16" && Object.keys(sec.lanes).length === 0 && !sec.fill, "sed: a blank section");
  sec = S.setHit(sec, "KICK", 0, "x"); sec = S.setHit(sec, "KICK", 8, "X"); sec = S.setHit(sec, "SNARE", 4, "x", 2); sec = S.setHit(sec, "HAT", 2, "g");
  ok(sec.lanes.KICK === "x.......X......................." && sec.lanes.SNARE[4] === "x" && sec.ratchets.SNARE[4] === "2" && sec.lanes.HAT[2] === "g", "sed: hits with levels and a ratchet");
  ok(S.cell(sec, "SNARE", 4).rat === 2 && S.cell(sec, "KICK", 8).hit === "X" && S.cell(sec, "KICK", 1).hit === "", "sed: cells read back");
  {   /* a flam on a hit: the pen's flam box (key l); kept through split, merge, copy / paste; gone with the hit */
    let f = S.setHit(sec, "SNARE", 12, "x", 1, "", true);
    ok(f.flams.SNARE === "............f..................." && S.cell(f, "SNARE", 12).flam === true && S.cell(f, "SNARE", 4).flam === false, "sed: a flam set with the hit");
    const p2 = S.split(f, 1);
    ok(p2[0].flams.SNARE === "............f..." && !("flams" in p2[1]) && S.merge(p2[0], p2[1]).flams.SNARE === f.flams.SNARE, "sed: the flam through split and merge");
    const clip = S.copyCols(f, 12, 13), pasted = S.pasteCols(f, 20, clip);
    ok(clip.flams.SNARE === "f." && pasted.flams.SNARE === "............f.......f..........." && !("flams" in S.clearCols(pasted, 0, 31)), "sed: the flam copied, pasted and cleared with its column");
    ok(!("flams" in S.setHit(f, "SNARE", 12, "")) && !("flams" in S.norm({ ...f, flams: { SNARE: "f..............................." } })), "sed: a flam goes with its hit; one without a hit is dropped");
    const fb = S.fbAdd(S.setHit(f, "SNARE", 28, "x", 1, "", true)), fb2 = S.fbSetHit(fb, "KICK", 2, "X", 1, true);   /* (the fill bar
                                                        starts as the last bar: steps 16..31) */
    ok(fb.fillbar.flams.SNARE === "............f..." && fb2.fillbar.flams.KICK === "..f............." && S.fbCell(fb2, "KICK", 2).flam === true, "sed: the fill bar takes the flam from the last bar, and its own");
    ok(/case "l": SONGED\.flam = !SONGED\.flam/.test(html) && /id="sed-flam"/.test(html) && /SONGED\.rat, SONGED\.mark, SONGED\.flam\)/.test(html) && /button\.c\.fl \{ border-left/.test(html)
      && /sedFlam: "flam"/.test(html) && /sedFlam: "フラム"/.test(html) && /l flam \(a grace note before the hit\)/.test(html),
      "sed: the flam box in the pen row, the key l, the cell's bar, the help in both languages");
  }
  {   /* the grid draws a glyph a level: a hit character without one would show "undefined" in its cell (a soft hit did:
       * the table kept 'o', the letter soft had before 's') */
    const m = /const SED_GLYPH = \{([^}]*)\}/.exec(html), keys = m ? [...m[1].matchAll(/(\w): "/g)].map((x) => x[1]) : [];
    ok([...S.LEVELS].every((ch) => keys.includes(ch)) && keys.every((ch) => S.LEVELS.includes(ch)), "sed: a glyph for each hit level (normal, hard, soft, ghost), no other");
  }
  sec = S.setHit(sec, "SNARE", 4, "");
  ok(!("SNARE" in sec.lanes) && !sec.ratchets, "sed: a cleared lane and its ratchet go away");
  sec = S.setCond(sec, 28, "F"); sec = S.setCond(sec, 29, "N");
  ok(sec.fill.length === 32 && sec.fill[28] === "F" && sec.fill[29] === "N", "sed: fill conditions");
  const parts = S.split(sec, 1);
  ok(parts && parts[0].steps === 16 && parts[1].steps === 16 && parts[0].lanes.KICK === "x.......X......." && !("KICK" in parts[1].lanes) && parts[1].fill[12] === "F" && parts[1].name === "VERSE 2", "sed: split at bar 1");
  ok(S.split(sec, 2) === null && S.split(sec, 0) === null, "sed: no split outside the pattern");
  const back = S.merge(parts[0], parts[1]);
  ok(back.steps === 32 && back.lanes.KICK === sec.lanes.KICK && back.fill === sec.fill, "sed: merge gives the section back");
  ok(S.merge(parts[0], S.setDiv(parts[1], "1/8")) === null && S.merge(S.blank("A", 128), S.blank("B", 128)) === null && S.merge(S.blank("A", 40), S.blank("B", 40)).steps === 80, "sed: no merge across divisions or over 255 steps (80 fits since 2026-11-08)");
  {   /* the division changed (2026-10-29): the hits keep their place on the beat (the firmware does the same: seq.c
       * pattern_rediv): 1/16 -> 1/8 keeps every other step with its ratchet, flam, mark and condition, the 16ths between
       * go; 1/8 -> 1/16 puts an empty step between; a triplet keeps the beats; the fill bar, entry and break follow; over
       * 64 steps refused */
    let d = S.setHit(S.blank("D", 16), "KICK", 0, "x"); d = S.setHit(d, "KICK", 2, "X", 2); d = S.setHit(d, "SNARE", 4, "x", 1, "", true);
    d = S.setHit(d, "HAT", 3, "g", 1, "F"); d = S.setHit(d, "HAT", 6, "x", 1, "N"); d = S.setCond(d, 2, "F"); d = S.setCond(d, 3, "N");
    const e = S.setDiv(d, "1/8");
    ok(e.steps === 8 && e.div === "1/8" && e.lanes.KICK === "xX......" && e.ratchets.KICK === ".2......" && e.lanes.SNARE === "..x....." && e.flams.SNARE === "..f....."
      && e.lanes.HAT === "...x...." && e.fills.HAT === "...N...." && e.fill === ".F......",
      "sed: 1/16 -> 1/8: every other step kept in its place, its ratchet, flam, mark and condition with it, the 16ths between gone");
    const g = S.setDiv(e, "1/16");
    ok(g.steps === 16 && g.div === "1/16" && g.lanes.KICK === "x.X............." && g.ratchets.KICK === "..2............." && g.lanes.SNARE === "....x..........." && g.flams.SNARE === "....f..........."
      && g.lanes.HAT === "......x........." && g.fills.HAT === "......N........." && g.fill === "..F.............", "sed: 1/8 -> 1/16: an empty step between, the hits where they were");
    const t8 = S.setDiv(d, "8T");
    ok(t8.steps === 12 && t8.lanes.KICK === "x..........." && t8.lanes.SNARE === "...x........" && !t8.lanes.HAT && S.setDiv(t8, "1/16").lanes.SNARE === "....x...........",
      "sed: 1/16 -> 8T: the beats stay (12 steps), the rest goes; and back");
    ok(S.setDiv(S.blank("L", 128), "1/32") === null && S.setDiv(S.blank("L", 40), "1/32").steps === 80 && S.setDiv(S.blank("L", 32), "1/32").steps === 64 && S.setDiv(S.blank("L", 7), "1/8").steps === 4 && JSON.stringify(S.setDiv(d, "1/16")) === JSON.stringify(d),
      "sed: over 255 steps refused (128 -> 256); 40 -> 80 and 32 -> 64 fit; 7 sixteenths: 4 eighths (rounded up); the same division: as it is");
    let fb = S.fbAdd(S.setHit(d, "SNARE", 14, "x")); fb = S.ebSet(fb, "entry", 1); fb = S.ebSetHit(fb, "entry", "KICK", 4, "X"); fb = S.ebSetHit(fb, "entry", "KICK", 5, "x");
    const h = S.setDiv(fb, "1/8");
    ok(h.fillbar.steps === 8 && h.fillbar.lanes.SNARE === "..x....x" && h.fillbar.lanes.KICK === "xX......" && S.ebBars(h, "entry") === 1 && S.ebSteps(h, "entry") === 8 && h.entry.lanes.KICK === "..X.....",
      "sed: the fill bar and the entry follow (the 16th between gone)");
    {   /* a 2-bar pattern with a 4-bar fill bar (64 steps) onto 1/32: the pattern 64 steps, the fill bar 128, whole (255 a block
         * since 2026-11-08; the 2 bars that fit in 64 before); a 16-bar one (255 steps): the 7 bars that fit (224) */
      const w = S.setDiv(S.fbSet(S.blank("F", 32), 4), "1/32"), w16 = S.setDiv(S.fbSet(S.blank("F", 32), 15), "1/32");
      ok(S.fbBars(S.fbSet(S.blank("F", 32), 4)) === 4 && w.steps === 64 && w.fillbar.steps === 128 && S.fbBars(w) === 4 && w16.fillbar.steps === 224 && S.fbBars(w16) === 7,
        "sed: a 4-bar fill bar onto 1/32: whole, 128 steps; a 15-bar one: the 7 bars that fit");
    }
    ok(S.divLoss(d, "1/8") === 1 && S.divLoss(d, "8T") === 3 && S.divLoss(d, "1/32") === 0 && S.divLoss(d, "1/16") === 0 && S.divLoss(fb, "1/8") === 2 && S.divLoss(S.blank("L", 40), "1/32") === 0,
      "sed: the hits a change would drop counted (1/8: the hat on 16th 3; 8T: 3 of 5; finer: none; the fill bar's hat and the entry's kick too)");
    ok(/sedDivLoss: "Changing to \{div\} drops \{n\} hit/.test(html) && /sedDivLoss: "\{div\} に変えると/.test(html) && /!rep\.moved && lossMsg && !confirm\(lossMsg\)/.test(html),
      "sed: the warning before hits are dropped, both languages, a confirm in the handler");
    {   /* the swing kept across the grids (2026-11-08, SED.redivMap, as seq.c rediv_map): under swing 67 a 1/8 "and" sounds on
         * the triplet, which 16T has a step for (step 4 of 6, not the straight step 3): the hit goes there with its ratchet,
         * flam, mark and condition, the fill bar's hit too; back to 1/8 it is the "and" again. A light swing (20) or none: the
         * written place. Two 16T hits, the straight step 3 and the triplet, onto a swung 1/8: the triplet's takes the "and", the
         * other goes. A shuffle (the swing on the 8ths) under 1/16 onto 8T: the first three 16ths of a beat are the triplets,
         * the fourth goes; without the shuffle the odd 16th sounds on the first triplet and keeps it, the straight 8th goes.
         * The page says so before (sedDivSwing), both languages */
      let s8 = S.blank("S", 8, "1/8");
      s8 = S.setHit(s8, "KICK", 0, "x"); s8 = S.setHit(s8, "KICK", 4, "x"); s8 = S.setHit(s8, "KICK", 5, "X", 2, "", true); s8 = S.setHit(s8, "SNARE", 2, "x"); s8 = S.setHit(s8, "SNARE", 6, "x");
      s8 = S.fbAdd(s8); s8 = S.setMark(s8, "KICK", 5, "F"); s8 = S.setCond(s8, 5, "F");   /* (the fill bar first: fbAdd takes the marked hits out of the pattern) */
      const t16 = S.setDiv(s8, "16T", 67), rep = S.divReport(s8, "16T", 67);
      ok(t16.steps === 24 && t16.lanes.KICK === "x...........x...X......." && t16.ratchets.KICK[16] === "2" && t16.flams.KICK[16] === "f" && t16.fills.KICK[16] === "F" && t16.fill[16] === "F"
        && t16.lanes.SNARE === "......x...........x....." && t16.fillbar.steps === 24 && t16.fillbar.lanes.KICK === "x...........x...X......." && rep.moved === 2 && rep.lost === 0,
        "sed: 1/8 -> 16T under swing 67: the \"and\" on the triplet step (4 of 6) with its ratchet, flam, mark and condition, the fill bar's too; 2 moved, none lost");
      const back = S.setDiv(t16, "1/8", 67);
      ok(back.steps === 8 && back.lanes.KICK === "x...xX.." && back.ratchets.KICK === ".....2.." && back.fill === ".....F.." && back.lanes.SNARE === "..x...x." && back.fillbar.lanes.KICK === "x...xX.."
        && S.divReport(t16, "1/8", 67).moved === 2 && S.divReport(t16, "1/8", 67).lost === 0, "sed: and back to 1/8: the \"and\" again");
      ok(S.setDiv(s8, "16T", 20).lanes.KICK === "x...........x..X........" && S.divReport(s8, "16T", 20).moved === 0 && S.setDiv(s8, "16T").lanes.KICK === "x...........x..X........"
        && S.setDiv(s8, "16T", 0, true).lanes.KICK === "x...........x..X........" && S.divLoss(s8, "16T") === 0,
        "sed: a light swing or none: the written place (the straight step 3 of 6)");
      const both = S.setHit(t16, "KICK", 15, "g");
      ok(S.setDiv(both, "1/8", 67).lanes.KICK === "x...xX.." && S.divReport(both, "1/8", 67).lost === 1 && S.setDiv(both, "1/8").lanes.KICK === "x...xg.." && S.divReport(both, "1/8").lost === 2,
        "sed: the straight step 3 and the triplet both set, onto a swung 1/8: the triplet's hit takes the \"and\"; unswung, the straight one (the triplet's go, the fill bar's too)");
      let sh = S.blank("H", 8);
      for (let i = 0; i < 8; i++) sh = S.setHit(sh, "HAT", i, "x");
      const t8s = S.setDiv(sh, "8T", 67, true), t8 = S.setDiv(sh, "8T", 67), rs = S.divReport(sh, "8T", 67, true);
      ok(t8s.steps === 6 && t8s.lanes.HAT === "xxxxxx" && rs.moved === 4 && rs.lost === 2 && t8.lanes.HAT === "xx.xx." && S.divReport(sh, "8T", 67).lost === 4 && S.setDiv(sh, "8T").lanes.HAT === "x..x..",
        "sed: a shuffle's 16ths onto 8T: three of each beat are the triplets, the fourth goes; the swing on the 16ths: the odd one sounds on the first triplet; no swing: the beats only");
      ok(/sedDivSwing: "Swing \{sw\} is on, so \{n\} hit/.test(html) && /sedDivSwing: "スウィング \{sw\} が有効/.test(html) && /rep\.moved && !confirm\(t\("sedDivSwing"\)/.test(html)
        && /SED\.setDiv\(sec, div, sw, on8\)/.test(html) && /on8 = SONGED\.spec\.swing_grid === "1\/8"/.test(html),
        "sed: the swing warning before the change, both languages, the song's swing and its grid handed to setDiv");
    }
    ok(/sedDivLong: "cannot change the division/.test(html) && /sedDivLong: "分割数を変えられません/.test(html) && /sedDivHelp: "Changing the division keeps the hits/.test(html) && /sedDivHelp: "分割数を変えても/.test(html)
      && /sayK\("sedDivLong"\); sedRender\(\)/.test(html) && /dv\.title = t\("sedDivHelp"\)/.test(html), "sed: the message and the help in both languages, the handler refuses");
  }
  ok(S.setSteps(sec, 16).lanes.KICK === "x.......X......." && S.setSteps(sec, 48).lanes.KICK.length === 48, "sed: steps cut and pad the strings");
  ok(S.setBars(sec, 3).steps === 48 && S.setBars({ ...sec, time: "7/8" }, 2).steps === 28 && S.setBars({ ...sec, div: "1/8" }, 4).steps === 32 && S.setBars({ ...sec, div: "8T", time: "7/8" }, 2).steps === sec.steps * 2,
    "sed: the length in bars of its time at its division (2026-11-08); a bar not whole steps: the pattern's length as the bar");
  {   /* every id once (2026-11-09: the pattern's bars select and the file's bar strip were both "sed-bars", so the
       * strip's buttons went into the select and the file's bars vanished from the page) */
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]), dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    ok(dup.length === 0 && ids.includes("sed-bars") && ids.includes("sed-nbars"), "editor: every element id once (duplicates: " + dup.join(", ") + ")");
  }
  ok(/id="sed-nbars"/.test(html) && /id="sed-steps-l" hidden/.test(html) && /\$\("sed-nbars"\)\.addEventListener\("change"/.test(html) && /sedBars: "bars"/.test(html) && /sedBars: "小節数"/.test(html),
    "editor: the section's length is a select of bars, the steps box beside it only when the length is not whole bars");

  const bars = [{ lanes: { KICK: "x...x...x...x...", HAT: "x.x.x.x.x.x.x.x." } }, { lanes: { KICK: "x...x...x.x.x...", SNARE: "....x.......x..." }, ratchets: { SNARE: "............2..." } }];
  const fb = S.fromBars(bars, "CHORUS");
  ok(fb.steps === 32 && fb.lanes.KICK === "x...x...x...x...x...x...x.x.x..." && fb.lanes.SNARE.slice(16) === "....x.......x..." && fb.ratchets.SNARE[28] === "2", "sed: a pattern from two bars of the file");
  const fill = { lanes: { HITOM: "............x.x.", LOWTOM: ".............x.x", KICK: "x...x...x...x..." } };
  const wf = S.withFill(fb, fill);
  ok(!wf.sec.fill && !wf.sec.fills && wf.sec.fillbar.steps === 16 && wf.sec.fillbar.lanes.HITOM === "............x.x." && wf.sec.fillbar.lanes.LOWTOM === ".............x.x"
    && wf.sec.fillbar.lanes.KICK === "x...x...x...x..." && !("SNARE" in wf.sec.fillbar.lanes) && wf.sec.lanes.KICK === fb.lanes.KICK && wf.dropped.length === 0,
    "sed: a bar of the file as the section's fill bar of its own (as it is; the pattern untouched)");
  {   /* the file's bars (1/16) onto the section's grid (2026-10-30: before, a fill, entry or break from the bars kept 16 steps
         a bar on a 1/8 section, read as twice the bars by the device and the player): a 1/8 section's fill bar has 8 steps
         a bar, the hits on the odd 16ths dropped and listed; the break the same; Pattern = selected bars re-grids a kept
         fill bar to the new 1/16 */
    const f8 = S.setDiv(fb, "1/8"), w8 = S.withFill(f8, fill);
    ok(f8.div === "1/8" && f8.steps === 16 && w8.sec.fillbar.steps === 8 && w8.sec.fillbar.lanes.HITOM === "......xx" && w8.sec.fillbar.lanes.KICK === "x.x.x.x."
      && !("LOWTOM" in w8.sec.fillbar.lanes) && w8.dropped.join() === "LOWTOM 14,LOWTOM 16" && S.fbBars(w8.sec) === 1,
      "sed: a bar of the file as a 1/8 section's fill bar: 8 steps, the toms on the odd 16ths dropped and listed, one bar");
    const b8 = S.withBlock(f8, "break", [fill, fill]);
    ok(S.ebSteps(b8.sec, "break") === 16 && b8.sec.break.lanes.HITOM === "......xx......xx" && b8.dropped.length === 4 && S.ebBars(b8.sec, "break") === 2,
      "sed: two bars of the file as a 1/8 section's break: 16 steps, two bars");
    const back16 = S.withPattern(w8.sec, bars);
    ok(back16.div === "1/16" && back16.steps === 32 && back16.fillbar.steps === 16 && back16.fillbar.lanes.KICK === "x...x...x...x..." && back16.fillbar.lanes.HITOM === "............x.x.",
      "sed: Pattern = selected bars (1/16) re-grids the kept 1/8 fill bar to 16 steps, its hits in place");
    ok(/function sedUseBlock\(r\)/.test(html) && /sayK\("sedDivDropped"/.test(html) && /sedUseBlock\(SED\.withFill\(sec/.test(html) && /sedUseBlock\(SED\.withBlock\(sec, key/.test(html),
      "sed: the page says the dropped hits for Fill, Entry and Break = selected bars");
  }
  {   /* the undo history: a state marked after each change (a redraw is not a change), undo and redo, redo dropped by a new change, a cap */
    const h = S.hist();
    const a = { name: "H", bpm: 120, sections: [S.blank("A")] };
    ok(S.mark(h, a) && !S.mark(h, a) && h.undo.length === 0 && S.undo(h) === null, "sed: history: the first state marked, marked again: no change, nothing to undo");
    const b = { ...a, sections: [S.setHit(a.sections[0], "KICK", 0, "x")] };
    ok(S.mark(h, b) && h.undo.length === 1, "sed: history: a change marked");
    const u = S.undo(h);
    ok(u && !("KICK" in u.sections[0].lanes) && h.redo.length === 1 && S.undo(h) === null, "sed: history: undo gives the state before (only one)");
    const r = S.redo(h);
    ok(r && r.sections[0].lanes.KICK[0] === "x" && h.redo.length === 0 && S.redo(h) === null, "sed: history: redo gives it back");
    S.undo(h);
    const c = { ...a, sections: [S.setHit(a.sections[0], "SNARE", 4, "X")] };
    ok(S.mark(h, c) && h.redo.length === 0 && h.undo.length === 1, "sed: history: a change after an undo drops the redo");
    h.max = 3;
    for (let i = 1; i <= 5; i++) S.mark(h, { ...a, name: "H" + i });
    ok(h.undo.length === 3 && S.undo(h).name === "H4" && S.undo(h).name === "H3" && S.undo(h).name === "H2" && S.undo(h) === null, "sed: history: capped at max states");
  }
  {   /* the marks: set with a hit, changed on a hit, kept through split / merge / copy, packed as flag 2 and unpacked */
    let m = S.setHit(S.blank("M", 16), "HITOM", 12, "x", 1, "F");
    m = S.setHit(m, "HAT", 12, "s", 1, "N");
    m = S.setHit(m, "KICK", 0, "x");
    ok(S.cell(m, "HITOM", 12).mark === "F" && S.cell(m, "HAT", 12).mark === "N" && S.cell(m, "KICK", 0).mark === "" && m.fills.HITOM === "............F...", "sed: a hit set with its mark");
    m = S.setMark(m, "KICK", 0, "N");
    ok(m.fills.KICK === "N..............." && S.setMark(m, "KICK", 0, "").fills.KICK === undefined && S.setMark(m, "SNARE", 3, "F").fills.SNARE === undefined, "sed: a mark changed on a hit, none on a rest");
    const two = S.merge(m, m), sp = S.split(two, 1);
    ok(two.fills.HITOM === "............F...............F..." && sp[1].fills.HAT === "............N...", "sed: marks through merge and split");
    ok(S.pasteCols(S.blank("P", 16), 4, S.copyCols(m, 12, 12)).fills.HITOM === "....F...........", "sed: marks through copy and paste");
    const packed = E.SNG.pack({ name: "M", bpm: 100, sections: [m] }), h = E.SNG.check(packed);
    ok(h && packed.length === 32 + 18 + 4 + 32 + 3 && E.SNG.unpack(packed).sections[0].fills.HITOM === "............F..." && E.SNG.unpack(packed).sections[0].fills.HAT === "............N..."
      && E.SNG.unpack(packed).sections[0].fills.KICK === "N...............",
      "sed: packed in the hit's byte (2 bytes a step, a byte a hit), unpacked to the same marks");
    const st = E.PLAY.create({ name: "M", bpm: 120, sections: [m] });
    E.PLAY.request(st, 0);
    const steps = []; for (let i = 0; i < 16; i++) steps.push(E.PLAY.tick(st));
    ok(steps[12].hits.map((x) => x.lane).sort().join() === "4" && steps[0].hits.length === 1, "play: outside a fill the tom (F) is out, the hat (N) and the kick (N) in");
    E.PLAY.fillNext(st);                                   /* (at the bar's start: this bar the fill) */
    const f = []; for (let i = 0; i < 16; i++) f.push(E.PLAY.tick(st));
    ok(f[12].fill && f[12].hits.map((x) => x.lane).sort().join() === String(E.SNG.laneIndex("HITOM")), "play: in a fill the tom in, the hat out");
  }
  ok(S.outro(fb, true).outro === true && !("outro" in S.outro(fb, false)) && S.rename(fb, "end part long name").name === "END PART LON", "sed: outro and names");
  ok(S.hits(fb) === 19 && E.SNG.pack({ name: "T", bpm: 100, sections: [wf.sec, parts[0]] }).length > 32, "sed: hit count; the result packs");
  {   /* columns: copy steps 1..4 of the first bar, paste at 17 (the second bar), clear 1..4 */
    const clip = S.copyCols(fb, 0, 3);
    ok(clip.n === 4 && clip.lanes.KICK === "x..." && clip.lanes.HAT === "x.x." && !("SNARE" in clip.lanes) === false && clip.lanes.SNARE === "....", "sed: copy of four steps");
    const p2 = S.pasteCols(fb, 16, clip);
    ok(p2.lanes.HAT.slice(16, 20) === "x.x." && p2.lanes.HAT.slice(20) === fb.lanes.HAT.slice(20) && p2.lanes.KICK.slice(16, 20) === "x..." && p2.lanes.KICK.slice(0, 16) === fb.lanes.KICK.slice(0, 16), "sed: paste writes the four steps and nothing else");
    const p3 = S.pasteCols(fb, 30, clip);
    ok(p3.lanes.KICK.length === 32 && p3.lanes.KICK.slice(30) === "x." && S.pasteCols(fb, 32, clip) === fb, "sed: a paste past the end is cut; one at the end does nothing");
    const cl = S.clearCols(fb, 0, 3);
    ok(cl.lanes.KICK.slice(0, 4) === "...." && cl.lanes.KICK.slice(4) === fb.lanes.KICK.slice(4) && !("HAT" in cl.lanes) === false, "sed: clear empties the steps");
    const cf = S.copyCols(S.setCond(fb, 2, "F"), 0, 3);
    ok(cf.fill === "..F." && S.pasteCols(fb, 8, cf).fill[10] === "F", "sed: the fill conditions travel with the steps");
  }
}

/* ------------------------------------- fm1-drummer: a fill bar of its own (2026-10-15) --- */
function editorFillBar() {
  const S = E.SNG, P = E.PLAY, D = E.SED;
  const sec = { name: "V", steps: 32, div: "1/16", lanes: { KICK: "x.......x.......x.......x.......", HAT: "x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x." },
                fills: { HAT: "..............................N." },
                fillbar: { lanes: { KICK: "x...x...x...x...", HITOM: "........x.x.x.x.", CRASH: "...............X" }, ratchets: { HITOM: "..............2." } } };
  const spec = { name: "FB", bpm: 120, sections: [sec, { name: "P", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x..." } }] };
  const b = S.pack(spec), h = S.check(b);
  ok(h && h.sections[0].fillbar && h.sections[0].fbSteps === 16 && b[32 + 14] === 2 && b.length === 32 + 18 + 8 + 64 + 20 + 1 + 32 + 9 + 18 + 4 + 32 + 4,
    "fill bar: packed after the pattern (its 16 steps a byte, 2 bytes a step, a byte a hit), flag 2; 9 hits in it");
  ok(S.fillbarSteps({ time: "7/8", div: "1/16" }) === 14 && S.fillbarSteps({ div: "16T" }) === 24 && S.fillbarSteps({ time: "7/8", div: "8T" }) === null && S.fillbarSteps({ div: "2BAR" }) === null,
    "fill bar: one bar of the section's time at its div (7/8 in 16ths: 14; 16T: 24); 7/8 in 8T or a 2BAR step: not whole");
  let bad = 0;
  for (const x of [{ ...sec, fillbar: { steps: 0, lanes: {} } }, { ...sec, fillbar: { steps: 256, lanes: {} } }, { ...sec, fillbar: { lanes: { KICK: "q" } } },
                   { ...sec, fillbar: { lanes: {}, fills: { KICK: "F" } } }, { ...sec, div: "2BAR", steps: 2, lanes: { KICK: "xx" }, fills: {}, fillbar: { lanes: {} } }, { ...sec, fillbar: 3 }]) {
    try { S.pack({ ...spec, sections: [x] }); } catch (e) { bad++; }
  }
  ok(bad === 6 && S.pack({ ...spec, sections: [{ ...sec, div: "2BAR", steps: 2, lanes: { KICK: "xx" }, fills: {}, fillbar: { steps: 1, lanes: {} } }] }).length > 0,
    "fill bar: 0 or 256 steps, a bad hit, marks in it, a bar that is not whole steps (unless steps say), not an object: refused");
  const back = S.unpack(b);
  ok(JSON.stringify(S.pack(back)) === JSON.stringify(b) && back.sections[0].fillbar.steps === 16 && back.sections[0].fillbar.lanes.HITOM === "........x.x.x.x."
    && back.sections[0].fillbar.ratchets.HITOM === "..............2." && back.sections[0].fills.HAT === "..............................N." && !back.sections[1].fillbar,
    "fill bar: unpacked to the same strings (lanes, ratchets; the pattern's marks beside it), packed to the same bytes");
  {   /* the same bytes from tools/fm1_song.py (steps given, and one bar by default) */
    const tmp = mkdtempSync(join(tmpdir(), "fb-"));
    writeFileSync(join(tmp, "fb.json"), JSON.stringify({ ...spec, sections: [{ ...sec, fillbar: { ...sec.fillbar, steps: 16 } }, spec.sections[1]] }));
    execFileSync(PYTHON, [join(HERE, "../tools/fm1_song.py"), join(tmp, "fb.json"), "--out", join(tmp, "fb.bin")], { stdio: "ignore" });
    ok(eq([...new Uint8Array(readFileSync(join(tmp, "fb.bin")))], [...b]), "fill bar: SNG.pack == tools/fm1_song.py");
    let refused = false;
    writeFileSync(join(tmp, "bad.json"), JSON.stringify({ ...spec, sections: [{ ...sec, fillbar: { lanes: {}, fills: { KICK: "F" } } }] }));
    try { execFileSync(PYTHON, [join(HERE, "../tools/fm1_song.py"), join(tmp, "bad.json"), "--out", join(tmp, "bad.bin")], { stdio: "ignore" }); } catch (e) { refused = true; }
    ok(refused, "fill bar: tools/fm1_song.py refuses marks in it");
  }
  ok(D.norm(sec).fillbar.steps === 16 && D.norm(sec).fillbar.lanes.CRASH === "...............X" && D.norm({ ...sec, fillbar: { lanes: { KICK: "x" } } }).fillbar.lanes.KICK === "x..............."
    && !("fillbar" in D.norm(spec.sections[1])) && D.norm({ ...sec, fillbar: { steps: 8, lanes: {} } }).fillbar.steps === 8,
    "sed: norm keeps the fill bar (its strings the length of its steps: one bar, or as said)");
  {   /* the fill at the section's end (CC 21 value 2, the key g; 2026-11-08; after the end since 2026-11-09): the section
       * through, then its fill bar of its own, whole, then the pattern from its top or the section cued; asked in the last
       * bar: as a plain press; in a section without one: as the next bar's fill */
    const four = { name: "FOUR", steps: 64, div: "1/16", lanes: { KICK: "x.......".repeat(8) }, fillbar: { steps: 16, lanes: { SNARE: "x".repeat(16) } } };
    const sp = { name: "E", bpm: 120, sections: [four, { name: "ONE", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x..." } }] };
    const e = P.create(sp);
    P.request(e, 0); for (let i = 0; i < 4; i++) P.tick(e);           /* bar 0, its second beat */
    P.fillNext(e, "end");
    ok(!e.fill && e.fillWait === 4, "play: the fill at the end asked in bar 0 of 4: four bar lines, the section's end");
    for (let i = 4; i < 16; i++) P.tick(e);
    ok(!e.fill && e.fillWait === 3 && e.bar === 1, "play: ..bar 1, waiting");
    for (let i = 0; i < 32; i++) P.tick(e);
    ok(!e.fill && e.fillWait === 1 && e.bar === 3, "play: ..bar 3, the last, the pattern's");
    for (let i = 0; i < 16; i++) P.tick(e);
    ok(e.fill && !e.fillWait && e.fillBars === 1 && e.bar === 4, "play: ..a fifth bar: the fill bar");
    for (let i = 0; i < 16; i++) P.tick(e);
    ok(!e.fill && e.bar === 0 && e.step === 0 && e.sec === 0, "play: ..over: the pattern from its top");
    for (let i = 0; i < 36; i++) P.tick(e);                           /* bar 2, its second beat */
    P.fillNext(e, "end"); P.request(e, 1);
    ok(!e.fill && e.fillWait === 2 && e.req === 1 && !e.atEnd, "play: asked in bar 2, then a section: two bar lines; the section after the fill");
    for (let i = 36; i < 64; i++) P.tick(e);
    ok(e.fill && e.bar === 4 && e.req === 1, "play: ..bar 4 the fill, the section waiting");
    for (let i = 0; i < 16; i++) P.tick(e);
    ok(e.sec === 1 && !e.fill && e.bar === 0 && e.req < 0, "play: ..ONE after the fill");
    P.request(e, 0); for (let i = 0; i < 16; i++) P.tick(e);          /* FOUR again, after ONE's bar */
    ok(e.sec === 0 && e.bar === 0, "play: ..FOUR again");
    for (let i = 0; i < 52; i++) P.tick(e);                           /* bar 3, its second beat: the last bar */
    P.fillNext(e, "end");
    ok(!e.fill && e.fillWait === 1 && e.bar === 3, "play: asked in the last bar: one bar line, as a plain press");
    for (let i = 52; i < 64; i++) P.tick(e);
    ok(e.fill && e.bar === 4 && e.fillBars === 1, "play: ..the fill bar after the section");
    for (let i = 0; i < 16; i++) P.tick(e);
    ok(!e.fill && e.bar === 0 && e.step === 0, "play: ..then the pattern from its top");
    for (let i = 0; i < 20; i++) P.tick(e);                           /* bar 1, its second beat */
    P.fillNext(e, "end"); P.ending(e, null);
    ok(!e.fill && e.fillWait === 3 && e.endBars === 4 && e.playing, "play: the fill at the end, then the ending (no outro): the stop after the fill");
    for (let i = 20; i < 64; i++) P.tick(e);
    ok(e.fill && e.bar === 4 && e.playing, "play: ..bar 4 the fill, still playing");
    for (let i = 0; i < 16; i++) P.tick(e);
    ok(!e.playing && !e.fill && !e.endBars, "play: ..the stop at the fill's end");
    const one = P.create(sp); P.request(one, 1); for (let i = 0; i < 4; i++) P.tick(one);
    P.fillNext(one, "end");
    ok(!one.fill && one.fillWait === 1, "play: no fill bar of its own: as the next bar's fill (value 1), the whole next bar (2026-11-09)");
    for (let i = 4; i < 16; i++) P.tick(one);
    ok(one.fill && one.fillBars === 1 && !one.fillWait && one.bar === 1, "play: ..fill mode from the next bar line");
    {   /* the same asked during the section's entry (2026-11-09; the user: "the fill happens before the section reaches its
         * end"): the entry plays whole, the pattern its bars, the fill after them; a section cued lands after the fill */
      const fourE = { ...four, entry: { bars: 2, lanes: { CRASH: "X" + ".".repeat(31) } } };
      const sp2 = { name: "E2", bpm: 120, sections: [fourE, sp.sections[1]] };
      const e2 = P.create(sp2);
      P.request(e2, 0); for (let i = 0; i < 4; i++) P.tick(e2);        /* FOUR from stopped: its entry, bar 0, its second beat */
      ok(e2.sec === 0 && !!e2.eb && e2.ebB === 2 && e2.bar === 0, "play: FOUR comes in through its 2-bar entry");
      P.fillNext(e2, "end");
      ok(!e2.fill && e2.fillWait === 6, "play: the fill at the end asked in the entry's first bar: six bar lines (the entry's last, the pattern's four)");
      for (let i = 4; i < 16; i++) P.tick(e2);
      ok(!e2.fill && e2.fillWait === 5 && e2.bar === 1 && !!e2.eb, "play: ..the entry's last bar plays, not cut");
      for (let i = 0; i < 16; i++) P.tick(e2);
      ok(!e2.fill && e2.fillWait === 4 && e2.bar === 0 && !e2.eb, "play: ..the pattern from its top, the wait going on");
      for (let i = 0; i < 64; i++) P.tick(e2);
      ok(e2.fill && !e2.fillWait && e2.fillBars === 1 && e2.bar === 4, "play: ..the pattern's four bars through: the fill bar");
      for (let i = 0; i < 16; i++) P.tick(e2);
      ok(!e2.fill && e2.bar === 0 && e2.sec === 0 && !e2.eb, "play: ..over: the pattern from its top, no entry");
      P.request(e2, 1, true); for (let i = 0; i < 16; i++) P.tick(e2); /* ONE on the next bar */
      ok(e2.sec === 1, "play: ONE on the next bar");
      P.request(e2, 0); for (let i = 0; i < 16; i++) P.tick(e2);       /* FOUR at its end: its entry again */
      ok(e2.sec === 0 && !!e2.eb && e2.bar === 0, "play: FOUR again, through its entry");
      for (let i = 0; i < 24; i++) P.tick(e2);                          /* the entry's last bar, its third beat */
      ok(e2.bar === 1 && !!e2.eb, "play: ..the entry's last bar");
      P.fillNext(e2, "end"); P.request(e2, 1);
      ok(!e2.fill && e2.fillWait === 5 && e2.req === 1 && !e2.atEnd, "play: asked in the entry's last bar: five bar lines; the section cued after the fill");
      for (let i = 24; i < 32; i++) P.tick(e2);
      for (let i = 0; i < 64; i++) P.tick(e2);
      ok(e2.fill && e2.bar === 4 && e2.req === 1 && !e2.eb, "play: ..bar 4 the fill, the section waiting");
      for (let i = 0; i < 16; i++) P.tick(e2);
      ok(e2.sec === 1 && !e2.fill && e2.bar === 0 && e2.req < 0, "play: ..ONE after the fill");
    }
    ok(E.PEDALIN.route([0xBF, 21, 2], 16).next === "end" && E.PEDALIN.route([0xBF, 21, 1], 16).next === true && E.PEDALIN.route([0xBF, 21, 0], 16).next === false

      && E.PEDALIN.say({ kind: "fill", next: "end" }) === "FILL AT THE END", "pedal in: CC 21 value 2 decoded, said as the device");
  }

  {   /* the editor's operations: added from a marked pattern (what a fill played; the pattern's last bar as it plays
         outside one, the marks gone), edited, removed; through split (with the last bar) and merge (the last part's) */
    const m = D.norm({ name: "M", steps: 32, div: "1/16", lanes: { KICK: "x.......x.......x.......x.......", HAT: "x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.", HITOM: "............................x.x." },
                       ratchets: { HITOM: "..............................2." }, fills: { HITOM: "............................F.F.", HAT: "............................N.N.", KICK: "N..............................." } });
    const a = D.fbAdd(m);
    ok(a.fillbar.steps === 16 && a.fillbar.lanes.HITOM === "............x.x." && a.fillbar.ratchets.HITOM === "..............2." && a.fillbar.lanes.HAT === "x.x.x.x.x.x....." && a.fillbar.lanes.KICK === "x.......x......."
      && !("HITOM" in a.lanes) && a.lanes.HAT === m.lanes.HAT && !a.fills && D.fbSteps(m) === 16,
      "sed: a fill bar added from the pattern's last bar as a fill played it (F in, N out), the pattern's last bar as it plays (F out), every mark gone (the N before its bars too, 2026-10-30)");
    ok(D.fbAdd(m, true).fillbar.steps === 16 && Object.keys(D.fbAdd(m, true).fillbar.lanes).length === 0 && !("fillbar" in D.fbRemove(a)) && D.fbRemove(a).lanes.HAT === m.lanes.HAT,
      "sed: an empty fill bar; removed (the pattern stays as it is)");
    const e = D.fbSetHit(a, "CRASH", 15, "X"), e2 = D.fbSetHit(e, "HITOM", 12, "x", 3);
    ok(e.fillbar.lanes.CRASH === "...............X" && D.fbCell(e, "CRASH", 15).hit === "X" && e2.fillbar.ratchets.HITOM === "............3.2." && D.fbCell(e2, "HITOM", 12).rat === 3
      && !("CRASH" in D.fbSetHit(e, "CRASH", 15, "").fillbar.lanes) && D.fbSetHit(m, "CRASH", 0, "x") === m,
      "sed: the fill bar's cells set and cleared with the pen (a ratchet too); none to edit without one");
    const parts = D.split(e, 1), back = D.merge(parts[0], parts[1]);
    ok(!("fillbar" in parts[0]) && parts[1].fillbar.lanes.CRASH === "...............X" && back.fillbar.lanes.CRASH === "...............X" && !("fillbar" in D.merge(parts[1], parts[0])),
      "sed: the fill bar goes with the last bar through split, the last part's through merge");
    {   /* a fill of several bars (2026-10-20, as sng.c fb_bars plays it): added from the pattern's last bars, resized
           as the entry and the break are (cut, rests), removed with 0; from selected bars of the file */
      const two = D.fbAdd(m, false, 2), long = D.fbSet(m, 4), cut = D.fbSet(two, 1), wide = D.fbSet(a, 3);
      ok(two.fillbar.steps === 32 && two.fillbar.lanes.HITOM === ".".repeat(28) + "x.x." && two.fillbar.lanes.KICK === "........x.......x.......x......." && D.fbBars(two) === 2
        && long.fillbar.steps === 64 && long.fillbar.lanes.HITOM.slice(32) === ".".repeat(28) + "x.x." && /^\.{32}/.test(long.fillbar.lanes.HITOM) && D.fbBars(long) === 4
        && cut.fillbar.steps === 16 && wide.fillbar.steps === 48 && wide.fillbar.lanes.HITOM === "............x.x." + ".".repeat(32) && D.fbBars(m) === 0 && !("fillbar" in D.fbSet(two, 0))
        && D.ebMax(m) === 15,
        "sed: a fill of 2 or 4 bars from the pattern's last bars (rests before its start), cut to 1, a 1-bar one made 3 (rests after), removed");
      const wf2 = D.withFill(m, [{ lanes: { SNARE: "x..............." } }, { lanes: { HITOM: "............xxxx" }, ratchets: { HITOM: "...............2" } }]);
      ok(wf2.sec.fillbar.steps === 32 && wf2.sec.fillbar.lanes.SNARE === "x" + ".".repeat(31) && wf2.sec.fillbar.ratchets.HITOM[31] === "2" && D.fbBars(wf2.sec) === 2,
        "sed: two bars of the file as a 2-bar fill");
    }
    {   /* the fill bar folded back into the pattern as marks (2026-10-30), the inverse of fbAdd: over the pattern's
           last bars, a hit in both always, in the pattern only N, in the fill bar only written in as F; the fill bar
           gone. fbMerge(fbAdd(m)) gives m back; e2's edits (the crash, the tom's ratchet) land as F hits */
      const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v));
      const back = D.fbMerge(a), r = D.fbMerge(e2), m0 = D.norm({ ...m, fills: { HITOM: m.fills.HITOM, HAT: m.fills.HAT } });   /* (m less the N before the fill's bars, which the add dropped) */
      ok(canon(back.sec) === canon(m0) && !back.differ.length && !back.dropped.length && back.n.F === 2 && back.n.N === 2 && back.n.A === 8,
        "sed: the fill bar merged into the pattern as marks gives the marked pattern it was added from (2 F, 2 N, 8 in both; the N before its bars gone with the add)");
      ok(!("fillbar" in r.sec) && r.sec.lanes.HITOM === ".".repeat(28) + "x.x." && r.sec.ratchets.HITOM === ".".repeat(28) + "3.2." && r.sec.fills.HITOM === ".".repeat(28) + "F.F."
        && r.sec.lanes.CRASH === ".".repeat(31) + "X" && r.sec.fills.CRASH === ".".repeat(31) + "F" && r.sec.fills.HAT === ".".repeat(28) + "N.N." && r.sec.lanes.HAT === m.lanes.HAT
        && !r.sec.fills.KICK && r.sec.lanes.KICK === m.lanes.KICK && r.n.F === 3 && r.n.N === 2 && r.n.A === 8 && D.fbMerge(m).sec === m,
        "sed: ..the fill bar's own hits written in as F with their ratchets, the pattern's hits it leaves out N, the ones in both unmarked; nothing to merge without one");
      const q = D.norm({ name: "Q", steps: 16, div: "1/16", lanes: { SNARE: "....x.......x...", KICK: "x..............." }, fills: { SNARE: "............F..." }, flams: { KICK: "f..............." },
                         fillbar: { steps: 16, lanes: { SNARE: "....X...........", KICK: "x..............." } } });
      const rq = D.fbMerge(q);
      ok(rq.sec.lanes.SNARE === "....x..........." && !rq.sec.fills && rq.sec.flams.KICK === "f..............." && rq.differ.join() === "SNARE 5,KICK 1" && rq.n.A === 2 && !rq.n.F && !rq.n.N,
        "sed: a hit in both at another level or flam keeps the pattern's and is listed; the pattern's F hit the fill bar does not play is gone");
      const w = D.norm({ name: "W", steps: 16, div: "1/16", lanes: { KICK: "x..............." }, fillbar: { steps: 32, lanes: { CRASH: "X" + ".".repeat(31), KICK: ".".repeat(16) + "x..............." } } });
      const rw = D.fbMerge(w);
      ok(rw.sec.lanes.KICK === "x..............." && !("CRASH" in rw.sec.lanes) && rw.dropped.join() === "CRASH 1" && rw.n.A === 1,
        "sed: a fill bar longer than the pattern: its first bars cannot land, their hits listed as dropped");
      ok(/<button id="sed-fbmerge" data-t="sedFbMerge" hidden>/.test(html) && /SED\.fbMerge\(sec\)/.test(html) && /\$\("sed-fbmerge"\)\.hidden = !sec\.fillbar/.test(html)
        && /sedFbMerge: "Merge into the pattern"/.test(html) && /sedFbMerged: "/.test(html) && /sayK\("sedFbMerged"/.test(html),
        "sed: the page has the Merge button beside the Fill select, shown with a fill bar, calling fbMerge and saying the counts");
      {   /* a fill embedded in the pattern (marks, step conditions) or a fill bar of its own, never both (2026-10-30): adding a
             fill bar folds every mark in (F hits outside its bars go, N marks clear, the conditions too); marksClear drops them
             keeping the fill bar; the page: the mark pens off with a fill bar, the condition row too, a file with both warned
             and its marks droppable */
        const both = { ...m, fill: "F" + ".".repeat(31), lanes: { ...m.lanes, SNARE: "x" + ".".repeat(31) } };   /* step 0 only in a fill (a condition) */
        const emb = D.embedded(both), add = D.fbAdd(both);
        ok(emb.F === 2 && emb.N === 3 && emb.cF === 1 && emb.cN === 0 && emb.n === 6 && D.embedded(m).n === 5 && D.embedded(add).n === 0,
          "sed: embedded() counts the marks (F, N) and the step conditions; none after a fill bar is added");
        ok(!("fill" in add) || !/[FN]/.test(add.fill), "sed: ..the step conditions cleared by the add");
        ok(!("SNARE" in add.lanes) && add.lanes.HAT === "." + m.lanes.HAT.slice(1) && D.marksClear(both).dropped === 4 && D.marksClear(both).cleared === 4
          && D.embedded(D.marksClear(both).sec).n === 0 && D.marksClear(both).sec.lanes.KICK === both.lanes.KICK && D.marksClear(both).sec.lanes.HAT === "." + m.lanes.HAT.slice(1)
          && !("HITOM" in D.marksClear(both).sec.lanes),
          "sed: the step-0 condition (only in a fill, outside the fill's bars) takes the snare and the unmarked hat there out of the pattern, the N-marked kick stays; marksClear drops the F hits (4) and clears the N marks and the condition (4)");
        ok(/<button id="sed-fbmarks" data-t="sedFbDropMarks" hidden>/.test(html) && /<span class="warn-t" id="sed-bothwarn" hidden>/.test(html)
          && /const both = !!sec\.fillbar && SED\.embedded\(sec\)\.n > 0;/.test(html) && /b\.disabled = !!sec\.fillbar && b\.dataset\.mark !== "";/.test(html)
          && !/sedSet\(SED\.setCond/.test(html) && /label\(sec\.steps, sep, "patl", "PATTERN"\);/.test(html) && /case "m": if \(sedSec\(\) && sedSec\(\)\.fillbar\) \{ sayK\("sedMarkOff"\)/.test(html)
          && /sayK\("sedFbAddedMarks"/.test(html) && /sayK\("sedFbMarksDropped"/.test(html) && /SED\.marksClear\(sec\)/.test(html),
          "sed: the page keeps them apart: the mark pens off with a fill bar (the m key too), the warning and the Drop the marks button with both, the counts said; the label row says PATTERN, no step condition cells (2026-10-30)");
      }
    }
    ok(/<select id="sed-fillbar">/.test(html) && /sedFill: "Fill"/.test(html) && /SED\.fbSet\(sec, bars\)/.test(html) && /cls: "fb", what: "fill"/.test(html) && /cls = `c \$\{b\.cls\}`/.test(html) && /\.sedgrid \.sep\.fb::before/.test(html) && /SED\.fbSetHit\(sec, l, i, h, r, f\)/.test(html),
      "sed: the page has the fill's bars select, its columns after the gap, its cells on the pen");
  }
  /* the player: a fill plays the fill bar instead of the bar it is in, from the press, its step i at the bar's own
     step i; over at the bar line, the pattern again from its top; asked in the bar's last beat: the whole next bar */
  const st = P.create(spec);
  P.request(st, 0);
  const tom = S.laneIndex("HITOM"), hat = S.laneIndex("HAT"), crash = S.laneIndex("CRASH");
  const ev = []; for (let i = 0; i < 8; i++) ev.push(P.tick(st));
  {   /* a flam: the step's hit says so; the page plays a ghost of the same drum PLAY.FLAM (25 ms) before it, a quarter of
       * the step at most (seq.c seq_flam) */
    const fs = P.create({ name: "FL", bpm: 120, sections: [{ name: "A", steps: 16, div: "1/16", lanes: { SNARE: "x.x.............", KICK: "x..............." }, flams: { SNARE: "..f............." },
                                                              fillbar: { steps: 16, lanes: { SNARE: "x..............." }, flams: { SNARE: "f..............." } } }] });
    P.request(fs, 0);
    const h0 = P.tick(fs).hits; P.tick(fs);
    const h2 = P.tick(fs).hits;
    ok(h0.every((h) => h.flam === false) && h2.find((h) => h.lane === 2).flam === true && h2.find((h) => h.lane === 2).rat === 1, "play: a flam on the hit of step 2, none on step 0");
    P.fillNext(fs, true);                                   /* the next bar whole: the fill bar from its first step */
    for (let i = 3; i < 16; i++) P.tick(fs);
    const fh = P.tick(fs).hits;
    ok(fs.fill && fh.length === 1 && fh[0].lane === 2 && fh[0].flam === true, "play: the fill bar's flam on its first step");
    ok(Math.abs(P.flamAt(10, 0.125, 0) - 9.975) < 1e-9 && Math.abs(P.flamAt(10, 0.04, 0) - 9.99) < 1e-9 && P.flamAt(10, 0.125, 9.99) === 9.99, "play: the grace 25 ms before, a quarter of a short step, never in the past");
    ok(/if \(h\.flam\) playHit\(\{ lane: h\.lane, level: 1, rat: 1 \}, PLAY\.flamAt\(at, SPLAY\.stepSecs, ctx\.currentTime\)\)/.test(html), "play: the page plays the grace as a ghost of the same drum");
  }
  P.fillNext(st);                                           /* bar 0, step 8: a fill bar of its own, extra bars, plays whole from the
                                                               next bar line (2026-10-30; before, from here to the bar's end, cut
                                                               from the front) */
  ok(!st.fill && st.fillWait === 1, "fill bar: asked mid-bar: not this bar (a fill of its own plays whole, from the next bar line)");
  for (let i = 8; i < 64; i++) ev.push(P.tick(st));
  ok(!ev[8].fill && !ev[8].fb && !ev[15].fill && ev[14].hits.some((x) => x.lane === hat) && ev[16].fill && ev[16].fb && ev[16].step === 16 && ev[16].hits.map((x) => x.lane).join() === "0"
    && ev[24].fb && ev[24].hits.some((x) => x.lane === tom) && ev[30].fb && ev[30].hits.find((x) => x.lane === tom).rat === 2 && !ev[30].hits.some((x) => x.lane === hat)
    && ev[31].fb && ev[31].hits.map((x) => x.lane).join() === String(crash) && ev[31].hits[0].level === 3,
    "fill bar: the rest of this bar the pattern (its hat on 14), the next bar the fill bar whole (the kick on its 0, the tom on 8, its ratchet on 14, the hard crash on 15, no hat)");
  ok(!ev[32].fill && !ev[32].fb && ev[32].step === 0 && ev[32].bar === 0 && ev[32].hits.length === 2 && ev[46].hits.map((x) => x.lane).join() === String(hat)
    && ev[62].hits.map((x) => x.lane).join() === String(hat),
    "fill bar: over at its bar line: the pattern from its top (its hat back on step 14, and on step 30, marked N, outside a fill)");
  for (let i = 0; i < 12; i++) P.tick(st);                  /* the next cycle's first bar, its last beat */
  P.fillNext(st);
  ok(!st.fill && st.fillWait, "fill bar: asked in the bar's last beat: not this bar");
  const ev2 = []; for (let i = 0; i < 36; i++) ev2.push(P.tick(st));
  ok(!ev2[3].fill && ev2[4].fill && ev2[4].fb && ev2[4].step === 16 && ev2[4].hits.map((x) => x.lane).join() === "0" && ev2[12].fb && ev2[12].hits.some((x) => x.lane === tom)
    && ev2[19].fb && ev2[19].hits.some((x) => x.lane === crash) && !ev2[20].fill && ev2[20].step === 0 && ev2[20].hits.length === 2,
    "fill bar: ..the whole next bar (the pattern's second) from the fill bar's step 0 (the kick), the tom on 8, the crash on 15; then the pattern from its top");
  const p2 = P.create(spec); P.request(p2, 1); P.tick(p2); P.fillNext(p2);
  const e3 = []; for (let i = 0; i < 20; i++) e3.push(P.tick(p2));
  ok(e3.every((x) => !x.fb) && e3[0].fill && e3[14].fill && !e3[15].fill && e3[15].step === 0 && e3[15].hits.length === 1,
    "fill bar: a section without one, its fill embedded as marks, fills as before (the rest of the bar, its hits as marked: none here), then from its top");
  {   /* a fill bar longer than a bar (32 steps: two): the fill lasts two bars, whole, from the next bar line, past the
         section's end when fewer bars are left (2026-10-30; from 2026-10-20 it ended on the section's last bar line, waiting
         or cut from the front, which lost a two-bar fill asked in the last bar); the cycle goes round meanwhile (no restart
         mid-fill), the pattern from its top after it (fbBar / fbBars as seq.c fb_bar / fb_bars) */
    const two = { ...sec, fillbar: { steps: 32, lanes: { KICK: "x...............x...............", CRASH: "...............................X" } } };
    ok(P.fbSteps(two) === 32 && P.fbBar(two) === 16 && P.fbBars(two) === 2 && P.fbBar(sec) === 16 && P.fbBars(sec) === 1 && P.fbBars(spec.sections[1]) === 1
      && P.fbBar({ ...sec, fillbar: { steps: 8, lanes: {} } }) === 8, "fill bar: its steps a bar (a bar of the meter when whole and it fits, else all of it) and its bars");
    const q = P.create({ ...spec, sections: [two] });
    P.request(q, 0); for (let i = 0; i < 20; i++) P.tick(q);          /* bar 1, step 4: the section's last bar */
    P.fillNext(q);
    ok(!q.fill && q.fillWait === 1, "fill bar (two bars): asked in the section's last bar: not this bar");
    const e = []; for (let i = 20; i < 68; i++) e.push(P.tick(q));
    ok(!e[11].fill && e[12].fill && e[12].fb && e[12].step === 0 && e[12].hits.map((x) => x.lane).join() === "0" && e[28].fb && e[28].hits.map((x) => x.lane).join() === "0"
      && e[43].fb && e[43].hits.some((x) => x.lane === crash) && !e[44].fill && e[44].step === 0 && e[44].bar === 0 && e[44].hits.length === 2,
      "fill bar (two bars): ..the next cycle's two bars are the fill, whole, past the section's end (its kick on 0 and 16, the crash last); then the pattern from its top");
    const q2 = P.create({ ...spec, sections: [two] });
    P.request(q2, 0); for (let i = 0; i < 4; i++) P.tick(q2);         /* bar 0, step 4 */
    P.fillNext(q2);
    const e2 = []; for (let i = 4; i < 56; i++) e2.push(P.tick(q2));
    ok(!e2[11].fill && e2[12].fb && e2[12].step === 16 && e2[12].hits.map((x) => x.lane).join() === "0" && e2[28].fb && e2[28].step === 0 && e2[28].hits.map((x) => x.lane).join() === "0"
      && e2[43].hits.some((x) => x.lane === crash) && !e2[44].fill && e2[44].step === 0 && e2[44].bar === 0,
      "fill bar (two bars): asked in the section's first bar: bar 1 and the next cycle's first, whole; then the pattern from its top");
    const three = { ...sec, fillbar: { steps: 48, lanes: { KICK: "x" + ".".repeat(47), CRASH: ".".repeat(47) + "X" } } };
    const q3 = P.create({ ...spec, sections: [three] });
    P.request(q3, 0); for (let i = 0; i < 4; i++) P.tick(q3);
    P.fillNext(q3);
    ok(!q3.fill && q3.fillWait === 1 && !("fillSpan" in P) && !("fillWaitFrom" in P), "fill bar (three bars, a 2-bar pattern): from the next bar line, whole (no waiting for the section's end, no cut)");
    const e3 = []; for (let i = 4; i < 68; i++) e3.push(P.tick(q3));
    ok(!e3[11].fill && e3[12].fb && e3[12].hits.map((x) => x.lane).join() === "0" && e3[59].hits.some((x) => x.lane === crash) && !e3[60].fill && e3[60].step === 0,
      "fill bar (three bars): ..then plays whole, from bar 1 over the cycle going round; then the pattern from its top");
    const four = { name: "FOUR", steps: 64, div: "1/16", lanes: { HAT: "x...".repeat(16) }, fillbar: { steps: 32, lanes: { KICK: "x" + ".".repeat(31) } } };
    const q4 = P.create({ ...spec, sections: [four] });
    P.request(q4, 0); for (let i = 0; i < 4; i++) P.tick(q4);
    P.fillNext(q4);
    const w = q4.fillWait, e4 = []; for (let i = 4; i < 68; i++) e4.push(P.tick(q4));
    ok(w === 1 && e4[0].wait === 1 && !e4[11].fill && e4[12].fill && e4[12].bar === 1 && e4[12].hits.some((x) => x.lane === 0) && e4[43].fill && !e4[44].fill && e4[44].step === 0 && e4[44].bar === 0,
      "fill bar (two bars, a 4-bar section): asked in bar 0 it plays bars 1 and 2, whole; then the pattern from its top (the phrase cut short, as the player asked)");
    ok(/: ev\.wait > 1 \? "FILL AT THE END" : "FILL NEXT BAR";/.test(html) && /`FILL ON BAR \$\{at \+ 1\}`/.test(html),
      "play: the page says FILL NEXT BAR while one waits a bar line, FILL AT THE END while it waits for the section's last bars (CC 21 value 2), FILL ON BAR n for a bar inside it (2026-11-30)");
  }
}

/* entries and breaks (2026-10-18): bars before a section's pattern, the pattern from its top after them; the entry from
   another section or from stopped, the break on CC 28 (the section playing too); none: the entry, then a bar of rest */
function editorEntryBreak() {
  const S = E.SNG, P = E.PLAY, R = E.PEDALIN;
  const lane = (n, at, ch = "x") => { const a = new Array(n).fill("."); for (const i of at) a[i] = ch; return a.join(""); };
  const one = { name: "ONE", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x..." }, break: { lanes: { HAT: "x" } } };
  const groove = { name: "GROOVE", steps: 48, div: "1/16", lanes: { KICK: lane(48, [0]), SNARE: lane(48, [16]), HAT: lane(48, [32]) },
                   entry: { bars: 4, lanes: { CRASH: lane(64, [0], "X"), LOWTOM: lane(64, [62]) } } };
  const plain = { name: "PLAIN", steps: 16, div: "1/16", lanes: { KICK: "x.x.x.x.x.x.x.x." } };
  const spec = { name: "EB", bpm: 120, sections: [one, groove, plain] };
  const b = S.pack(spec), h = S.check(b);
  ok(h && h.sections[0].brk && !h.sections[0].entry && h.sections[0].brkSteps === 16 && h.sections[1].entry && h.sections[1].entrySteps === 64
    && b[32 + 14] === 8 && b[h.sections[1].off + 14] === 4 && !h.sections[2].entry && !h.sections[2].brk,
    "entry/break: packed after the pattern (flags 4 and 8), whole bars (4 bars: 64 steps)");
  const back = S.unpack(b);
  ok(eq([...S.pack(back)], [...b]) && back.sections[1].entry.bars === 4 && back.sections[1].entry.lanes.LOWTOM === groove.entry.lanes.LOWTOM
    && back.sections[0].break.bars === 1 && back.sections[0].break.lanes.HAT === lane(16, [0]) && S.hits(b, h) === 4 + 1 + 3 + 2 + 8,
    "entry/break: unpacked in bars, packed to the same bytes; their hits counted");
  let bad = 0;
  for (const x of [{ ...groove, entry: { bars: 16 } }, { ...groove, entry: { steps: 20 } }, { ...groove, entry: { fills: { KICK: "F" } } }, { ...groove, entry: [] }, { ...one, break: 3 }]) {
    try { S.pack({ ...spec, sections: [x] }); } catch (e) { bad++; }
  }
  ok(bad === 5 && S.pack({ ...spec, sections: [{ ...groove, entry: { bars: 15 } }] }).length > 0, "entry/break: past 255 steps (16 bars), not whole bars, fill marks, not an object: refused; 15 bars fit");
  {
    const tmp = mkdtempSync(join(tmpdir(), "eb-"));
    writeFileSync(join(tmp, "eb.json"), JSON.stringify(spec));
    execFileSync(PYTHON, [join(HERE, "../tools/fm1_song.py"), join(tmp, "eb.json"), "--out", join(tmp, "eb.bin")], { stdio: "ignore" });
    ok(eq([...new Uint8Array(readFileSync(join(tmp, "eb.bin")))], [...b]), "entry/break: SNG.pack == tools/fm1_song.py");
  }
  const crash = S.laneIndex("CRASH"), low = S.laneIndex("LOWTOM"), hat = S.laneIndex("HAT");
  /* GROOVE from stopped: its 4-bar entry, then the pattern from its top (Shine On: 4 bars between two 3-bar phrases) */
  const st = P.create(spec);
  const until = (f, max = 200) => { for (let i = 0; i < max; i++) { const e = P.tick(st); if (f(e)) return e; } return null; };
  P.request(st, 1);
  const ev = []; for (let i = 0; i < 70; i++) ev.push(P.tick(st));
  ok(ev[0].eb && ev[0].hits.map((x) => x.lane).join() === String(crash) && ev[16].eb && !ev[16].hits.length && ev[62].hits.map((x) => x.lane).join() === String(low)
    && P.curBars({ ...st, eb: { lanes: {} }, ebB: 4 }) === 4
    && !ev[64].eb && ev[64].step === 0 && ev[64].bar === 0 && ev[64].hits.map((x) => x.lane).join() === "0",
    "entry: from stopped, its 4 bars (the crash, rests, the low tom); then the pattern from its top (its kick)");
  P.request(st, 1);
  ok(st.req === -1, "entry: the section playing asked for again: nothing (no entry)");
  P.brk(st, -1);
  ok(st.req === 1 && st.brk, "break: CC 28 127, the section playing's, cued");
  let n2 = 0;
  const e2 = until((e) => { n2++; return !!e.eb; });             /* (the section's end: 3 bars after the entry, step 112) */
  ok(e2 && n2 === 112 - 70 + 1 && e2.step === 0 && e2.bar === 0 && e2.hits.some((x) => x.lane === crash) && st.req === -1,
    "break: at the section's end, none written: its entry again");
  for (let i = 0; i < 24; i++) P.tick(st);
  P.request(st, 0);                                         /* a section asked for during it: at its end, its 4 bars (not 3) */
  let n3 = 0;
  const e7 = until((e) => { n3++; return e.sec === 0; });
  ok(e7 && n3 === 64 - 25 + 1 && e7.step === 0, "entry: a section asked for during it lands at its end (4 bars, not the pattern's 3)");
  P.request(st, 1);
  until((e) => e.sec === 1);
  until((e) => !e.eb && e.sec === 1 && e.step === 4);
  P.request(st, 0, true);                                   /* ONE, on the next bar: no entry of its own */
  const e3 = until((e) => e.sec === 0);
  ok(e3 && e3.step === 0 && !e3.eb && e3.hits.length === 1, "entry: a section without one comes in as its pattern");
  until((e) => e.step === 14);                              /* (its last step next: pressed in the bar) */
  P.brk(st, 0);                                             /* its break on its next bar (a 1-bar section) */
  P.tick(st);
  const e4 = []; for (let i = 0; i < 17; i++) e4.push(P.tick(st));
  ok(e4[0].sec === 0 && e4[0].eb && e4[0].hits.map((x) => x.lane).join() === String(hat) && e4[15].eb && !e4[16].eb && e4[16].hits.length === 1,
    "break: CC 28 0 on ONE playing: its break (the hat) over its bar, then the pattern");
  until((e) => e.step === 7);
  P.fillNext(st); P.brk(st, 2);                             /* the fill and PLAIN's break on one switch: PLAIN has none: a bar of rest */
  ok(st.fill && st.req === 2 && st.brk && !st.atEnd, "break: with a fill: the fill first");
  const e5 = []; for (let i = 8; i < 33; i++) e5.push(P.tick(st));
  ok(e5[7].fill && e5[8].sec === 2 && e5[8].eb && e5.slice(8, 24).every((x) => x.eb && !x.hits.length) && !e5[24].eb && e5[24].hits.length === 1,
    "break: ..then PLAIN through a bar of rest (none written), then its pattern");
  P.request(st, 1);
  for (let i = 1; i < 16; i++) P.tick(st);
  const e6 = P.tick(st);
  for (let i = 0; i < 4; i++) P.tick(st);
  P.fillNext(st);
  ok(e6.sec === 1 && e6.eb && st.fill && !st.eb && !P.tick(st).eb, "entry: a fill in it cuts it");
  P.stop(st);
  ok(!st.eb && !st.brk, "entry/break: a stop ends it");
  P.brk(st, 127);                                           /* stopped: the section last played starts through its break (its entry) */
  ok(st.playing && st.sec === 1 && st.eb && st.ebN === 64, "break: CC 28 stopped: the section last played starts through it");
  {   /* a fill right after a break (asked 2026-10-18): CC 21 value 1 in its last bar: the break plays out, the next bar
         the fill from the pattern's top (no fill bar of its own: fill mode for the whole cycle, not 2 bars), then the
         pattern */
    const q = P.create(spec);
    P.request(q, 1);
    for (let i = 0; i < 52; i++) P.tick(q);                 /* the entry's last bar */
    P.fillNext(q, true);
    const f = []; for (let i = 52; i < 66; i++) f.push(P.tick(q));
    ok(f[11].eb && !f[11].fill && !f[12].eb && f[12].fill && f[12].step === 0 && f[12].bar === 0 && q.fillBars === 3,
      "break, then a fill: it plays out, the fill from the pattern's top, to the section's end (3 bars, not 2)");
  }
  const r = R.route([0xBF, 28, 127], 16);
  ok(r && r.kind === "break" && r.k === 127 && R.say(r, spec) === "BREAK: THIS ONE" && R.say({ kind: "break", k: 2 }, spec) === "BREAK: PLAIN",
    "pedal in: CC 28 is the break, said as the FM-1");
  ok(/id="play-break"/.test(html) && /e\.key === "b"\) \{ PLAY\.brk\(SPLAY\.st, -1\)/.test(html) && /case "break": PLAY\.brk\(st, a\.k\)/.test(html)
    && /say = `BREAK: \$\{sp\.sections\[ev\.req\]\.name\}`/.test(html) && /playBreak: "Break"/.test(html) && /playBreak: "ブレイク"/.test(html),
    "break: the page's Break button, key b, the pedal's CC 28, BREAK on the LIVE line, both languages");
  /* the section editor: the entry and the break in bars, added silent, resized, edited with the pen, through split
     (with the first part) and merge (the first's), taken from the file's bars */
  const D = E.SED;
  const g = D.norm(groove);
  ok(g.entry.bars === 4 && !("steps" in g.entry) && g.entry.lanes.CRASH.length === 64 && D.ebSteps(g, "entry") === 64 && D.ebBars(g, "entry") === 4 && D.ebMax(g) === 15
    && D.norm({ ...groove, entry: { bars: 19 } }).entry.bars === 15 && D.norm({ ...groove, entry: { bars: 9 } }).entry.bars === 9 && D.norm({ ...groove, entry: { steps: 20 } }).entry.bars === 1
    && D.ebMax({ ...groove, time: "7/8" }) === 18 && D.ebMax({ ...groove, div: "1/8" }) === 31 && !("break" in g),
    "sed: norm keeps them in whole bars (255 steps at most: 15 bars of 1/16, 31 of 1/8, 18 of 7/8)");
  const a1 = D.ebSet(g, "break", 1), a2 = D.ebSetHit(a1, "break", "KICK", 12, "X", 2), a3 = D.ebSet(a2, "break", 2), a4 = D.ebSet(a3, "break", 1);
  ok(a1.break.bars === 1 && Object.keys(a1.break.lanes).length === 0 && a2.break.lanes.KICK === lane(16, [12], "X") && a2.break.ratchets.KICK === lane(16, [12], "2")
    && D.ebCell(a2, "break", "KICK", 12).hit === "X" && D.ebCell(a2, "break", "KICK", 12).rat === 2 && a3.break.lanes.KICK === lane(32, [12], "X") && a4.break.lanes.KICK === lane(16, [12], "X")
    && !("break" in D.ebSet(a2, "break", 0)) && D.ebSetHit(g, "break", "KICK", 0, "x") === g && D.ebSet(a2, "entry", 2).entry.lanes.CRASH === lane(32, [0], "X"),
    "sed: a break added silent, a hit on the pen (a ratchet too), longer (rests), shorter, removed; the entry cut to 2 bars");
  const parts = D.split(a2, 1), back2 = D.merge(parts[0], parts[1]);
  ok(parts[0].entry.bars === 4 && parts[0].break.bars === 1 && !parts[1].entry && !parts[1].break && back2.entry.bars === 4 && back2.break.lanes.KICK === lane(16, [12], "X")
    && !D.merge(parts[1], parts[0]).entry, "sed: through split with the first part, through merge the first's");
  const fileBars = [{ steps: 16, lanes: { RIDE: lane(16, [8]) } }, { steps: 16, lanes: {} }, { steps: 16, lanes: { KICK: lane(16, [6, 8, 12]), LOWTOM: lane(16, [6, 8]) } }];
  const w = D.withBlock(g, "break", fileBars).sec;
  ok(w.break.bars === 3 && w.break.lanes.RIDE === lane(48, [8]) && w.break.lanes.LOWTOM === lane(48, [38, 40]) && w.entry.bars === 4,
    "sed: the file's bars as the break (Shine On's 205-207: the ride, a silent bar, the pickup)");
  ok(eq([...S.pack({ ...spec, sections: [w] })], [...S.pack({ ...spec, sections: [D.norm(S.unpack(S.pack({ ...spec, sections: [w] })).sections[0])] })]),
    "sed: an edited section packs, unpacks and packs to the same bytes");
  {   /* the pattern's steps copied into the fill bar, the entry and the break (asked 2026-10-18), and back; marks and
         conditions stay the pattern's (a block plays as written) */
    const src = D.norm({ name: "S", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x...", SNARE: "....x.......X..." }, ratchets: { SNARE: "............2..." },
                         flams: { SNARE: "....f..........." }, fills: { KICK: "........F......." }, fill: "N...............",
                         fillbar: { lanes: {} }, entry: { bars: 2, lanes: {} }, break: { lanes: {} } });
    const clip = D.copyCols(src, 4, 12);
    const fb = D.pasteCols(src, 4, clip, "fillbar"), en = D.pasteCols(src, 20, clip, "entry"), bk = D.pasteCols(src, 0, D.copyCols(src, 0, 15), "break");
    ok(fb.fillbar.lanes.SNARE === "....x.......X..." && fb.fillbar.ratchets.SNARE === "............2..." && fb.fillbar.flams.SNARE === "....f..........."
      && fb.fillbar.lanes.KICK === "....x...x...x..." && fb.lanes.SNARE === src.lanes.SNARE && !fb.fillbar.fills && fb.fill === src.fill
      && en.entry.lanes.SNARE === lane(32, [20], "x").slice(0, 28) + "X..." && en.entry.bars === 2 && bk.break.lanes.KICK === src.lanes.KICK,
      "sed: the pattern's steps pasted into the fill bar, the entry (past its bar line), the break (levels, ratchets, flams; no marks)");
    ok(D.copyCols(fb, 0, 15, "fillbar").lanes.SNARE === "....x.......X..." && D.pasteCols(src, 0, D.copyCols(en, 16, 31, "entry")).lanes.SNARE === "....x.......X..."
      && D.pasteCols(src, 30, clip, "entry").entry.lanes.SNARE === lane(32, [30]) && D.copyCols(src, 0, 3, "entry").n === 4
      && !("SNARE" in D.clearCols(fb, 0, 15, "fillbar").fillbar.lanes) && D.copyCols(D.norm({ ...src, entry: null }), 0, 3, "entry") === null
      && D.pasteCols(D.norm({ ...src, break: null }), 0, clip, "break").break === undefined,
      "sed: a block's steps copied, pasted into the pattern; what runs past a block's end dropped; cleared; none: nothing");
    ok(/colPick\(b\.key, i, e\)/.test(html) && /SED\.pasteCols\(sec, Math\.min\(SONGED\.colA, SONGED\.colB\), SONGED\.clip, SONGED\.colKey\)/.test(html),
      "sed: a block's step numbers select steps there, the paste goes where they are");
  }
  ok(/id="sed-entry"/.test(html) && /id="sed-break"/.test(html) && /id="sed-useentry"/.test(html) && /sedUseBlock\(SED\.withBlock\(sec, key, SONGED\.bars\.slice/.test(html)
    && /\.sedgrid \.sep\.eb::before/.test(html) && /sedEbHelp: "Entry and break/.test(html) && /sedEbHelp: "エントリーとブレイク/.test(html),
    "sed: the page has the entry and break selects, their columns after a blue gap, the file's bars as them");
}

/* ------------------------------------- fm1-drummer: SNG2, the meter, the real pedal --- */
function editorMeter() {
  const S = E.SNG, P = E.PLAY, D = E.SED;
  /* the compact form: a full song of 8 sections x 64 steps of three hits fits, the old form did not (10 bytes a step) */
  const dense = { name: "SECTION", steps: 64, div: "1/16", lanes: { KICK: "x...".repeat(16), HAT: "x".repeat(64), SNARE: "..x.".repeat(16) } };
  const full = S.pack({ name: "FULL", bpm: 120, sections: Array.from({ length: 8 }, (_, k) => ({ ...dense, name: "S" + k })) });
  ok(full.length === 32 + 8 * (18 + 16 + 128 + 96) && S.check(full).nsec === 8, `sng2: 8 sections of 64 steps (3 hits a step) fit: ${full.length} bytes`);
  /* 16 sections (8 until 2026-10-14): sixteen of 16 steps fit; 17 refused; sixteen dense 64-step ones overflow the sector */
  const short = { name: "S", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x...", SNARE: "....x.......x...", HAT: "x.x.x.x.x.x.x.x." } };
  const sixteen = S.pack({ name: "SIXTEEN", bpm: 120, sections: Array.from({ length: 16 }, (_, k) => ({ ...short, name: "S" + k })) });
  let over = 0;
  try { S.pack({ name: "X", bpm: 120, sections: Array.from({ length: 17 }, (_, k) => ({ ...short, name: "S" + k })) }); } catch (e) { over++; }
  try { S.pack({ name: "X", bpm: 120, sections: Array.from({ length: 16 }, (_, k) => ({ ...dense, name: "S" + k })) }); } catch (e) { over++; }
  const seqc = readFileSync(join(HERE, "../firmware/src/seq.c"), "utf8");
  ok(S.SECTIONS === 16 && +(/#define SNG_SECTIONS (\d+)u/.exec(seqc) || [])[1] === S.SECTIONS && S.check(sixteen).nsec === 16 && sixteen.length <= S.MAX && over === 2,
    `sng2: 16 sections (== seq.c SNG_SECTIONS): sixteen of 16 steps fit (${sixteen.length} bytes); 17, or sixteen dense 64-step ones, refused`);
  /* the meter: "7/8" -> the byte 7 | 1 << 5, back; 4/4 is no byte; bad ones refused */
  ok(S.meterByte("7/8") === (7 | 32) && S.meterByte("4/4") === 0 && S.meterByte(null) === 0 && S.meterByte("3/4") === 3 && S.meterByte("12/16") === (12 | 96)
    && S.meterOf(7 | 32) === "7/8" && S.meterOf(0) === null, "meter: n/d <-> the section header's byte");
  let bad = 0;
  for (const t of ["7", "0/4", "17/8", "5/3", "x/y"]) { try { S.meter(t); } catch (e) { bad++; } }
  ok(bad === 5, "meter: 7, 0/4, 17/8, 5/3, x/y refused");
  const seven = { name: "SEVEN", steps: 14, div: "1/16", time: "7/8", lanes: { KICK: "x.....x.......", SNARE: "....x.....x..." } };
  const four = { name: "FOUR", steps: 16, div: "1/16", lanes: { KICK: "x.......x......." } };
  const spec = { name: "ODD", bpm: 120, sections: [seven, four] };
  const b = S.pack(spec), back = S.unpack(b);
  ok(b[32 + 15] === (7 | 32) && back.sections[0].time === "7/8" && !("time" in back.sections[1]) && S.check(b).sections[0].time === "7/8",
    "meter: packed and unpacked with its section");
  const tmp = mkdtempSync(join(tmpdir(), "odd-"));
  writeFileSync(join(tmp, "odd.json"), JSON.stringify(spec));
  execFileSync(PYTHON, [join(HERE, "../tools/fm1_song.py"), join(tmp, "odd.json"), "--out", join(tmp, "odd.bin")], { stdio: "ignore" });
  ok(eq([...new Uint8Array(readFileSync(join(tmp, "odd.bin")))], [...b]), "meter: SNG.pack == tools/fm1_song.py with a 7/8 section");
  /* the player: a 7/8 bar is 14 sixteenths; the section after it lands on the 7/8 bar line; the count-in clicks
     seven eighths (the first accented); a triplet division in 7/8 counts its bars by time, not steps */
  ok(P.bars(spec, 0) === 1 && P.bars({ sections: [{ ...seven, steps: 28 }] }, 0) === 2 && P.bars({ sections: [{ ...seven, steps: 16 }] }, 0) === 2, "play: 7/8 bars: 14 steps one, 28 two, 16 two");
  const st = P.create(spec);
  P.request(st, 0);
  let e;
  for (let i = 0; i < 4; i++) e = P.tick(st);
  P.request(st, 1);
  ok(!st.fill && st.atEnd, "play 7/8: asked for in the (1-bar) pattern's bar: cued, no fill");
  for (let i = 4; i < 14; i++) e = P.tick(st);
  ok(e.newBar && st.sec === 1 && st.step === 0, "play 7/8: ..the 4/4 section lands after 14 sixteenths");
  const c = P.create(spec, 1);
  P.request(c, 0);
  const clicks = [];
  for (let i = 0; i < 7; i++) clicks.push(P.tick(c));
  ok(clicks.map((x) => x.click).join() === "2,1,1,1,1,1,1" && Math.abs(clicks[0].secs - 0.25) < 1e-9 && clicks[6].newBar && c.sec === 0, "play 7/8: the count-in: seven eighths, the first accented");
  const tr = P.create({ name: "T", bpm: 120, sections: [{ name: "TRIP", steps: 21, div: "8T", time: "7/8", lanes: { KICK: "x".repeat(21) } }] });
  P.request(tr, 0);
  const nb = []; for (let i = 0; i < 21; i++) nb.push(P.tick(tr).newBar ? i : -1);
  ok(nb.filter((x) => x >= 0).join() === "10,20" && tr.bar === 2, "play 7/8 in triplet eighths: the bar lines inside steps 11 and 21 (10.5 steps a bar)");
  /* the section editor: its meter kept, steps a bar, bar lines, a split on a 7/8 bar, fromBars with 14-step bars */
  ok(D.spb(seven) === 14 && D.beat(seven) === 2 && D.spb(four) === 16 && D.beat(four) === 4 && D.norm(seven).time === "7/8" && !("time" in D.norm({ ...seven, time: "4/4" })),
    "sed: 7/8: 14 steps a bar, a beat of 2; 4/4: 16 and 4; the meter kept, 4/4 left out");
  const two = D.norm({ ...seven, steps: 28, lanes: { KICK: "x.....x.......".repeat(2) } }), parts = D.split(two, 1);
  ok(parts && parts[0].steps === 14 && parts[1].steps === 14 && parts[1].time === "7/8", "sed: a 7/8 section split at its bar: 14 + 14");
  let refused = false;
  try { D.setTime(four, "9/7"); } catch (x) { refused = true; }
  ok(refused && D.setTime(four, "3/4").time === "3/4" && D.bars(D.setTime(four, "3/4")) === 2, "sed: setTime: a bad meter refused; 16 steps in 3/4 are two bars");
  const fb = D.fromBars([{ steps: 14, time: "7/8", lanes: { KICK: "x.....x......." } }, { steps: 14, time: "7/8", lanes: { SNARE: "....x.....x..." } }], "IMP");
  ok(fb.steps === 28 && fb.time === "7/8" && fb.lanes.KICK === "x.....x......." + ".".repeat(14) && fb.lanes.SNARE.slice(14) === "....x.....x...", "sed: fromBars with the file's 7/8 bars");
  {   /* as many bars as 255 steps hold (2026-11-09; 4 until then): 15 bars of 16 steps, the 16th left; 7/8 bars (14 steps): 18 */
    const b16 = Array.from({ length: 20 }, (_, i) => ({ lanes: { KICK: ".".repeat(i % 16) + "x" + ".".repeat(15 - (i % 16)) } })), b14 = Array.from({ length: 20 }, () => ({ steps: 14, time: "7/8", lanes: {} }));
    const p = D.fromBars(b16, "LONG");
    ok(D.barsFit(b16) === 15 && p.steps === 240 && p.lanes.KICK.length === 240 && p.lanes.KICK[14 * 16 + 14] === "x" && D.barsFit(b14) === 18 && D.fromBars(b14, "S").steps === 252
      && D.barsFit(b16.slice(0, 3)) === 3 && D.barsFit([{ steps: 300, lanes: {} }]) === 1,
      "sed: fromBars takes as many of the file's bars as 255 steps hold (15 of 4/4, 18 of 7/8), the rest left; a lone bar always");
    ok(/SED\.barsFit\(SONGED\.bars\.slice\(SONGED\.barA - 1, n\)\) === n - SONGED\.barA \+ 1\) SONGED\.barB = n/.test(html) && !/barA \+ 4/.test(html),
      "sed: the strip's selection runs as far as 255 steps hold, no four-bar cap");
  }
  /* PC while playing (PLAY.load): the pattern playing goes on, the new song's sections from the next asked for, its tempo with it */
  const other = { name: "OTHER", bpm: 90, sections: [four, seven] };
  const g = P.create(spec);
  P.request(g, 0);
  for (let i = 0; i < 3; i++) P.tick(g);
  P.load(g, other);
  e = P.tick(g);
  ok(g.spec === other && g.cur === seven && e.hits.length === 0 && g.bpm === 120 && P.tick(g).hits.some((h) => h.lane === 2), "load: playing, the old pattern goes on (its snare at step 5) at its tempo");
  P.request(g, 1);
  ok(g.req === 1 && g.atEnd, "load: ..the section asked for is the new song's (no fill for 'the same index again')");
  for (let i = 5; i < 14; i++) P.tick(g);
  ok(g.sec === 1 && !g.cur && g.bpm === 90 && P.playing(g) === seven, "load: ..it lands at the old pattern's end, with the new tempo");
  const q = P.create(spec, 1);
  P.load(q, other);
  ok(q.spec === other && q.countIn === 1 && !q.playing && q.bpm === 90, "load: stopped: the song cued, the count-in setting kept");
}

async function editorSet() {
  /* the set: the songs of a gig in the browser (up to 16, as the slots), checked as the device would, kept and restored */
  const S = E.SET, song = (name) => ({ name, bpm: 100, sections: [{ name: "A", steps: 16, div: "1/16", lanes: { KICK: "x...x...x...x..." } }] });
  let set = [];
  for (let i = 0; i < 16; i++) set = S.add(set, song("S" + i));
  let full = false;
  try { S.add(set, song("X")); } catch (e) { full = true; }
  ok(set.length === 16 && full, "set: 16 songs at most (the FM-1's slots)");
  let bad = false;
  try { S.add([], { name: "BAD", bpm: 100, sections: [] }); } catch (e) { bad = true; }
  ok(bad, "set: a song the device would refuse is refused");
  const m = S.move(set, 0, 1), m2 = S.move(set, 15, 1), rm = S.remove(set, 3);
  ok(m[0].name === "S1" && m[1].name === "S0" && m2 === set && rm.length === 15 && rm[3].name === "S4" && set[0].name === "S0",
    "set: move up / down (not past the ends), remove; the set given is not changed");
  const store = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  ok(S.save(store, set.slice(0, 3)) && js(S.load(store).map((x) => x.name)) === js(["S0", "S1", "S2"]) && js(S.load(null)) === "[]"
    && js(S.load({ getItem() { throw new Error("blocked"); } })) === "[]", "set: kept in the browser's storage and read back; no storage: an empty set");
  const names = [];
  const got = S.fromFile({ backbeat_set: 1, songs: [song("A"), { name: "NOPE", sections: [] }, song("B")] }, names);
  ok(js(got.map((x) => x.name)) === js(["A", "B"]) && js(names) === js(["NOPE"]) && S.fromFile(song("ONE")).length === 1
    && S.fromFile([song("X"), song("Y")]).length === 2 && S.toFile(got).backbeat_set === 1,
    "set: a set file, one song or a list of songs read; bad songs skipped and named");
  {   /* the set into the simulated FM-1: song n in slot n, a slot past the set erased; the slots read back as the set */
    const { rq, done } = attachMock({});
    await E.SNG.put(rq, 9, E.SNG.pack(song("OLD")));                    /* (a song left in slot 10 from before) */
    let rows = await E.SNG.summaries(rq);
    const three = set.slice(0, 3), plan = S.sendPlan(three, rows);
    ok(plan.length === 4 && plan[3].slot === 9 && plan[3].blob.length === 0 && S.sendPlan(three, null).length === 16,
      "set: the send plan: the set's songs, and an erase only where a slot past the set holds a song");
    for (const w of plan) await E.SNG.put(rq, w.slot, w.blob);
    rows = await E.SNG.summaries(rq);
    ok(js(rows.map((x) => (x ? x.name : null))) === js(["S0", "S1", "S2", ...Array(13).fill(null)]),
      "set: sent to the FM-1: slots 1..3 the set, the rest empty (PC n the same song on both)");
    const back = [];
    for (let i = 0; i < rows.length; i++) if (rows[i]) back.push(S.check(E.SNG.unpack(await E.SNG.get(rq, i))));
    ok(js(back.map((x) => x.name)) === js(["S0", "S1", "S2"]), "set: the FM-1's songs copied back into a set");
    done();
  }
  ok(/id="setlist"/.test(html) && /let SETL = SET\.load\(setStore\(\)\)/.test(html) && /#p-setlist \[data-devonly\]/.test(html),
    "set: the Setlist tab shows the set without the FM-1 (its slots only with one)");
  const pin = html.slice(html.indexOf("async function pinSong("), html.indexOf("async function pinSong(") + 1000);
  ok(/if \(setPlay\(slot\)\)/.test(pin) && /\$\("set-player"\) : \$\("splay-home"\)\)\.append\(\$\("splay"\)\)/.test(html)
    && /tab === "setlist" && \["PageDown", "PageUp", "ArrowDown", "ArrowUp"\]/.test(html) && /PLAY\.load\(SPLAY\.st, sp\)/.test(html),
    "set: played on the Setlist tab (the one player moves there), PC n = song n of the set first, page keys step through it, a song picked while playing loads as a PC");
  ok(/body\.live \.app \{ grid-template-columns: minmax\(0, 1fr\); \}/.test(html) && /navigator\.wakeLock\.request\("screen"\)/.test(html)
    && /requestFullscreen\(\)\.catch/.test(html) && /e\.key === "Escape" && document\.body\.classList\.contains\("live"\)/.test(html)
    && /\.plive-tiles button \{[^}]*background: var\(--s3\)/.test(html),
    "set: live mode (the stage view, full screen, the screen kept awake, Esc leaves); the section tiles brighter");
  ok(/\.plive-state\.note \{ color: var\(--dim\); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/.test(html)
    && /if \(!say && sp && shown >= 0 && sp\.sections\[shown\]\)/.test(html)
    && /String\(sp\.sections\[shown\]\.notes \|\| ""\)\.trim\(\) \|\| String\(sp\.notes \|\| ""\)\.trim\(\)/.test(html)
    && /say = SNG\.noteShow\(n\.split\("\\n"\)\[0\], sp\.sections\)\.trim\(\); cls \+= " note";/.test(html),
    "play: the section's note (else the song's), its first line, on the state line while nothing is announced, as the device (2026-11-04; @n the name, 2026-11-06)");
}

async function editorRealKit() {
  /* the layered kit in the player, as drums.c plays it: the layer whose velocity is nearest, a take never the last */
  const P = E.PLAY, four = [127, 100, 72, 42], two = [127, 72];
  ok(js(P.VEL.map((v) => P.rkLayer(four, v))) === js([1, 3, 2, 0]) && js(P.VEL.map((v) => P.rkLayer(two, v))) === js([0, 1, 1, 0])
    && P.rkLayer([127], 42) === 0, "realkit: levels normal, ghost, soft, hard -> layers 2, 4, 3, 1 (two layers: hard for normal and hard)");
  {   /* humanize: the player's spreads are the device's (seq.c HUM_LVL of 128, HUM_SMP in ms), the timing capped at an
         eighth of the step; off: as written */
    const sq = fw("seq.c");
    const lv = /HUM_LVL\[HUM_N\] = \{0, (\d+), (\d+)\}/.exec(sq), ms = /HUM_SMP\[HUM_N\] = \{0, FS \* (\d+) \/ 1000, FS \* (\d+) \/ 1000\}/.exec(sq);
    ok(lv && ms && P.HUM_LVL[1] === +lv[1] / 128 && P.HUM_LVL[2] === +lv[2] / 128 && P.HUM_SEC[1] === +ms[1] / 1000 && P.HUM_SEC[2] === +ms[2] / 1000
      && P.humGain(0, 0.9, 0.9) === 1 && P.humShift(0, 0.1, 0.9, 0.9) === 0
      && Math.abs(P.humGain(1, 0.999, 0.999) - (1 + 16 / 128)) < 0.001 && Math.abs(P.humGain(2, 0, 0) - (1 - 32 / 128)) < 1e-9
      && Math.abs(P.humShift(2, 0.016, 0, 0) + 0.002) < 1e-9 && Math.abs(P.humShift(1, 0.25, 0.999, 0.999) - 0.003) < 1e-5
      && /SPLAY\.next \+ PLAY\.humShift\(SPLAY\.hum/.test(html) && /vel \/ R\.vel\[l\] \* hum/.test(html),
      "humanize: the player's level and timing spreads are the device's (light +-1/8, 3 ms; more +-1/4, 6 ms; an eighth of a step at most); after the layer");
  }
  const dc = readFileSync(join(HERE, "../firmware/src/drums.c"), "utf8");
  ok(/if \(vel \* 2u >= \(uint32_t\)RK_LANE\[ln & 15u\]\.vel\[l\] \+ RK_LANE\[ln & 15u\]\.vel\[l \+ 1u\]\)/.test(dc)
    && /t = \(rk_last\[ln & 15u\] \+ 1u \+ \(rk_seed >> 24\) % \(nt - 1u\)\) % nt;/.test(dc), "realkit: the same rules as drums.c rk_layer / rk_take");
  let last = -1, rep = 0, seen = new Set();
  for (let i = 0; i < 300; i++) { const t = P.rkTake(last, 3, Math.random()); rep += t === last; seen.add(t); last = t; }
  ok(!rep && seen.size === 3 && P.rkTake(5, 1, 0.5) === 0, "realkit: 300 takes of 3: all used, never one twice running");
  const kits = vm.runInNewContext((/const KIT_NAMES = (\[[^\]]*\]);/.exec(html) || [])[1] || "[]"), dcs = readFileSync(join(HERE, "../firmware/src/ui_studio.c"), "utf8");
  ok(kits.length === 42 && kits[0] === "MULDJORD" && kits[1] === "808" && kits.indexOf("MULDJORD") === E.SNG.KIT_DEFAULT && /KIT_NAMES\.indexOf\("MULDJORD"\)/.test(html)
    && /<select id="sed-kit"><\/select>/.test(html) && /kit >= DRUM_SYN && kit < DRUM_SYN \+ DSU_N/.test(dcs),
    "realkit: kit 0 MULDJORD in the editor's list, the songs' default, the simulated FM-1's power-on kit; the song editor's kit by name; EDIT's header not a SYN name");
  const meta = JSON.parse(readFileSync(join(HERE, "realkit/kit.json"), "utf8"));
  ok(meta.name === "MULDJORD" && meta.lanes.length === 16 && meta.lanes.every((L) => L.files.flat().every((f) => existsSync(join(HERE, "realkit", f))))
    && /fetch\("realkit\/kit\.json"\)/.test(html) && /PLAY\.rkLayer\(R\.vel, vel\)/.test(html)
    && /"assets" \/ "realkit", ed \/ "realkit"/.test(readFileSync(join(HERE, "make_site.py"), "utf8")),
    "realkit: served next to the editor (web/realkit, the site's editor/realkit), every take's WAV there; the player loads it first");
  {   /* the factory grooves: served next to the editor (web/grooves, the site's editor/grooves), the firmware's own */
    const order = readFileSync(join(HERE, "grooves/factory.txt"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    const specs = order.map((f) => E.SET.fromFile(JSON.parse(readFileSync(join(HERE, "grooves", f), "utf8"))));
    const ms = readFileSync(join(HERE, "make_site.py"), "utf8");
    ok(order.length === 16 && specs.every((x) => x.length === 1) && /fetch\("grooves\/factory\.txt"\)/.test(html)
      && /HERE\.parent \/ "grooves", ed \/ "grooves"/.test(ms) && /keep\["editor\/grooves\/" \+ f\.name\]/.test(ms)
      && E.SNG.ALL === 2 * E.SNG.SLOTS && /#define SNG_ALL \(SNG_SLOTS \* 2u\)/.test(fw("seq.c")) && /id="grvcard"(?![^>]*data-devonly)/.test(html),
      "grooves: the 16 of grooves/factory.txt served with the editor (offline too), each a song that packs; the Setlist tab lists them without the FM-1; songs 16..31 as seq.c");
  }
}

async function editorPedalIn() {
  const R = E.PEDALIN;
  /* the router: CC 20..27 and PC on the pedal's channel (16 here; 17 any; 0 off), as pedal.c reads the jack */
  const cc = (n, v, ch = 16) => [0xB0 | (ch - 1), n, v];
  ok(JSON.stringify(R.route(cc(20, 2), 16)) === JSON.stringify({ kind: "section", k: 2, now: false }) && R.route(cc(27, 1), 16).now === true
    && R.route(cc(21, 127), 16).kind === "fill" && R.route(cc(21, 127), 16).next === false && R.route(cc(21, 1), 16).next === true && R.route(cc(22, 3), 16).k === 3 && R.route(cc(23, 0), 16).kind === "stop"
    && R.route(cc(24, 0), 16).dir === 1 && R.route(cc(25, 0), 16).dir === -1 && R.route(cc(26, 0), 16).kind === "tap",
    "pedal in: CC 20..27 -> section, fill bar, fill, ending, stop, next, previous, tap");
  ok(R.route([0xCF, 3], 16).slot === 3 && R.route([0xCF, 15], 16).slot === 15 && R.route([0xCF, 16], 16).slot === 16 && R.route([0xCF, 31], 16).slot === 31
    && R.route([0xCF, 32], 16).slot === -1 && R.route([0xCF, 127], 16).slot === -1 && R.say(R.route([0xCF, 17], 16), null) === "FACTORY 2"
    && /\bslot >= SNG\.SLOTS\) \{[^}]*grvPlay\(k\)/.test(html.slice(html.indexOf("async function pinSong("))),
    "pedal in: PC n -> song n (0..15); PC 16..31 -> the factory grooves (the player plays the site's copy); PC 32.. -> no song (SLOOP's A..D)");
  ok(R.route(cc(20, 1, 1), 16) === null && R.route(cc(20, 1, 1), 17).k === 1 && R.route(cc(20, 1), 0) === null && R.route(cc(64, 127), 16) === null
    && R.route([0x9F, 36, 100], 16) === null, "pedal in: another channel ignored (any: taken; off: nothing); CC 64 and notes are not the pedal's");
  const spec = { name: "S", bpm: 120, sections: [{ name: "VERSE", steps: 16, div: "1/16", lanes: {} }, { name: "OUT", steps: 16, div: "1/16", outro: true, lanes: {} }] };
  ok(R.say(R.route(cc(20, 0), 16), spec) === "NEXT: VERSE" && R.say(R.route(cc(27, 1), 16), spec) === "NOW: OUT" && R.say(R.route(cc(22, 127), 16), spec) === "ENDING: OUT"
    && R.say(R.route([0xCF, 2], 16), null) === "SONG 2" && R.say(R.route(cc(23, 0), 16), spec) === "STOP"
    && R.say(R.route(cc(21, 0), 16), spec) === "FILL" && R.say(R.route(cc(21, 1), 16), spec) === "FILL NEXT BAR", "pedal in: said in the FM-1's words");
  const taps = [];
  ok(R.tap(taps, 0) === null && R.tap(taps, 500) === 120 && R.tap(taps, 1000) === 120 && R.tap(taps, 1600) === 113 && R.tap(taps, 5000) === null && R.tap(taps, 5250) === 240,
    "pedal in: tap tempo: 500 ms -> 120; the last three intervals averaged; a pause starts over; 240 at most");
  /* the page: the router feeds the player as the Play card's buttons do */
  const page = html.slice(html.indexOf("function pinMsg("), html.indexOf('$("pin-listen").addEventListener'));
  ok(/PLAY\.request\(st, a\.k, a\.now\)/.test(page) && /PLAY\.fillNext\(st, a\.next\)/.test(page) && /PLAY\.ending\(st, a\.k\)/.test(page) && /playStop\(\)/.test(page)
    && /PLAY\.step\(st, a\.dir\)/.test(page) && /PLAY\.load\(SPLAY\.st, spec\)/.test(html), "pedal in: the page applies each action to the player (request, fill, ending, stop, step, load)");

  ok(/<div class="card" id="calcard">/.test(html) && /calAmpero: "The Ampero: on the FM-1, SETUP > CLOCK > MIDI CLOCK TEMPO = WHOLE BPM[^"]*WHOLE BPM TRIM = \+115 PPM/.test(html)
    && /tools\/fm1_clock_cal\.py/.test(html) && !/getUserMedia/.test(html) && /"MIDI CLOCK TEMPO", RK_MI, MI_CLKBPM/.test(fw("ui_menu.c"))
    && /"WHOLE BPM TRIM", RK_MI, MI_CLKTRIM/.test(fw("ui_menu.c")), "songs: the MIDI clock card: the Ampero's settings as SETUP > CLOCK names them, the tool for another master");
  /* MIDI clock in (PCLK, the device's seq.c mclk_event): the tempo every 24 pulses, START / CONTINUE / STOP, the downbeat */
  const C = E.PCLK, c = C.create();
  ok(C.msg(c, 0xFA, 0).kind === "start" && C.msg(c, 0xFB, 0).kind === "continue" && C.msg(c, 0xFC, 0).kind === "stop" && C.msg(c, 0xFE, 0) === null,
    "clock in: FA start, FB continue, FC stop; active sensing ignored");
  C.msg(c, 0xFA, 0);
  let p0 = C.msg(c, 0xF8, 0), last = p0, bpms = [];
  for (let i = 1; i <= 48; i++) { last = C.msg(c, 0xF8, i * 20.833); if (last.bpm) bpms.push(last.bpm); }   /* 120 BPM: a pulse every 20.8 ms */
  ok(p0.first && p0.pulses === 0 && p0.beat && last.pulses === 48 && last.beat && js(bpms) === js([120, 120]) && C.on(c, 48 * 20.833 + 400) && !C.on(c, 48 * 20.833 + 600),
    "clock in: the first pulse after START is the downbeat; 120 BPM read every beat; on while pulses come (0.5 s)");
  const s2 = C.create(); let b2 = [];
  for (let i = 0; i <= 48; i++) { const a = C.msg(s2, 0xF8, i * 5); if (a.bpm) b2.push(a.bpm); }
  const s3 = C.create(); let b3 = [];
  for (let i = 0; i <= 24; i++) { const a = C.msg(s3, 0xF8, 1000 + i * 100); if (a.bpm) b3.push(a.bpm); }
  const s4 = C.create(); let e4 = 0;
  for (let i = 0; i <= 8; i++) { const a = C.msg(s4, 0xF8, i * 20.833); if (a.est) e4 = a.est; }
  ok(e4 === 120, "clock in: the tempo from the pulses' interval before a whole beat has come");
  ok(b2.length === 0 && b3.length === 0, "clock in: a beat under 250 ms or over 1500 ms gives no tempo (40..240 BPM, as the device)");
  /* the player's time of a beat: between its steps (swung: the beat still on its step), or after them at the tempo */
  const P = E.PLAY, g = P.create({ name: "S", bpm: 120, swing: 50, sections: [{ name: "A", steps: 16, div: "1/16", lanes: { KICK: "x..............." } }] });
  P.request(g, 0);
  const marks = []; let at = 0, u = 0;
  for (let i = 0; i < 8; i++) { const ev = P.tick(g); marks.push({ at, u }); at += ev.secs; u += ev.u; }
  ok(u === 96 && Math.abs(C.timeOf(marks, 48, u, at, 120) - 0.5) < 1e-9 && Math.abs(C.timeOf(marks, 96, u, at, 120) - 1) < 1e-9
    && Math.abs(C.timeOf(marks, 144, u, at, 120) - 1.5) < 1e-9 && C.timeOf(marks.slice(4), 0, u, at, 120) === null,
    "clock in: the player's steps in units (swing kept inside the beat): beat 1 at 0.5 s, 2 at 1 s, 3 after them at the tempo");
  ok(C.nudge(0.01) === 0.005 && C.nudge(0.04) === 0.02 && C.nudge(-0.04) === -0.02 && C.nudge(0.3) === 0.3, "clock in: the steps to come move half the error, 20 ms at most a beat; over 50 ms all of it");
  {   /* the heard time (2026-10-22): a pulse at perf 5100 ms is heard at audio time 10.1 s when the speaker played 10.0 s
         at 5000 ms, whatever currentTime (here 80 ms ahead, Android's output latency); without getOutputTimestamp
         (or before it runs: zeros), currentTime less the latency the context reports */
    const near = (a, b) => Math.abs(a - b) < 1e-9;
    const out = { currentTime: 10.08, outputLatency: 0.08, getOutputTimestamp: () => ({ contextTime: 10.0, performanceTime: 5000 }) };
    const none = { currentTime: 10.0, outputLatency: 0.05 }, base = { currentTime: 10.0, baseLatency: 0.02 };
    const zero = { currentTime: 10.0, outputLatency: 0.05, getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }) };
    ok(near(C.heard(out, 5100, 5100), 10.1) && near(C.heard(out, 5000, 5100), 10.0) && near(C.heard(none, 5000, 5000), 9.95) &&
       near(C.heard(none, 4900, 5000), 9.85) && near(C.heard(base, 5000, 5000), 9.98) && near(C.heard(zero, 5000, 5000), 9.95),
       "clock in: a pulse's time as heard (the output's timestamp; else currentTime less the latency), not as scheduled");
  }
  const clk = html.slice(html.indexOf("function pinClock("), html.indexOf("function pinMsg("));
  ok(/if \(PIN\.clock\) pinClock\(data\[0\], stamp\)/.test(html) && /pinMsg\(e\.data, e\.timeStamp/.test(html) && /st\.counting = 0; PLAY\.bar\(st\)/.test(clk)
    && /playStart\(at\)/.test(clk) && /pinClock: "Follow its MIDI clock"/.test(html) && /id="pin-clock"/.test(html),
    "clock in: the page: realtime bytes to pinClock when the box is ticked, the start on the downbeat, no count-in");
}

/* the pedal over Bluetooth: BLE MIDI packets into messages, and the page's Connect Bluetooth */
function bleMidi() {
  const B = E.BLEMIDI, p = B.create();
  const pk = (hi, ...rest) => Uint8Array.from([0x80 | hi, ...rest]);
  const one = B.parse(p, pk(5, 0x80 | 10, 0xBF, 20, 0));
  ok(one.length === 1 && eq(one[0].data, [0xBF, 20, 0]) && one[0].t === (5 << 7) + 10, "ble midi: header + timestamp + CC: one message, t = high << 7 | low");
  const run = B.parse(p, pk(0, 0x80 | 1, 0x9F, 36, 100, 38, 100, 0x80 | 7, 0xBF, 21, 1));
  ok(run.length === 3 && eq(run[0].data, [0x9F, 36, 100]) && eq(run[1].data, [0x9F, 38, 100]) && run[0].t === run[1].t && eq(run[2].data, [0xBF, 21, 1]) && run[2].t === 7,
    "ble midi: running status continues the last status at the same time; a new timestamp starts a new message");
  const rt = B.parse(p, pk(0, 0x80 | 2, 0xF8, 0x80 | 3, 0xBF, 22, 0, 0x80 | 4, 0xFA));
  ok(rt.length === 3 && eq(rt[0].data, [0xF8]) && eq(rt[1].data, [0xBF, 22, 0]) && eq(rt[2].data, [0xFA]), "ble midi: real-time bytes with their own timestamps, between messages");
  const sx1 = B.parse(p, pk(0, 0x80 | 1, 0xF0, 0x7D, 1, 2)), sx2 = B.parse(p, pk(0, 3, 4, 0x80 | 2, 0xF8, 5, 0x80 | 3, 0xF7, 0x80 | 4, 0xC0, 7));
  ok(!sx1.length && sx2.length === 3 && eq(sx2[0].data, [0xF8]) && eq(sx2[1].data, [0xF0, 0x7D, 1, 2, 3, 4, 5, 0xF7]) && eq(sx2[2].data, [0xC0, 7]),
    "ble midi: a SysEx across two packets (data bytes right after the header, a clock inside it), then a PC");
  const wrap = B.parse(p, pk(0, 0x80 | 127, 0xDF, 50, 0x80 | 0, 0xBF, 23, 0));
  ok(wrap.length === 2 && eq(wrap[0].data, [0xDF, 50]) && wrap[0].t === 127 && wrap[1].t === 128, "ble midi: channel pressure takes one data byte; the low bits wrapping adds 128");
  const cut = B.parse(p, pk(0, 0x80 | 1, 0xBF, 24)), after = B.parse(p, pk(0, 0x80 | 2, 0xBF, 25, 0));
  ok(!cut.length && after.length === 1 && eq(after[0].data, [0xBF, 25, 0]) && !B.parse(p, Uint8Array.from([])).length && !B.parse(p, Uint8Array.from([0x80])).length,
    "ble midi: a message cut by the packet's end is dropped, the next packet is read; empty and header-only packets give nothing");
  const r = E.PEDALIN.route(Uint8Array.from(one[0].data), 16);
  ok(r && r.kind === "section" && r.k === 0 && B.SERVICE === "03b80e5a-ede8-4b33-a751-6ce34ec4c700" && B.CHAR === "7772e5db-3868-4112-a1a9-f2669d106bf3",
    "ble midi: the message routes as the pedal's (CC 20 0 on channel 16: section 1); the MIDI service and characteristic UUIDs");
  const page = html.slice(html.indexOf("const BLE = {"), html.indexOf("\nbleRender();\n", html.indexOf("const BLE = {")));
  ok(/id="pin-ble"/.test(html) && /requestDevice\(\{ filters: \[\{ services: \[BLEMIDI\.SERVICE\] \}\] \}\)/.test(page) && /getCharacteristic\(BLEMIDI\.CHAR\)/.test(page)
    && /startNotifications\(\)/.test(page) && /"characteristicvaluechanged", bleNotify/.test(page) && /pinMsg\(Uint8Array\.from\(m\.data\), now - \(last - m\.t\)\)/.test(page)
    && /"gattserverdisconnected", bleLost/.test(page) && /playCtx\(\)/.test(page) && /bleConnect: "Connect Bluetooth"/.test(html) && /bleConnect: "Bluetooth で接続"/.test(html)
    && !/id="pin-ble"[^>]*hidden/.test(html) && /bleMissing\(\)/.test(page) && /value: "ble", text: "Bluetooth: "/.test(html)
    && /\$\("pin-port"\)\.value = "ble"/.test(page) && /if \(\$\("pin-port"\)\.value !== "ble"\) return;/.test(page) && /const v = \$\("pin-port"\)\.value, ble = v === "ble"/.test(html),
    "ble midi: the page: Connect Bluetooth (always shown; pressed without the API it says why; the device in MIDI in from and chosen), requestDevice on the MIDI service, notifications into pinMsg with the packet's spacing, a retry on disconnect, both languages");
}


/* ------------------------------------- editor v6: backup / restore --- */
async function editorBackup() {
  const C = E.CMD;
  const { m, rq, done } = attachMock({});
  const info = E.parse[C.INFO](await rq(E.req.info()));
  const ec = fw("editor.c");
  const songIds = [16, 17, 18, 19, 20, 21, 22, 23, 40, 41, 42, 43, 44, 45, 46, 47];
  ok(/ED_BK_IDS\[\] = \{0, 1, 9, 10, 32, 33, 34, 35,[^\n]*\n[^\n]*\n\s*16, 17, 18, 19, 20, 21, 22, 23, 40, 41, 42, 43, 44, 45, 46, 47, 24\};/.test(ec) && /if \(id >= 32u && SNG_SMP_TAKEN\(id - 32u\)\) \{/.test(ec)
    && js(E.BK.RESTORE.concat(E.BK.SAMPLES).sort((a, b) => a - b)) === js([0, 1, 9, 10, 16, 17, 18, 19, 20, 21, 22, 23, 24, 34, 35, 40, 41, 42, 43, 44, 45, 46, 47]) && js(E.BK.SKIP) === js([2, 3, 4, 5, 6, 7, 8, 32, 33])
    && js(E.BK.RESTORE.slice(-2)) === "[0,1]",
    "backup: the object ids == editor.c ED_BK_IDS (no 2..5: the project slots gone with JAM 2026-10-27; no 6..8: drums only; USR1 and USR2 listed empty: the songs; the songs and the pedal settings since 2026-10-21)");
  const s = Int16Array.from({ length: 3000 }, (_, i) => Math.round(8000 * Math.sin(i / 7)));
  const { hdr, data } = E.buildSlot("test", [{ s, root: 60 }]);
  await rq(E.req.smpBegin(2), { timeout: 1000, retries: 0 });
  for (let off = 0; off < data.length; off += 256) await rq(E.req.smpWrite(2, E.SMP.DATA_OFF + off, data.subarray(off, off + 256)), { timeout: 1000 });
  await rq(E.req.smpEnd(2, hdr), { timeout: 2000, retries: 0 });
  const A = await E.backupCapture(rq, info);
  const obj = (id) => A.objects.find((o) => o.id === id);
  ok(A.format === "sloop-backup" && A.objects.map((o) => o.id).join() === "0,1,9,32,33,34,35," + songIds.join() + ",24" && obj(9).len === 1464
    && songIds.every((id) => obj(id).len === 0) && obj(24).len === 16 && obj(34).len > 512 && obj(33).len === 0 && obj(35).len === 0
    && obj(32).len === 0 && E.bkProjFormat(E.b64dec(obj(0).data)) === "DRM2" && obj(1).len === 88 && E.b64dec(obj(1).data).subarray(48, 84).every((x) => x === 0),
    "backup: LIST + GET: 24 objects (the working project as DRM2, the settings (PER3, bytes 48..83 zero), sample in USR3, the SYN kits, USR1 and USR2 empty, 16 empty song slots, the pedal settings)");
  await rq(E.req.smpErase(1), { timeout: 2500, retries: 0 });
  await rq(E.req.set(0, 50, 5));
  const r0 = await E.backupRestore(rq, JSON.parse(JSON.stringify(A)));   /* as written to disk and read back */
  const B = await E.backupCapture(rq, info);
  ok(js(B.objects) === js(A.objects) && js(r0.skipped) === "[]", "backup: restore -> the same bytes again (the working project, samples, settings); nothing skipped (USR1 empty)");
  /* a backup from before 2026-10-27 (BackBeat with JAM, or SLOOP) holds the project slots 2..5: restored without them, the
     ones that held something said; the device refuses a BK_PUT begin of them anyway (rc 1) */
  {
    const J = JSON.parse(JSON.stringify(A)), p0 = J.objects.find((o) => o.id === 0);
    J.objects.splice(2, 0, { ...p0, id: 2 }, { id: 3, len: 0, crc: E.crc32(new Uint8Array(0)) >>> 0, data: "" }, { ...p0, id: 4 }, { id: 5, len: 0, crc: E.crc32(new Uint8Array(0)) >>> 0, data: "" });
    let puts = [];
    const rqj = (r, o) => { if (r[0] === C.BK_PUT) puts.push(r[1][1]); return rq(r, o); };
    const rj = await E.backupRestore(rqj, J);
    const D = await E.backupCapture(rq, info);
    const b2 = E.parse[C.BK_PUT](await rq(E.req.bkBegin(2, p0.len, p0.crc), { timeout: 1500, retries: 0 }));
    ok(js(rj.skipped) === "[2,4]" && !puts.some((id) => id >= 2 && id <= 5) && js(D.objects) === js(A.objects) && b2.rc === 1
      && /id >= 2 && id <= 5 \? "bkSkipProj"/.test(html) && (html.match(/bkSkipProj: "/g) || []).length === 2,
      "backup: a backup with the project slots 2..5 restores without them (the used ones said: bkSkipProj); their BK_PUT begin: rc 1");
  }
  /* a SLOOP backup: user preset banks, the FM6 bank and a sample in USR1 too: the rest restored, those left out and named */
  const S = JSON.parse(JSON.stringify(A));
  const blob = (id, n) => { const d = Uint8Array.from({ length: n }, (_, i) => (i * 7 + id) & 0xFF); return { id, len: n, crc: E.crc32(d) >>> 0, data: E.b64enc(d) }; };
  S.objects = S.objects.filter((o) => o.id !== 32).concat([blob(6, 300), blob(7, 300), blob(8, 3472), { ...blob(32, 900) }]);
  await rq(E.req.smpErase(1), { timeout: 2500, retries: 0 });
  const r1 = await E.backupRestore(rq, S);
  const C2 = await E.backupCapture(rq, info);
  ok(js(r1.skipped) === js([6, 7, 8, 32]) && js(C2.objects) === js(A.objects) && !m.state.smp[0].zones,
    "backup: a SLOOP backup restores the rest; its presets, FM6 bank and USR1 are skipped and said");
  ok(/if \(skipped\.length\) sayK\("bkSkipped", bkSkipNames\(skipped\)\);/.test(html) && (html.match(/bkSkipUsr1: "/g) || []).length === 2,
    "backup: the page says what was left out (both languages)");
  /* the project formats the firmware reads: DRM2, DRM1 and SLOOP 2.x's FUN4..6; SLOOP 1.x's (or an unknown one): refused, nothing written */
  const pc = fw("project.c");
  ok(/PROJ_MAGIC 0x44524D32u/.test(pc) && /PROJ_MAGIC_V1 0x44524D31u/.test(pc) && /PROJ_MAGIC_V6 0x46554E36u/.test(pc) && /PROJ_MAGIC_V4 0x46554E34u/.test(pc) && !/PROJ_MAGIC_V3/.test(pc)
    && E.bkProjFormat(Uint8Array.of(0x31, 0x4D, 0x52, 0x44)) === "DRM1" && E.bkProjOk(Uint8Array.of(0x31, 0x4D, 0x52, 0x44)) && E.bkProjFormat(Uint8Array.of(0x32, 0x4D, 0x52, 0x44)) === "DRM2" && E.bkProjOk(Uint8Array.of(0x32, 0x4D, 0x52, 0x44)) && E.bkProjOk(Uint8Array.of(0x36, 0x4E, 0x55, 0x46, 1)) && E.bkProjOk(Uint8Array.of(0x34, 0x4E, 0x55, 0x46))
    && !E.bkProjOk(Uint8Array.of(0x33, 0x4E, 0x55, 0x46)) && !E.bkProjOk(Uint8Array.of(1, 2, 3, 4)) && E.bkProjOk(new Uint8Array(0))
    && E.bkFwAtLeast("SLOOP 2.6", [2, 5, 1]) && !E.bkFwAtLeast("SLOOP 2.5", [2, 5, 1]) && !E.bkFwAtLeast("FELUCCA SLOOP 2.0 (MOCK)", [2, 5, 1]) && E.bkFwAtLeast("FELUCCA BACKBEAT 0.9", [2, 5, 1]),
    "backup: project formats read (DRM2, DRM1, FUN4..6 == project.c), the firmware compared");
  {
    const F3 = JSON.parse(JSON.stringify(A)), p2 = F3.objects.find((x) => x.id === 0);
    const d = E.b64dec(p2.data);
    d.set([0x33, 0x4E, 0x55, 0x46], 0);
    p2.data = E.b64enc(d);
    p2.crc = E.crc32(d) >>> 0;
    let err = null, writes = 0;
    const rqw = (r, o) => { if (r[0] !== C.INFO) writes++; return rq(r, o); };
    try { await E.backupRestore(rqw, F3); } catch (e) { err = e; }
    ok(err && err.code === "bkNewer" && writes === 0, "backup: a SLOOP 1.x working project (FUN3) in it: refused (bkNewer), nothing written");
  }
  const bad = JSON.parse(JSON.stringify(A));
  bad.objects[2].data = E.b64enc(E.b64dec(bad.objects[2].data).map((x, i) => i === 3 ? x ^ 1 : x));
  let caught = "";
  try { E.backupObjects(bad); } catch (e) { caught = e.code; }
  ok(caught === "bkBad", "backup: a damaged file is refused before anything is written");
  /* the songs (2026-10-21): a backup holds them and the pedal settings; a restore writes them back and erases the slots
     it holds empty; a backup from before (no song objects) leaves the songs as they are */
  {
    const song = E.SNG.pack(JSON.parse(readFileSync(join(HERE, "../tests/example-song.json"), "utf8")));
    ok((await E.SNG.put(rq, 0, song)) === 0 && (await E.SNG.put(rq, 9, song)) === 0 && (await E.SNG.setPedal(rq, 5, 1)) === 0, "backup: songs 1 and 10 written, the pedal on channel 5");
    const H = await E.backupCapture(rq, info), ho = (id) => H.objects.find((o) => o.id === id);
    ok(ho(16).len === song.length && ho(41).len === song.length && ho(17).len === 0 && js([...E.b64dec(ho(16).data)]) === js([...song]),
      "backup: the songs in it (slot 1 as object 16, slot 10 as object 41), the empty slots empty");
    await E.SNG.put(rq, 0, new Uint8Array(0));
    await E.SNG.put(rq, 3, song);
    await E.SNG.setPedal(rq, 16, 0);
    await E.backupRestore(rq, JSON.parse(JSON.stringify(H)));
    const sm = await E.SNG.summaries(rq);
    ok(sm[0] && sm[9] && sm[3] === null && js(await E.SNG.getPedalSet(rq)) === js({ ch: 5, count: 1 }),
      "backup: a restore puts the songs back (slot 1), erases the slot the backup held empty (slot 4) and the pedal settings");
    const old = JSON.parse(JSON.stringify(H));
    old.objects = old.objects.filter((o) => !songIds.includes(o.id) && o.id !== 24);
    await E.SNG.put(rq, 3, song);
    await E.backupRestore(rq, old);
    const sm2 = await E.SNG.summaries(rq);
    ok(sm2[0] && sm2[3] && sm2[9], "backup: one from before the songs were in it leaves them as they are");
    for (const k of [0, 3, 9]) await E.SNG.put(rq, k, new Uint8Array(0));
  }
  done();
}

/* ------------------------------------- editor v5 (SLOOP 2.0): lanes, levels, ratchets --- */
async function editorV5() {
  const C = E.CMD;
  const { rq, ev, done } = attachMock({ watchMs: 1000 });
  const info = E.parse[C.INFO](await rq(E.req.info()));
  ok(info.proto === 12 && info.nstep === 255 && /^FELUCCA BACKBEAT \d/.test(info.version) && info.pcount === 71 && info.gcount === 45 && info.pe0 === 63, "v5..v12: INFO ends with the protocol version (12: 255 steps) and NSTEP's high bits; 45 globals");
  /* the firmware says the same: the command numbers, INFO's layout, protocol 11 */
  const ec = fw("editor.c"), pc = fw("params.c");
  const en = (/enum \{ ED_INFO = 1,([^}]*)\}/.exec(ec) || [])[1] || "";
  const names = ["ED_INFO", ...en.replace(/\/\*[^*]*\*\//g, "").split(",").map((x) => x.trim().replace(/ = \d+$/, "")).filter(Boolean)];
  const num = (n) => { const m = new RegExp(`${n} = (\\d+)`).exec(en); return m ? +m[1] : names.indexOf(n) + 1; };
  const want = { INFO: 1, GET: 2, SET: 3, DUMP: 4, DESC: 5, STEP_GET: 6, STEP_SET: 7, SMP_BEGIN: 11, SMP_INFO: 15, WATCH: 22, CHANGED: 23,
    RELOAD: 24, PING: 25, STEP_CHANGED: 26, TRACK: 27, TRACK_CHANGED: 32, DRUM_STEP: 33, BK_LIST: 34, BK_PUT: 36, LOCK_GET: 37, LOCK_SET: 38,
    MICRO_GET: 39, MICRO_SET: 40, FILL_GET: 41, FILL_SET: 42 };
  ok(Object.entries(want).every(([k, v]) => C[k] === v && num("ED_" + k) === v)
    && /#define ED_PROTO 12u/.test(ec) && /ed_b\(NSTEP >> 7\);/.test(ec) && /ed_b\(ED_PROTO\);/.test(ec) && /ed_b\(0\);\s*\/\* the engines \(drums only: none, no names\) \*\//.test(ec)
    && /#define ED_NOENG 0u/.test(ec) && !/case ED_PRESET:|case ED_PROJECT:|case ED_NAMES:|case ED_UP_|case ED_FM6_/.test(ec) && num("ED_PROJECT") === 9 && !("PROJECT" in C)
    && /enum \{ ED_DSYN_LIST = 72, ED_DSYN_GET, ED_DSYN_PUT, ED_DSYN_STORE, ED_DSYN_PLAY \};/.test(fw("editor_dsyn.c"))
    && C.DSYN_LIST === 72 && C.DSYN_PLAY === 76, "v5..v11: command numbers and INFO == editor.c / editor_dsyn.c (11; no engine; PRESET, PROJECT (9 reserved), NAMES, UP_*, FM6_* gone)");
  const enumNames = (id) => (new RegExp(`${id}\\[\\] = \\{([^}]*)\\}`).exec(pc) || [])[1].split(",").map((x) => x.trim().replace(/"/g, ""));
  const gd = [];
  for (let i = 27; i < 32; i++) gd.push(E.parse[C.DESC](await rq(E.req.desc(1, i))));
  ok(gd.map((d) => d.label).join() === "DUST,DUCK,FILT,ROLL,NEW" && gd[3].names.join() === enumNames("N_ROLL").join() && gd[3].def === 1
    && /\[G_DUST\] = PD\("DUST", F_PCT, 0, 127, 0\)/.test(pc) && /\[G_FILT\] = PD\("FILT", F_FILT, -64, 63, 0\)/.test(pc)
    && /\[G_ROLL\] = PE\("ROLL", N_ROLL, 1\)/.test(pc) && /\[G_NEWPRJ\] = PE\("NEW", N_GO, 0\)/.test(pc),
    "v5: DUST, DUCK, FILT, ROLL, NEW (mock == params.c)");
  /* the value formats (params.c fmt_value) */
  const fv = (fmt, v, max = 127, min = 0) => E.fmtValue({ fmt, min, max, names: [] }, v).join("");
  ok(fv(E.F.SWING, 0, 100) === "0" && fv(E.F.SWING, 50, 100) === "50" && fv(E.F.SWING, 100, 100) === "100"
    && fv(E.F.FILT, 0, 63, -64) === "OFF" && fv(E.F.FILT, -64, 63, -64) === "LP100%" && fv(E.F.FILT, -32, 63, -64) === "LP50%" && fv(E.F.FILT, 63, 63, -64) === "HP100%"
    && fv(E.F.PCT, 127) === "100%" && fv(E.F.PCT, 64) === "50%" && fv(E.F.PCT, 60, 120) === "50%", "v5: SWING 0..100 (2.5), FILT LP / OFF / HP, PCT of the range");
  /* the drum track: 16 lanes with their level and ratchet; lane 15 uses the top bits */
  const d = E.emptyDrum();
  d.on = (1 << 0) | (1 << 4) | (1 << 15); d.lvl[0] = 3; d.lvl[4] = 1; d.rat[4] = 3; d.lvl[15] = 2; d.rat[15] = 1;
  const ds = E.parse[C.DRUM_STEP](await rq(E.req.drumStep(5, d)));
  const dg = E.parse[C.DRUM_STEP](await rq(E.req.drumStep(5)));
  ok(ds.index === 5 && dg.on === d.on && dg.lvl.join() === d.lvl.join() && dg.rat.join() === d.rat.join()
    && E.req.drumStep(5, d)[1].every((b) => b >= 0 && b < 128) && E.req.drumStep(5, d)[1].length === 15, "v5: DRUM_STEP round trip (16 lanes, levels, ratchets; the index two bytes since v12)");
  ok(E.DRUM_LANES.length === 16 && E.DRUM_LANES[0][0] === 36 && E.DRUM_LANES[15][0] === 56 && E.LV_NAMES.join() === "NORM,GHOST,SOFT,HARD",
    "v5: the 16 lanes (kick .. cowbell), 4 levels");
  const dc = fw("drums.c");
  const lanes = ((/LANE_NOTE\[DRUM_LANES\] = \{([^}]*)\}/.exec(dc) || [])[1] || "").split(",").map((x) => +x);
  ok(lanes.join() === E.DRUM_LANES.map((x) => x[0]).join(), "v5: lane notes == drums.c LANE_NOTE");
  /* the kit: the drum track's P_E0 (no track to select: the one track) */
  const kit = E.parse[C.DESC](await rq(E.req.desc(0, info.pe0)));
  const dk = (/DRUM_KIT_NAMES\[\] = \{([^}]*)\}/.exec(dc) || [])[1] || "";
  const gen = join(HERE, "../build/gen/felucca_drumkits.h");
  const dsList = existsSync(gen) ? ((/#define DS_KIT_NAME_LIST (.*)/.exec(readFileSync(gen, "utf8")) || [])[1] || "") : null;
  const fwKits = dsList == null ? null : dk.replace("DS_KIT_NAME_LIST", dsList).split(",").map((x) => x.trim().replace(/"/g, ""));
  ok(kit.label === "KIT" && kit.names[0] === "MULDJORD" && kit.names[1] === "808" && kit.names.length === kit.max + 1 && (!fwKits || fwKits.join() === kit.names.join()),
    `v5: the drum track's KIT (${kit.names.length} kits${fwKits ? ", == drums.c" : ""})`);
  /* the kit list without USR1 (its flash holds the songs; drums.c drum_kit_step passes over it): the numbers kept */
  const opts = E.kitOptions(kit, 5), usr1 = kit.names.indexOf("USR1");
  const withU = E.kitOptions(kit, usr1);
  ok(js(E.KIT_SONGS) === js(["USR1", "USR2"]) && usr1 > 0 && opts.length === kit.names.length - 2 && !opts.some(([, n]) => n === "USR1" || n === "USR2")
    && opts.every(([v, n]) => kit.names[v - kit.min] === n) && withU.length === kit.names.length - 1 && withU.some(([v]) => v === usr1)
    && /while \(k >= \(int32_t\)DRUM_USR && k <= \(int32_t\)DRUM_USR \+ 1/.test(dc) && /"USR1", "USR2", "USR3", "USR4", "USR3\+4"/.test(dc)
    && /kitOptions\(kd, cur\)/.test(html) && /\[KIT_PAIR, 1, 2, 3\]\.filter\(\(d\) => !SMP\.taken\(d\)\)/.test(html),
    "v5: the kits offered without USR1 and USR2 (== drums.c drum_kit_step), values kept, one shown while it is the kit; the kit page's slots too");
  ok(await noReply(rq, E.req.lockGet(1)) && !ev.unknown.length, "v5: one track: track 1 is not there (no reply); no unmatched replies");
  done();
}

/* ----------------------------- editor protocol v7: nudges and parameter locks (SLOOP 2.4) --- */
async function editorV7() {
  const C = E.CMD;
  const { m, rq, ev, done } = attachMock({ watchMs: 1000 });
  const info = E.parse[C.INFO](await rq(E.req.info()));
  ok(info.proto === 12, "v7: INFO ends with 12 (v12 includes v7)");
  /* the lockable set == seq.c p_lockable (the ids as core.h names them) */
  const sc = fw("seq.c"), ch = fw("core.h");
  const ids = {}; let n = 0;
  for (const nm of (/enum \{\s*\/\* per-track parameters \*\/([^}]*)\}/.exec(ch) || [])[1].replace(/\/\*[\s\S]*?\*\//g, "").split(",").map((x) => x.trim()).filter(Boolean)) ids[nm] = n++;
  const lockableC = (id) => id <= ids.P_LD_AMP || id === ids.P_SGATE || (id >= ids.P_DIST && id <= ids.P_REV) || id === ids.P_GLIDE || id === ids.P_PAN
    || id === ids.P_DETUNE || (id >= ids.P_SLCR && id <= ids.P_SLDEPTH) || (id >= ids.P_E0 && id <= ids.P_E7) || id === ids.P_TFLT
    || (id >= ids.P_IA && id <= ids.P_IMIX);   /* 2.6: the INSERT's values */
  let same = ids.P_COUNT === 71 && ids.P_E0 === 63;
  for (let id = 0; id < 71; id++) same = same && !!E.lockable(id) === !!lockableC(id);
  ok(same && /id <= P_LD_AMP \|\| id == P_SGATE \|\| \(id >= P_DIST && id <= P_REV\) \|\| id == P_GLIDE \|\| id == P_PAN/.test(sc)
    && !E.lockable(ids.P_SLEN) && !E.lockable(ids.P_MUTE) && E.lockable(ids.P_TFLT) && E.lockable(ids.P_E0) && E.lockable(ids.P_IMIX),
    "v7: the lockable parameters (editor == seq.c p_lockable; LEN, MUTE are not; FILTER, the kit, the INSERT are)");
  /* MICRO: 64 bytes offset by 64; a set clamps to -32..31 */
  const mg = E.parse[C.MICRO_GET](await rq(E.req.microGet(0)));
  ok(mg.track === 0 && mg.micro.length === 255 && mg.micro.every((x) => x === 0), "v7: MICRO_GET: 255 nudges, all 0");
  const ms = E.parse[C.MICRO_SET](await rq(E.req.microSet(0, 4, -8)));
  const ms2 = E.parse[C.MICRO_SET](await rq(E.req.microSet(0, 5, 100)));
  const ms3 = E.parse[C.MICRO_SET](await rq(E.req.microSet(0, 6, -100)));
  const mg2 = E.parse[C.MICRO_GET](await rq(E.req.microGet(0)));
  ok(ms.step === 4 && ms.micro === -8 && ms2.micro === 31 && ms3.micro === -32 && mg2.micro[4] === -8 && mg2.micro[5] === 31 && mg2.micro[6] === -32
    && E.req.microSet(0, 4, -8)[1].join() === "0,4,0,56" && E.req.microSet(0, 4, 31)[1][3] === 95 && E.req.microSet(0, 4, -32)[1][3] === 32 && E.req.microSet(0, 200, 0)[1].join() === "0,72,1,64",
    "v7: MICRO_SET (sent + 64: -8 -> 56, 31 -> 95, -32 -> 32), clamped to -32..31");
  /* LOCK: set, move, list, delete; refused on a non-lockable parameter, bounded */
  const l1 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 2, ids.P_E0, 1)));
  const l2 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 2, ids.P_TFLT, 500)));
  const l3 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 2, ids.P_SLEN, 8)));
  const l4 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 255, ids.P_E0, 1)));
  const lg = E.parse[C.LOCK_GET](await rq(E.req.lockGet(0)));
  ok(l1.rc === 0 && l1.has === 1 && l1.value === 1 && l2.rc === 0 && l2.value === 63 && l3.rc === 2 && !l3.has && l3.value === null && l4.rc === 1
    && lg.track === 0 && lg.locks.length === 2 && lg.locks[0].step === 2 && lg.locks[0].param === ids.P_E0 && lg.locks[1].value === 63
    && E.req.lockSet(0, 2, 5, -30)[1].length === 6 && E.req.lockSet(0, 2, 5)[1].length === 4,
    "v7: LOCK_SET makes and clamps a lock (FILT 500 -> 63), refuses LEN (rc 2) and step 255 (rc 1); LOCK_GET lists them");
  const l5 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 2, ids.P_E0, 3)));
  const l6 = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 2, ids.P_E0)));
  const lg2 = E.parse[C.LOCK_GET](await rq(E.req.lockGet(0)));
  ok(l5.value === 3 && l6.rc === 0 && l6.has === 0 && lg2.locks.length === 1 && lg2.locks[0].param === ids.P_TFLT,
    "v7: LOCK_SET again moves the lock; without a value it deletes it");
  for (let i = 0; i < 23; i++) await rq(E.req.lockSet(0, i, ids.P_PAN, 10));   /* 24 in all */
  const full = E.parse[C.LOCK_SET](await rq(E.req.lockSet(0, 40, ids.P_PAN, 10)));
  ok(full.rc === 3 && E.parse[C.LOCK_GET](await rq(E.req.lockGet(0))).locks.length === 24, "v7: the 25th lock is refused (rc 3, 24 a track)");
  /* a device-side nudge pushes STEP_CHANGED; the page's new lock starts on FX > FILTER */
  await rq(E.req.watch(1));
  m.sim.nudge(7, 12);
  await sleep(30);
  const sc7 = ev.pushes.find((f) => f.cmd === C.STEP_CHANGED && f.a[0] === 7);
  ok(!!sc7 && E.parse[C.MICRO_GET](await rq(E.req.microGet(0))).micro[7] === 12 && /const id = \[P\.TFLT, \.\.\.lockableIds\(\)\]/.test(html),
    "v7: a nudge on the device -> STEP_CHANGED of its step; a new lock starts on FILTER");
  ok(!ev.unknown.length, "v7: no unmatched replies");
  done();
}

/* ----------------------------- editor protocol v8: fill conditions (SLOOP 2.4) --- */
async function editorV8() {
  const C = E.CMD;
  const { m, rq, ev, done } = attachMock({ watchMs: 1000 });
  const info = E.parse[C.INFO](await rq(E.req.info()));
  ok(info.proto === 12, "v8: INFO ends with 12 (v12 includes v8)");
  /* the condition codes == core.h FC_*; the bit layout of a 2-bit step field */
  const ch = fw("core.h"), sc = fw("seq.c");
  ok(/enum \{ FC_NORM, FC_FILL, FC_NOFILL \}/.test(ch) && /uint8_t fill\[\(NSTEP \+ 3\) \/ 4\];/.test(ch)
    && /t->fill\[idx \/ 4u\] >> \(2u \* \(idx % 4u\)\)\) & 3u/.test(sc) && E.FC.FILL === 1 && E.FC.NOFILL === 2,
    "v8: FC codes and the 2-bit layout == core.h / seq.c step_fill");
  const g0 = E.parse[C.FILL_GET](await rq(E.req.fillGet(0)));
  ok(g0.track === 0 && g0.fill.length === 64 && g0.fill.every((x) => x === 0), "v8: FILL_GET: 64 bytes (255 steps), every step normal");
  const s1 = E.parse[C.FILL_SET](await rq(E.req.fillSet(0, 4, E.FC.FILL)));
  const s2 = E.parse[C.FILL_SET](await rq(E.req.fillSet(0, 3, E.FC.NOFILL)));   /* (bits 6..7 of byte 0: the top bit crosses pack7) */
  const s3 = E.parse[C.FILL_SET](await rq(E.req.fillSet(0, 63, 3)));            /* 3: normal */
  const g1 = E.parse[C.FILL_GET](await rq(E.req.fillGet(0)));
  ok(s1.step === 4 && s1.cond === 1 && s2.cond === 2 && s3.cond === 0 && g1.fill[1] === 1 && g1.fill[0] === 0x80 && g1.fill[15] === 0
    && E.fillGet(g1.fill, 4) === 1 && E.fillGet(g1.fill, 3) === 2 && E.fillGet(g1.fill, 5) === 0
    && E.req.fillSet(0, 4, 1)[1].join() === "0,4,0,1" && E.req.fillGet(2)[1].join() === "2",
    "v8: FILL_SET sets a step (3 -> normal); FILL_GET returns the bytes as stored (0x80 through pack7)");
  {
    const b = new Uint8Array(16); E.fillSet(b, 7, 2); E.fillSet(b, 0, 1); E.fillSet(b, 7, 0);
    const rt = E.unpack7(E.pack7(Uint8Array.from([0x80, 0xFF, 0x01, 0x7F, 0x00, 0xC3, 0x55, 0xAA, 0x01, 0x80, 0, 0, 0, 0, 0, 0x40])));
    ok(E.fillGet(b, 0) === 1 && E.fillGet(b, 7) === 0 && b[1] === 0 && rt.length === 16 && rt[0] === 0x80 && rt[1] === 0xFF && rt[7] === 0xAA && rt[15] === 0x40,
      "v8: fillSet / fillGet on the client; pack7 keeps the top bits of 16 bytes (3 groups)");
  }
  /* one track: no other; a device-side change (SEQ + step + OCT+) pushes STEP_CHANGED */
  const none = await noReply(rq, E.req.fillGet(1));
  await rq(E.req.watch(1));
  m.sim.fill(9, 2);
  await sleep(30);
  const sc9 = ev.pushes.find((f) => f.cmd === C.STEP_CHANGED && f.a[0] === 9);
  ok(none && !!sc9 && E.fillGet(E.parse[C.FILL_GET](await rq(E.req.fillGet(0))).fill, 9) === 2,
    "v8: one track (FILL_GET 1: no reply); a condition set on the device -> STEP_CHANGED of its step");
  ok(!ev.unknown.length, "v8: no unmatched replies");
  done();
}

/* ------------------------------------------------- 2.4: the drum kit page --- */
await (async () => {
  const lanes = { "BD Kick 808.wav": 0, "Snare_01.wav": 2, "HH closed.wav": 4, "OH open.wav": 5, "Crash cymbal.wav": 12, "Clap.wav": 3,
    "Low Tom.wav": 9, "Hi Tom.wav": 11, "rimshot.aif": 7, "Cowbell 1.wav": 15, "shaker.wav": 14, "Mid Tom.wav": 10, "Tom 3.wav": 10, "ride.wav": 13,
    "pedal hat.wav": 6, "piano C4.wav": -1, "kick2.wav": 1, "Snare 2.wav": 8 };
  const got = Object.entries(lanes).filter(([n, l]) => E.kitLaneOf(n) !== l).map(([n]) => `${n}->${E.kitLaneOf(n)}`);
  ok(!got.length, "drum kit: file names sorted onto the lanes" + (got.length ? ` (${got.join(", ")})` : ""));
  const s = (n, a = 20000) => Int16Array.from({ length: n }, (_, i) => Math.round(a * Math.sin(i / 7)));
  const pads = Array(16).fill(null);
  pads[0] = { s: s(8000), fname: "kick.wav", tune: 0, gain: 0, len: 0 };
  ok(E.kitPlace(pads, "BD second kick.wav") === 1 && E.kitPlace(pads, "piano.wav") === 1 && E.kitPlace(pads, "x.wav", 9) === 9,
    "drum kit: a taken lane gives way (KICK -> KICK 2), unknown names the first free pad, a drop its pad");
  pads[2] = { s: s(6000), fname: "snare.wav", tune: 12, gain: -6, len: 0 };
  pads[5] = { s: s(20000), fname: "oh.wav", tune: 0, gain: 0, len: 4410 };
  const p2 = E.kitPad(pads[2]), p5 = E.kitPad(pads[5]);
  const pk = (x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  ok(Math.abs(p2.length - 3000) <= 2 && Math.abs(pk(p2) / 20000 - 0.501) < 0.03 && E.kitLen(pads[2]) - p2.length <= 1,
    "drum kit: +12 st plays it twice as fast (half the length), -6 dB half the level");
  ok(p5.length === 4410 && Math.abs(p5[4409]) < 400 && pk(p5.subarray(0, 4000)) > 15000, "drum kit: LENGTH cuts it, with a 4 ms fade (no click)");
  const zs = E.kitZones(pads), b = E.buildSlot("KIT", zs);
  const hz = (j) => { const o = 32 + j * 28; return [b.hdr[o + 25], b.hdr[o + 26], new DataView(b.hdr.buffer).getInt16(o + 20, true) / 16]; };
  ok(zs.length === 3 && b.hdr[6] === 3 && [0, 1, 2].every((j) => { const [lo, hi, root] = hz(j); return lo === hi && hi === root; })
    && [hz(0)[0], hz(1)[0], hz(2)[0]].join() === "36,38,46",
    "drum kit: one zone per pad, lo = hi = root = the lane's note (drums.c LANE_NOTE: KICK 36, SNARE 38, OPEN HAT 46)");
  const big = Array(16).fill(null).map((_, l) => ({ s: s(30000), fname: l + ".wav", tune: 0, gain: 0, len: 0 }));
  ok(E.kitBytes(big) > 81408 && E.kitFit(big, 81408 - 64) && E.kitBytes(big) <= 81408 - 64 && E.kitBytes(big) > 81408 - 64 - 64,
    "drum kit: FIT shortens the longest pads to fill the slot, no more");
  {   /* KIT USR3+4: a big kit shared out over two slots, each pad whole in one */
    const R = 81408 - 64, mk = (secs) => ({ s: s(Math.round(secs * 22050)), fname: "x.wav", tune: 0, gain: 0, len: 0 });
    const kit = Array(16).fill(null);
    [0.6, 0.3, 0.3, 0.15, 2.5, 1.0, 0.2, 0.2, 0.3, 0.6, 0.6, 3.0, 2.5, 0.3, 0.4, 0.3].forEach((x, l) => { kit[l] = mk(x); });
    const tot = E.kitBytes(kit), sp = E.kitSplit(kit, R);
    const load = (ls) => ls.reduce((a, l) => a + ((E.kitLen(kit[l]) + 1) >> 1), 0);
    ok(tot > R && tot <= 2 * R && sp && sp[0].length + sp[1].length === 16 && load(sp[0]) <= R && load(sp[1]) <= R
      && new Set([...sp[0], ...sp[1]]).size === 16,
      `drum kit: USR3+4 takes a ${(tot * 2 / 22050).toFixed(1)} s kit no slot could, every pad whole in one of the two`);
    const huge = Array(16).fill(null).map(() => mk(1.5));
    ok(!E.kitSplit(huge, R) && E.kitFit(huge, R, 2) && E.kitSplit(huge, R) && E.kitBytes(huge) > 2 * R * 0.9,
      "drum kit: ... FIT for the pair fills both slots (no more than they hold)");
    const one = Array(16).fill(null); one[0] = mk(9);
    ok(!E.kitSplit(one, R) && E.kitFit(one, R, 2) && E.kitSplit(one, R) && E.kitSplit(one, R)[1].length === 0,
      "drum kit: ... a sound longer than a slot is cut to one slot");
  }
  const files = [{ name: "KIT/01 KICK.wav", data: new Uint8Array([1, 2, 3]) }, { name: "KIT/03 SNARE.wav", data: new Uint8Array(1000).fill(7) }];
  const back = await E.zipRead(E.zipStore(files));
  ok(back.length === 2 && back[0].name === "KIT/01 KICK.wav" && back[1].data.length === 1000 && back[1].data[999] === 7, "drum kit: a kit ZIP reads back (zipRead)");
  const dfl = await (async () => {                     /* a deflated entry, as zip tools write them */
    const raw = new Uint8Array(await new Response(new Blob([new Uint8Array(500).fill(65)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
    const z = E.zipStore([{ name: "a.wav", data: raw }]);
    z[8] = 8; z[raw.length + 30 + 5 + 10] = 8;          /* method 8 in the local header and in the directory */
    return (await E.zipRead(z))[0];
  })();
  ok(dfl.data.length === 500 && dfl.data[499] === 65, "drum kit: ... deflated ZIP entries too");
})();


/* ------------------------------ SLOOP 2.5: length; the settings object without JAM's song order (2026-10-27) --- */
async function editorSong() {
  /* the settings object (backup object 1): 88 bytes, "PER3", bytes 48..83 reserved zeros (SLOOP's song order, gone with JAM) */
  const sb = E.mockSettings();
  const magic = (b) => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
  ok(sb.length === 88 && magic(sb) === 0x50455233 && sb.subarray(48, 84).every((x) => x === 0) && sb.subarray(4, 48).some((x) => x) && sb.subarray(84).some((x) => x),
    "settings: the mock's object: 88 bytes, PER3, bytes 48..83 zero");
  const pc = readFileSync(join(HERE, "../firmware/src/project.c"), "utf8");
  const pt = (/typedef struct \{([^}]*)\} persist_t;/.exec(pc) || [, ""])[1];
  ok(/PERSIST_MAGIC 0x50455233u/.test(pc) && /uint8_t reserved\[36\];/.test(pt) && !/arr_config_t arrangement;/.test(pc)
    && /memset\(p\.reserved, 0, sizeof p\.reserved\);/.test(pc) && !existsSync(join(HERE, "../firmware/src/arranger.h")),
    "settings: PER3 kept, persist_t.reserved[36] in place of the song order, zeroed on a restore (project.c); no arranger.h");
  /* through the backup objects: a settings PUT with those bytes set comes back with them zero; playing or not (no rc 3) */
  const { m, rq, done } = attachMock({});
  const get1 = async () => { const L = E.parse[E.CMD.BK_LIST](await rq(E.req.bkList())); const it = L.items.find((x) => x.id === 1);
    return E.parse[E.CMD.BK_GET](await rq(E.req.bkGet(1, 0, it.len))).data; };
  const put1 = async (d) => {
    await rq(E.req.bkBegin(1, d.length, E.crc32(d)));
    await rq(E.req.bkData(1, 0, d));
    return E.parse[E.CMD.BK_PUT](await rq(E.req.bkCommit(1))).rc;
  };
  const cur = await get1();
  const mine = Uint8Array.from(cur); mine[5] ^= 0x40; mine.fill(7, 48, 84);
  const rc1 = await put1(mine), now = await get1();
  const bad = Uint8Array.from(cur); bad[0] ^= 1;
  const rc2 = await put1(bad);
  m.sim.play(true);
  const other = Uint8Array.from(cur); other[5] ^= 0x20; other.fill(3, 48, 84);
  const rc3 = await put1(other), after = await get1();
  m.sim.play(false);
  ok(cur.length === 88 && cur.subarray(48, 84).every((x) => x === 0) && rc1 === 0 && now[5] === mine[5] && now.subarray(48, 84).every((x) => x === 0)
    && rc2 === 2 && rc3 === 0 && after[5] === other[5] && after.subarray(48, 84).every((x) => x === 0),
    "settings: mock: read, send (rc 0, bytes 48..83 zeroed), a bad magic (rc 2), while playing too (rc 0: no rc 3 any more)");
  done();
  /* the page */
  ok(/id="lenval" type="number" min="1" max="255"/.test(html) && /if \(!s && id === pSlen\(\)\) lenChanged\(\);/.test(html) && /function lenChanged\(\) \{ renderSteps\(\); \}/.test(html),
    "editor: the LEN control (1..255), the drum lanes redrawn when LEN changes");
}

/* ------------------------------------- SLOOP 2.5: the DRUM SYNTH page (v10) --- */
async function editorDsyn() {
  const { DSYN } = E, C = E.CMD;
  const dsc = readFileSync(join(HERE, "../firmware/src/drum_synth.c"), "utf8");
  const st = (/typedef struct \{([\s\S]*?)\} dsnd_t;/.exec(dsc) || [, ""])[1].replace(/\/\*[\s\S]*?\*\//g, "");
  const fields = [...st.matchAll(/(?:u?int8_t)\s+([^;]+);/g)].flatMap((m) => m[1].split(",").map((x) => x.trim()));
  ok(js(fields) === js(DSYN.FIELDS) && DSYN.SIZE === 22, "dsyn: the 22 fields in dsnd_t's order (drum_synth.c)");
  const ln = ((/DS_LANE_NOTE\[DS_LANES\] = \{([^}]*)\}/.exec(dsc) || [, ""])[1]).split(",").map((x) => +x.trim());
  ok(js(ln) === js(DSYN.LANE_NOTE) && DSYN.LANES_N.length === 16, "dsyn: the lanes' notes == DS_LANE_NOTE");
  ok(/sizeof\(dsu_bank_t\) == 1464u/.test(dsc) && /DSU_MAGIC 0x31555344u/.test(dsc) && DSYN.BANK_SIZE === 1464, "dsyn: backup object 9 == dsu_bank_t (1464 bytes, DSU1)");
  /* the mock's factory kits == the firmware's (when built) */
  const raw = E.b64dec(E.DSYN_MOCK_KITS);
  let hdr = null;
  try { hdr = readFileSync(join(HERE, "../build/gen/felucca_drumkits.h"), "utf8"); } catch (e) { /* (not built) */ }
  if (hdr) {
    const kits = [...hdr.matchAll(/\{"([^"]*)", "[^"]*", (0x[0-9A-Fa-f]+|\d+), \{([\s\S]*?)\}\},/g)];
    const bytes = kits.flatMap((k) => [Number(k[2]), ...[...k[3].matchAll(/\{([^{}]*)\},/g)].flatMap((r) => r[1].split(",").map((x) => +x & 255))]);
    ok(kits.length === 32 && js(kits.map((k) => k[1])) === js(E.DSYN_MOCK_NAMES) && js(Array.from(raw)) === js(bytes),
      "dsyn: the mock's 32 kits == build/gen/felucca_drumkits.h");
  }
  /* viewing never changes a value: decode / encode give every factory sound back */
  let same = true;
  for (let i = 0; i < 32 * 16; i++) {
    const at = Math.floor(i / 16) * 353 + 1 + (i % 16) * 22, b = raw.slice(at, at + 22);
    same = same && js(Array.from(DSYN.encode(DSYN.decode(b)))) === js(Array.from(b));
  }
  const wild = DSYN.decode(DSYN.encode({ wave: 9, noise: 7, clap: 1, pitch: 300, fine: 40, bend: 200, btime: 999, hold: 999, decay: -5,
    tlev: 500, t2: 999, t2lev: 999, click: 999, nlev: 999, nhold: 999, ndec: 999, fmode: 7, fall: 1, res: 99, fcut: 999, fenv: -999, hpf: 999, chip: 999, drive: 999, level: 999 }));
  ok(same && wild.wave === 5 && wild.noise === 4 && wild.clap === 1 && wild.pitch === 127 && wild.fine === 15 && wild.bend === 96 && wild.decay === 0
    && wild.fmode === 3 && wild.res === 31 && wild.fenv === -128 && wild.level === 255 && wild.drive === 127,
    "dsyn: decode / encode: all 512 factory sounds unchanged; out-of-range values into the firmware's ranges");
  ok(Math.round(DSYN.hz(69)) === 440 && Math.round(DSYN.decayMs(127)) === 4000 && Math.round(DSYN.cutHz(0)) === 30 && DSYN.db(132) === 1,
    "dsyn: the units (Hz, ms, cutoff, dB) as tools/gen_tables.py");
  /* files and the backup object */
  const kit = { name: "MY 808", crush: 0x21, src: 0, sounds: Array.from({ length: 16 }, (_, l) => raw.slice(1 + l * 22, 23 + l * 22)) };
  const back = DSYN.fromFile(JSON.parse(JSON.stringify(DSYN.toFile(kit))));
  let bad = "";
  try { DSYN.fromFile({ format: "sloop-drumsynth", sounds: [[1, 2]] }); } catch (e) { bad = e.message; }
  const bank = DSYN.bankEncode([kit, kit, kit, kit]), dec = DSYN.bankDecode(bank);
  ok(back.name === "MY 808" && back.crush === 0x21 && js(back.sounds.map((x) => Array.from(x))) === js(kit.sounds.map((x) => Array.from(x))) && /not a drum synth kit/i.test(bad)
    && bank.length === 1464 && dec && dec[3].name === "MY 808" && dec[2].crush === 0x21 && js(Array.from(dec[1].sounds[15])) === js(Array.from(kit.sounds[15]))
    && DSYN.bankDecode(bank.slice(1)) === null, "dsyn: a kit file and the backup object, there and back; a wrong file refused");
  /* the device (mock): LIST / GET / PUT / STORE / PLAY */
  const { m, rq, done } = attachMock({});
  let L = E.parse[C.DSYN_LIST](await rq(E.req.dsynList()));
  const g0 = E.parse[C.DSYN_GET](await rq(E.req.dsynGet(DSYN.USER)));
  const f5 = E.parse[C.DSYN_GET](await rq(E.req.dsynGet(5)));
  ok(L.factory === 32 && L.user === 4 && L.stored && L.names[0] === "808" && L.kits.map((k) => k.name).join() === "808,909,TRAP,TECHNO"
    && g0.rc === 0 && g0.name === "808" && g0.src === 0 && js(g0.sounds.map((x) => Array.from(x))) === js(kit.sounds.map((x) => Array.from(x)))
    && f5.rc === 0 && f5.name === "TRAP", "dsyn: LIST (32 + 4, stored), GET SYN1 = the 808, GET a factory kit");
  const o = DSYN.decode(g0.sounds[0]); o.decay = 20; o.wave = 4;
  const p1 = E.parse[C.DSYN_PUT](await rq(E.req.dsynSound(0, 0, DSYN.encode(o))));
  const p2 = E.parse[C.DSYN_PUT](await rq(E.req.dsynHead(0, "BOOM", 0x10, 0)));
  const p3 = E.parse[C.DSYN_PUT](await rq(E.req.dsynCopy(3, 25)));
  const pl = E.parse[C.DSYN_PLAY](await rq(E.req.dsynPlay(0, 0, 100)));
  const g1 = E.parse[C.DSYN_GET](await rq(E.req.dsynGet(DSYN.USER)));
  L = E.parse[C.DSYN_LIST](await rq(E.req.dsynList()));
  ok(p1.rc === 0 && p2.rc === 0 && p3.rc === 0 && pl.rc === 0 && g1.name === "BOOM" && g1.crush === 0x10 && DSYN.decode(g1.sounds[0]).decay === 20
    && DSYN.decode(g1.sounds[0]).wave === 4 && L.kits[3].name === "CHIP" && !L.stored && m.state.dsynPlayed.length === 1 && m.state.dsynPlayed[0].sound[7] === 20,
    "dsyn: PUT a sound, the name and crush, a factory copy; PLAY hears the edit; LIST: not stored");
  m.sim.play(true);
  const s3 = E.parse[C.DSYN_STORE](await rq(E.req.dsynStore()));
  m.sim.play(false);
  const s0 = E.parse[C.DSYN_STORE](await rq(E.req.dsynStore()));
  L = E.parse[C.DSYN_LIST](await rq(E.req.dsynList()));
  const bp = E.parse[C.DSYN_PLAY](await rq(E.req.dsynPlay(0, 16)));
  ok(s3.rc === 3 && s0.rc === 0 && L.stored && bp.rc === 1, "dsyn: STORE while playing: rc 3; stopped: stored; PLAY of no lane: rc 1");
  /* a backup carries the kits, a restore puts them back */
  const info = E.parse[C.INFO](await rq(E.req.info()));
  const A = await E.backupCapture(rq, info);
  await rq(E.req.dsynCopy(0, 1));
  await E.backupRestore(rq, JSON.parse(JSON.stringify(A)));
  const g2 = E.parse[C.DSYN_GET](await rq(E.req.dsynGet(DSYN.USER)));
  ok(A.objects.some((x) => x.id === 9 && x.len === 1464) && g2.name === "BOOM", "dsyn: a backup holds the SYN kits (object 9); a restore puts them back");
  /* 2.6: the MIDI LEARN map, object 10, in a backup only while something is learned */
  const ml = new Uint8Array(40);                            /* (2.6: the map, then GLO > MIDI: 2, 11, 8, drums 10, BEND) */
  ml[0] = 21, ml[1] = (1 << 1) | (34 << 1);                 /* CC 21 -> track 1 (bits 7..8), code 34 (bits 9..15) */
  ml[32] = 2, ml[33] = 11, ml[34] = 8, ml[35] = 10, ml[36] = 2;
  m.state.ml = ml.slice();
  const M = await E.backupCapture(rq, info);
  m.state.ml = new Uint8Array(32);
  const N = await E.backupCapture(rq, info);
  m.state.ml = new Uint8Array(40);
  await E.backupRestore(rq, JSON.parse(JSON.stringify(M)));
  ok(M.objects.some((x) => x.id === 10 && x.len === 40) && !N.objects.some((x) => x.id === 10) && m.state.ml[0] === 21 && m.state.ml[1] === ml[1]
    && m.state.ml[33] === 11, "midi learn: a backup holds the learned CCs and GLO > MIDI (object 10, only when not the default); a restore puts them back");
  {   /* 2.6: a 2.6 backup without object 10 (the defaults then): restored as the defaults, not left as they are now */
    const N1 = JSON.parse(JSON.stringify(N));
    N1.firmware = "SLOOP 2.6";
    await E.backupRestore(rq, N1);
    ok(m.state.ml.length === 40 && m.state.ml.slice(0, 32).every((x) => x === 0) && m.state.ml[32] === 1 && m.state.ml[33] === 2
      && m.state.ml[34] === 3 && m.state.ml[35] === 10 && m.state.ml[36] === 2,
      "backup: a 2.6 one without object 10 resets MIDI LEARN and GLO > MIDI to the defaults (they were then)");
  }
  done();
}


/* ------------------------------------------------- editor tabs and strings --- */
function editorTabs() {
  const tabs = [...html.matchAll(/<button role="tab" data-tab="(\w+)"/g)].map((x) => x[1]);
  const panels = [...html.matchAll(/<section class="panel" id="p-(\w+)" data-tab="(\w+)"/g)].map((x) => [x[1], x[2]]);
  const TABS = JSON.parse((/const TABS = (\[[^\]]*\]);/.exec(html) || [])[1] || "[]");
  ok(tabs.length === 8 && js(tabs) === js(TABS) && js(panels.map((x) => x[1])) === js(TABS) && panels.every(([a, b]) => a === b)
    && js([...TABS].sort()) === js(["cheat", "drumsynth", "kits", "samples", "sequencer", "setlist", "settings", "songs"])
    && /<section class="panel" id="p-cheat" data-tab="cheat" hidden>/.test(html) && /id="cheat-img" src="panel\/backbeat-panel\.svg"/.test(html)
    && /id="p-settings"[\s\S]*id="bkgroup"[\s\S]*id="p-sequencer"/.test(html) && !/id="p-song"|id="slots"|data-tab="song"/.test(html),
    `editor: ${tabs.length} tabs, one panel each (${tabs.join(" ")})`);
  /* drums only: SLOOP's Sound, Tracks and Library tabs, the synth step grid, piano roll, MIDI files, CHOP and FM6 are gone; a tab
     remembered from SLOOP's editor opens the first one; the side bar's headings. (ARR: Jam's arranger, gone; the one ARR left
     is the arrangement mode's badge, the device's since 2026-11-28) */
  ok(!/id="p-(sound|tracks|library)"|id="(stepgrid|rollcv|midifile|chop|fm6panel|trackbar|engine|preset)"/.test(html)
    && !/\b(ROLL|SMF|FM6|CHOP|UP|LIB)\s*=|function (renderMixer|chopUI|renderLib|fm6Send|capturePatch)\b/.test(html)
    && /return TABS\[0\];/.test(html) && TABS[0] === "setlist" && js(TABS.slice(-1)) === js(["sequencer"])
    && !/\bARR\b(?!<\/button>)|arranger\.h|CMD\.PROJECT|slotUsed|renderSlots|readSong\b|sendSong|SECTIONS A-D/.test(html) && /a\.slot < 0 \? "NO SONG"/.test(html)
    && js([...html.matchAll(/<div class="navh" data-t="(\w+)">/g)].map((x) => x[1])) === js(["navDrums", "navSounds", "navDevice", "navFuture"]),
    "editor: drums only (no Sound / Tracks / Library, synth grid, roll, MIDI files, CHOP, FM6; no Jam since 2026-10-27: no ARR, PROJECT, project slots, Song page); first tab the setlist, the sequencer under \"future\"");
  /* the cards: the drum track's PATTERN and FX (FILTER, INSERT, INSERT 2), the globals (params.c's pages) */
  const lay = (/const LAYOUT = \[([\s\S]*?)\n\];/.exec(html) || [])[1] || "";
  const pages = [...lay.matchAll(/\["([A-Z0-9 ]+)", (\d), \[([\d, ]+)\]\]/g)].map((x) => `${x[1]}:${x[2]}:${x[3]}`);
  ok(js(pages) === js(["PATTERN:0:29, 30, 31, 32", "FILTER:0:50", "INSERT:0:53, 54, 55, 56", "INSERT 2:0:57", "GLOBAL:1:0, 1, 2, 3", "MASTER:1:27, 28, 29, 30",
    "DRUMS:1:24, 25, 26, 32", "DLY:1:4, 5, 6, 7", "REV:1:8, 9", "MIDI:1:24, 14, 36, 12", "TEXTURE:1:37, 38, 39, 40", "TEXTURE 2:1:41, 42, 43"])
    && /\{"FILTER", FAM_FX, SC_TRACK, GR_NONE, \{P_TFLT, 0xFF, 0xFF, 0xFF\}\}/.test(fw("params.c")) && /\{"REV", FAM_FX, SC_GLOBAL, GR_NONE, \{G_RSIZE, G_RDAMP, 0xFF, 0xFF\}\}/.test(fw("params.c"))
    && /\{"DRUMS CHANNEL", RK_G, G_DRCH\}, \{"IN", RK_G, G_ROUTE\}, \{"OTHER CHANNELS", RK_G, G_CHOTH\}, \{"OUT", RK_G, G_MIDI\}/.test(fw("ui_menu.c"))
    && !/"MIDI 2"/.test(lay) && /"IN", "CPU"/.test(html),
    "editor: the cards == the device's pages (PATTERN, FX, DLY REV) and SETUP's sections (GLOBAL MASTER DRUMS, MIDI in one, TEXTURE)");
  ok(/localStorage\.setItem\(TAB_KEY/.test(html) && /try \{ localStorage/.test(html) && /history\.replaceState\([^)]*"#" \+ name\)/.test(html)
    && /addEventListener\("hashchange"/.test(html), "editor: last tab in localStorage (try/catch) and in the URL hash");
  /* every string key in both languages */
  const tb = html.slice(html.indexOf("const TEXT = {"), html.indexOf("\n};", html.indexOf("const TEXT = {")) + 2);
  const TEXT = vm.runInNewContext(tb.replace("const TEXT =", "(") + ")");
  const ja = new Set(Object.keys(TEXT.ja)), en = new Set(Object.keys(TEXT.en));
  const used = new Set([...html.matchAll(/data-t="(\w+)"|\bt\("(\w+)"\)|sayK\("(\w+)"|hint = "(\w+)"/g)].map((x) => x[1] || x[2] || x[3] || x[4]));
  for (const k of ["needDevice", "smpNone", "live", "polling", "bkSkipUp", "bkSkipFm6", "bkSkipUsr1", "bkSkipProj", "fcNorm", "fcFill", "fcNoFill"]) used.add(k);
  const miss = [...used].filter((k) => !ja.has(k) || !en.has(k));
  const odd = [...ja].filter((k) => !en.has(k)).concat([...en].filter((k) => !ja.has(k)));
  ok(!miss.length && !odd.length, `editor: every string in ja and en (${used.size} used${miss.length ? ", missing " + miss : ""}${odd.length ? ", one language only " + odd : ""})`);
  /* the page script parses (the browser's view of it) */
  const script = html.slice(html.indexOf("<script>") + 8, html.lastIndexOf("</script>"));
  let err = null;
  try { new vm.Script(script); } catch (e) { err = e.message; }
  ok(!err, "editor: page script compiles" + (err ? ` (${err})` : ""));
  {   /* 2.4: the device's palette as tokens (:root), used through var(--...); outside them only #000 (text on a colour) */
    const css = html.slice(html.indexOf("<style>"), html.indexOf("</style>")).replace(/:root\s*\{[^}]*\}/g, "");
    const hex = [...css.matchAll(/#[0-9a-f]{3,6}\b/gi)].map((m) => m[0].toLowerCase()).filter((c) => c !== "#000");
    ok(!hex.length && /--t1: #287cff; --t2: #1ecc70; --t3: #ffc618; --t4: #ff621a;/.test(html),
      "editor: the track colours of the device (ui_studio.c TE_COL), colours only as tokens" + (hex.length ? ` (${hex.join(" ")})` : ""));
    const te = readFileSync(join(HERE, "../firmware/src/ui_studio.c"), "utf8");
    ok(/TE_COL\[4\] = \{RGB\(40, 124, 255\), RGB\(30, 204, 112\), RGB\(255, 198, 24\), RGB\(255, 98, 26\)\}/.test(te),
      "editor: ... the same four as the firmware's TE_COL");
    ok(/SLOOP-FONT\*\/url\(data:font\/ttf;base64,[A-Za-z0-9+\/=]{20000,}\)/.test(html), "editor: the device's Terminus font inlined (tools/gen_webfont.py)");
    /* the import card takes a song JSON too (into the editor), the player has the count-in, the editor undo / redo and keys */
    ok(/id="gpi-file" type="file" accept="\.gp3,\.gp4,\.gp5,\.mid,\.midi,audio\/midi,audio\/x-midi,\.json,application\/json"/.test(html) && /id="play-count"/.test(html)
      && /id="sed-undo"/.test(html) && /id="sed-redo"/.test(html) && /id="sed-playsec"/.test(html) && /function sedKey\(e\)/.test(script)
      && /\$\("sed"\)|for \(const id of \["gpi", "sed"\]\)/.test(script) && /PLAY\.create\(spec, SPLAY\.count(, SPLAY\.arrMode)?\)/.test(script)
      && /title: `\$\{t\("sedKey"\)\}\$\{key\}`/.test(script) && /\["sed-undo", "Ctrl\+Z"\]/.test(script) && /\$\("play-fill"\)\.title = "CC 21  " \+ t\("sedKey"\) \+ "f"/.test(script),
      "editor: the import card opens a JSON (or a drop on it or the editor), the player counts in, the editor has undo / redo / keys / play this section");
    /* a MIDI file (since 2026-10-19): told by its MThd bytes, converted by gp2song.py's own reader; PyGuitarPro fetched for Guitar Pro files only */
    ok(/function gpiIsMidi\(bytes\) \{ return bytes\.length > 4 && bytes\[0\] === 0x4D && bytes\[1\] === 0x54 && bytes\[2\] === 0x68 && bytes\[3\] === 0x64; \}/.test(script)
      && /const py = await gpiLoad\(!gpiIsMidi\(bytes\)\);/.test(script) && /if \(gp\) await gpiPyGuitarPro\(GPI\.py\);/.test(script) && /if \(!\/guitarpro\/i\.test\(String\(e\.message \|\| e\)\)\) throw e;\n\s*await gpiPyGuitarPro\(py\);/.test(script)
      && /def read_midi\(data, track=None, title=None\):/.test(readFileSync(join(HERE, "../tools/gp2song.py"), "utf8")) && /if data\[:4\] == b"MThd":/.test(readFileSync(join(HERE, "../tools/gp2song.py"), "utf8"))
      && /gpiTitle: "From Guitar Pro, MIDI or JSON"/.test(script) && /gpiTitle: "Guitar Pro \/ MIDI \/ JSON から"/.test(script),
      "editor: the import card takes a MIDI file (gp2song.py's SMF reader; PyGuitarPro only for Guitar Pro)");
    /* the two kept (2026-10-21): a Guitar Pro or MIDI file with a song in the editor brings only its bars, a JSON keeps the bars there */
    ok(/id="gpi-keep" checked/.test(html) && /keep = \$\("gpi-keep"\)\.checked && SONGED\.spec/.test(script)
      && /if \(keep && !json\) \{/.test(script) && /Object\.assign\(SONGED, \{ bars: spec\.bars, ranges: spec\.ranges \|\| null, barA: -1, barB: -1 \}\)/.test(script)
      && /keep && !spec\.bars \? \{ bars: SONGED\.bars, ranges: SONGED\.ranges \}/.test(script)
      && /gpiKeep: "keep the song in the editor/.test(script) && /gpiKeep: "エディタのソングを残す/.test(script),
      "editor: the import card keeps the song in the editor (a file's bars beside it, a JSON keeping the bars)");
    /* the player's help as a cheat sheet (2026-10-21): the pedal's commands in a table that folds, the title "Play" */
    ok(/<details class="cheat" id="play-cheat">/.test(html) && !/data-t="playHelp"/.test(html) && /playTitle: "Play", playCheat: /.test(script)
      && ["C20", "C27", "C21", "C21n", "C28", "C22", "C23", "C24", "C26", "CPC"].every((k) => html.includes(`data-t="play${k}"`) && script.includes(`play${k}: "`) && (script.split(`play${k}: "`).length === 3)),
      "editor: the player's commands as a cheat sheet (every row in English and Japanese)");
    /* the swing's grid next to the swing in the section editor (1/16 or 1/8), live into the song playing; the importer sets it from a triplet feel */
    ok(/<select id="sed-swgrid"><option value="1\/16">1\/16<\/option><option value="1\/8">1\/8<\/option><\/select>/.test(html) && /sedSwingOn: "on the"/.test(script) && /sedSwingOn: "単位"/.test(script)
      && /\$\("sed-swgrid"\)\.value = sp\.swing_grid === "1\/8" \? "1\/8" : "1\/16";/.test(script) && /function sedSwingLive\(\)/.test(script)
      && /SHUFFLE_SWING = 67/.test(readFileSync(join(HERE, "../tools/gp2song.py"), "utf8")) && /spec\["swing_grid"\] = "1\/8"/.test(readFileSync(join(HERE, "../tools/gp2song.py"), "utf8"))
      && /SWING_GRIDS = \["1\/16", "1\/8"\]/.test(readFileSync(join(HERE, "../tools/fm1_song.py"), "utf8")),
      "sed: the swing's grid picked next to the swing, followed live by the player; gp2song.py and fm1_song.py know it");
    ok(/sayK\("gpiFail", String\(e\.message \|\| e\)\.trim\(\)\.split\("\\n"\)\.pop\(\)\);/.test(script), "gpi: a failed conversion shows the error's last line (a Python traceback ends in a newline: it showed nothing)");
    /* the player steps through the sections (CC 24 / 25, keys . and ,) and says a section pressed again is a fill */
    ok(/id="play-prev" data-t="playPrev"/.test(html) && /id="play-next" data-t="playNext"/.test(html)
      && /class="ptrans five"><button id="play-prev"[^\n]*id="play-fill"[^\n]*id="play-fillnext" data-t="playFillNext"[^\n]*id="play-fillend"[^\n]*id="play-next"/.test(html)

      && /\$\("play-fillnext"\)\.title = "CC 21, value 1  " \+ t\("sedKey"\) \+ "F"/.test(script) && /\$\("play-fillnext"\)\.addEventListener\("click", \(\) => \{ if \(SPLAY\.st\) \{ PLAY\.fillNext\(SPLAY\.st, true\)/.test(script) && /\$\("play-prev"\)\.title = "CC 25  " \+ t\("sedKey"\) \+ ","/.test(script)
      && /\$\("play-next"\)\.title = "CC 24  " \+ t\("sedKey"\) \+ "\."/.test(script) && /e\.key === "\." \|\| e\.key === ","/.test(script) && /no fill: F first for one/.test(script)
      && /PLAY\.step\(SPLAY\.st, -1\)/.test(script) && /PLAY\.step\(SPLAY\.st, 1\)/.test(script),
      "editor: the player has previous / next section buttons with their CC and key; the section buttons say a second press is a fill");
    /* the section editor's pen and fill mark: the chosen one painted (as the cells it draws), the choice set as aria-pressed */
    ok(/#sed-pen button\[aria-pressed="true"\] \{ background: var\(--trk\)/.test(css) && /#sed-pen button\[aria-pressed="true"\]\[data-pen="X"\] \{ background: var\(--fg\)/.test(css)
      && /#sed-mark button\[aria-pressed="true"\]\[data-mark="F"\] \{ border-color: var\(--t3\)/.test(css) && /#sed-mark button\[aria-pressed="true"\]\[data-mark="N"\] \{ border-color: var\(--red\)/.test(css)
      && /b\.dataset\.pen === SONGED\.pen \? "true" : "false"/.test(script) && /b\.dataset\.mark === SONGED\.mark \? "true" : "false"/.test(script),
      "editor: the section editor's chosen pen and fill mark are highlighted");
  }
}

/* ------------------------------------------------- editor icons (Fukiai) --- */
function editorIcons() {
  const blk = html.slice(html.indexOf("const GLYPH = {"), html.indexOf("};", html.indexOf("const GLYPH = {")));
  const names = new Set([...blk.matchAll(/(\w+): 0x[0-9A-F]{4}/g)].map((m) => m[1]));
  const used = new Set([...html.matchAll(/data-ic="(\w+)"|ic: "(\w+)"|: "((?:waveform|function|symbol|control|port|ui|note)_\w+)"/g)].map((m) => m[1] || m[2] || m[3]));
  const missing = [...used].filter((n) => !names.has(n));
  ok(names.size > 0 && !missing.length, `editor: every icon name is in GLYPH (${used.size} used${missing.length ? ", missing " + missing : ""})`);
  const ttf = existsSync(join(HERE, "fukiai.ttf")) && readFileSync(join(HERE, "fukiai.ttf"));
  ok(ttf && ttf.readUInt32BE(0) === 0x00010000 && existsSync(join(HERE, "FUKIAI-LICENSE.txt")) && html.includes('href="FUKIAI-LICENSE.txt"'),
    "editor: fukiai.ttf and FUKIAI-LICENSE.txt next to editor.html");
  ok(/html:not\(\.fk\) \.ic \{ display: none; \}/.test(html) && html.includes('classList.add("fk")'), "editor: icons hidden until the font has loaded");
}

/* ------------------------------------------- user samples: JS == sampleio.py --- */
function wav(sr, ch, bits, float, frames, f) {
  const bps = bits / 8, data = Buffer.alloc(frames * ch * bps);
  for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) {
    const v = f(i, c), o = (i * ch + c) * bps;
    if (float) data.writeFloatLE(v, o);
    else if (bits === 8) data[o] = Math.max(0, Math.min(255, Math.round(v * 127 + 128)));
    else if (bits === 16) data.writeInt16LE(Math.round(v * 32000), o);
    else if (bits === 24) data.writeIntLE(Math.round(v * 8000000), o, 3);
  }
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(float ? 3 : 1, 0); fmt.writeUInt16LE(ch, 2); fmt.writeUInt32LE(sr, 4);
  fmt.writeUInt32LE(sr * ch * bps, 8); fmt.writeUInt16LE(ch * bps, 12); fmt.writeUInt16LE(bits, 14);
  const chunk = (id, b) => Buffer.concat([Buffer.from(id), Buffer.from(Uint32Array.of(b.length).buffer), b]);
  const body = Buffer.concat([Buffer.from("WAVE"), chunk("fmt ", fmt), chunk("data", data)]);
  return Buffer.concat([Buffer.from("RIFF"), Buffer.from(Uint32Array.of(body.length).buffer), body]);
}

function samplesMatch() {
  const dir = mkdtempSync(join(tmpdir(), "felucca-web-"));
  const files = [
    ["tone_A4.wav", wav(44100, 1, 16, false, 9000, (i) => Math.sin(i * 0.0627) * Math.exp(-i / 4000))],
    ["pad C3.wav", wav(48000, 2, 24, false, 7000, (i, c) => Math.sin(i * (c ? 0.031 : 0.0313)) * 0.7)],
    ["Bb2 float.wav", wav(22050, 1, 32, true, 5000, (i) => ((i % 97) / 48 - 1) * 0.5)],
    ["BD1 lofi.wav", wav(96000, 1, 8, false, 12000, (i) => Math.sin(i * 0.01) * Math.exp(-i / 3000))],
  ].map(([n, b]) => { const p = join(dir, n); writeFileSync(p, b); return p; });
  const zones = files.map((p) => {
    const w = E.parseWav(readFileSync(p));
    const s = E.normalize(E.resample(w.x, w.sr, E.SMP.RATE));
    return { s, root: E.rootFromName(p.split("/").pop().replace(/\.[^.]*$/, "")) };
  });
  const js = E.buildSlot("Mix ä 12345", zones);
  execFileSync(PYTHON, [join(HERE, "../tools/fm1_sample_upload.py"), "build", "Mix ä 12345", join(dir, "slot"), ...files]);
  const pyHdr = readFileSync(join(dir, "slot.hdr")), pyData = readFileSync(join(dir, "slot.bin"));
  ok(eq(js.hdr, pyHdr) && eq(js.data, pyData), `samples: editor == sampleio.py (${files.length} WAV formats, ${js.data.length} B)`);
}


/* ------------------------------------------------------- packages: JS == Python --- */
async function packages() {
  const pkg = join(HERE, "../build/felucca.fwsc");
  if (!existsSync(pkg)) {
    console.log("packages: skipped (run ./build.sh first)");
    return;
  }
  const raw = readFileSync(pkg);
  const logical = py(`import sys; raw = open(sys.argv[1], "rb").read()
sys.stdout.buffer.write(b"".join(raw[i * 48:i * 48 + 47] for i in range(20)) + raw[960:])`, pkg);
  ok(eq(logicalImage(raw), logical), "fm1pkg.js logicalImage");
  ok(/^FM-1_9\d\d$/.test(productOf(raw)), "fm1pkg.js productOf");
}

/* ------------------------------------------------- update protocol (fm1ota.js) --- */
const HS = [0xF0, 0x00, 0x32, 0x45, 0x00, 0x00, 0x00, 0x40, 0x7F, 0xF7];
const UPGRADE = [0xF0, 0x22, 0x24, 0x35, 0x7F, 0xF7];

/* an FM-1 on WebMIDI: identity, then "device asks, host answers" reads of the image */
class FakeFM1 {
  constructor(image, { unplugAfter = Infinity, finalIdentity = "FM-1_988", name = "FM-1", identity = "FM-1_015", loaderName = "Felucca Update" } = {}) {
    this.image = image; this.unplugAfter = unplugAfter; this.served = 0; this.bad = 0;
    this.finalIdentity = finalIdentity; this.loaderName = loaderName;   /* (loaderName: what the OS calls the loader; Windows: a generic name) */
    this.access = { inputs: new Map(), outputs: new Map() };
    this.boot(identity, name);
  }
  boot(identity, name) {
    this.identity = identity; this.waiting = null; this.queue = [];
    for (const m of [this.access.inputs, this.access.outputs]) { for (const p of m.values()) p.state = "disconnected"; m.clear(); }
    const id = Math.random().toString(36).slice(2);
    this.input = { id: "i" + id, name, state: "connected", onmidimessage: null, open: async () => {} };
    this.output = { id: "o" + id, name, state: "connected", open: async () => {}, send: (d) => {
      if (this.output.state !== "connected") throw new Error("InvalidStateError");
      setTimeout(() => this.rx(Array.from(d)), 1);
    } };
    this.access.inputs.set(this.input.id, this.input);
    this.access.outputs.set(this.output.id, this.output);
  }
  tx(bytes) { const i = this.input; setTimeout(() => { if (i.state === "connected" && i.onmidimessage) i.onmidimessage({ data: Uint8Array.from(bytes) }); }, 1); }
  rx(d) {
    if (eq(d, HS)) {
      const t = [...new TextEncoder().encode(this.identity)];
      const body = [0, 0x59, 0x11, 0, 0, 0, ...t, ...new Array(28 - t.length).fill(0)];
      this.tx([0xF0, ...pack7(body), 0xF7]);
    } else if (eq(d, UPGRADE)) {
      this.queue = this.identity.startsWith("ota-")
        ? [...Array.from({ length: 6 }, (_, k) => [k * 512, 512]), [0xF0000000, 8]]
        : [[0, 64], [0x40, 160], [0x1000, 512], [0xE0000000, 8]];
      this.next();
    } else if (this.waiting) {
      const u = unpack7(d.slice(1, -1));
      const [addr, len] = this.waiting;
      const got = u.slice(14, 14 + (addr >= 0xE0000000 ? 8 : len));
      const want = addr >= 0xE0000000 ? [...new TextEncoder().encode("success"), 0] : Array.from(this.image.subarray(addr, addr + len));
      if (!eq(got, want)) this.bad++;
      this.waiting = null;
      this.served++;
      if (this.served >= this.unplugAfter) { this.input.state = this.output.state = "disconnected"; return; }
      if (addr === 0xE0000000) setTimeout(() => this.boot("ota-FM-1_988", this.loaderName), 300);
      else if (addr === 0xF0000000) setTimeout(() => this.boot(this.finalIdentity, "Felucca"), 300);
      else this.next();
    }
  }
  next() {
    const r = this.queue.shift();
    if (!r) return;
    this.waiting = r;
    const [addr, len] = r;
    const u = [0, 0x59, 0x30, 0, 0, 0, 0, addr & 0xFF, (addr >>> 8) & 0xFF, (addr >>> 16) & 0xFF, (addr >>> 24) & 0xFF, len & 0xFF, len >> 8, 0];
    let s = 0;
    for (let i = 6; i < 14; i++) s += u[i];
    u.push(~s & 0xFF);
    this.tx([0xF0, ...pack7(u), 0xF7]);
  }
}

async function updater() {
  const image = Uint8Array.from({ length: 0x2000 }, (_, i) => (i * 7) & 0xFF);
  const dev = new FakeFM1(image);
  const steps = [];
  const got = await new Updater(dev.access).install(image, "FM-1_988", (k) => steps.push(k));
  ok(got === "FM-1_988" && dev.bad === 0 && steps.includes("write") && steps.at(-1) === "done",
    `fm1ota.js: install: running firmware -> loader -> Felucca (${dev.served} reads)`);

  const rescue = new FakeFM1(image);
  rescue.boot("FM-1_000", "Felucca");
  const recovered = await new Updater(rescue.access).install(image, "FM-1_988");
  ok(recovered === "FM-1_988" && rescue.bad === 0, "fm1ota.js: recovery mode -> loader -> normal firmware");
  const failedBoot = new FakeFM1(image, { finalIdentity: "FM-1_000" });
  const rescueSteps = [];
  const bootError = await new Updater(failedBoot.access).install(image, "FM-1_988", (k) => rescueSteps.push(k)).then(() => null, (e) => e);
  ok(bootError?.code === "mismatch" && !rescueSteps.includes("done"), "fm1ota.js: boot into recovery is not reported as successful installation");

  const dev2 = new FakeFM1(image, { unplugAfter: 3 });
  dev2.boot("ota-FM-1_988", "Felucca Update");
  const t0 = Date.now();
  const done = await new Updater(dev2.access).resume(image);
  ok(done === false && Date.now() - t0 < 6000, "fm1ota.js: unplugged during the write -> stops at once");

  const dev3 = new FakeFM1(image, { unplugAfter: 2 });
  const e = await new Updater(dev3.access).install(image, "FM-1_988").then(() => null, (x) => x);
  ok(e && e.code === "lost", "fm1ota.js: unplugged in step 1 -> error code 'lost'");
  const e2 = await new Updater({ inputs: new Map(), outputs: new Map() }).install(image, "FM-1_988").then(() => null, (x) => x);
  ok(e2 && e2.code === "notfound", "fm1ota.js: no device -> error code 'notfound'");
  {   /* an FM-1 running CLIPPER (USB name "Clipper", SLOOP's sister firmware) installs SLOOP like any FM-1 */
    const cl = new FakeFM1(image, { name: "Clipper", identity: "FM-1_901" });
    const g = await new Updater(cl.access).install(image, "FM-1_988");
    ok(g === "FM-1_988" && cl.bad === 0, "fm1ota.js: an FM-1 under CLIPPER (port 'Clipper') -> found and installed");
    /* other gear is never probed, and "not found" names the MIDI ports there are */
    const other = new FakeFM1(image, { name: "Arturia KeyStep Pro" });
    const e6 = await new Updater(other.access).install(image, "FM-1_988").then(() => null, (x) => x);
    ok(e6 && e6.code === "notfound" && other.served === 0 && /Arturia KeyStep Pro/.test(e6.detail),
       `fm1ota.js: a port of other gear is left alone; 'not found' lists it${e6 ? e6.detail : ""}`);
    ok(["FM-1", "Felucca", "Felucca Update", "Clipper", "SLOOP", "MIDIIN2 (Clipper)", "USB-MIDI"].every((n) => FM1_PORT.test(n)) &&
       !["Arturia KeyStep Pro", "loopMIDI Port", "Microsoft GS Wavetable Synth"].some((n) => FM1_PORT.test(n)),
       "fm1ota.js: FM1_PORT takes the FM-1's names (SLOOP, CLIPPER, the loader, the stock firmware), not other gear");
    {   /* (SLOOP 2.8, 2026-10-30) Windows names the re-enumerated update loader generically ("USB MIDI Device"): hunted
           deep, it is found by its handshake; the running firmware is still looked for by name only */
      const gen = new FakeFM1(image, { loaderName: "USB MIDI Device" });
      const g2 = await new Updater(gen.access).install(image, "FM-1_988");
      ok(g2 === "FM-1_988" && gen.bad === 0, "fm1ota.js: the loader under a generic Windows name is found by its handshake");
      const gen2 = new FakeFM1(image, { name: "USB MIDI Device", identity: "ota-FM-1_988" });
      const r2 = await new Updater(gen2.access).resume(image);
      ok(r2 === true && gen2.bad === 0, "fm1ota.js: ..and resumed after a replug");
      const up = new Updater(new FakeFM1(image, { name: "Some Synth" }).access);
      ok((await up.find(null)) === null && (await up.find(null, true)) !== null, "fm1ota.js: find() probes an unnamed port only when asked (deep)");
    }
  }
  const stock = new FakeFM1(image);
  stock.boot("ota-FM-1_015", "FM-1 Update");
  const e3 = await new Updater(stock.access).resume(image).then(() => null, (x) => x);
  ok(e3 && e3.code === "foreign" && e3.detail === "ota-FM-1_015" && stock.served === 0, "fm1ota.js: another firmware's loader is never resumed ('foreign')");
  const back = new FakeFM1(image, { finalIdentity: "FM-1_015" });   /* the return to the official V15, interrupted */
  back.boot("ota-FM-1_015", "FM-1 Update");
  const st = [];
  const r4 = await new Updater(back.access).resume(image, (k) => st.push(k), { product: "FM-1_015" });
  ok(r4 === true && back.bad === 0 && st.at(-1) === "done", "fm1ota.js: return to official: its own loader resumed, V15 checked when back");
  const wrong = new FakeFM1(image, { finalIdentity: "FM-1_988" });
  wrong.boot("ota-FM-1_015", "FM-1 Update");
  const e5 = await new Updater(wrong.access).resume(image, null, { product: "FM-1_015" }).then(() => null, (x) => x);
  ok(e5 && e5.code === "mismatch", "fm1ota.js: return to official: another firmware coming back is not 'done'");
  const pk = await import(join(HERE, "fm1pkg.js"));
  const notStock = new Uint8Array(pk.STOCK_V15_SIZE);
  const e6 = await pk.validateStockPackage(notStock).then(() => null, (x) => x);
  ok(e6 && /official FM-1 V15/.test(e6.message), "fm1pkg.js: only the exact official V15 is accepted (SHA-256)");
}


await editorMock();
await editorLive();
await editorSetGate();
await editorV5();
await editorV7();
await editorV8();
await editorBackup();
await editorSongs();
editorArrangement();
editorPlay();
editorSed();
editorFillBar();
editorEntryBreak();
editorMeter();
await editorSet();
await editorRealKit();
await editorPedalIn();
bleMidi();
await editorSong();
await editorDsyn();
editorTabs();
editorIcons();
samplesMatch();
await packages();
await updater();
console.log(failed ? `WEB TESTS FAILED (${failed})` : "web tests passed");
process.exit(failed ? 1 : 0);
