// Turns takes (takes/<id>.json) into videos (videos/<id>.mp4): vertical 1080x1920, 30 frames a second, with the game's own sound.
// The game page redraws each moment of the take (index.html?render=1) and hands back finished frames.
//
// To go fast on GitHub, each take is cut into parts that are rendered at the same time on separate machines:
//   node render/render.mjs plan   lists the parts of every take that has no video yet (and tells GitHub, if it runs there)
//   node render/render.mjs part   renders one part (env TAKE, PART, PARTS) into OUT_DIR; part 0 also makes the sound
//   node render/render.mjs join   joins the parts of each take, adds the sound, and writes videos/<id>.mp4
//   node render/render.mjs        does all three on this machine, one after another (for testing)
//
// Settings (all optional):
//   DATA_DIR     folder that holds takes/, media/ and videos/ (default: current folder)
//   GAME_DIR     folder that holds the game's index.html (default: DATA_DIR)
//   OUT_DIR      where parts are written and read (default: ./parts)
//   CHROME_PATH  the browser to use (GitHub's machines already have Google Chrome)
//   THREE_LOCAL  serve three.js from this file and block other web requests (for offline tests)
//   ONLY         only this take id
//   LOCAL_PARTS  how many parts the local all-in-one run cuts each take into (default 1)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.env.DATA_DIR || '.');
const GAME = path.resolve(process.env.GAME_DIR || ROOT);
const OUT = path.resolve(process.env.OUT_DIR || 'parts');
const FPS = 30, VIEW_W = 540, VIEW_H = 960, SCALE = 2, MAX_SEC = 185;   // the game records up to 3 minutes
const PART_SEC = 5, MAX_PARTS = 18, BATCH = 10;                         // about 5 seconds of video per machine, at most 18 machines
const takesDir = path.join(ROOT, 'takes'), vidDir = path.join(ROOT, 'videos');
const mode = process.argv[2] || 'all';

const readTake = id => JSON.parse(fs.readFileSync(path.join(takesDir, id + '.json'), 'utf8'));
const frameCount = take => Math.max(1, Math.ceil(Math.min(take.dur, MAX_SEC) * FPS));
const partRange = (n, part, parts) => [Math.floor(n * part / parts), Math.floor(n * (part + 1) / parts)];
const partFile = (id, part, parts) => path.join(OUT, `${id}.part${part}-of-${parts}.mp4`);
const soundFile = id => path.join(OUT, `${id}.wav`);
const failNote = (id, why) => { fs.mkdirSync(vidDir, { recursive: true }); fs.writeFileSync(path.join(vidDir, id + '.failed.txt'), `${new Date().toISOString()}\n${why}\n`); };

function videoNames() {   // on GitHub the videos are not downloaded (they are big), so git also tells which exist
  const set = new Set(fs.existsSync(vidDir) ? fs.readdirSync(vidDir) : []);
  const r = spawnSync('git', ['-C', ROOT, 'ls-tree', '--name-only', 'HEAD', 'videos/'], { encoding: 'utf8' });
  if (r.status === 0) for (const line of r.stdout.split('\n')) if (line) set.add(path.basename(line));
  return set;
}
function pendingTakes() {
  const have = videoNames();
  return (fs.existsSync(takesDir) ? fs.readdirSync(takesDir) : [])
    .filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
    .filter(id => /^[\w-]+$/.test(id) && (!process.env.ONLY || id === process.env.ONLY))
    .filter(id => !have.has(id + '.mp4') && !have.has(id + '.failed.txt') && !have.has(id + '.deleted'))   // .deleted: the video was deleted on purpose
    .sort();
}
function plan(fixedParts) {
  const list = [];
  for (const id of pendingTakes()) {
    let take; try { take = readTake(id); } catch (e) { failNote(id, 'the take file cannot be read: ' + e.message); continue; }
    if (take.v !== 2) { failNote(id, 'this take was recorded by an older version of the game'); continue; }
    const parts = fixedParts || Math.max(1, Math.min(MAX_PARTS, Math.ceil(Math.min(take.dur, MAX_SEC) / PART_SEC)));
    for (let part = 0; part < parts; part++) list.push({ id, part, parts });
  }
  return list;
}

