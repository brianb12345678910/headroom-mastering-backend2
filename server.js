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
// DATA_DIR points uploads + job data at a persistent volume in production
// (e.g. /data on Fly.io or Railway). Defaults to the app folder locally.
const dataRoot = process.env.DATA_DIR || root;
const inputDir = path.join(dataRoot, 'uploads', 'input');
const outputDir = path.join(dataRoot, 'uploads', 'output');
const dataDir = path.join(dataRoot, 'data');
const jobsFile = path.join(dataDir, 'jobs.json');
const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';
const maxUploadBytes = (Number(process.env.MAX_UPLOAD_MB) || 200) * 1024 * 1024;
const supportedExtensions = new Set(['.wav', '.mp3', '.flac', '.m4a', '.aac', '.ogg', '.aiff', '.aif']);
const profiles = {
  spotify: { label: 'Spotify', target: -14, truePeak: -1, lra: 11 },
  apple: { label: 'Apple Music', target: -16, truePeak: -1, lra: 11 }
};

// --- Stripe paywall -------------------------------------------------------
// $15 per mastered download. The paywall turns on when STRIPE_SECRET_KEY is
// set; without it the app behaves as before (free download) so local dev
// still works. Set PRICE_CENTS to change the price.
const priceCents = Number(process.env.PRICE_CENTS) || 1500;
const stripeSecretKey = process.env.STRIPE_SECRET_KEY || '';
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET || '';
const paywallEnabled = Boolean(stripeSecretKey);
const stripe = paywallEnabled ? require('stripe')(stripeSecretKey) : null;
if (!paywallEnabled) {
  console.warn('STRIPE_SECRET_KEY not set: paywall OFF, downloads are free.');
}

function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

for (const dir of [inputDir, outputDir, dataDir]) fs.mkdirSync(dir, { recursive: true });

