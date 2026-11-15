const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const jobs = [];

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    status: 'healthy',
    service: 'headroom-mastering-backend2',
    timestamp: new Date().toISOString()
  });
});

app.get('/api/jobs', (req, res) => {
  res.json({ jobs });
});

app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.find((item) => item.id === req.params.id);

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  return res.json({ job });
});

app.post('/api/jobs', (req, res) => {
  const { title, artist, masteringProfile, inputFileName } = req.body || {};

  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Title is required' });
  }

  const newJob = {
    id: `job-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    title: title.trim(),
    artist: artist?.trim() || 'Unknown Artist',
    masteringProfile: masteringProfile || 'balanced',
    inputFileName: inputFileName || 'upload.wav',
    status: 'queued',
    createdAt: new Date().toISOString()
  };

  jobs.unshift(newJob);

  setTimeout(() => {
    const current = jobs.find((job) => job.id === newJob.id);
    if (current) {
      current.status = 'processing';
    }
  }, 800);

  setTimeout(() => {
    const current = jobs.find((job) => job.id === newJob.id);
    if (current) {
      current.status = 'completed';
      current.outputFileName = `${current.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-mastered.wav`;
      current.summary = `Mastering pass completed using the ${current.masteringProfile} profile.`;
    }
  }, 2200);

  return res.status(202).json({
    message: 'Mastering job accepted.',
    job: newJob
  });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port, () => {
  console.log(`Headroom Mastering backend running at http://localhost:${port}`);
});
