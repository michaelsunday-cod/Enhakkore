// Sits between Safari on a simulator and the website started by run.sh, on a test machine only.
// Adds probe.js to each page and writes what it measures to a file, one line per measurement.
//   node proxy.mjs <measurements file>     listens on 3000, the website is on 3100
import fs from 'node:fs';
import http from 'node:http';

const out = process.argv[2];
const probe = fs.readFileSync(new URL('./probe.js', import.meta.url));

http.createServer((req, res) => {
  if (req.url === '/__probe.js') {
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
    return res.end(probe);
  }
  if (req.url === '/__probe' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      try { fs.appendFileSync(out, `${JSON.stringify(JSON.parse(body))}\n`); } catch { /* not a measurement */ }
      res.writeHead(204).end();
    });
    return;
  }
  const up = http.request({ host: '127.0.0.1', port: 3100, path: req.url, method: req.method, headers: { ...req.headers, 'accept-encoding': 'identity' } }, (from) => {
    const page = (from.headers['content-type'] ?? '').startsWith('text/html');
    const headers = { ...from.headers };
    if (page) delete headers['content-length'];
    res.writeHead(from.statusCode ?? 502, headers);
    if (!page) return from.pipe(res);
    let start = '';
    let added = false;
    from.setEncoding('utf8');
    from.on('data', (chunk) => {
      if (added) return res.write(chunk);
      start += chunk;
      const at = /<head[^>]*>/.exec(start);
      if (!at) return;
      const end = at.index + at[0].length;
      res.write(`${start.slice(0, end)}<script src="/__probe.js"></script>${start.slice(end)}`);
      added = true;
    });
    from.on('end', () => res.end(added ? '' : start));
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(up);
}).listen(3000, () => console.log('proxy on 3000'));
