// Antigravity Custom Theme — Effort Slider Addon Bootstrap
// Toggle off anytime in DevTools: localStorage.setItem('agy_effort_slider_v1', 'off')
(() => {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (window.self !== window.top) return;
    if (typeof location !== 'undefined' && location.protocol === 'app:') return;
    var disabled = false;
    try {
      disabled = localStorage.getItem('agy_effort_slider_v1') === 'off';
    } catch (_) {}
    var ctrl = window.__agPrismEffortSlider;
    if (!ctrl || typeof ctrl.sync !== 'function') return;
    ctrl.sync({
      effortSliderModule: disabled ? 'off' : 'on',
      effortMemory: 'on',
    });
  } catch (err) {
    try { console.warn('[agy-custom-theme] effort-slider bootstrap error:', err); } catch (_) {}
  }
})();