import turnHandler from '../../api/turn.js';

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

  let parsedBody = {};
  if (event?.body) {
    const rawBody = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    if (typeof rawBody === 'string' && rawBody.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        return {
          statusCode: 400,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Security-Policy': CSP_HEADER,
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
            'X-Frame-Options': 'DENY',
            'Cache-Control': 'no-store',
          },
          body: JSON.stringify({ error: 'Invalid JSON request body.' }),
        };
      }
    }
  }

  const req = {
    method: event?.httpMethod || 'GET',
    headers: {
      ...incomingHeaders,
      'x-forwarded-for': clientIp,
    },
    socket: { remoteAddress: clientIp },
    body: parsedBody,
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

  await turnHandler(req, res);

  return {
    statusCode,
    headers,
    body,
  };
}
