import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const ALLOWED_HTML_PAGES = new Set([
  'index.html',
  'experiment_1_basic_separation_isolation_techniques_virtual_lab.html',
  'experiment2_aspirin_virtual_lab.html',
  'experiment3_acetanilide_virtual_lab.html',
  'experiment4_ethanol_virtual_lab.html',
  'experiment5_benzoic_acid_virtual_lab.html',
  'experiment6_benzocaine_virtual_lab.html',
  'experiment7_paracetamol_virtual_lab.html',
]);

app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true, service: 'nu-pharmacy-virtual-lab' });
});

app.use(
  express.static(path.join(__dirname, 'public'), {
    maxAge: '1h',
    dotfiles: 'ignore',
    setHeaders(res, filePath) {
      if (filePath.endsWith('sw.js')) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/:page', (req, res, next) => {
  const page = req.params.page;
  if (!ALLOWED_HTML_PAGES.has(page)) {
    return next();
  }
  res.setHeader('Cache-Control', 'no-cache');
  return res.sendFile(path.join(__dirname, page));
});

app.use((_req, res) => {
  res.status(404).send('Not Found');
});

app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
});
