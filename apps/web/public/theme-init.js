// Apply the saved theme before first paint (no flash). External file so the
// CSP can stay strict: script-src 'self' with no 'unsafe-inline'.
try {
  var t = localStorage.getItem('kessef-theme');
  if (t === 'dark' || (!t && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
    document.documentElement.classList.add('dark');
  }
} catch (e) {}
