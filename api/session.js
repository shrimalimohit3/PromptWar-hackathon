import { getPublicConceptCard } from '../lib/conceptCard.js';
import { createInitialState, getPublicState } from '../lib/engine.js';
import { checkRateLimit, sendJson } from '../lib/httpUtils.js';
import { signStateToken } from '../lib/stateToken.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  const rate = checkRateLimit(req);
  if (!rate.allowed) {
    return sendJson(res, 429, { error: 'Too many requests. Please wait a moment and try again.' });
  }

  try {
    const initialState = createInitialState();
    const signedStateToken = signStateToken(initialState);

    return sendJson(res, 200, {
      publicState: getPublicState(initialState, null),
      conceptCard: getPublicConceptCard(),
      signedStateToken,
    });
  } catch {
    return sendJson(res, 500, { error: 'Unable to start a new tutoring session.' });
  }
}
