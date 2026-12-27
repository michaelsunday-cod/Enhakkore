// Hydrates server HTML whose wrapper <div> has a child that is still loading when hydration starts —
// the same shape as a streamed RSC row (`$L`) that arrives after the browser starts hydrating.
// React suspends inside the wrapper's own beginWork, then *replays* that unit of work once the data
// arrives. The bug (fixed by React #35494) makes the replay claim the next DOM node (<details>) as if
// it were the wrapper, so hydration fails and React rebuilds everything on the client.
import { createElement as h, startTransition, version } from 'react';
import { hydrateRoot } from 'react-dom/client';

const log = (window.__log = []);
const root = document.getElementById('root');
const wrapBefore = root.querySelector('.wrap');
const detailsBefore = root.querySelector('details');
wrapBefore.__serverNode = true;

// A native promise that has already settled: React has not seen it before, so it still suspends on
// first read, and the value is there by the time React resumes — exactly when it *replays* the
// wrapper's unit of work. (A streamed RSC row that lands between two slices of hydration work.)
const late = Promise.resolve(h('p', { className: 'late' }, 'Loaded later'));

function App() {
  return h('div', { className: 'wrap' },
    h('details', null, h('summary', null, 'Menu'), h('p', null, 'links')),
    late,
  );
}

// Next.js hydrates the App Router inside startTransition (next/dist/client/app-index.js), which makes the
// hydration render concurrent — the only mode in which React replays a suspended unit of work.
startTransition(() => { hydrateRoot(root, h(App), {
  onRecoverableError: (e) => log.push({ kind: 'recoverable', message: String(e && e.message || e) }),
  onCaughtError: (e) => log.push({ kind: 'caught', message: String(e && e.message || e) }),
  onUncaughtError: (e) => log.push({ kind: 'uncaught', message: String(e && e.message || e) }),
}); });

setTimeout(() => {
  const wrapAfter = root.querySelector('.wrap');
  window.__result = {
    reactVersion: version,
    errors: log,
    wrapperKept: wrapAfter === wrapBefore && wrapAfter.__serverNode === true,
    detailsKept: root.querySelector('details') === detailsBefore,
    html: root.innerHTML,
  };
}, 600);
