import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, readShare, seconds, videoId, writeShare } from '../docs/lib.js';

let id = 'jNQXAC9IVRw';

test('finds the video in every kind of link', () => {
  for (let link of [
    id,
    ` https://www.youtube.com/watch?v=${id}&t=5s `,
    `youtube.com/watch?list=x&v=${id}`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://music.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}?x=1`,
    `https://www.youtube.com/embed/${id}`,
  ]) assert.equal(videoId(link), id, link);
});

test('refuses other links', () => {
  for (let link of ['', 'hello', `https://example.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'https://youtu.be/', 'https://www.youtube.com/@jawed'])
    assert.equal(videoId(link), null, link);
});

test('reads and writes times', () => {
  assert.deepEqual(['75', '1:15.5', '1:02:03', '0'].map(seconds), [75, 75.5, 3723, 0]);
  for (let t of ['', 'abc', '1:75', '1:2:3:4', '-5', '1:', ':5', '1.5:00', '1e3', '.']) assert.equal(seconds(t), null, t);
  assert.deepEqual([75.5, 0, 3723, 59.999].map(clock), ['1:15.50', '0:00.00', '1:02:03.00', '1:00.00']);
});

test('a shared link brings back the same loop', () => {
  let loop = { id, a: 5.25, b: 9, speed: 0.75 };
  assert.deepEqual(readShare(writeShare(loop)), loop);
  assert.equal(writeShare({ id, a: null, b: null, speed: 1 }), `?v=${id}`);
});

test('a broken shared link does no harm', () => {
  assert.equal(readShare('?v=<script>'), null);
  assert.deepEqual(readShare(`?v=${id}&a=9&b=5&speed=99`), { id, a: 9, b: null, speed: 1 });
  assert.deepEqual(readShare(`?v=${id}&b=5`), { id, a: 0, b: 5, speed: 1 });
});
