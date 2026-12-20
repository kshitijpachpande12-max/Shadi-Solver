# Shaadi Seating Solver demo video

Silent, captioned demo built from a real SAM-local run on 2026-12-20.

- `numbers.md`: measured numbers and the commands that produced them.
- `captions.md` / `captions.srt`: every burned-in caption with timestamps.
- `raw/timeline.json`: real Playwright step start/end times used to align captions.
- `raw/sam-terminal.png`: screenshot of the real SAM log for a 400-guest Lambda solve.
- `remotion/`: Remotion project (1920x1080, 30 fps).
- `out/final.mp4`: rendered silent video.
- `out/frames/`: six extracted frames plus `index.html`, a contact sheet for checking them.

Render from repository root:

```powershell
npm run video:render
```

Check duration and extract frames:

```powershell
node scripts/check-video.mjs
```

Large raw footage (`raw/*.webm`) and the duplicate footage in `remotion/public/demo.webm` are gitignored. To re-render after a fresh clone, first run `node scripts/record-demo.mjs` against the local stack and copy the resulting WebM to `video/remotion/public/demo.webm`.
