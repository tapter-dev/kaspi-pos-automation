import { DEFAULT_ACCOUNT_ID, isValidAccountId, getAccount } from './config.js';
import { normalizePhone } from './phone.js';

const SESSION_FIELDS = [
  'accountId',
  'processId',
  'userToken',
  'tokenSN',
  'tokenSnMac',
  'qrPayTokenSnMac',
  'profileId',
  'phoneNumber',
  'orgName',
  'userId',
  'organizationId',
  'organizationIdn',
  'organizationKbe',
  'empId',
  'accessLevelType',
  'isCashier',
  'payerType',
  'categoryName',
  'possiblePaymentMethods',
  'showFakeCard',
];

export const createEmptySession = (accountId = null) => ({
  ...Object.fromEntries(SESSION_FIELDS.map((k) => [k, null])),
  accountId,
});

export const sessionFields = () => [...SESSION_FIELDS];

export const applyOrgContext = (session, data) => {
  const cur = data.Current || {};
  session.profileId = cur.ProfileId || session.profileId;
  session.orgName = cur.OrganizationName || session.orgName;
  session.organizationId = cur.OrganizationId || session.organizationId;
  session.organizationIdn = cur.OrganizationIdn || session.organizationIdn;
  session.organizationKbe = cur.OrganizationKbe || session.organizationKbe;
  session.empId = cur.EmpId || session.empId;
  session.accessLevelType = cur.AccessLevelType ?? session.accessLevelType;
  session.isCashier = cur.IsCashier ?? session.isCashier;
  session.payerType = cur.PayerType || session.payerType;
  session.categoryName = cur.CategoryName || session.categoryName;
  session.possiblePaymentMethods = cur.PossiblePaymentMethods || session.possiblePaymentMethods;
  session.showFakeCard = cur.ShowFakeCard ?? session.showFakeCard;
  session.userId = data.UserId || session.userId;
  session.phoneNumber = data.PhoneNumber || session.phoneNumber;
};

// ─── Accounts ───

/**
 * Turns client input into an account id: a phone number (any format) becomes its 10 digits,
 * an explicit id is kept as is, nothing → "default". Returns null if the input is not usable.
 */
export const resolveAccountId = (input) => {
  if (input == null || input === '') return DEFAULT_ACCOUNT_ID;
  const raw = String(input).trim();
  const phone = normalizePhone(raw);
  if (/^[\d\s()+-]+$/.test(raw) && phone.length === 10) return phone;
  return isValidAccountId(raw) ? raw : null;
};

/** Keys and device identity of the account the session belongs to. */
export const sessionAccount = (session) => getAccount(session?.accountId || DEFAULT_ACCOUNT_ID);

/**
 * Session data sent by the client in headers after auth (stateless).
 * X-Account-ID selects whose keypair/device signs requests; absent → "default".
 */
export const sessionFromHeaders = (req) => ({
  accountId: resolveAccountId(req.headers['x-account-id']),
  tokenSN: req.headers['x-token-sn'] || null,
  profileId: req.headers['x-profile-id'] || null,
  vtokenSecret: req.headers['x-vtoken-secret'] || null,
});
