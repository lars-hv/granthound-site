const form = document.querySelector('.watch-field');
const email = form.querySelector('#email');
const website = form.querySelector('[name="website"]');
const button = form.querySelector('button');
const hint = form.querySelector('.small');
const feedback = document.querySelector('.domain-status');
const joinLabel = button.textContent;

function resetFeedback() {
  email.removeAttribute('aria-invalid');
  feedback.textContent = '';
  hint.hidden = false;
  button.textContent = joinLabel;
}

function showInvalid(message) {
  feedback.textContent = message;
  email.setAttribute('aria-invalid', 'true');
  email.focus();
}

email.addEventListener('input', resetFeedback);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  resetFeedback();
  hint.hidden = true;
  if (!email.validity.valid) {
    showInvalid(email.validity.valueMissing
      ? 'Enter your email address.'
      : 'Enter an address like you@company.com.');
    return;
  }

  email.readOnly = true;
  button.disabled = true;
  button.textContent = 'Joining…';
  const address = email.value;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('https://granthound-waitlist.domainhound.workers.dev/waitlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: address, website: website.value }),
      signal: controller.signal,
    });
    if (response.ok) {
      form.hidden = true;
      feedback.textContent = `You're on the list. We email ${address} when it opens.`;
      document.querySelector('[data-section="cta"] a').setAttribute('href', '#waitlist-result');
      feedback.focus({ preventScroll: true });
      return;
    }
    if (response.status >= 400 && response.status < 500 && (await response.json())?.error === 'invalid') {
      button.textContent = joinLabel;
      showInvalid('Enter an address like you@company.com.');
      return;
    }
    throw new Error('Waitlist request failed');
  } catch {
    feedback.textContent = "We couldn't add you. Your email is still here.";
    button.textContent = 'Try again';
  } finally {
    window.clearTimeout(timeout);
    email.readOnly = false;
    button.disabled = false;
  }
});
