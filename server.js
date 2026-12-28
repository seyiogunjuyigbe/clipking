// The page, and a small API that makes clips and hands them over.
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { findVideo, makeClip } from './clip.js';
import { readClip, videoId } from './public/lib.js';

const PORT = Number(process.env.PORT ?? 8000);
// only this computer, unless told otherwise
const HOST = process.env.HOST ?? '127.0.0.1';
const AT_ONCE = 2;
const MAX_WAITING = 20;
const MAX_LOOKUPS = 4;
const MAX_VIDEOS = 50;
const KEEP_MS = 30 * 60 * 1000;
const PAGES = { '/': 'index.html', '/app.js': 'app.js', '/lib.js': 'lib.js', '/style.css': 'style.css' };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav',
};

let jobs = new Map();
let waiting = [];
let running = 0;
let videos = new Map(); // id -> { title, length, info }, oldest first
let lookups = new Map(); // id -> promise of the same

function lookUp(id) {
  if (videos.has(id)) return videos.get(id);
  if (lookups.has(id)) return lookups.get(id);
  if (lookups.size >= MAX_LOOKUPS) throw new Error('Busy right now. Try again in a moment.');
  let lookup = findVideo(id)
    .then((video) => {
      videos.set(id, video);
      if (videos.size > MAX_VIDEOS) videos.delete(videos.keys().next().value);
      setTimeout(() => videos.get(id) === video && videos.delete(id), KEEP_MS).unref();
      return video;
    })
    .finally(() => lookups.delete(id));
  lookups.set(id, lookup);
  return lookup;
}

function next() {
  while (running < AT_ONCE && waiting.length) start(waiting.shift());
}

async function start(job) {
  running++;
  job.state = 'working';
  job.work = makeClip(job.clip, job.info, (p) => (job.progress = p));
  try {
    job.file = await job.work.done;
    job.state = 'done';
    // removed while it was finishing
    if (!jobs.has(job.id)) await drop(job);
  } catch (e) {
    job.state = 'failed';
    job.error = e.message;
  }
  running--;
  setTimeout(() => remove(job), KEEP_MS).unref();
  next();
}

async function drop(job) {
  if (job.file) await rm(job.file.folder, { recursive: true, force: true });
}

async function remove(job) {
  jobs.delete(job.id);
  waiting = waiting.filter((j) => j !== job);
  if (job.state === 'working') job.work.cancel();
  await drop(job);
}

async function readJson(req) {
  let body = '';
  for await (let part of req) {
    body += part;
    if (body.length > 10_000) return null;
  }
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

async function sendFile(res, { folder, name }) {
  let path = join(folder, name);
  let { size } = await stat(path);
  res.writeHead(200, {
    'Content-Type': TYPES[extname(name)],
    'Content-Length': size,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
  });
  createReadStream(path).on('error', () => res.destroy()).pipe(res);
}

async function handle(req, res) {
  let { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && Object.hasOwn(PAGES, pathname)) {
    let file = PAGES[pathname];
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] }).end(await readFile(new URL(`public/${file}`, import.meta.url)));
    return;
  }

  let [, video] = pathname.match(/^\/api\/videos\/([\w-]{11})$/) ?? [];
  if (req.method === 'GET' && video) {
    try {
      let { title, length } = await lookUp(video);
      return send(res, 200, { title, length });
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  if (req.method === 'POST' && pathname === '/api/clips') {
    // other sites can't send json here without asking first, and this server never says yes
    if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Send JSON' });
    let body = (await readJson(req)) ?? {};
    let known = videos.get(videoId(String(body.link ?? '')));
    let { clip, error } = readClip(body, known?.length);
    if (error) return send(res, 400, { error });
    if (waiting.length >= MAX_WAITING) return send(res, 503, { error: 'Too many clips are waiting. Try again in a few minutes.' });
    let job = { id: randomUUID(), clip, info: known?.info, state: 'waiting', progress: 0 };
    jobs.set(job.id, job);
    waiting.push(job);
    next();
    return send(res, 202, { id: job.id });
  }

  let [, id, file] = pathname.match(/^\/api\/clips\/([\w-]+)(\/file)?$/) ?? [];
  let job = jobs.get(id);
  if (!job) return send(res, 404, { error: 'This clip is gone. Make it again.' });
  if (req.method === 'GET' && file && job.file) return sendFile(res, job.file);
  if (req.method === 'GET' && !file) return send(res, 200, { state: job.state, progress: job.progress, error: job.error, name: job.file?.name });
  if (req.method === 'DELETE' && !file) {
    await remove(job);
    return res.writeHead(204).end();
  }
  send(res, 404, { error: 'Not found' });
}

let server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(e);
    if (res.headersSent) res.destroy();
    else send(res, 500, { error: 'Something went wrong' });
  });
});
server.listen(PORT, HOST, () => console.log(`ClipKing is on http://${HOST === '127.0.0.1' ? 'localhost' : HOST}:${server.address().port}`));

for (let signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    let work = [...jobs.values()].map((job) => job.work?.done.catch(() => {}));
    await Promise.all([...jobs.values()].map(remove));
    await Promise.race([Promise.all(work), new Promise((r) => setTimeout(r, 5000))]);
    process.exit();
  });
}
