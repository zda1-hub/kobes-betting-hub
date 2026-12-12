(() => {
  // The banner keeps its existing choices, event handlers and storage. Fit it
  // below the hero so its late arrival never moves the Join control.
  document.addEventListener('DOMContentLoaded', () => {
    const consent = document.querySelector('[data-tracking-choice]');
    const notice = document.querySelector('.business-home-notice');
    if (consent && notice && !notice.hidden) notice.before(consent);
  }, { once: true });

  // One-switch rollback for the optional slip strip.
  const ENABLED = true;
  const layer = document.querySelector('.hub-slips-backdrop');
  if (!ENABLED || !layer || !document.body.classList.contains('home-page')) return;
  document.body.classList.add('has-slip-backdrop');
  layer.hidden = false;
})();
