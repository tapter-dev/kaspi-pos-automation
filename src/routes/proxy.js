import { Router } from 'express';
import fetch from 'node-fetch';
import { KASPI_ENTRANCE_URL } from '../config.js';
import {
  clearAccountProxy,
  createProxyAgent,
  getAccountProxy,
  maskProxyUrl,
  normalizeProxyUrl,
  setAccountProxy,
} from '../proxy.js';
import { resolveAccountId } from '../session.js';

const router = Router();

// Every route acts on the account from the X-Account-ID header
router.use((req, res, next) => {
  const accountId = resolveAccountId(req.headers['x-account-id']);
  if (!accountId) return res.status(400).json({ error: 'Missing or invalid X-Account-ID header.' });
  req.accountId = accountId;
  next();
});

// ─── Current proxy (password masked) ───

router.get('/', (req, res) => {
  const url = getAccountProxy(req.accountId);
  res.json({ accountId: req.accountId, enabled: !!url, proxy: maskProxyUrl(url) });
});

// ─── Set proxy: { proxy: "socks5://user:pass@host:port" } ───

router.put('/', (req, res) => {
  const { proxy } = req.body || {};
  try {
    const url = setAccountProxy(req.accountId, proxy);
    res.json({ success: true, accountId: req.accountId, proxy: maskProxyUrl(url) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ─── Remove proxy (direct connection) ───

router.delete('/', (req, res) => {
  try {
    const removed = clearAccountProxy(req.accountId);
    res.json({ success: true, accountId: req.accountId, removed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Check that Kaspi is reachable through a proxy ───
// Body { proxy } tests that URL without saving it; empty body tests the account's saved proxy.

router.post('/test', async (req, res) => {
  let url;
  try {
    url = req.body?.proxy ? normalizeProxyUrl(req.body.proxy) : getAccountProxy(req.accountId);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  if (!url) return res.status(400).json({ error: 'No proxy set for this account and none given in body.' });

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(KASPI_ENTRANCE_URL, {
      method: 'HEAD',
      agent: createProxyAgent(url),
      signal: controller.signal,
    });
    res.json({ ok: true, proxy: maskProxyUrl(url), status: resp.status, latencyMs: Date.now() - started });
  } catch (err) {
    res.status(502).json({
      ok: false,
      proxy: maskProxyUrl(url),
      error: err.name === 'AbortError' ? 'Timed out after 15 s' : err.message,
    });
  } finally {
    clearTimeout(timer);
  }
});

export default router;
