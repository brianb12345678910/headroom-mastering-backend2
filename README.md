# Headroom Mastering Backend 2

A small Node.js/Express audio mastering demo with browser upload, a persistent local job queue, FFmpeg processing, and WAV downloads.

## Requirements
- Node.js 18 or newer
- FFmpeg available on your `PATH` (`ffmpeg -version` should work). On Windows, set `FFMPEG_PATH` in `.env` to the full path to `ffmpeg.exe` if needed.

## Run locally
```bash
npm install
cp .env.example .env
npm start
```
Open http://localhost:3000. Choose an audio file and submit a job. Completed output is a 24-bit, 44.1 kHz WAV available from the job card.

Supported extensions: WAV, MP3, FLAC, M4A, AAC, OGG, AIFF. Upload limit defaults to 200 MB and can be changed with `MAX_UPLOAD_MB`.

## Processing and storage
- Original uploads: `uploads/input/`
- Mastered files: `uploads/output/`
- Persisted queue/job metadata: `data/jobs.json`
- One local worker processes jobs sequentially. Queued work is resumed after restart when the input file is present.
- FFmpeg applies profile-specific EQ (warm) and loudness normalization (`loudnorm`), then encodes a WAV. Profiles are starting points, not a substitute for critical listening or a professional mastering engineer.
- Files and metadata stay on the local server. This single-process local queue is not intended for multi-instance or public untrusted deployments.

## API
- `GET /api/health` — service health
- `GET /api/jobs` — list jobs
- `GET /api/jobs/:id` — inspect a job
- `POST /api/jobs` — multipart form upload with fields `audio` (file), `title` (optional), `artist` (optional), and `masteringProfile` (`balanced`, `warm`, `loud`, `transparent`)
- `GET /api/jobs/:id/download` — download completed WAV output

A job may be `queued`, `processing`, `completed`, or `failed`. Invalid/corrupt audio or a missing FFmpeg installation will produce a failed job with an error message.
