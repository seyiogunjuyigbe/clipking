// The parts without a screen: links, times and loop points. Times follow Clip.swift.

const ID = /^[\w-]{11}$/;

// takes a watch, share, shorts, live or embed link, or a bare id. null when it is none of them
export function videoId(text) {
  text = text.trim();
  if (ID.test(text)) return text;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  let host = url.hostname.replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.split('/')[1];
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1];
  }
  return ID.test(id ?? '') ? id : null;
}

// "75", "1:15", "1:15.5" or "1:02:03". null when it is not a time
export function seconds(text) {
  let parts = text.trim().split(':');
  if (parts.length > 3) return null;
  let total = 0;
  for (let [i, part] of parts.entries()) {
    let last = i === parts.length - 1;
    if (!(last ? /^\d+(\.\d*)?$/ : /^\d+$/).test(part)) return null;
    if (i > 0 && Number(part) >= 60) return null;
    total = total * 60 + Number(part);
  }
  return total;
}

export function clock(s) {
  let hundredths = Math.round(s * 100);
  let whole = Math.floor(hundredths / 100);
  let pad = (n) => String(n).padStart(2, '0');
  let h = Math.floor(whole / 3600);
  let m = Math.floor(whole / 60) % 60;
  return `${h ? `${h}:${pad(m)}` : m}:${pad(whole % 60)}.${pad(hundredths % 100)}`;
}

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];

export function readShare(search) {
  let q = new URLSearchParams(search);
  let id = q.get('v');
  if (!ID.test(id ?? '')) return null;
  let a = seconds(q.get('a') ?? '');
  let b = seconds(q.get('b') ?? '');
  if (b !== null && b <= (a ?? 0)) b = null;
  if (b !== null) a ??= 0;
  let speed = Number(q.get('speed'));
  return { id, a, b, speed: SPEEDS.includes(speed) ? speed : 1 };
}

export function writeShare({ id, a, b, speed }) {
  let q = new URLSearchParams({ v: id });
  let round = (n) => String(Math.round(n * 100) / 100);
  if (a !== null) q.set('a', round(a));
  if (b !== null) q.set('b', round(b));
  if (speed !== 1) q.set('speed', speed);
  return `?${q}`;
}
