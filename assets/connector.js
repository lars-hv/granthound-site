for (const link of document.querySelectorAll('a[href="/support/#codex"]')) {
  link.addEventListener('click', async event => {
    event.preventDefault();
    try {
      await navigator.clipboard.writeText('codex mcp add granthound --url https://granthound-mcp.domainhound.workers.dev/mcp');
    } catch {
      window.location.href = link.href;
      return;
    }
    link.nextElementSibling.textContent = 'Copied. Paste it in your terminal, then reopen Codex.';
  });
}
