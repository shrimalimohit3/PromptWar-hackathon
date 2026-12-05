import sessionHandler from '../../api/session.js';

const CSP_HEADER =
  "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

export async function handler(event) {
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
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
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
}
