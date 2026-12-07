// Apply the stored theme before the app loads to avoid a flash of the wrong
// theme (spec §7). Kept in sync with src/lib/theme.ts, which reads the same key.
try {
  var stored = localStorage.getItem('theme-mode')
  var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
  var dark = stored === 'dark' || (stored !== 'light' && prefersDark)
  if (dark) document.documentElement.classList.add('dark')
} catch {
  // localStorage unavailable (private mode) — fall back to system theme
}
