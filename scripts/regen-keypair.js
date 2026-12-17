#!/usr/bin/env node
// Usage: npm run regen:keypair -- <accountId|phone>
import fs from 'fs';
import path from 'path';
import { accountDir, generateKeypairData } from '../src/config.js';
import { resolveAccountId } from '../src/session.js';

const accountId = resolveAccountId(process.argv[2]);
if (!accountId) {
  console.error(`Usage: npm run regen:keypair -- <accountId|phone>${process.argv[2] ? ` (invalid: ${process.argv[2]})` : ''}`);
  process.exit(1);
}

const dir = accountDir(accountId);
const FILE = path.join(dir, 'keypair.json');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

if (fs.existsSync(FILE)) {
  fs.renameSync(FILE, `${FILE}.bak`);
  console.log(`Backed up old keypair → ${path.relative(process.cwd(), FILE)}.bak`);
}

fs.writeFileSync(FILE, JSON.stringify(generateKeypairData(), null, 2), { mode: 0o600 });
console.log(`[${accountId}] Generated new ECDSA keypair → ${path.relative(process.cwd(), FILE)}`);
console.log('⚠️  Re-authentication (SMS) of this account required after keypair change. Restart the server.');
