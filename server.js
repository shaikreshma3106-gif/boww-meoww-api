import path from 'path';
import fs from 'fs';
import { pathToFileURL } from 'url';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

function makeVercelRes(nodeRes) {
  let statusCode = 200;
  return {
    setHeader(n, v) { nodeRes.setHeader(n, v); return this; },
    status(c) { statusCode = c; return this; },
    json(b) { if (!nodeRes.headersSent) nodeRes.status(statusCode).json(b); return this; },
    end(b) { if (!nodeRes.headersSent) nodeRes.status(statusCode).send(b ?? ''); return this; },
    send(b) { return typeof b === 'object' ? this.json(b) : this.end(b); },
  };
}

async function handleApi(req, nodeRes) {
  const route = (req.url || '').split('?')[0].replace(/^\/(api\/)?/, '').replace(/\.js$/, '').split('/').filter(Boolean)[0];
  if (!route || route.startsWith('_')) return nodeRes.status(404).json({ error: 'Not found' });
  const file = path.resolve(process.cwd(), 'api', `${route}.js`);
  if (!fs.existsSync(file)) return nodeRes.status(404).json({ error: 'Not found' });
  const u = new URL(req.url, 'http://localhost');
  const query = {}; u.searchParams.forEach((v, k) => query[k] = v);
  const vercelReq = { method: req.method, headers: req.headers, query, body: req.body || {}, url: req.url };
  try {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.default !== 'function') return nodeRes.status(500).json({ error: 'No handler' });
    await mod.default(vercelReq, makeVercelRes(nodeRes));
    if (!nodeRes.headersSent) nodeRes.status(500).json({ error: 'No response' });
  } catch (err) {
    console.error('API error:', err);
    if (!nodeRes.headersSent) nodeRes.status(500).json({ error: err.message });
  }
}

app.get('/', (_req, res) => res.json({ ok: true }));
app.use('/api', handleApi);
app.listen(process.env.PORT || 3000, () => console.log('API up'));