// Turns every take in takes/ that has no video yet into videos/<id>.mp4:
// vertical 1080x1920, 30 frames a second, with the game's own sound.
// The game page redraws each moment of the take (index.html?render=1); this script films it frame by frame.
//
// Settings (all optional):
//   DATA_DIR     folder that holds takes/, media/ and videos/ (default: current folder)
//   GAME_DIR     folder that holds the game's index.html (default: DATA_DIR)
//   CHROME_PATH  use this browser instead of the one Playwright installed
//   THREE_LOCAL  serve three.js from this file and block other web requests (for offline tests)
//   ONLY         render just this take id
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.env.DATA_DIR || '.');
const GAME = path.resolve(process.env.GAME_DIR || ROOT);
const FPS = 30, VIEW_W = 540, VIEW_H = 960, SCALE = 2, MAX_SEC = 185;   // the game records up to 3 minutes
const takesDir = path.join(ROOT, 'takes'), vidDir = path.join(ROOT, 'videos');

// Playwright may be installed next to the repo, not next to this script
const req = createRequire(path.join(process.cwd(), 'noop.js'));
let pw = null;
for (const name of ['playwright', 'playwright-core']) {
  try { pw = await import(pathToFileURL(req.resolve(name)).href); break; } catch { /* try the next one */ }
}
if (!pw) { console.error('Playwright is not installed. Run: npm i --no-save playwright'); process.exit(1); }
const chromium = pw.chromium || pw.default.chromium;

// a tiny local web server: media/ from ROOT, the game page and its own files (door.jpg, walls/, guests/) from GAME
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.aac': 'audio/aac', '.webm': 'audio/webm' };
const server = http.createServer((q, s) => {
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
const PORT = server.address().port;

const pending = (fs.existsSync(takesDir) ? fs.readdirSync(takesDir) : [])
  .filter(f => f.endsWith('.json')).map(f => f.slice(0, -5))
  .filter(id => /^[\w-]+$/.test(id) && (!process.env.ONLY || id === process.env.ONLY))
  .filter(id => !fs.existsSync(path.join(vidDir, id + '.mp4')) && !fs.existsSync(path.join(vidDir, id + '.failed.txt')))
  .sort();
console.log(pending.length ? `takes to render: ${pending.join(', ')}` : 'no new takes');
fs.mkdirSync(vidDir, { recursive: true });

const browser = pending.length ? await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
}) : null;

async function renderTake(id) {
  const take = JSON.parse(fs.readFileSync(path.join(takesDir, id + '.json'), 'utf8'));
  const ctx = await browser.newContext({ viewport: { width: VIEW_W, height: VIEW_H }, deviceScaleFactor: SCALE });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('  page error:', e.message));
  if (process.env.THREE_LOCAL) {
    await page.route(/^https:\/\//, r => r.request().url().includes('three.module')
      ? r.fulfill({ path: process.env.THREE_LOCAL, contentType: 'text/javascript' }) : r.abort());
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'take-')), wav = path.join(tmp, 'sound.wav'), part = path.join(tmp, 'video.mp4');
  try {
    await page.goto(`http://127.0.0.1:${PORT}/index.html?render=1`);
    await page.waitForFunction(() => window.__ready === true && !!window.__render, null, { timeout: 90000 });
    const { dur } = await page.evaluate(t => window.__render.load(t, ''), take);
    const len = Math.min(dur, MAX_SEC), frames = Math.max(1, Math.ceil(len * FPS));
    fs.writeFileSync(wav, Buffer.from(await page.evaluate(() => window.__render.audio()), 'base64'));

    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', wav,
      '-vf', 'scale=1080:1920:flags=lanczos', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', part], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => { ff.on('error', rej); ff.on('close', c => (c === 0 ? res() : rej(new Error('ffmpeg stopped with code ' + c)))); });
    const t0 = Date.now();
    for (let i = 0; i < frames; i++) {
      await page.evaluate(t => window.__render.frame(t), i / FPS);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
      if (!ff.stdin.write(jpg)) await new Promise(r => ff.stdin.once('drain', r));
      if (i % (FPS * 5) === 0) console.log(`  ${id}: ${(i / FPS).toFixed(0)}s of ${len.toFixed(0)}s (${((Date.now() - t0) / 1000).toFixed(0)}s so far)`);
    }
    ff.stdin.end(); await done;
    fs.copyFileSync(part, path.join(vidDir, id + '.mp4'));
    console.log(`  ${id}: done, ${(fs.statSync(part).size / 1048576).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    await ctx.close();
  }
}

let failed = 0;
for (const id of pending) {
  console.log(`rendering ${id}`);
  try { await renderTake(id); }
  catch (e) {
    failed++; console.error(`  ${id} failed: ${e.message}`);
    // a note the game can see, so this take is not tried again until it is sent again
    fs.writeFileSync(path.join(vidDir, id + '.failed.txt'), `${new Date().toISOString()}\n${e.stack || e.message}\n`);
  }
}
if (browser) await browser.close();
server.close();
console.log(failed ? `${failed} take(s) failed` : 'all done');
