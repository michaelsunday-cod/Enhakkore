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
    setTimeout(() => {
      if (document.activeElement !== el) return;
      const r = box(el);
      send('typing', { ...view(), what: nameOf(el), size: getComputedStyle(el).fontSize, ...r, covered: r.bottom > vv.offsetTop + vv.height + 1 || r.top < vv.offsetTop - 1 });
    }, 3500); // after Safari has finished moving the page
  });
  let quiet;
  const settle = (kind) => { clearTimeout(quiet); quiet = setTimeout(() => measure(kind), 1200); };
  addEventListener('scroll', () => settle('scrolled'), { passive: true });
  addEventListener('resize', () => settle('resized'));
})();
