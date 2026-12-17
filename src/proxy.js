import fs from 'fs';
import path from 'path';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { SocksProxyAgent } from 'socks-proxy-agent';
import { accountDir, isValidAccountId } from './config.js';

// ─── Per-account proxy ───
// Stored in accounts/<accountId>/proxy.json as { "url": "<scheme>://[user:pass@]host:port" }.
// All requests to Kaspi made on behalf of the account (login, invoices, QR, history, refunds, status polling)
// go through it. No file → direct connection. Logout deletes the account folder, the proxy included.

const SOCKS_PROTOCOLS = new Set(['socks:', 'socks4:', 'socks4a:', 'socks5:', 'socks5h:']);
const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

const proxyFile = (accountId) => path.join(accountDir(accountId), 'proxy.json');

/**
 * Validates and normalizes a proxy URL. Throws on an unusable value.
 * Accepts http, https, socks, socks4, socks4a, socks5, socks5h.
 */
export const normalizeProxyUrl = (input) => {
  if (typeof input !== 'string' || !input.trim()) throw new Error('Proxy URL must be a non-empty string');
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Invalid proxy URL, expected <scheme>://[user:pass@]host:port');
  }
  if (!HTTP_PROTOCOLS.has(url.protocol) && !SOCKS_PROTOCOLS.has(url.protocol)) {
    throw new Error(
      `Unsupported proxy scheme "${url.protocol.slice(0, -1)}" (use http, https, socks4, socks5, socks5h)`,
    );
  }
  if (!url.hostname) throw new Error('Proxy URL has no host');
  // URL drops default ports (http:80, https:443); socks has no default, so it must be explicit
  if (!url.port && !HTTP_PROTOCOLS.has(url.protocol)) throw new Error('Proxy URL must include a port');
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new Error('Proxy URL must not contain a path, query or fragment');
  }
  return `${url.protocol}//${url.username ? `${url.username}${url.password ? `:${url.password}` : ''}@` : ''}${url.host}`;
};

/** Proxy URL with the password hidden, for logs and API responses. */
export const maskProxyUrl = (proxyUrl) => {
  if (!proxyUrl) return null;
  try {
    const url = new URL(proxyUrl);
    if (url.password) url.password = '***';
    return `${url.protocol}//${url.username ? `${url.username}${url.password ? `:${url.password}` : ''}@` : ''}${url.host}`;
  } catch {
    return '[invalid]';
  }
};

/** The account's proxy URL, or null for a direct connection. */
export const getAccountProxy = (accountId) => {
  if (!isValidAccountId(accountId)) return null;
  const file = proxyFile(accountId);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')).url || null;
  } catch (err) {
    console.error(`[${accountId}] Unreadable proxy.json, ignoring: ${err.message}`);
    return null;
  }
};

/** Saves the account's proxy (validated) and returns the normalized URL. */
export const setAccountProxy = (accountId, input) => {
  const url = normalizeProxyUrl(input);
  const file = proxyFile(accountId);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify({ url }, null, 2), { mode: 0o600 });
  console.log(`[${accountId}] Proxy set → ${maskProxyUrl(url)}`);
  return url;
};

/** Removes the account's proxy. Returns true if one was set. */
export const clearAccountProxy = (accountId) => {
  const file = proxyFile(accountId);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file, { force: true });
  console.log(`[${accountId}] Proxy removed`);
  return true;
};

// One agent per proxy URL (keeps connections alive, shared by accounts on the same proxy)
const agents = new Map();

export const createProxyAgent = (proxyUrl) => {
  const protocol = new URL(proxyUrl).protocol;
  return SOCKS_PROTOCOLS.has(protocol) ? new SocksProxyAgent(proxyUrl) : new HttpsProxyAgent(proxyUrl);
};

/** http.Agent for the account's proxy, or undefined for a direct connection. */
export const proxyAgentFor = (accountId) => {
  const proxyUrl = getAccountProxy(accountId);
  if (!proxyUrl) return undefined;
  let agent = agents.get(proxyUrl);
  if (!agent) {
    agent = createProxyAgent(proxyUrl);
    agents.set(proxyUrl, agent);
  }
  return agent;
};
