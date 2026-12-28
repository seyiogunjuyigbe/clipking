import { VIDEO, readClip } from './lib.js';

let $ = (id) => document.getElementById(id);
let form = $('form');
let current = null; // id of the clip being made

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
  let input = Object.fromEntries(new FormData(form));
  let { error } = readClip(input);
  $('result').hidden = true;
  if (error) return say(error);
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
  $('quality').hidden = !VIDEO.includes(new FormData(form).get('format'));
}
form.addEventListener('change', showQuality);
showQuality();
