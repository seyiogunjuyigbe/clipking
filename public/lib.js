// Shared by the page and the server: links, times and formats.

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

// 75.5 -> "1:15.5"
export function clock(s) {
  let ms = Math.round(s * 1000);
  let whole = Math.floor(ms / 1000);
  let pad = (n, size = 2) => String(n).padStart(size, '0');
  let h = Math.floor(whole / 3600);
  let m = Math.floor(whole / 60) % 60;
  let part = ms % 1000 ? `.${pad(ms % 1000, 3).replace(/0+$/, '')}` : '';
  return `${h ? `${h}:${pad(m)}` : m}:${pad(whole % 60)}${part}`;
}

export const VIDEO = ['mp4', 'webm'];
export const AUDIO = ['mp3', 'm4a', 'wav'];
export const HEIGHTS = [1080, 720, 480];
export const MAX_SECONDS = 30 * 60;

// what the page sends, checked. gives { clip } or { error } with words for the user.
// length is the video's, when it is known: then a blank end means the end of the video
export function readClip({ link, start, end, format, height } = {}, length = null) {
  let id = videoId(String(link ?? ''));
  if (!id) return { error: 'That is not a YouTube link' };
  let from = String(start ?? '').trim() ? seconds(String(start)) : 0;
  if (from === null) return { error: 'Start should look like 1:15' };
  let to = length && !String(end ?? '').trim() ? length : seconds(String(end ?? ''));
  if (to === null) return { error: 'End should look like 1:15' };
  if (length && Math.max(from, to) > length) return { error: `This video is only ${clock(length)} long` };
  if (to <= from) return { error: 'End has to come after start' };
  if (to - from > MAX_SECONDS) return { error: `A clip can be up to ${MAX_SECONDS / 60} minutes long` };
  if (![...VIDEO, ...AUDIO].includes(format)) return { error: 'Pick a format' };
  if (VIDEO.includes(format) && !HEIGHTS.includes(Number(height))) return { error: 'Pick a quality' };
  return { clip: { id, start: from, end: to, format, height: Number(height) || null } };
}
