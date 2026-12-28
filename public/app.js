import { VIDEO, clock, readClip, seconds, videoId } from './lib.js';

let $ = (id) => document.getElementById(id);
let form = $('form');
let current = null; // id of the clip being made
let wanted = null; // id of the video in the link box
let length = null; // of that video, once it is found

function say(text) {
  $('message').textContent = text;
}

function busy(on) {
  $('fields').disabled = on;
  $('go').hidden = on;
  $('working').hidden = !on;
}

async function ask(path, options) {
  let res = await fetch(path, options);
  let body = res.status === 204 ? {} : await res.json();
  if (!res.ok) throw new Error(body.error);
  return body;
}

// the times stay locked until the video is found, so they can be checked against its length
async function find() {
  let id = videoId(form.elements.link.value);
  // still the same video
  if (id && id === wanted) return;
  wanted = id;
  length = null;
  $('options').disabled = true;
  $('video').hidden = true;
  $('result').hidden = true;
  form.elements.start.value = '';
  form.elements.end.value = '';
  form.elements.end.placeholder = '0:00';
  say('');
  if (!id) return;
  say('Finding the video…');
  try {
    let video = await ask(`/api/videos/${id}`);
    if (wanted !== id) return;
    length = video.length;
    $('thumb').src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    $('title').textContent = video.title;
    $('length').textContent = `${clock(length)} long`;
    $('video').hidden = false;
    form.elements.end.placeholder = clock(length);
    $('options').disabled = false;
    say('');
  } catch (e) {
    if (wanted !== id) return;
    // so that the same link can be tried again
    wanted = null;
    say(e instanceof TypeError ? 'Could not reach the server. Try again.' : e.message);
  }
}

async function follow(id) {
  let misses = 0;
  while (current === id) {
    let job;
    try {
      job = await ask(`/api/clips/${id}`);
      misses = 0;
    } catch (e) {
      // a short network drop should not lose the clip
      if (!(e instanceof TypeError) || ++misses > 10) throw e;
    }
    if (current !== id) return;
    if (job?.state === 'done') return job;
    if (job?.state === 'failed') throw new Error(job.error);
    if (job) {
      $('state').textContent = job.state === 'waiting' ? 'Waiting for other clips' : job.progress ? 'Making your clip' : 'Finding the video';
      if (job.progress) $('progress').value = job.progress;
      else $('progress').removeAttribute('value');
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!length) {
    if (!videoId(form.elements.link.value)) return say('That is not a YouTube link');
    return find();
  }
  let input = Object.fromEntries(new FormData(form));
  let { clip, error } = readClip(input, length);
  $('result').hidden = true;
  if (error) return say(error);
  // a blank end means the end of the video, which the server may have forgotten by now
  input.end = clock(clip.end);
  say('');
  $('state').textContent = 'Finding the video';
  $('progress').removeAttribute('value');
  busy(true);
  let mine = (current = 'new');
  try {
    let { id } = await ask('/api/clips', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    // cancelled before the server answered
    if (current !== mine) return void ask(`/api/clips/${id}`, { method: 'DELETE' }).catch(() => {});
    mine = current = id;
    let job = await follow(id);
    if (!job) return;
    $('save').href = `/api/clips/${id}/file`;
    $('name').textContent = job.name;
    $('result').hidden = false;
    $('save').click();
  } catch (e) {
    if (current === mine) say(e instanceof TypeError ? 'Could not reach the server. Try again.' : e.message);
  }
  if (current !== mine) return;
  current = null;
  busy(false);
});

$('cancel').addEventListener('click', () => {
  let id = current;
  current = null;
  busy(false);
  if (id && id !== 'new') ask(`/api/clips/${id}`, { method: 'DELETE' }).catch(() => {});
});

function showQuality() {
  $('quality').hidden = !VIDEO.includes(form.elements.format.value);
}
form.addEventListener('change', showQuality);
showQuality();

form.elements.link.addEventListener('input', find);
form.elements.link.addEventListener('change', () => {
  let text = form.elements.link.value;
  if (text.trim() && !videoId(text)) say('That is not a YouTube link');
});
for (let name of ['start', 'end']) {
  form.elements[name].addEventListener('change', () => {
    let input = Object.fromEntries(new FormData(form));
    // no end yet, so don't call the clip too long
    if (!input.end.trim()) input.end = clock(Math.min(length, (seconds(input.start) ?? 0) + 1));
    say(readClip(input, length).error ?? '');
  });
}
// the browser may fill the link back in after a reload
find();
