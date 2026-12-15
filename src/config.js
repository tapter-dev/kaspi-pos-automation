import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export const PORT = process.env.PORT || 3000;

// ─── Per-account storage ───
// Each Kaspi account (cashier) gets its own ECDSA keypair and device identity, so several accounts can be
// logged in from one server without evicting each other. Layout:
//   accounts/<accountId>/keypair.json   — ECDSA P-256 keypair (signs X-Sign / finish payload)
//   accounts/<accountId>/device.json    — deviceId, installId, pinHash
//   accounts/<accountId>/ecdh-keypair.json — last ECDH key (vtoken activation)
// accountId is the 10-digit phone number, or "default" for clients that do not send one.

export const ACCOUNTS_DIR = path.resolve(ROOT_DIR, process.env.ACCOUNTS_DIR || 'accounts');
export const DEFAULT_ACCOUNT_ID = 'default';

const ACCOUNT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const isValidAccountId = (id) => typeof id === 'string' && ACCOUNT_ID_RE.test(id);

export const accountDir = (accountId) => {
  if (!isValidAccountId(accountId)) throw new Error(`Invalid accountId: ${accountId}`);
  return path.join(ACCOUNTS_DIR, accountId);
};

const writeSecretFile = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
};

export const generateKeypairData = () => {
  const kp = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return {
    privateKey: kp.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
    publicKey: kp.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
  };
};

export const generateDeviceData = () => ({
  deviceId: crypto.randomUUID().toUpperCase(),
  installId: crypto.randomUUID().toUpperCase(),
  pinHash: crypto.createHash('md5').update(crypto.randomBytes(16)).digest('hex'),
});

const loadOrCreate = (file, generate, label, accountId) => {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const data = generate();
  writeSecretFile(file, data);
  console.log(`[${accountId}] Generated new ${label} → ${path.relative(ROOT_DIR, file)}`);
  return data;
};

// One-time migration: pre-multi-account installs kept keypair.json / device.json in the project root.
// Move them into accounts/default/ so existing sessions (sent without X-Account-ID) keep working.
const migrateLegacyFiles = () => {
  const dir = path.join(ACCOUNTS_DIR, DEFAULT_ACCOUNT_ID);
  for (const name of ['keypair.json', 'device.json', 'ecdh-keypair.json']) {
    const legacy = path.join(ROOT_DIR, name);
    const target = path.join(dir, name);
    if (fs.existsSync(legacy) && !fs.existsSync(target)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.renameSync(legacy, target);
      console.log(`Migrated ${name} → ${path.relative(ROOT_DIR, target)}`);
    }
  }
};

let migrated = false;
const accounts = new Map();

/**
 * Returns the signing keys and device identity of an account, creating them on first use.
 * @returns {{ id: string, dir: string, ecKeyPair: { privateKey: crypto.KeyObject, publicKey: crypto.KeyObject }, device: object }}
 */
export const getAccount = (accountId = DEFAULT_ACCOUNT_ID) => {
  const id = accountId || DEFAULT_ACCOUNT_ID;
  const cached = accounts.get(id);
  if (cached) return cached;

  const dir = accountDir(id);
  if (!migrated) {
    migrateLegacyFiles();
    migrated = true;
  }

  const kp = loadOrCreate(path.join(dir, 'keypair.json'), generateKeypairData, 'ECDSA keypair', id);
  const ecKeyPair = {
    privateKey: crypto.createPrivateKey({ key: Buffer.from(kp.privateKey, 'base64'), format: 'der', type: 'pkcs8' }),
    publicKey: crypto.createPublicKey({ key: Buffer.from(kp.publicKey, 'base64'), format: 'der', type: 'spki' }),
  };

  const { deviceId, installId, pinHash } = loadOrCreate(
    path.join(dir, 'device.json'),
    generateDeviceData,
    'device identity',
    id,
  );

  // Uncompressed EC public key point (base64)
  const pubKeyDer = ecKeyPair.publicKey.export({ type: 'spki', format: 'der' });
  const pk = pubKeyDer.subarray(pubKeyDer.length - 65).toString('base64');

  const account = {
    id,
    dir,
    ecKeyPair,
    device: {
      deviceId,
      installId,
      pk,
      pkTag: crypto.createHash('md5').update(pk).digest('hex'),
      pinHash,
      x509: pubKeyDer.toString('base64'),
    },
  };
  accounts.set(id, account);
  console.log(`[${id}] Loaded account (deviceId ${deviceId})`);
  return account;
};

/** Drop the cached keys of an account (e.g. after regenerating its files). */
export const forgetAccount = (accountId) => accounts.delete(accountId || DEFAULT_ACCOUNT_ID);

/** Account ids that have a folder on disk. */
export const listAccounts = () =>
  fs.existsSync(ACCOUNTS_DIR)
    ? fs
        .readdirSync(ACCOUNTS_DIR, { withFileTypes: true })
        .filter((e) => e.isDirectory() && isValidAccountId(e.name))
        .map((e) => e.name)
    : [];

// ─── Kaspi Base URLs ───

export const KASPI_ENTRANCE_URL = 'https://entrance-pay.kaspi.kz';
export const KASPI_MTOKEN_URL = 'https://mtoken.kaspi.kz';
export const KASPI_QRPAY_URL = 'https://qrpay.kaspi.kz';

// ─── App version & device constants ───
// Defaults match a known-good Kaspi Pay client. Override via .env if needed.
// ⚠️ The Kaspi API validates these parameters. Kaspi raises the minimum app version periodically; when it does,
// login fails at the phone step with view.onOpenAlarm.error.code = "OldVersionToUpdate" ("Обновите приложение,
// чтобы войти") for EVERY cashier. Fix: set APP_VERSION/APP_BUILD to the current Kaspi Pay iOS release (App Store
// version + its iOS build number) and restart. Kaspi moved to date-based versions after 4.116 (26.0907, 26.0914, …).
export const APP = {
  version: process.env.APP_VERSION || '26.1029',
  build: process.env.APP_BUILD || '1128',
  platform: process.env.APP_PLATFORM || 'iOS',
  platformVer: process.env.APP_PLATFORM_VER || '18.4',
  locale: process.env.APP_LOCALE || 'ru-RU',
  model: process.env.APP_MODEL || 'iPhone16,2',
  brand: process.env.APP_BRAND || 'Apple',
  deviceName: process.env.APP_DEVICE_NAME || 'iPhone',
  screenW: process.env.APP_SCREEN_W || '430.0',
  screenH: process.env.APP_SCREEN_H || '932.0',
  cfNetwork: process.env.APP_CFNETWORK || 'CFNetwork/3826.400.120',
  darwin: process.env.APP_DARWIN || 'Darwin/24.4.0',
};

export const UA_NATIVE = `Kaspi%20Pay/${APP.build} ${APP.cfNetwork} ${APP.darwin}`;
export const UA_BROWSER = `Mozilla/5.0 (iPhone; CPU iPhone OS ${APP.platformVer.replace('.', '_')} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`;

export const ENTRANCE_HEADERS_BASE = {
  Accept: 'application/json, text/plain, */*',
  'Content-Type': 'application/json',
  'Accept-Language': 'ru',
  'Accept-Encoding': 'gzip, deflate, br',
  Origin: KASPI_ENTRANCE_URL,
  'Sec-Fetch-Site': 'same-origin',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Dest': 'empty',
  'User-Agent': UA_BROWSER,
};

export { ROOT_DIR };
