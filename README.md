# Headroom Mastering Backend 2

Node.js/Express audio upload and processing demo with a persistent local worker queue, two-pass FFmpeg loudness normalization, and WAV downloads.

## Profiles
- Spotify target profile: -14 LUFS integrated, -1 dBTP ceiling.
- Apple Music target profile: -16 LUFS integrated, -1 dBTP ceiling.

These are mastering targets for this app, not platform upload requirements or official endorsements. Streaming services apply playback normalization themselves. A LUFS target cannot be reached for every source without changing dynamics or exceeding the peak ceiling; the job reports measured input and output loudness. This pipeline does not apply EQ, compression, or analog-console emulation, preserving the source tone and dynamics as far as loudness/peak processing permits. No mastering process can guarantee zero audible change or distortion for every input; audition and verify results before release.

## Requirements and run
- Node.js 18+
- FFmpeg on PATH (`ffmpeg -version`), or configure `FFMPEG_PATH` in `.env`.

```bash
npm install
cp .env.example .env
npm start
```
Open http://localhost:3000.

Supported uploads: WAV, MP3, FLAC, M4A, AAC, OGG, AIFF. Upload limit defaults to 200 MB (`MAX_UPLOAD_MB`). Inputs are stored in `uploads/input/`, output WAVs in `uploads/output/`, and job state in `data/jobs.json`.

The local worker processes jobs sequentially. FFmpeg analyzes each input in pass one, then renders a 24-bit, 44.1 kHz WAV in pass two using the selected integrated-loudness and true-peak targets. The UI shows measured input/output values and provides a download link. This local, single-process setup is a prototype, not a production mastering or multi-instance job system.

## API
- `GET /api/health`
- `GET /api/jobs`
- `GET /api/jobs/:id`
- `POST /api/jobs` multipart form fields: `audio`, optional `title`, optional `artist`, `masteringProfile` (`spotify` or `apple`)
- `GET /api/jobs/:id/download`
