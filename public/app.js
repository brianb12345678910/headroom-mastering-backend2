const apiBase = '/api';

const serviceStatus = document.getElementById('service-status');
const jobsList = document.getElementById('jobs-list');
const jobForm = document.getElementById('job-form');

async function checkHealth() {
  try {
    const response = await fetch(`${apiBase}/health`);
    const result = await response.json();

    if (result.ok) {
      serviceStatus.textContent = 'Backend online';
      serviceStatus.style.background = 'rgba(34, 197, 94, 0.12)';
      serviceStatus.style.color = '#bbf7d0';
    }
  } catch (error) {
    serviceStatus.textContent = 'Backend offline';
    serviceStatus.style.background = 'rgba(239, 68, 68, 0.12)';
    serviceStatus.style.color = '#fecaca';
  }
}

function renderJobs(jobs) {
  if (!jobs || jobs.length === 0) {
    jobsList.innerHTML = '<p class="empty-state">No jobs yet. Submit a mastering job to get started.</p>';
    return;
  }

  jobsList.innerHTML = jobs
    .map(
      (job) => `
        <article class="job-card">
          <div class="job-card-header">
            <div class="job-title">${job.title}</div>
            <span class="job-status status-${job.status}">${job.status}</span>
          </div>
          <p class="meta">Artist: ${job.artist}</p>
          <p class="meta">Profile: ${job.masteringProfile}</p>
          <p class="meta">Input: ${job.inputFileName}</p>
          ${job.outputFileName ? `<p class="meta">Output: ${job.outputFileName}</p>` : ''}
          ${job.summary ? `<p class="meta">${job.summary}</p>` : ''}
        </article>
      `
    )
    .join('');
}

async function loadJobs() {
  try {
    const response = await fetch(`${apiBase}/jobs`);
    const data = await response.json();
    renderJobs(data.jobs || []);
  } catch (error) {
    jobsList.innerHTML = '<p class="empty-state">Unable to load jobs right now.</p>';
  }
}

jobForm.addEventListener('submit', async (event) => {
  event.preventDefault();

  const formData = new FormData(jobForm);
  const payload = {
    title: formData.get('title'),
    artist: formData.get('artist'),
    masteringProfile: formData.get('masteringProfile'),
    inputFileName: formData.get('inputFileName') || 'upload.wav'
  };

  try {
    const response = await fetch(`${apiBase}/jobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Unable to submit job');
    }

    jobForm.reset();
    await loadJobs();
  } catch (error) {
    alert(error.message || 'Something went wrong');
  }
});

checkHealth();
loadJobs();
setInterval(() => {
  loadJobs();
}, 2000);
