import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import { loadEnv } from 'vite';

function ensureServerEnv(mode = 'development') {
  const loaded = loadEnv(mode, process.cwd(), '');
  for (const [key, value] of Object.entries(loaded)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

function sendJson(nodeRes, status, body) {
  if (nodeRes.writableEnded) return;
  nodeRes.statusCode = status;
  nodeRes.setHeader('Content-Type', 'application/json; charset=utf-8');
  nodeRes.end(JSON.stringify(body));
}

function createVercelRes(nodeRes) {
  let statusCode = 200;
  const res = {
    setHeader(name, value) {
      nodeRes.setHeader(name, value);
      return res;
    },
    status(code) {
      statusCode = code;
      return res;
    },
    json(body) {
      sendJson(nodeRes, statusCode, body);
      return res;
    },
    end(body) {
      if (nodeRes.writableEnded) return res;
      nodeRes.statusCode = statusCode;
      nodeRes.end(body ?? '');
      return res;
    },
    send(body) {
      if (typeof body === 'object') return res.json(body);
      return res.end(body);
    },
  };
  return res;
}

function readRaw(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, nodeRes) {
  ensureServerEnv(process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const url = new URL(req.url || '/api', 'http://localhost');
  const route = url.pathname.replace(/^\/api\//, '').replace(/\.js$/, '').split('/').filter(Boolean)[0];
  if (!route || route.startsWith('_') || route === 'db-client' || route === 'db-wake') {
    sendJson(nodeRes, 404, { error: 'Not found' });
    return;
  }
  const file = path.resolve(process.cwd(), 'api', `${route}.js`);
  if (!fs.existsSync(file)) {
    sendJson(nodeRes, 404, { error: 'Not found' });
    return;
  }
  const query = {};
  url.searchParams.forEach((value, key) => { query[key] = value; });
  let body = {};
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    const raw = await readRaw(req);
    if (raw) {
      try { body = JSON.parse(raw); } catch { body = {}; }
    }
  }
  const vercelReq = {
    method: req.method,
    headers: req.headers,
    query,
    body,
    url: req.url,
  };
  const vercelRes = createVercelRes(nodeRes);
  const mod = await import(`${pathToFileURL(file).href}?t=${fs.statSync(file).mtimeMs}`);
  const handler = mod.default;
  if (typeof handler !== 'function') {
    sendJson(nodeRes, 500, { error: 'API route has no handler' });
    return;
  }
  await handler(vercelReq, vercelRes);
  if (!nodeRes.writableEnded) sendJson(nodeRes, 500, { error: 'API route did not respond' });
}

export function apiDevPlugin() {
  const middleware = async (req, res, next) => {
    const pathname = (req.url || '').split('?')[0];
    if (!pathname.startsWith('/api/')) return next();
    try {
      await handleApi(req, res);
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'API error' });
    }
  };
  return {
    name: 'boww-api-dev',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}
