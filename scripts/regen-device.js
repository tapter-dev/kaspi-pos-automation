#!/usr/bin/env node
// Usage: npm run regen:device -- <accountId|phone>
import fs from 'fs';
import path from 'path';
import { accountDir, generateDeviceData } from '../src/config.js';
import { resolveAccountId } from '../src/session.js';

const accountId = resolveAccountId(process.argv[2]);
if (!accountId) {
  console.error(`Usage: npm run regen:device -- <accountId|phone>${process.argv[2] ? ` (invalid: ${process.argv[2]})` : ''}`);
  process.exit(1);
}

const dir = accountDir(accountId);
const FILE = path.join(dir, 'device.json');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

if (fs.existsSync(FILE)) {
  fs.renameSync(FILE, `${FILE}.bak`);
  console.log(`Backed up old device → ${path.relative(process.cwd(), FILE)}.bak`);
}

const device = generateDeviceData();
fs.writeFileSync(FILE, JSON.stringify(device, null, 2), { mode: 0o600 });
console.log(`[${accountId}] Generated new device identity → ${path.relative(process.cwd(), FILE)}`);
console.log(`  deviceId:  ${device.deviceId}`);
console.log(`  installId: ${device.installId}`);
console.log(`  pinHash:   ${device.pinHash}`);
console.log('⚠️  Re-authentication (SMS) of this account required after device change. Restart the server.');
