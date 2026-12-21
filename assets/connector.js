const link = document.querySelector('#link');
const copyButton = document.querySelector('#copy');
const address = link.value;
const addToClaude = 'https://claude.ai/customize/connectors?modal=add-custom-connector' +
  '&connectorName=Grant%20Hound&connectorUrl=' + encodeURIComponent(address);

for (const action of document.querySelectorAll('[data-claude]')) action.href = addToClaude;

for (const command of document.querySelectorAll('.instructions code')) {
  const url = document.createElement('span');
  url.className = 'address';
  url.textContent = address;
  command.style.setProperty('--address-width', `${address.length}ch`);
  command.append(' ', url);
}

let copyTimer;
copyButton.addEventListener('click', async () => {
  window.clearTimeout(copyTimer);
  copyButton.textContent = 'Copy';
  try {
    await navigator.clipboard.writeText(address);
  } catch {
    link.focus();
    link.select();
    if (!document.execCommand?.('copy')) return;
  }
  copyButton.textContent = 'Copied';
  copyTimer = window.setTimeout(() => { copyButton.textContent = 'Copy'; }, 2000);
});
