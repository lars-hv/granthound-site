const apiUrl = 'https://granthound-mcp.domainhound.workers.dev';
const form = document.querySelector('form');
const email = document.querySelector('#email');
const website = document.querySelector('[name="website"]');
const consent = document.querySelector('#consent');
const button = document.querySelector('button[type="submit"]');
const feedback = document.querySelector('#feedback');
const ready = document.querySelector('#ready');
const link = document.querySelector('#link');
const copyButton = document.querySelector('#copy');
const newsButton = document.querySelector('#news');
const newsPrompt = document.querySelector('#news-prompt');
const newsStatus = document.querySelector('#news-status');
const rows = document.querySelectorAll('[data-setup]');
const submitLabel = button.textContent;

function resetFeedback() {
  email.removeAttribute('aria-invalid');
  consent.removeAttribute('aria-invalid');
  feedback.textContent = '';
}

function post(path, body, signal) {
  return fetch(apiUrl + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

function showInvalid(field, message) {
  feedback.textContent = message;
  field.setAttribute('aria-invalid', 'true');
  field.focus();
}

function showLink(data) {
  if (typeof data.link !== 'string' || !data.link.startsWith('https://') ||
      Array.from(rows).some(({ dataset }) => typeof data.setup?.[dataset.setup] !== 'string')) {
    throw new Error('Incomplete signup response');
  }
  link.value = data.link;
  for (const row of rows) row.textContent = data.setup[row.dataset.setup];
  form.hidden = true;
  ready.hidden = false;
  document.querySelector('[data-section="cta"] a').setAttribute('href', '#link');
  link.setSelectionRange(0, 0);
  link.focus();
  link.scrollLeft = 0;
}

form.addEventListener('input', resetFeedback);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled || form.hidden || website.value) return;
  resetFeedback();
  if (!email.validity.valid) {
    showInvalid(email, email.validity.valueMissing
      ? 'Enter your email address.'
      : 'Enter an address like you@company.com.');
    return;
  }
  if (!consent.checked) {
    showInvalid(consent, 'Tick the box to get your link.');
    return;
  }

  email.readOnly = consent.disabled = button.disabled = true;
  button.textContent = 'Fetching your link…';
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await post('/signup', { email: email.value, consent: true }, controller.signal);
    if (response.status === 429) {
      feedback.textContent = 'Too many tries. Try again in a minute.';
    } else if (response.status === 400) {
      feedback.textContent = 'Enter an email address and tick the box.';
    } else if (response.ok) {
      showLink(await response.json());
    } else {
      throw new Error('Signup failed');
    }
  } catch {
    feedback.textContent = "Couldn't reach Grant Hound. Try again.";
  } finally {
    window.clearTimeout(timeout);
    email.readOnly = consent.disabled = button.disabled = false;
    button.textContent = submitLabel;
  }
});

newsButton.addEventListener('click', async () => {
  if (ready.hidden || newsButton.disabled) return;
  newsButton.disabled = true;
  newsStatus.textContent = '';
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await post('/news', { link: link.value }, controller.signal);
    if (response.status !== 200) throw new Error('News signup failed');
    newsPrompt.hidden = true;
    newsStatus.textContent = "Saved. We'll email you to confirm first.";
  } catch {
    newsStatus.textContent = "Couldn't save that. Try again.";
    newsButton.disabled = false;
  } finally {
    window.clearTimeout(timeout);
  }
});

let copyTimer;
copyButton.addEventListener('click', async () => {
  window.clearTimeout(copyTimer);
  copyButton.textContent = 'Copy';
  try {
    await navigator.clipboard.writeText(link.value);
  } catch {
    link.focus();
    link.select();
    if (!document.execCommand?.('copy')) return;
  }
  copyButton.textContent = 'Copied';
  copyTimer = window.setTimeout(() => { copyButton.textContent = 'Copy'; }, 2000);
});
