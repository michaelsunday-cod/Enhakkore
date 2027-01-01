// Runs inside each page during the Safari check (added by proxy.mjs, never part of the website).
// Measures the page; it never reads what someone typed.
(() => {
  const vv = window.visualViewport;
  const round = (n) => Math.round(n * 100) / 100;
  const send = (kind, more) => {
    const body = JSON.stringify({ kind, at: Date.now(), path: location.pathname, ...more });
    fetch('/__probe', { method: 'POST', body, keepalive: true }).catch(() => {});
  };
  const view = () => ({ width: innerWidth, height: innerHeight, scale: round(vv.scale), seenWidth: round(vv.width), seenHeight: round(vv.height), seenTop: round(vv.offsetTop) });
  const nameOf = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} ${el.getAttribute('name') ?? ''} ${el.getAttribute('aria-label') ?? el.getAttribute('placeholder') ?? ''}`.trim().slice(0, 90);
  const box = (el) => { const r = el.getBoundingClientRect(); return { left: round(r.left), top: round(r.top), right: round(r.right), bottom: round(r.bottom) }; };
  const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.opacity !== '0'; };
  const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=file]):not([type=range]):not([type=hidden]), textarea, select';

  const measure = (kind) => {
    const doc = document.documentElement;
    const over = doc.scrollWidth - doc.clientWidth;
    const safe = document.createElement('div');
    safe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(safe);
    const p = getComputedStyle(safe);
    const inset = { top: parseFloat(p.paddingTop), right: parseFloat(p.paddingRight), bottom: parseFloat(p.paddingBottom), left: parseFloat(p.paddingLeft) };
    safe.remove();
    const all = [...document.body.querySelectorAll('*')];
    const bars = all.filter((el) => { const s = getComputedStyle(el); return s.position === 'fixed' && s.pointerEvents !== 'none' && shown(el) && el.getBoundingClientRect().width > innerWidth * 0.6; }).slice(0, 6)
      .map((el) => ({ what: `${nameOf(el)} .${String(el.className).slice(0, 60)}`, ...box(el), padBottom: parseFloat(getComputedStyle(el).paddingBottom) }));
    send(kind, {
      ...view(), inset, over, scrolled: round(scrollY),
      wide: over > 1 ? all.filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1 && shown(el)).slice(0, 5).map((el) => `${nameOf(el)} .${String(el.className).slice(0, 80)}`) : [],
      smallText: [...document.querySelectorAll(TYPING)].filter((el) => shown(el) && parseFloat(getComputedStyle(el).fontSize) < 16).map((el) => ({ what: nameOf(el), size: getComputedStyle(el).fontSize })),
      wideBoxes: [...document.querySelectorAll(TYPING)].filter((el) => { const parent = el.parentElement.getBoundingClientRect(); const r = el.getBoundingClientRect(); return shown(el) && (r.right > doc.clientWidth + 1 || r.right > parent.right + 1); }).map((el) => ({ what: nameOf(el), ...box(el) })),
      underCutout: inset.left > 20 ? [...document.querySelectorAll('a, button, h1, h2, input')].filter((el) => { const r = el.getBoundingClientRect(); return shown(el) && r.width < innerWidth * 0.9 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < inset.left - 8; }).slice(0, 6).map((el) => ({ what: nameOf(el) + ' ' + (el.textContent ?? '').trim().slice(0, 30), ...box(el) })) : [],
      // Nia's icon is a picture for now: a press on it must do nothing.
      nia: [...document.querySelectorAll('[data-testid=nia-icon], [data-testid=nia-button]')].filter(shown).map((el) => ({ acts: !!el.closest('a, button, [role=button]') || getComputedStyle(el).pointerEvents !== 'none' })),
      bars, title: document.title, signedIn: /account|chats/.test(location.pathname) ? !document.querySelector('input[type=password]') : undefined,
    });
  };

  const wrong = (text) => send('error', { text: String(text).slice(0, 300) });
  addEventListener('error', (e) => { if (e.message) wrong(e.message); });
  addEventListener('unhandledrejection', (e) => wrong(e.reason?.message ?? e.reason));
  addEventListener('load', () => setTimeout(() => measure('page'), 4000));
  addEventListener('focusin', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLElement) || !el.matches(TYPING)) return;
    // With the keyboard open, Safari gives a box's place counted from the top of what is seen
    // (compared with the pictures on iOS 18.6 and 26.5), so visualViewport.offsetTop is not added.
    setTimeout(() => {
      if (document.activeElement !== el) return;
      const r = box(el);
      send('typing', { ...view(), what: nameOf(el), size: getComputedStyle(el).fontSize, ...r, covered: (r.top + r.bottom) / 2 > vv.height || (r.top + r.bottom) / 2 < 0 });
    }, 3500); // after Safari has finished moving the page
  });
  // A touch on a box or its label must open it: otherwise a person would press and nothing would happen.
  addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el) return;
    const want = el.closest('label')?.control ?? (el.matches(TYPING) ? el : null);
    setTimeout(() => send('touch', { ...view(), x: round(e.clientX), y: round(e.clientY), what: `${nameOf(el)} .${String(el.className).slice(0, 50)}`, box: want instanceof HTMLElement && want.matches(TYPING) ? nameOf(want) : null, opened: want ? document.activeElement === want : null }), 400);
  }, true);
  let quiet;
  const settle = (kind) => { clearTimeout(quiet); quiet = setTimeout(() => measure(kind), 1200); };
  addEventListener('scroll', () => settle('scrolled'), { passive: true });
  addEventListener('resize', () => settle('resized'));
})();
