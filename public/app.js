const apiBase = '/api';
const serviceStatus = document.getElementById('service-status');
const jobsList = document.getElementById('jobs-list');
const jobForm = document.getElementById('job-form');
const submitButton = document.getElementById('submit-button');
const formMessage = document.getElementById('form-message');
let lastJobsJson = '';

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
function priceLabel(job) {
  return `$${((job.priceCents || 1500) / 100).toFixed(2)}`;
}
async function startCheckout(job, button) {
  button.disabled = true;
  button.textContent = 'Opening secure checkout…';
  try {
    const response = await fetch(`${apiBase}/jobs/${encodeURIComponent(job.id)}/checkout`, { method: 'POST' });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not start checkout');
    if (result.alreadyPaid) {
      lastJobsJson = '';
      await loadJobs();
      return;
    }
    window.location.href = result.url;
  } catch (error) {
    button.disabled = false;
    button.textContent = `Download master — ${priceLabel(job)}`;
    formMessage.textContent = error.message || 'Checkout failed. Try again.';
  }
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
    if (job.status === 'completed' && job.previewUrl && !job.paid) {
      addText(card, 'p', 'meta', 'Preview your finished master (soft beep every 15 seconds):');
      const player = document.createElement('audio');
      player.controls = true;
      player.preload = 'none';
      player.src = job.previewUrl;
      player.className = 'preview-player';
      card.appendChild(player);
    }
    if (job.downloadUrl) {
      const link = document.createElement('a');
      link.className = 'download-link';
      link.href = job.downloadUrl;
      link.textContent = job.paid ? 'Download mastered WAV (paid)' : 'Download mastered WAV';
      card.appendChild(link);
    } else if (job.status === 'completed' && job.paywall) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'pay-button';
      button.textContent = `Download master — ${priceLabel(job)}`;
      button.addEventListener('click', () => startCheckout(job, button));
      card.appendChild(button);
      addText(card, 'p', 'meta', 'Secure payment by Stripe. The 24-bit WAV unlocks right after payment.');
    }
    jobsList.appendChild(card);
  }
}
async function loadJobs() {
  try {
    const response = await fetch(`${apiBase}/jobs`);
    if (!response.ok) throw new Error('Could not load jobs');
    const data = await response.json();
    const jobs = data.jobs || [];
    // Skip re-render when nothing changed so a playing preview is not cut off.
    const jobsJson = JSON.stringify(jobs);
    if (jobsJson === lastJobsJson) return;
    lastJobsJson = jobsJson;
    renderJobs(jobs);
  } catch (_error) {
    jobsList.replaceChildren();
    addText(jobsList, 'p', 'empty-state', 'Unable to load jobs right now.');
  }
}
// Returning from Stripe Checkout: confirm the payment, then refresh.
async function handleCheckoutReturn() {
  const params = new URLSearchParams(window.location.search);
  const paidJobId = params.get('paid');
  const sessionId = params.get('session_id');
  if (paidJobId && sessionId) {
    formMessage.textContent = 'Confirming your payment…';
    try {
      const response = await fetch(`${apiBase}/jobs/${encodeURIComponent(paidJobId)}/verify?session_id=${encodeURIComponent(sessionId)}`);
      const result = await response.json();
      formMessage.textContent = result.paid
        ? 'Payment confirmed — your mastered WAV is unlocked below.'
        : 'Payment is still processing. Refresh in a moment.';
    } catch (_error) {
      formMessage.textContent = 'Could not confirm payment yet. Refresh in a moment.';
    }
    window.history.replaceState({}, '', window.location.pathname);
    lastJobsJson = '';
  } else if (params.get('cancelled')) {
    formMessage.textContent = 'Checkout cancelled. Your preview is still here when you are ready.';
    window.history.replaceState({}, '', window.location.pathname);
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
    lastJobsJson = '';
    await loadJobs();
  } catch (error) {
    formMessage.textContent = error.message || 'Something went wrong.';
  } finally {
    submitButton.disabled = false;
  }
});
checkHealth();
handleCheckoutReturn().then(loadJobs);
setInterval(loadJobs, 2500);
