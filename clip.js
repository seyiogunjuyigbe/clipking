// Runs yt-dlp for one clip.
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUDIO, clock, seconds } from './public/lib.js';

const ENCODE = {
  mp4: '-c:v libx264 -preset veryfast -crf 18 -pix_fmt yuv420p -c:a aac -b:a 256k -movflags +faststart',
  webm: '-c:v libvpx-vp9 -deadline realtime -cpu-used 6 -row-mt 1 -crf 30 -b:v 0 -c:a libopus -b:a 160k',
};

export function clipArgs({ id, start, end, format, height }, folder) {
  let range = `${clock(start)} to ${clock(end)}`.replaceAll(':', '-');
  let args = [
    '--ignore-config', '--no-playlist', '--newline', '--no-mtime', '--js-runtimes', 'node',
    '--download-sections', `*${start}-${end}`,
    // without this the clip starts at the nearest keyframe, often seconds off
    '--force-keyframes-at-cuts',
    '-P', folder, '-o', `%(title).120B [${range}].%(ext)s`,
  ];
  if (AUDIO.includes(format)) {
    // the cut is encoded once before it is converted, so keep that step at a high bitrate
    args.push('-f', 'ba[ext=m4a]/ba/b', '-x', '--audio-format', format, '--audio-quality', '0', '--downloader-args', 'ffmpeg_o:-b:a 320k');
  } else {
    args.push('-f', 'bv*+ba/b', '-S', `res:${height},vcodec:h264`, '--merge-output-format', format, '--remux-video', format, '--downloader-args', `ffmpeg_o:${ENCODE[format]}`);
  }
  return [...args, '--', `https://www.youtube.com/watch?v=${id}`];
}

// { done, cancel }. done gives { folder, name }, or throws words for the user
export function makeClip(clip, onProgress) {
  let child = null;
  let cancelled = false;

  let run = async () => {
    let folder = await mkdtemp(join(tmpdir(), 'clipking-'));
    try {
      if (cancelled) throw new Error('Cancelled');
      let problem = null;
      let code = await new Promise((resolve, reject) => {
        child = spawn(process.env.YTDLP ?? 'yt-dlp', clipArgs(clip, folder), { stdio: ['ignore', 'pipe', 'pipe'] });
        child.on('error', () => reject(new Error('yt-dlp is not installed on the server')));
        child.on('close', resolve);
        for (let stream of [child.stdout, child.stderr]) {
          let rest = '';
          stream.setEncoding('utf8').on('data', (text) => {
            // ffmpeg redraws its progress line with a carriage return
            let lines = (rest + text).split(/[\r\n]/);
            rest = lines.pop();
            for (let line of lines) {
              if (line.startsWith('ERROR: ')) problem = line.slice(7);
              let time = seconds(line.match(/time=([\d:.]+)/)?.[1] ?? '');
              if (time !== null) onProgress(Math.min(1, time / (clip.end - clip.start)));
            }
          });
        }
      });
      if (cancelled) throw new Error('Cancelled');
      let name = (await readdir(folder)).find((f) => f.endsWith(`.${clip.format}`));
      if (code !== 0 || !name) {
        if (problem) console.error(problem);
        // the usual reasons are worth passing on, the rest is ffmpeg talk
        let why = problem?.match(/^\[youtube\] [\w-]{11}: (.+)/)?.[1];
        // comes and goes, mostly after many clips in a short time
        if (why?.includes('not a bot')) throw new Error('YouTube is turning this server away for now. Try again in a few minutes.');
        throw new Error(why ?? 'That did not work. Check that the times are inside the video.');
      }
      return { folder, name };
    } catch (e) {
      await rm(folder, { recursive: true, force: true });
      throw e;
    }
  };

  return {
    done: run(),
    cancel() {
      cancelled = true;
      // an interrupt, so yt-dlp stops its ffmpeg too
      child?.kill('SIGINT');
    },
  };
}
