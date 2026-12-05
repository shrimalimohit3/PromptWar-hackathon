import crypto from 'node:crypto';

const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

export class StateTokenError extends Error {
  constructor(message = 'Invalid or expired session state.') {
    super(message);
    this.name = 'StateTokenError';
    this.statusCode = 401;
  }
}

function resolveSecret(explicitSecret) {
  if (typeof explicitSecret === 'string' && explicitSecret.length > 0) {
    return explicitSecret;
  }
  if (typeof process.env.STATE_SECRET === 'string' && process.env.STATE_SECRET.length > 0) {
    return process.env.STATE_SECRET;
  }
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProd) {
    throw new Error('STATE_SECRET environment variable must be configured in production.');
  }
  return EPHEMERAL_DEV_SECRET;
}

function toBase64Url(input) {
  return Buffer.from(input).toString('base64url');
}

function fromBase64Url(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function computeSignature(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

function isValidStateShape(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return false;
  }
  if (!Number.isInteger(state.turn) || state.turn < 0 || state.turn > 3) {
    return false;
  }
  if (!Number.isInteger(state.hintsGiven) || state.hintsGiven < 0 || state.hintsGiven > 2) {
    return false;
  }
  if (typeof state.clarificationUsed !== 'boolean') {
    return false;
  }
  if (state.maxHints !== 1 && state.maxHints !== 2) {
    return false;
  }
  if (state.status !== 'active' && state.status !== 'completed') {
    return false;
  }
  if (!Array.isArray(state.history)) {
    return false;
  }
  if (!state.correctnessSoFar || typeof state.correctnessSoFar !== 'object') {
    return false;
  }
  const keys = [
    'initial_low_high_correct',
    'mid_sequence_correct',
    'low_high_updates_correct',
    'final_index_correct',
    'middle_count_correct',
  ];
  for (const key of keys) {
    if (typeof state.correctnessSoFar[key] !== 'boolean') {
      return false;
    }
  }
  if (!Array.isArray(state.gapNotes)) {
    return false;
  }
  return true;
}

export function signStateToken(state, options = {}) {
  const secret = resolveSecret(options.secret);
  const ttlMs = typeof options.ttlMs === 'number' ? options.ttlMs : DEFAULT_TTL_MS;
  const now = typeof options.now === 'number' ? options.now : Date.now();

  if (!isValidStateShape(state)) {
    throw new StateTokenError('Cannot sign invalid run state.');
  }

  const payload = {
    state,
    exp: now + ttlMs,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const sig = computeSignature(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifyStateToken(token, options = {}) {
  if (typeof token !== 'string' || !token.includes('.')) {
    throw new StateTokenError();
  }

  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new StateTokenError();
  }

  const [payloadB64, providedSig] = parts;
  const secret = resolveSecret(options.secret);
  const expectedSig = computeSignature(payloadB64, secret);

  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) {
    throw new StateTokenError();
  }
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    throw new StateTokenError();
  }

  let parsed;
  try {
    parsed = JSON.parse(fromBase64Url(payloadB64));
  } catch {
    throw new StateTokenError();
  }

  const now = typeof options.now === 'number' ? options.now : Date.now();
  if (!parsed || typeof parsed.exp !== 'number' || now > parsed.exp) {
    throw new StateTokenError('Session has expired. Please start a new run.');
  }

  if (!isValidStateShape(parsed.state)) {
    throw new StateTokenError();
  }

  return parsed.state;
}
