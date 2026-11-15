const apiBase = '/api';
const serviceStatus = document.getElementById('service-status');
const jobsList = document.getElementById('jobs-list');
const jobForm = document.getElementById('job-form');
const submitButton = document.getElementById('submit-button');
const formMessage = document.getElementById('form-message');

async function checkHealth() {
  try {
    const response = await fetch(`${apiBase}/health`);
    const result = await response.json();
    serviceStatus.textContent = result.ok ? 'Backend online · FFmpeg worker' : 'Backend unavailable';
  } catch (_error) {
    serviceStatus.textContent = 'Backend offline';
  }
}
function addText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}
function renderJobs(jobs) {
  jobsList.replaceChildren();
  if (!jobs.length) {
    addText(jobsList, 'p', 'empty-state', 'No jobs yet. Upload a track to get started.');
    return;
  }
  for (const job of jobs) {
    const card = document.createElement('article');
    card.className = 'job-card';
    const header = document.createElement('div');
    header.className = 'job-card-header';
    addText(header, 'div', 'job-title', job.title);
    addText(header, 'span', `job-status status-${job.status}`, job.status);
    card.appendChild(header);
    addText(card, 'p', 'meta', `Artist: ${job.artist}`);
    addText(card, 'p', 'meta', `Profile: ${job.profileLabel || job.masteringProfile}`);
    addText(card, 'p', 'meta', `Input: ${job.inputFileName}`);
    if (job.targetLufs !== undefined) addText(card, 'p', 'meta', `Target: ${job.targetLufs} LUFS / ${job.truePeak} dBTP`);
    if (job.measuredInputLufs !== undefined) addText(card, 'p', 'meta', `Input measured: ${job.measuredInputLufs} LUFS / ${job.measuredInputTruePeak} dBTP`);
    if (job.measuredOutputLufs !== undefined) addText(card, 'p', 'meta', `Output measured: ${job.measuredOutputLufs} LUFS / ${job.measuredOutputTruePeak} dBTP`);
    if (job.summary) addText(card, 'p', 'meta', job.summary);
    if (job.error) addText(card, 'p', 'error-text', job.error);
    if (job.downloadUrl) {
      const link = document.createElement('a');
      link.className = 'download-link';
      link.href = job.downloadUrl;
      link.textContent = 'Download mastered WAV';
      card.appendChild(link);
    }
    jobsList.appendChild(card);
  }
}
async function loadJobs() {
  try {
    const response = await fetch(`${apiBase}/jobs`);
    if (!response.ok) throw new Error('Could not load jobs');
    const data = await response.json();
    renderJobs(data.jobs || []);
  } catch (_error) {
    jobsList.replaceChildren();
    addText(jobsList, 'p', 'empty-state', 'Unable to load jobs right now.');
  }
}
jobForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!jobForm.elements.audio.files.length) {
    formMessage.textContent = 'Choose an audio file first.';
    return;
  }
  submitButton.disabled = true;
  formMessage.textContent = 'Uploading audio…';
  try {
    const response = await fetch(`${apiBase}/jobs`, { method: 'POST', body: new FormData(jobForm) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to submit job');
    formMessage.textContent = 'Upload complete. Your job is queued.';
    jobForm.reset();
    await loadJobs();
  } catch (error) {
    formMessage.textContent = error.message || 'Something went wrong.';
  } finally {
    submitButton.disabled = false;
  }
});
checkHealth();
loadJobs();
setInterval(loadJobs, 2500);
