import { runTurnPipeline } from '../lib/aiClient.js';
import {
  EngineError,
  MAX_TURNS,
  applyTurnToState,
  getPublicState,
} from '../lib/engine.js';
import { sanitizeInput } from '../lib/guards.js';
import { checkRateLimit, readJsonBody, sendJson } from '../lib/httpUtils.js';
import { StateTokenError, signStateToken, verifyStateToken } from '../lib/stateToken.js';

export function createTurnHandler({ generateFn = null } = {}) {
  return async function turnHandler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }

    const rate = checkRateLimit(req);
    if (!rate.allowed) {
      return sendJson(res, 429, {
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }

    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      return sendJson(res, 400, { error: bodyResult.error });
    }

    const { signedStateToken, action, message } = bodyResult.body;

    let state;
    try {
      state = verifyStateToken(signedStateToken);
    } catch (err) {
      const msg =
        err instanceof StateTokenError
          ? err.message
          : 'Invalid or expired session. Please start a new run.';
      return sendJson(res, 401, { error: msg });
    }

    if (state.status !== 'active' || state.turn >= MAX_TURNS) {
      return sendJson(res, 400, {
        error: 'This run has already ended. Please start a new run.',
      });
    }

    const isExplicitShowSolution = action === 'show_solution';
    let learnerText = '';
    let isEmpty = false;

    if (!isExplicitShowSolution) {
      const sanitized = sanitizeInput(message);
      if (!sanitized.ok) {
        return sendJson(res, 400, { error: sanitized.error });
      }
      learnerText = sanitized.text;
      isEmpty = sanitized.isEmpty;
    }

    try {
      const result = await runTurnPipeline({
        state,
        learnerText,
        isEmpty,
        isExplicitShowSolution,
        generateFn,
      });

      const recordedLearnerText = isExplicitShowSolution
        ? '[Show Solution]'
        : isEmpty
          ? '(empty message)'
          : learnerText;

      const nextState = applyTurnToState(state, {
        learnerText: recordedLearnerText,
        tutorMessage: result.tutorMessage,
        decision: result.decision,
        gapNote: result.gapNote,
      });

      const nextToken = signStateToken(nextState);

      const responsePayload = {
        publicState: getPublicState(nextState, result.decision.understandingLabel),
        tutorMessage: result.tutorMessage,
        messageType: result.decision.messageType,
        fallbackMode: result.fallbackMode,
        signedStateToken: nextToken,
      };

      if (result.solution) {
        responsePayload.solution = result.solution;
      }
      if (result.summary) {
        responsePayload.summary = result.summary;
      }

      return sendJson(res, 200, responsePayload);
    } catch (err) {
      if (err instanceof EngineError) {
        return sendJson(res, err.statusCode, { error: err.message });
      }
      return sendJson(res, 500, {
        error: 'Something went wrong while processing your turn. Please try again.',
      });
    }
  };
}

export default createTurnHandler();
