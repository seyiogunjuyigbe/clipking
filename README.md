# ClipKing

Download just the part of a YouTube video you need. Paste a link and it finds the video and its length. Then type a start and an end and pick a format.

- Video: MP4 or WebM, up to 1080p, 720p or 480p
- Audio: MP3, M4A or WAV
- Up to 30 minutes per clip

## Run it

You need [Node](https://nodejs.org) 20 or newer, [yt-dlp](https://github.com/yt-dlp/yt-dlp) and [ffmpeg](https://ffmpeg.org). On a Mac:

```
brew install node yt-dlp ffmpeg
npm start
```

Then open http://localhost:8000. There is nothing else to install.

Only your own computer can open it. Set `HOST=0.0.0.0` to let others on your network in, and `PORT` to use another port. There is no login, so anyone who can reach it can use it.

Finished clips stay on the server for 30 minutes, then they are deleted.

If clips stop working, update yt-dlp first: YouTube changes often.

Tests: `npm test`

Only download videos you have the right to. Not affiliated with YouTube or Google.
