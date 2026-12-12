// Applies the saved or system colour theme before first paint. Loaded as a classic blocking script in <head>
// (not inline) so the Content-Security-Policy can forbid inline scripts.
document.documentElement.dataset.theme =
  localStorage.getItem('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
