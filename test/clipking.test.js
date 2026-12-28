import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clipArgs } from '../clip.js';
import { clock, readClip, seconds, videoId } from '../public/lib.js';

let id = 'jNQXAC9IVRw';
let good = { link: `https://youtu.be/${id}`, start: '0:05', end: '0:09.5', format: 'mp4', height: '720' };

test('finds the video in every kind of link and refuses others', () => {
  for (let link of [id, ` https://www.youtube.com/watch?v=${id}&t=5s `, `youtube.com/watch?list=x&v=${id}`, `https://music.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=a`, `https://www.youtube.com/shorts/${id}`])
    assert.equal(videoId(link), id, link);
  for (let link of ['', 'hello', `https://example.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://youtu.be/', 'http://127.0.0.1/'])
    assert.equal(videoId(link), null, link);
});

test('reads and writes times', () => {
  assert.deepEqual(['75', '1:15.5', '1:02:03', '0'].map(seconds), [75, 75.5, 3723, 0]);
  for (let t of ['', 'abc', '1:75', '1:2:3:4', '-5', '1:', ':5', '1.5:00', '1e3', '.']) assert.equal(seconds(t), null, t);
  assert.deepEqual([75.5, 0, 3723, 59.9999, 10].map(clock), ['1:15.5', '0:00', '1:02:03', '1:00', '0:10']);
});

test('checks what is asked for', () => {
  assert.deepEqual(readClip(good).clip, { id, start: 5, end: 9.5, format: 'mp4', height: 720 });
  assert.equal(readClip({ ...good, start: '' }).clip.start, 0);
  for (let wrong of [{ link: 'x' }, { start: 'x' }, { end: '' }, { end: '0:05' }, { end: '1:00:00' }, { format: 'exe' }, { height: '9' }])
    assert.ok(readClip({ ...good, ...wrong }).error, JSON.stringify(wrong));
});

test('checks the times against the length of the video', () => {
  assert.equal(readClip({ ...good, end: '' }, 19).clip.end, 19);
  assert.equal(readClip({ ...good, end: '0:19' }, 19).clip.end, 19);
  assert.equal(readClip({ ...good, end: '0:20' }, 19).error, 'This video is only 0:19 long');
  assert.equal(readClip({ ...good, start: '1:00', end: '' }, 19).error, 'This video is only 0:19 long');
  assert.ok(readClip({ ...good, start: '0:19', end: '' }, 19).error);
});

test('the link always comes last, after --', () => {
  let args = clipArgs({ id: '-exec-exec-', start: 5, end: 9.5, format: 'mp3' }, '/tmp/x');
  assert.deepEqual(args.slice(-2), ['--', 'https://www.youtube.com/watch?v=-exec-exec-']);
  assert.ok(args.includes('*5-9.5'));
});

// ---- server, with a stand-in for yt-dlp ----

let server, base, temp;
before(async () => {
  temp = await mkdtemp(join(tmpdir(), 'ck-test-'));
  let here = (p) => fileURLToPath(new URL(p, import.meta.url));
  server = spawn(process.execPath, [here('../server.js')], { env: { ...process.env, PORT: '0', TMPDIR: temp, YTDLP: here('fake-yt-dlp') }, stdio: ['ignore', 'pipe', 'inherit'] });
  base = await new Promise((r) => server.stdout.once('data', (d) => r(String(d).match(/http\S+/)[0])));
});
after(async () => {
  server.kill();
  await rm(temp, { recursive: true, force: true });
});

let post = (body, type = 'application/json') => fetch(`${base}/api/clips`, { method: 'POST', headers: { 'Content-Type': type }, body: JSON.stringify(body) });
let make = async (body) => (await (await post(body)).json()).id;
let look = async (id) => (await fetch(`${base}/api/clips/${id}`)).json();
async function until(id, state) {
  for (let i = 0; i < 100; i++) {
    let job = await look(id);
    if (state(job)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('took too long');
}

test('makes a clip and hands it over with its name', async () => {
  let job = await make({ ...good, format: 'mp3' });
  await until(job, (j) => j.state === 'done');
  let res = await fetch(`${base}/api/clips/${job}/file`);
  assert.equal(await res.text(), 'clip');
  assert.equal(res.headers.get('content-type'), 'audio/mpeg');
  assert.equal(decodeURIComponent(res.headers.get('content-disposition').split("''")[1]), `Olá (it's) "a" song.mp3`);
});

test('finds a video first, then holds the clip to its length', async () => {
  let find = async (id) => (await fetch(`${base}/api/videos/${id}`)).json();
  assert.deepEqual(await find('found000000'), { title: 'Olá found000000', length: 100 });
  let link = 'found000000';
  assert.match((await (await post({ ...good, link, end: '1:41' })).json()).error, /only 1:40 long/);
  let job = await make({ ...good, link, end: '1:40' });
  await until(job, (j) => j.state === 'done');
  // made from what was already looked up
  assert.equal(await (await fetch(`${base}/api/clips/${job}/file`)).text(), 'clip from info');
  await fetch(`${base}/api/clips/${job}`, { method: 'DELETE' });
  assert.equal((await find('missing0000')).error, 'This video is unavailable');
  assert.match((await find('live0000000')).error, /^Live videos/);
});

test('says why a video fails', async () => {
  let job = await until(await make({ ...good, link: 'missing0000' }), (j) => j.state === 'failed');
  assert.equal(job.error, 'This video is unavailable');
  job = await until(await make({ ...good, link: 'robot000000' }), (j) => j.state === 'failed');
  assert.match(job.error, /^YouTube is turning this server away/);
});

test('runs two at once, and a cancelled clip makes room and leaves nothing behind', async () => {
  let slow = { ...good, link: 'slow0000000' };
  let [a, b, c] = [await make(slow), await make(slow), await make(good)];
  await until(a, (j) => j.progress > 0);
  await until(b, (j) => j.progress > 0);
  assert.equal((await look(c)).state, 'waiting');
  await Promise.all([a, b].map((x) => fetch(`${base}/api/clips/${x}`, { method: 'DELETE' })));
  await until(c, (j) => j.state === 'done');
  await fetch(`${base}/api/clips/${c}`, { method: 'DELETE' });
  assert.equal((await fetch(`${base}/api/clips/${c}`)).status, 404);
  await new Promise((r) => setTimeout(r, 200));
  // the mp3 from the first test is still being kept
  assert.equal((await readdir(temp)).length, 1);
});

test('refuses bad requests', async () => {
  assert.equal((await post({ ...good, end: 'x' })).status, 400);
  assert.equal((await post(null)).status, 400);
  assert.equal((await post(good, 'text/plain')).status, 415);
  assert.equal((await post({ ...good, link: 'x'.repeat(20000) })).status, 400);
  for (let path of ['/server.js', '/../server.js', '/constructor', '/api/clips/nope/file']) assert.equal((await fetch(base + path)).status, 404, path);
});