// ---- the browser side: a tiny web server for the game and its media, and a browser to run it ----
async function openBrowser() {
  const req = createRequire(path.join(process.cwd(), 'noop.js'));
  let pw = null;
  for (const name of ['playwright-core', 'playwright']) {
    try { pw = await import(pathToFileURL(req.resolve(name)).href); break; } catch { /* try the next one */ }
  }
  if (!pw) throw new Error('Playwright is not installed. Run: npm i --no-save playwright-core');
  const chromium = pw.chromium || pw.default.chromium;
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
    '.aac': 'audio/aac', '.webm': 'audio/webm' };
  const server = http.createServer((q, s) => {   // media/ from DATA_DIR; the game and its own files (door.jpg, walls/, guests/) from GAME_DIR
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const base = p.startsWith('/media/') ? ROOT : GAME, file = path.join(base, p);
    if (!file.startsWith(base + path.sep)) { s.writeHead(403).end(); return; }
    fs.readFile(file, (err, data) => {
      if (err) { s.writeHead(404).end(); return; }
      s.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' }); s.end(data);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  });
  return { browser, port: server.address().port, close: async () => { await browser.close(); server.close(); } };
}
async function openTake(env, take) {
  const ctx = await env.browser.newContext({ viewport: { width: VIEW_W, height: VIEW_H }, deviceScaleFactor: SCALE });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('  page error:', e.message));
  if (process.env.THREE_LOCAL) {
    await page.route(/^https:\/\//, r => r.request().url().includes('three.module')
      ? r.fulfill({ path: process.env.THREE_LOCAL, contentType: 'text/javascript' }) : r.abort());
  }
  const cityVersion = take.settings?.cityVersion;
  if (cityVersion != null && cityVersion !== 1) throw Error('Unsupported city version');
  const gamePage = cityVersion === 1 ? 'city-lab.html' : 'index.html';
  const city = cityVersion === 1 ? '&cityVersion=1' : '';
  const layout = take.settings?.layout === 'grid' ? '&layout=grid' : '';
  await page.goto(`http://127.0.0.1:${env.port}/${gamePage}?render=1${layout}${city}`);
  await page.waitForFunction(() => window.__ready === true && !!window.__render, null, { timeout: 90000 });
  await page.evaluate(t => window.__render.load(t, ''), take);
  return { page, close: () => ctx.close() };
}
function ffmpeg(args) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => { ff.on('error', rej); ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg stopped with code ' + c)))); });
  return { ff, done };
}
async function renderPart(env, id, part, parts) {
  const take = readTake(id), n = frameCount(take), [a, b] = partRange(n, part, parts), t0 = Date.now();
  fs.mkdirSync(OUT, { recursive: true });
  const tab = await openTake(env, take);
  try {
    if (part === 0) fs.writeFileSync(soundFile(id), Buffer.from(await tab.page.evaluate(() => window.__render.audio()), 'base64'));
    const tmp = partFile(id, part, parts) + '.tmp.mp4';
    const { ff, done } = ffmpeg(['-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', tmp]);
    for (let i = a; i < b; i += BATCH) {
      const imgs = await tab.page.evaluate(([i0, k]) => window.__render.grab(i0, k, 30, 0.9), [i, Math.min(BATCH, b - i)]);
      for (const img of imgs) if (!ff.stdin.write(Buffer.from(img, 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
      if ((i - a) % (FPS * 5) < BATCH) console.log(`  ${id} part ${part + 1}/${parts}: frame ${i - a} of ${b - a} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }
    ff.stdin.end(); await done;
    fs.renameSync(tmp, partFile(id, part, parts));
    console.log(`  ${id} part ${part + 1}/${parts}: done, ${b - a} frames in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  } finally { await tab.close(); }
}
async function join(list) {
  fs.mkdirSync(vidDir, { recursive: true });
  const byTake = new Map(); for (const p of list) byTake.set(p.id, p.parts);
  let ok = 0;
  for (const [id, parts] of byTake) {
    const files = Array.from({ length: parts }, (_, k) => partFile(id, k, parts)), missing = files.filter(f => !fs.existsSync(f));
    if (missing.length || !fs.existsSync(soundFile(id))) {
      const why = `missing ${missing.length} of ${parts} parts${fs.existsSync(soundFile(id)) ? '' : ' and the sound'}`;
      console.error(`${id}: ${why}`); failNote(id, why); continue;
    }
    const listFile = path.join(os.tmpdir(), `${id}-parts.txt`), tmp = path.join(os.tmpdir(), `${id}.mp4`);
    fs.writeFileSync(listFile, files.map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
    try {
      const { ff, done } = ffmpeg(['-f', 'concat', '-safe', '0', '-i', listFile, '-i', soundFile(id), '-map', '0:v', '-map', '1:a',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', tmp]);
      ff.stdin.end(); await done;
      fs.copyFileSync(tmp, path.join(vidDir, id + '.mp4')); ok++;
      console.log(`${id}: video ready, ${(fs.statSync(tmp).size / 1048576).toFixed(1)} MB from ${parts} part(s)`);
    } catch (e) { console.error(`${id}: ${e.message}`); failNote(id, e.message); }
    finally { fs.rmSync(listFile, { force: true }); fs.rmSync(tmp, { force: true }); }
  }
  return ok;
}

if (mode === 'plan') {
  const list = plan();
  console.log(list.length ? `parts to render: ${list.map(p => `${p.id}#${p.part + 1}/${p.parts}`).join(', ')}` : 'no new takes');
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(list)}\ncount=${list.length}\n`);
} else if (mode === 'part') {
  const id = process.env.TAKE, part = +process.env.PART, parts = +process.env.PARTS;
  if (!/^[\w-]+$/.test(id || '') || !(parts >= 1) || !(part >= 0 && part < parts)) throw new Error('set TAKE, PART and PARTS');
  const env = await openBrowser();
  try { await renderPart(env, id, part, parts); } finally { await env.close(); }
} else if (mode === 'join') {
  const list = JSON.parse(process.env.PLAN || '[]');
  console.log(`${await join(list)} video(s) made`);
} else {
  const list = plan(+process.env.LOCAL_PARTS || 1);
  console.log(list.length ? `takes to render: ${[...new Set(list.map(p => p.id))].join(', ')}` : 'no new takes');
  if (list.length) {
    const env = await openBrowser();
    try { for (const p of list) { try { await renderPart(env, p.id, p.part, p.parts); } catch (e) { console.error(`${p.id} part ${p.part + 1}: ${e.message}`); } } }
    finally { await env.close(); }
    await join(list);
  }
}
