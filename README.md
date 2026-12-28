# ClipKing

Loop any part of a YouTube video, from A to B: **[open ClipKing](https://seyiogunjuyigbe.github.io/clipking/)**

- Set A and B while the video plays, type the times, or nudge them by a tenth of a second.
- Slow it down or speed it up, from 0.5× to 1.5×.
- Share a loop: the page address holds the video, the loop and the speed.

| Key | Does |
| --- | --- |
| `[` | Set A |
| `]` | Set B and start looping |
| `\` | Clear |
| `Space` | Play or pause |

Some videos, often official music, only play on YouTube itself, so they can't be looped here.

"Clip in Mac app" opens a separate Mac app, which is not released yet.

## Run it yourself

Plain files in `docs`, with nothing to build:

```
python3 -m http.server 8000 -d docs
```

Then open http://localhost:8000. Tests: `node --test test/web.test.mjs`

Not affiliated with YouTube or Google.
