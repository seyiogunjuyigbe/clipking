import { SPEEDS, clock, readShare, seconds, videoId, writeShare } from './lib.js';

let $ = (id) => document.getElementById(id);
let state = { id: null, a: null, b: null, speed: 1 };
let player = null;
let ready = false;
let looping = () => state.a !== null && state.b !== null;
// every jump buffers for a moment, and that still counts as playing
let playing = () => ready && [YT.PlayerState.PLAYING, YT.PlayerState.BUFFERING].includes(player.getPlayerState());

// ---- time ----

// the player only reports its time a few times a second, so count on from the last report
let reported = { time: 0, at: 0 };
let jumpedAt = -Infinity;

function now() {
  if (!ready) return 0;
  let time = player.getCurrentTime() ?? 0;
  if (time !== reported.time) reported = { time, at: performance.now() };
  if (player.getPlayerState() !== YT.PlayerState.PLAYING) return time;
  // no more than half a second, in case the video is stuck
  let since = Math.min(0.5, (performance.now() - reported.at) / 1000);
  return time + since * player.getPlaybackRate();
}

function jump(time) {
  if (!ready) return;
  jumpedAt = performance.now();
  player.seekTo(time, true);
}

function tick() {
  if (!ready) return;
  let t = now();
  // reports from before a jump can still come in just after it
  let settled = performance.now() - jumpedAt > 400;
  if (looping() && settled && t >= state.b && player.getPlayerState() === YT.PlayerState.PLAYING) jump(state.a);
  let length = player.getDuration() || 0;
  let seek = $('seek');
  seek.max = length;
  if (settled && !seek.matches(':active')) seek.value = t;
  seek.setAttribute('aria-valuetext', clock(t));
  $('now').textContent = clock(t);
  let part = (x) => (length ? `${(x / length) * 100}%` : '0%');
  seek.style.setProperty('--a', part(state.a ?? 0));
  seek.style.setProperty('--b', part(state.b ?? state.a ?? 0));
}

// ---- loop points ----

function setA(t) {
  state.a = Math.max(0, t);
  if (state.b !== null && state.b <= state.a) state.b = null;
  draw();
}

function setB(t) {
  let length = ready ? player.getDuration() : 0;
  if (length) t = Math.min(t, length);
  if (t <= (state.a ?? 0)) return say('B has to come after A');
  // B on its own loops from the start of the video
  state.a ??= 0;
  state.b = t;
  draw();
}

// a typed or shared time can be past the end, which is only known once the video plays
function fit() {
  let length = player.getDuration();
  if (!length) return;
  if (state.a !== null && state.a >= length) return clear();
  if (state.b === null || state.b <= length) return;
  state.b = length;
  draw();
}

function clear() {
  state.a = state.b = null;
  draw();
}

function nudge(name, by) {
  if (state[name] === null) return;
  // keep A and B at least a tenth apart
  if (name === 'a') {
    let t = Math.max(0, state.a + by);
    if (state.b !== null && t > state.b - 0.1) return;
    setA(t);
    jump(state.a);
  } else {
    if (state.b + by < state.a + 0.1) return;
    setB(state.b + by);
  }
}

function typed(name) {
  let text = $(name).value;
  if (!text.trim()) {
    state[name] = null;
    return draw();
  }
  let t = seconds(text);
  if (t === null) {
    draw();
    return say('Times look like 1:15 or 1:15.5');
  }
  if (name === 'a') setA(t);
  else setB(t);
  // put the old time back if the new one was refused
  $(name).value = state[name] === null ? '' : clock(state[name]);
}

function setSpeed(speed) {
  state.speed = speed;
  if (ready) player.setPlaybackRate(speed);
  draw();
}

// ---- screen ----

function say(text, link) {
  $('message').textContent = text;
  if (!link) return;
  let el = document.createElement('a');
  el.href = link;
  el.textContent = 'Open on YouTube';
  $('message').append(' ', el);
}

function draw() {
  say('');
  for (let name of ['a', 'b']) {
    if (document.activeElement !== $(name)) $(name).value = state[name] === null ? '' : clock(state[name]);
    $(`set-${name}`).classList.toggle('on', state[name] !== null);
    for (let el of document.querySelectorAll(`[data-nudge=${name}]`)) el.disabled = state[name] === null;
  }
  $('clear').disabled = state.a === null && state.b === null;
  for (let el of $('speeds').children) el.setAttribute('aria-pressed', Number(el.value) === state.speed);
  $('clip').disabled = !looping();
  // the address is always the link to share
  if (state.id) history.replaceState(null, '', writeShare(state));
}

function togglePlay() {
  if (!ready) return;
  if (playing()) player.pauseVideo();
  else player.playVideo();
}

// ---- player ----