function loadJobs() {
  try {
    const parsed = JSON.parse(fs.readFileSync(jobsFile, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
}

const jobs = loadJobs();
function saveJobs() {
  const temporary = `${jobsFile}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(jobs, null, 2));
  fs.renameSync(temporary, jobsFile);
}

for (const job of jobs) {
  if (job.status === 'processing') job.status = 'queued';
  if (job.status === 'queued' && (!job.inputPath || !fs.existsSync(job.inputPath))) {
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
    if (!supportedExtensions.has(path.extname(file.originalname).toLowerCase())) {
      return callback(new Error('Unsupported audio format. Use WAV, MP3, FLAC, M4A, AAC, OGG, or AIFF.'));
    }
    callback(null, true);
  }
});

app.use(cors());

// Stripe webhook needs the raw body, so it is registered before express.json.
app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  if (!paywallEnabled) return res.status(503).json({ error: 'Stripe is not configured.' });
  let event;
  try {
    event = stripeWebhookSecret
      ? stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], stripeWebhookSecret)
      : JSON.parse(req.body.toString('utf8'));
  } catch (error) {
    return res.status(400).json({ error: `Webhook error: ${error.message}` });
  }
  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    if (session.payment_status === 'paid') markJobPaid(session.metadata && session.metadata.jobId, session.id);
  }
  res.json({ received: true });
});

app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(root, 'public')));

function markJobPaid(jobId, sessionId) {
  const job = jobs.find((item) => item.id === jobId);
  if (!job || job.paid) return false;
  job.paid = true;
  job.paidAt = new Date().toISOString();
  job.stripeSessionId = sessionId || null;
  saveJobs();
  return true;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'healthy', service: 'headroom-mastering-backend2', worker: 'ffmpeg', paywall: paywallEnabled, priceCents, timestamp: new Date().toISOString() });
});
app.get('/api/jobs', (_req, res) => res.json({ jobs: jobs.map(publicJob) }));
app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json({ job: publicJob(job) });
});

// Watermarked preview: hear the finished master before paying.
app.get('/api/jobs/:id/preview', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'completed' || !job.previewPath || !fs.existsSync(job.previewPath)) {
    return res.status(409).json({ error: 'The preview is not ready yet.' });
  }
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Disposition', 'inline');
  fs.createReadStream(job.previewPath).pipe(res);
});

// Start a Stripe Checkout session for this job's download.
app.post('/api/jobs/:id/checkout', async (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'completed') return res.status(409).json({ error: 'The mastered output is not ready yet.' });
  if (!paywallEnabled) return res.status(503).json({ error: 'Payments are not configured yet.' });
  if (job.paid) return res.json({ alreadyPaid: true });
  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: priceCents,
          product_data: {
            name: `Mastered track: ${job.title}`,
            description: `${job.profileLabel} master (${job.targetLufs} LUFS / ${job.truePeak} dBTP), 24-bit WAV download`
          }
        }
      }],
      metadata: { jobId: job.id },
      success_url: `${baseUrl(req)}/?paid=${encodeURIComponent(job.id)}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl(req)}/?cancelled=${encodeURIComponent(job.id)}`
    });
    res.json({ url: session.url });
  } catch (error) {
    res.status(502).json({ error: `Could not start checkout: ${error.message}` });
  }
});

// Confirm payment on return from Stripe (covers webhook delay / local dev).
app.get('/api/jobs/:id/verify', async (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.paid) return res.json({ paid: true });
  if (!paywallEnabled) return res.status(503).json({ error: 'Payments are not configured yet.' });
  const sessionId = String(req.query.session_id || '');
  if (!sessionId) return res.status(400).json({ error: 'Missing session_id.' });
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status === 'paid' && session.metadata && session.metadata.jobId === job.id) {
      markJobPaid(job.id, session.id);
      return res.json({ paid: true });
    }
    return res.json({ paid: false });
  } catch (error) {
    return res.status(502).json({ error: `Could not verify payment: ${error.message}` });
  }
});

app.get('/api/jobs/:id/download', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  if (job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
    return res.status(409).json({ error: 'The mastered output is not ready yet.' });
  }
  if (paywallEnabled && !job.paid) {
    return res.status(402).json({ error: 'Payment required. Listen to the preview, then pay to download the master.', priceCents });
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
  const profileName = profiles[req.body.masteringProfile] ? req.body.masteringProfile : 'spotify';
  const profile = profiles[profileName];
  const job = {
    id: crypto.randomUUID(),
    title,
    artist: String(req.body.artist || 'Unknown Artist').trim().slice(0, 120) || 'Unknown Artist',
    masteringProfile: profileName,
    profileLabel: profile.label,
    targetLufs: profile.target,
    truePeak: profile.truePeak,
    inputFileName: path.basename(req.file.originalname),
    inputPath: req.file.path,
    status: 'queued',
    paid: false,
    createdAt: new Date().toISOString()
  };
  jobs.unshift(job);
  saveJobs();
  processQueue();
  res.status(202).json({ message: 'Audio uploaded and queued for processing.', job: publicJob(job) });
});

app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE';
    return res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? `Audio exceeds the ${Math.round(maxUploadBytes / 1024 / 1024)} MB upload limit.` : error.message });
  }
  if (error) return res.status(400).json({ error: error.message || 'Request failed.' });
  return res.status(500).json({ error: 'Unexpected server error.' });
});
app.get('*', (_req, res) => res.sendFile(path.join(root, 'public', 'index.html')));

function publicJob(job) {
  const { inputPath, outputPath, previewPath, stripeSessionId, ...safe } = job;
  safe.priceCents = priceCents;
  safe.paywall = paywallEnabled;
  if (job.status === 'completed') {
    if (previewPath && fs.existsSync(previewPath)) {
      safe.previewUrl = `/api/jobs/${encodeURIComponent(job.id)}/preview`;
    }
    if (!paywallEnabled || job.paid) {
      safe.downloadUrl = `/api/jobs/${encodeURIComponent(job.id)}/download`;
    }
  }
  return safe;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-16000); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve(stderr) : reject(new Error(stderr.includes('Invalid') ? 'FFmpeg could not read this audio file.' : `FFmpeg failed (exit ${code}). Check FFmpeg installation and audio validity.`)));
  });
}

function parseLoudnorm(stderr) {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('FFmpeg did not return loudness analysis data.');
  const data = JSON.parse(stderr.slice(start, end + 1));
  for (const key of ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset']) {
    if (!Number.isFinite(Number(data[key]))) throw new Error('FFmpeg returned incomplete loudness analysis data.');
  }
  return data;
}

// Full-length MP3 preview with a soft beep every 15 seconds, so the master
// can be auditioned before paying without giving away a clean copy.
async function renderPreview(job, outputPath) {
  const previewPath = path.join(outputDir, `${job.id}-preview.mp3`);
  const beep = "volume='if(lt(mod(t\\,15)\\,0.35)\\,0.12\\,0)':eval=frame";
  await runFfmpeg([
    '-hide_banner', '-nostdin', '-y',
    '-i', outputPath,
    '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=44100',
    '-filter_complex', `[1:a]${beep}[beep];[0:a][beep]amix=inputs=2:duration=first:dropout_transition=0[a]`,
    '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '160k', previewPath
  ]);
  if (!fs.existsSync(previewPath) || fs.statSync(previewPath).size <= 1024) {
    throw new Error('Preview render did not produce a valid MP3.');
  }
  return previewPath;
}

let workerRunning = false;
async function processQueue() {
  if (workerRunning) return;
  const job = jobs.find((item) => item.status === 'queued');
  if (!job) return;
  workerRunning = true;
  job.status = 'processing';
  job.startedAt = new Date().toISOString();
  saveJobs();

  const profile = profiles[job.masteringProfile] || profiles.spotify;
  const outputName = `${job.id}-mastered.wav`;
  const outputPath = path.join(outputDir, outputName);
  try {
    // Pass 1 measures the source. Pass 2 uses those measurements for EBU R128 normalization.
    // No arbitrary EQ or compression is applied: loudness matching alone does not require either.
    const analysis = await runFfmpeg([
      '-hide_banner', '-nostdin', '-i', job.inputPath,
      '-af', `loudnorm=I=${profile.target}:TP=${profile.truePeak}:LRA=${profile.lra}:print_format=json`,
      '-f', 'null', '-'
    ]);
    const measured = parseLoudnorm(analysis);
    const measuredArgs = [
      `I=${profile.target}`, `TP=${profile.truePeak}`, `LRA=${profile.lra}`,
      `measured_I=${measured.input_i}`, `measured_TP=${measured.input_tp}`,
      `measured_LRA=${measured.input_lra}`, `measured_thresh=${measured.input_thresh}`,
      `offset=${measured.target_offset}`, 'linear=true', 'print_format=json'
    ].join(':');
    const renderLog = await runFfmpeg([
      '-hide_banner', '-nostdin', '-y', '-i', job.inputPath, '-vn',
      '-af', `loudnorm=${measuredArgs}`, '-c:a', 'pcm_s24le', '-ar', '44100', outputPath
    ]);
    if (!fs.existsSync(outputPath) || fs.statSync(outputPath).size <= 44) throw new Error('FFmpeg did not create a valid output WAV.');
    const rendered = parseLoudnorm(renderLog);
    job.outputFileName = outputName;
    job.outputPath = outputPath;
    try {
      job.previewPath = await renderPreview(job, outputPath);
    } catch (previewError) {
      // A failed preview should not fail the master itself.
      job.previewPath = null;
      console.warn(`Preview render failed for job ${job.id}: ${previewError.message}`);
    }
    job.status = 'completed';
    job.measuredInputLufs = Number(measured.input_i);
    job.measuredInputTruePeak = Number(measured.input_tp);
    job.measuredOutputLufs = Number(rendered.input_i);
    job.measuredOutputTruePeak = Number(rendered.input_tp);
    job.summary = `${profile.label} target ${profile.target} LUFS / ${profile.truePeak} dBTP. Output analysis: ${job.measuredOutputLufs} LUFS, ${job.measuredOutputTruePeak} dBTP. Tone/dynamics are not altered with EQ or compression.`;
    job.completedAt = new Date().toISOString();
  } catch (error) {
    job.status = 'failed';
    job.error = error.message || 'Audio processing failed.';
    try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_ignored) {}
  } finally {
    saveJobs();
    workerRunning = false;
    processQueue();
  }
}

const server = app.listen(port, () => {
  console.log(`Headroom Mastering running at http://localhost:${port} (paywall ${paywallEnabled ? `ON, $${(priceCents / 100).toFixed(2)} per master` : 'OFF'})`);
  processQueue();
});
function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
