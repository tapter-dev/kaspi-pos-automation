import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

process.env.TOKEN_SECRET_KEY = 'a'.repeat(64);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaspi-proxy-test-'));
process.env.ACCOUNTS_DIR = tmpDir;

const { HttpsProxyAgent } = await import('https-proxy-agent');
const { SocksProxyAgent } = await import('socks-proxy-agent');
const { normalizeProxyUrl, maskProxyUrl, getAccountProxy, setAccountProxy, clearAccountProxy, proxyAgentFor } =
  await import('../src/proxy.js');

describe('normalizeProxyUrl', () => {
  it('accepts http, https and socks URLs', () => {
    assert.equal(normalizeProxyUrl('http://1.2.3.4:8080'), 'http://1.2.3.4:8080');
    assert.equal(normalizeProxyUrl(' https://proxy.example:443/ '), 'https://proxy.example');
    assert.equal(normalizeProxyUrl('socks5://u:p@host:1080'), 'socks5://u:p@host:1080');
    assert.equal(normalizeProxyUrl('socks5h://host:1080'), 'socks5h://host:1080');
  });

  it('keeps percent-encoded credentials', () => {
    assert.equal(normalizeProxyUrl('http://user:p%40ss@host:3128'), 'http://user:p%40ss@host:3128');
  });

  it('rejects bad input', () => {
    assert.throws(() => normalizeProxyUrl(''), /non-empty/);
    assert.throws(() => normalizeProxyUrl(42), /non-empty/);
    assert.throws(() => normalizeProxyUrl('host:8080'), /scheme|Invalid/);
    assert.throws(() => normalizeProxyUrl('ftp://host:21'), /Unsupported/);
    assert.throws(() => normalizeProxyUrl('socks5://host'), /port/);
    assert.throws(() => normalizeProxyUrl('http://host:8080/path'), /path/);
  });
});

describe('maskProxyUrl', () => {
  it('hides the password', () => {
    assert.equal(maskProxyUrl('socks5://user:secret@host:1080'), 'socks5://user:***@host:1080');
    assert.equal(maskProxyUrl('http://host:8080'), 'http://host:8080');
    assert.equal(maskProxyUrl(null), null);
  });
});

describe('account proxy storage', () => {
  before(() => fs.mkdirSync(tmpDir, { recursive: true }));
  after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  it('returns null when none is set', () => {
    assert.equal(getAccountProxy('7000000001'), null);
    assert.equal(proxyAgentFor('7000000001'), undefined);
  });

  it('saves, reads and clears a proxy', () => {
    setAccountProxy('7000000002', 'http://u:p@host:3128');
    assert.equal(getAccountProxy('7000000002'), 'http://u:p@host:3128');
    const file = path.join(tmpDir, '7000000002', 'proxy.json');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(clearAccountProxy('7000000002'), true);
    assert.equal(getAccountProxy('7000000002'), null);
    assert.equal(clearAccountProxy('7000000002'), false);
  });

  it('builds the right agent and reuses it', () => {
    setAccountProxy('7000000003', 'socks5://host:1080');
    setAccountProxy('7000000004', 'http://host:3128');
    const socks = proxyAgentFor('7000000003');
    assert.ok(socks instanceof SocksProxyAgent);
    assert.equal(proxyAgentFor('7000000003'), socks);
    assert.ok(proxyAgentFor('7000000004') instanceof HttpsProxyAgent);
  });

  it('ignores invalid account ids', () => {
    assert.equal(getAccountProxy('../etc'), null);
  });
});
