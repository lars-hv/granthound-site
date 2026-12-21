const link = document.querySelector('#link');
const copyButton = document.querySelector('#copy');
const address = link.value;
const addToClaude = 'https://claude.ai/customize/connectors?modal=add-custom-connector' +
  '&connectorName=Grant%20Hound&connectorUrl=' + encodeURIComponent(address);

for (const action of document.querySelectorAll('[data-claude]')) action.href = addToClaude;

// Keep the host and path readable at large text sizes without changing copied commands.
const { protocol, host, origin } = new URL(address);
for (const command of document.querySelectorAll('.instructions code')) {
  command.append(' ', protocol + '//', document.createElement('wbr'),
    host, document.createElement('wbr'), address.slice(origin.length));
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
