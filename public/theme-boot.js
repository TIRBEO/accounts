// Resolve the palette before the first paint so there is no unstyled flash.
// A file, not an inline <script>, so the app's Content-Security-Policy can say
// `script-src 'self'` instead of 'unsafe-inline'. Key "tirbeo:theme" must stay
// identical to THEME_KEY in src/lib/theme.ts.
(function () {
  try {
    var k = 'tirbeo:theme';
    var v = localStorage.getItem(k);
    var t = v === 'dark' || v === 'light' || v === 'system' ? v : 'system';
    var a =
      t === 'dark' || (t === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches)
        ? 'dark'
        : 'light';
    document.documentElement.setAttribute('data-theme', a);
    document.documentElement.style.colorScheme = a;
  } catch (e) {}
})();