let api = null;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = resolve;
    let script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      api = null;
      reject(new Error('blocked'));
    };
    document.head.append(script);
  });
  return api;
}

async function open(next) {
  state = next;
  document.body.classList.add('open');
  $('link').value = `https://youtu.be/${state.id}`;
  draw();
  if (ready) {
    player.cueVideoById({ videoId: state.id, startSeconds: state.a ?? 0 });
    return;
  }
  try {
    await loadApi();
  } catch {
    return say('Could not reach YouTube. Check your connection or ad blocker, then try again.');
  }
  // a second link can come in while the first player is still loading
  if (player) return;
  let asked = state.id;
  player = new YT.Player('player', {
    host: 'https://www.youtube-nocookie.com',
    videoId: asked,
    playerVars: { playsinline: 1, rel: 0, start: Math.floor(state.a ?? 0) },
    events: {
      onReady: () => {
        ready = true;
        for (let id of ['play', 'set-a', 'set-b', 'seek']) $(id).disabled = false;
        if (state.id !== asked) player.cueVideoById({ videoId: state.id, startSeconds: state.a ?? 0 });
        player.setPlaybackRate(state.speed);
      },
      onStateChange: ({ data }) => {
        $('play').textContent = playing() ? 'Pause' : 'Play';
        if (data === YT.PlayerState.PLAYING) fit();
        // a new video starts at normal speed
        if (data === YT.PlayerState.PLAYING && player.getPlaybackRate() !== state.speed) player.setPlaybackRate(state.speed);
        if (data === YT.PlayerState.ENDED && looping()) {
          jump(state.a);
          player.playVideo();
        }
      },
      onError: ({ data }) => {
        let watch = `https://www.youtube.com/watch?v=${state.id}`;
        if (data === 101 || data === 150) say('This video only plays on YouTube, or it no longer exists.', watch);
        else if (data === 100) say('This video is private or was removed.');
        else say('YouTube could not play this video here.', watch);
      },
    },
  });
}

// ---- controls ----

$('open').addEventListener('submit', (e) => {
  e.preventDefault();
  let id = videoId($('link').value);
  if (!id) return say('That is not a YouTube link');
  $('link').blur();
  if (id !== state.id) open({ id, a: null, b: null, speed: state.speed });
});
$('play').addEventListener('click', togglePlay);
$('set-a').addEventListener('click', () => setA(now()));
$('set-b').addEventListener('click', () => setB(now()));
$('clear').addEventListener('click', clear);
$('seek').addEventListener('input', () => jump(Number($('seek').value)));
for (let name of ['a', 'b']) {
  $(name).addEventListener('change', () => typed(name));
  $(name).addEventListener('keydown', (e) => e.key === 'Enter' && $(name).blur());
}
for (let el of document.querySelectorAll('[data-nudge]')) {
  el.addEventListener('click', () => nudge(el.dataset.nudge, Number(el.dataset.by)));
}
for (let speed of SPEEDS) {
  let el = document.createElement('button');
  el.type = 'button';
  el.value = speed;
  el.textContent = `${speed}×`;
  el.addEventListener('click', () => setSpeed(speed));
  $('speeds').append(el);
}
$('share').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    say('Link copied');
  } catch {
    say('Copy the address of this page to share it');
  }
});
// the app is Mac only
$('clip').hidden = !/Mac/.test(navigator.platform) || navigator.maxTouchPoints > 1;
$('clip').addEventListener('click', () => {
  location.href = `clipking://clip?v=${state.id}&start=${state.a.toFixed(2)}&end=${state.b.toFixed(2)}`;
  say('Opening ClipKing. Nothing happens if the Mac app is not installed.');
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !ready) return;
  if (e.target.matches('input:not([type=range])')) return;
  // space on a focused button should press that button
  if (e.key === ' ' && e.target.matches('button')) return;
  let action = { '[': () => setA(now()), ']': () => setB(now()), '\\': clear, ' ': togglePlay }[e.key];
  if (!action) return;
  e.preventDefault();
  action();
});

// a click on the video moves the keyboard into YouTube's frame: take it back so [ and ] keep working.
// when tab was the way in, leave it there, so the video's own controls can be reached without a mouse
let tabbed = false;
window.addEventListener('keydown', (e) => (tabbed = e.key === 'Tab'), true);
window.addEventListener('focusin', () => (tabbed = false));
function takeKeyboard() {
  if (tabbed || document.activeElement?.tagName !== 'IFRAME') return;
  document.activeElement.blur();
  window.focus();
}

// a timer, not animation frames: those stop when the tab is in the background
setInterval(tick, 20);
setInterval(takeKeyboard, 200);
draw();
let shared = readShare(location.search);
if (shared) open(shared);
