const link = document.querySelector('#link');
const copyButton = document.querySelector('#copy');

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
