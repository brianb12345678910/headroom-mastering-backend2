const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
require('dotenv').config();

const app = express();
const port = Number(process.env.PORT) || 3000;
const root = __dirname;
const inputDir = path.join(root, 'uploads', 'input');
const outputDir = path.join(root, 'uploads', 'output');
const dataDir = path.join(root, 'data');
const jobsFile = path.join(dataDir, 'jobs.json');
const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
const maxUploadBytes = (Number(process.env.MAX_UPLOAD_MB) || 200) * 1024 * 1024;
const supportedExtensions = new Set(['.wav', '.mp3', '.flac', '.m4a', '.aac', '.ogg', '.aiff', '.aif']);

for (const dir of [inputDir, outputDir, dataDir]) fs.mkdirSync(dir, { recursive: true });

function loadJobs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(jobsFile, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

const jobs = loadJobs();
function saveJobs() {
  const temporary = `${jobsFile}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(jobs, null, 2));
  fs.renameSync(temporary, jobsFile);
}

// Jobs interrupted by a server restart can safely be retried from their saved inputs.
for (const job of jobs) {
  if (job.status === 'processing') job.status = 'queued';
  if (job.status === 'queued' && !fs.existsSync(job.inputPath)) {
    job.status = 'failed';
    job.error = 'Saved input audio is missing; please submit the job again.';
  }
}
saveJobs();

const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, inputDir),
  filename: (_req, _file, callback) => callback(null, `${crypto.randomUUID()}.upload`)
});
const upload = multer({
  storage,
  limits: { fileSize: maxUploadBytes, files: 1 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (!supportedExtensions.has(extension)) return callback(new Error('Unsupported audio format. Use WAV, MP3, FLAC, M4A, AAC, OGG, or AIFF.'));
    callback(null, true);
  }
});

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(root, 'public')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'healthy', service: 'headroom-mastering-backend2', worker: 'ffmpeg', timestamp: new Date().toISOString() });
});

app.get('/api/jobs', (_req, res) => {
  res.json({ jobs: jobs.map(publicJob) });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ job: publicJob(job) });
});

app.get('/api/jobs/:id/download', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    return res.status(409).json({ error: 'The mastered output is not ready yet.' });
  }
  res.download(job.outputPath, job.outputFileName);
});

app.post('/api/jobs', upload.single('audio'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an audio file to upload.' });
  const title = String(req.body.title || path.parse(req.file.originalname).name).trim().slice(0, 120);
  if (!title) {
    fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'Track title is required.' });
  }
  const allowedProfiles = new Set(['balanced', 'warm', 'loud', 'transparent']);
  const requestedProfile = String(req.body.masteringProfile || 'balanced');
  const job = {
    id: crypto.randomUUID(),
    title,
    artist: String(req.body.artist || 'Unknown Artist').trim().slice(0, 120) || 'Unknown Artist',
    masteringProfile: allowedProfiles.has(requestedProfile) ? requestedProfile : 'balanced',
    inputFileName: path.basename(req.file.originalname),
    inputPath: req.file.path,
    status: 'queued',
    createdAt: new Date().toISOString()
  };
  jobs.unshift(job);
  saveJobs();
  processQueue();
  res.status(202).json({ message: 'Audio uploaded and queued for mastering.', job: publicJob(job) });
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    return res.status(status).json({ error: error.code === 'LIMIT_FILE_SIZE' ? `Audio exceeds the ${Math.round(maxUploadBytes / 1024 / 1024)} MB upload limit.` : error.message });
  }
  if (error) return res.status(400).json({ error: error.message || 'Request failed.' });
  return res.status(500).json({ error: 'Unexpected server error.' });
});

app.get('*', (_req, res) => res.sendFile(path.join(root, 'public', 'index.html')));

function publicJob(job) {
  const { inputPath, outputPath, ...safe } = job;
  if (job.status === 'completed') safe.downloadUrl = `/api/jobs/${encodeURIComponent(job.id)}/download`;
  return safe;
}

let workerRunning = false;
function processQueue() {
  if (workerRunning) return;
  const job = jobs.find((item) => item.status === 'queued');
  if (!job) return;
  workerRunning = true;
  job.status = 'processing';
  job.startedAt = new Date().toISOString();
  saveJobs();

  const outputName = `${job.id}-mastered.wav`;
  const outputPath = path.join(outputDir, outputName);
  const filters = {
    balanced: 'loudnorm=I=-14:TP=-1.0:LRA=11',
    transparent: 'loudnorm=I=-16:TP=-1.0:LRA=7',
    warm: 'bass=g=1.5,treble=g=-0.5,loudnorm=I=-14:TP=-1.0:LRA=11',
    loud: 'loudnorm=I=-10:TP=-1.0:LRA=8'
  };
  const args = ['-hide_banner', '-nostdin', '-y', '-i', job.inputPath, '-vn', '-af', filters[job.masteringProfile], '-c:a', 'pcm_s24le', '-ar', '44100', outputPath];
  const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-8000); });
  child.on('error', (error) => finishJob(error));
  child.on('close', (code) => {
    if (code === 0 && fs.existsSync(outputPath) && fs.statSync(outputPath).size > 44) finishJob(null);
    else finishJob(new Error(stderr.includes('Invalid') ? 'FFmpeg could not read this audio file.' : `FFmpeg processing failed (exit ${code}). Check that FFmpeg is installed and the file is valid.`));
  });

  function finishJob(error) {
    // The error and close events can both fire; only settle this job once.
    if (job.status !== 'processing') return;
    if (error) {
      job.status = 'failed';
      job.error = error.message;
      try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_ignored) {}
    } else {
      job.status = 'completed';
      job.outputFileName = outputName;
      job.outputPath = outputPath;
      job.summary = `FFmpeg mastering completed with the ${job.masteringProfile} profile. Output: 24-bit / 44.1 kHz WAV.`;
      job.completedAt = new Date().toISOString();
    }
    saveJobs();
    workerRunning = false;
    processQueue();
  }
}

const server = app.listen(port, () => {
  console.log(`Headroom Mastering running at http://localhost:${port}`);
  processQueue();
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
