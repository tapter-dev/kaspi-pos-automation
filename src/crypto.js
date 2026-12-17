import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const ECDH_FILE_NAME = 'ecdh-keypair.json';

// ─── ECDH ───

const vtokenSuite = 'OCRA-1:HOTP-SHA256-6:QH64-T1M';

// ─── AES-256-GCM encryption for vtokenSecret ───

if (!process.env.TOKEN_SECRET_KEY) {
  console.error('FATAL: TOKEN_SECRET_KEY environment variable is not set.');
  console.error('Generate one with: echo "TOKEN_SECRET_KEY=$(openssl rand -hex 32)" > .env');
  process.exit(1);
}
const ENCRYPTION_KEY = Buffer.from(process.env.TOKEN_SECRET_KEY, 'hex');

export const encryptSecret = (secretBuffer) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(secretBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64');
};

export const decryptSecret = (tokenB64) => {
  const buf = Buffer.from(tokenB64, 'base64');
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const encrypted = buf.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', ENCRYPTION_KEY, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
};

// The ECDH keypair belongs to one auth flow: generateECDH() returns it and the caller hands it back to
// completeECDH(), so concurrent logins of different accounts never share a key. A copy is saved in the
// account's folder so a later refresh (SignInLite) can reuse it via completeECDHWithSaved().

const deriveSecret = (privateKey, serverX509B64) => {
  const serverPubKey = crypto.createPublicKey({
    key: Buffer.from(serverX509B64, 'base64'),
    format: 'der',
    type: 'spki',
  });
  return crypto.diffieHellman({privateKey, publicKey: serverPubKey});
};

/** @param {{dir: string}} account  @returns {{keyPair: crypto.KeyPairKeyObjectResult, x509: string}} */
export const generateECDH = (account) => {
  const keyPair = crypto.generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const spki = keyPair.publicKey.export({type: 'spki', format: 'der'});
  const saved = {
    privateKey: keyPair.privateKey.export({type: 'pkcs8', format: 'der'}).toString('base64'),
    publicKey: spki.toString('base64'),
  };
  fs.mkdirSync(account.dir, {recursive: true, mode: 0o700});
  fs.writeFileSync(path.join(account.dir, ECDH_FILE_NAME), JSON.stringify(saved, null, 2), {mode: 0o600});
  return {keyPair, x509: spki.toString('base64')};
};

export const completeECDH = (keyPair, serverX509B64) => {
  if (!keyPair) throw new Error('No ECDH keypair generated');
  const secret = deriveSecret(keyPair.privateKey, serverX509B64);
  console.log('ECDH shared secret derived, length:', secret.length);
  return secret;
};

export const completeECDHWithSaved = (account, serverX509B64) => {
  const file = path.join(account.dir, ECDH_FILE_NAME);
  if (!fs.existsSync(file)) throw new Error(`No saved ECDH keypair for account ${account.id}`);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const privateKey = crypto.createPrivateKey({
    key: Buffer.from(saved.privateKey, 'base64'),
    format: 'der',
    type: 'pkcs8',
  });
  const secret = deriveSecret(privateKey, serverX509B64);
  console.log('ECDH (saved key) shared secret derived, length:', secret.length);
  return secret;
};

// ─── Helpers ───

const hexToBytes = (hex) => {
  const bytes = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.substring(i, i + 2), 16));
  }
  return Buffer.from(bytes);
};

// ─── OCRA-1 TOTP (matches Kaspi vtoken) ───

export const computeTokenSnMac = (tokenSN, secret) => {
  if (!secret) return '000000';

  const timeStep = BigInt(Date.now()) / BigInt(30000);
  const timeHex = timeStep.toString(16);

  const qHex = Buffer.from(tokenSN || '00000000')
    .toString('hex')
    .substring(0, 64);

  const suiteBytes = Buffer.from(vtokenSuite);
  const separator = Buffer.from([0x00]);

  const qPadded = qHex.padEnd(256, '0');
  const qBytes = hexToBytes(qPadded);

  const tPadded = timeHex.padStart(16, '0');
  const tBytes = hexToBytes(tPadded);

  const dataBuffer = Buffer.concat([suiteBytes, separator, qBytes, tBytes]);

  const hash = crypto.createHmac('sha256', secret).update(dataBuffer).digest();

  // Dynamic truncation (RFC 4226)
  const offset = hash[hash.length - 1] & 0x0f;
  const binCode =
    ((hash[offset] & 0x7f) << 24) |
    ((hash[offset + 1] & 0xff) << 16) |
    ((hash[offset + 2] & 0xff) << 8) |
    (hash[offset + 3] & 0xff);

  return (binCode % 1000000).toString().padStart(6, '0');
};

// ─── ECDSA signing ───

// privateKey — the account's ECDSA key (getAccount(id).ecKeyPair.privateKey)
export const ecSign = (data, privateKey) => {
  const sign = crypto.createSign('SHA256');
  sign.update(data);
  sign.end();
  return sign.sign(privateKey).toString('base64');
};

export const signDataPayload = (dataB64, privateKey) => ecSign(dataB64, privateKey);

export const computeXSU = (url) => crypto.createHash('md5').update(url.toLowerCase()).digest('hex');

export const computeXSign = (url, headers, xshList, body, privateKey) => {
  const keys = xshList.split(',');
  const lines = [];
  for (const name of keys) {
    if (name === 'url') {
      lines.push('url:' + url.toLowerCase());
    } else {
      lines.push(name.toLowerCase() + ':' + (headers[name] || ''));
    }
  }
  let signText = lines.join('\n');
  if (body) {
    signText += '\n' + body;
  }
  const hash = crypto.createHash('sha256').update(signText, 'utf8').digest();
  return ecSign(hash, privateKey);
};
