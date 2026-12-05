import sessionHandler from '../../api/session.js';

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

function makeBaseHeaders() {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Security-Policy': CSP_HEADER,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-store',
  };
}

function getMissingEnvVar() {
  if (!process.env.STATE_SECRET) return 'STATE_SECRET';
  if (!process.env.GEMINI_API_KEY) return 'GEMINI_API_KEY';
  return null;
}

export async function handler(event) {
  try {
    const missing = getMissingEnvVar();
    if (missing) {
      console.error(`Missing required environment variable: ${missing}`);
      return {
        statusCode: 500,
        headers: makeBaseHeaders(),
        body: JSON.stringify({ error: 'Server configuration error.' }),
      };
    }

    const incomingHeaders = Object.fromEntries(
      Object.entries(event?.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    );
    const clientIp =
      incomingHeaders['x-nf-client-connection-ip'] ||
      incomingHeaders['x-forwarded-for']?.split(',')[0]?.trim() ||
      'unknown';

    const req = {
      method: event?.httpMethod || 'GET',
      headers: {
        ...incomingHeaders,
        'x-forwarded-for': clientIp,
      },
      socket: { remoteAddress: clientIp },
      body: {},
    };

    let statusCode = 200;
    const headers = makeBaseHeaders();
    let body = '';

    const res = {
      setHeader(name, value) {
        headers[name] =
          name.toLowerCase() === 'content-security-policy' ? CSP_HEADER : value;
      },
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        headers['Content-Type'] = 'application/json; charset=utf-8';
        body = JSON.stringify(payload);
        return this;
      },
      end(chunk = '') {
        body = typeof chunk === 'string' ? chunk : String(chunk);
        return this;
      },
    };

    await sessionHandler(req, res);

    return {
      statusCode,
      headers,
      body,
    };
  } catch {
    return {
      statusCode: 500,
      headers: makeBaseHeaders(),
      body: JSON.stringify({ error: 'Server error' }),
    };
  }
}
