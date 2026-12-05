import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.js';
import { signStateToken, verifyStateToken, StateTokenError } from '../lib/stateToken.js';
import { createInitialState } from '../lib/engine.js';
import { checkOutputLeak, sanitizeInput } from '../lib/guards.js';
import { evaluateFallbackTurn } from '../lib/fallback.js';
import { resetRateLimitForTests } from '../lib/httpUtils.js';

function startTestServer(generateFn) {
  const app = createApp({ generateFn });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((res) => server.close(res)),
      });
    });
  });
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, data };
}

describe('Security, State Tokens, Output Guards, Schema Retry & Fallback', () => {
  beforeEach(() => {
    resetRateLimitForTests();
    process.env.STATE_SECRET = 'test-hmac-secret-for-security-tests';
    process.env.GEMINI_API_KEY = 'fake-key';
  });

  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  it('rejects tampered and expired state tokens', async () => {
    const state = createInitialState();
    const token = signStateToken(state, { secret: 'sec1', ttlMs: 1000, now: 10000 });
    assert.deepEqual(verifyStateToken(token, { secret: 'sec1', now: 10500 }), state);

    // Expired
    assert.throws(
      () => verifyStateToken(token, { secret: 'sec1', now: 12000 }),
      StateTokenError
    );

    // Tampered payload
    const [payload, sig] = token.split('.');
    const tampered = `${payload.slice(0, -1)}A.${sig}`;
    assert.throws(
      () => verifyStateToken(tampered, { secret: 'sec1', now: 10500 }),
      StateTokenError
    );

    // HTTP 401 via API
    const srv = await startTestServer(async () => '');
    try {
      const res = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: tampered,
        message: 'hello',
      });
      assert.equal(res.status, 401);
    } finally {
      await srv.close();
    }
  });

  it('rejects input exceeding 1200 characters and strips control chars', () => {
    const tooLong = 'a'.repeat(1201);
    const resTooLong = sanitizeInput(tooLong);
    assert.equal(resTooLong.ok, false);

    const withCtrl = '  low = 0\x00\x07, high = 8  ';
    const resClean = sanitizeInput(withCtrl);
    assert.equal(resClean.ok, true);
    assert.equal(resClean.text, 'low = 0, high = 8');
  });

  it('output guard blocks answer leaks and Hint 2 inside Hint 1, retries once, then uses safe static wording', async () => {
    // Unit checks on checkOutputLeak
    assert.equal(checkOutputLeak('The mids are 4, 6, 5.', { action: 'hint', hintLevel: 2 }).leaked, true);
    assert.equal(checkOutputLeak('You find it at index 5.', { action: 'hint', hintLevel: 2 }).leaked, true);
    assert.equal(checkOutputLeak('3 middle elements are checked.', { action: 'hint', hintLevel: 2 }).leaked, true);
    assert.equal(checkOutputLeak('First mid is 4 with value 23.', { action: 'hint', hintLevel: 1 }).leaked, true);
    assert.equal(checkOutputLeak('Discard the left half and set low = 5.', { action: 'hint', hintLevel: 1 }).leaked, true);
    assert.equal(
      checkOutputLeak('Start with low = 0 and high = 8 and compute mid = floor((low + high) / 2).', {
        action: 'hint',
        hintLevel: 1,
      }).leaked,
      false
    );

    // End-to-end leak -> retry still leaks -> safe fallback wording used
    let calls = 0;
    const srv = await startTestServer(async () => {
      calls += 1;
      return JSON.stringify({
        intent: 'attempt',
        assessment: {
          initial_low_high_correct: false,
          mid_sequence_correct: false,
          low_high_updates_correct: false,
          final_index_correct: false,
          middle_count_correct: false,
        },
        missing_information: ['everything'],
        misconception: 'none',
        misconception_detail: '',
        tutor_message: 'The answer is found at index 5 with mid sequence 4, 6, 5!',
        proposed_action: 'hint',
      });
    });

    try {
      const sess = await postJson(`${srv.baseUrl}/api/session`, {});
      const t1 = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: sess.data.signedStateToken,
        message: 'I am not sure how to trace it.',
      });
      assert.equal(t1.status, 200);
      assert.equal(t1.data.messageType, 'hint_1');
      assert.equal(calls, 2); // initial + 1 regeneration retry
      assert.equal(t1.data.tutorMessage.includes('index 5'), false);
      assert.equal(t1.data.tutorMessage.includes('4, 6, 5'), false);
      assert.equal(t1.data.fallbackMode, false);
    } finally {
      await srv.close();
    }
  });

  it('AI schema violation retries once and succeeds if retry is valid, otherwise falls back cleanly', async () => {
    let calls = 0;
    const srv = await startTestServer(async () => {
      calls += 1;
      if (calls === 1) {
        return JSON.stringify({ broken: true });
      }
      if (calls === 2) {
        return JSON.stringify({
          intent: 'attempt',
          assessment: {
            initial_low_high_correct: false,
            mid_sequence_correct: false,
            low_high_updates_correct: false,
            final_index_correct: false,
            middle_count_correct: false,
          },
          missing_information: ['initial low and high'],
          misconception: 'linear_scan',
          misconception_detail: 'Scanned linearly.',
          tutor_message:
            'Instead of scanning one by one, start with low = 0 and high = 8 and compute the first middle index.',
          proposed_action: 'hint',
        });
      }
      return JSON.stringify({ broken: true }); // Invalid schema both times on next turn
    });

    try {
      const sess = await postJson(`${srv.baseUrl}/api/session`, {});
      const t1 = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: sess.data.signedStateToken,
        message: 'Binary Search checks 3, 8, 12, 17, 23 and 31 one by one.',
      });
      assert.equal(t1.status, 200);
      assert.equal(calls, 2);
      assert.equal(t1.data.fallbackMode, false);
      assert.equal(t1.data.messageType, 'hint_1');

      const t2 = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: t1.data.signedStateToken,
        message: 'Maybe mid = 2?',
      });
      assert.equal(t2.status, 200);
      assert.equal(calls, 4);
      assert.equal(t2.data.fallbackMode, true);
      assert.equal(t2.data.messageType, 'hint_2');
      assert.equal(t2.data.publicState.hintsGiven, 2);
    } finally {
      await srv.close();
    }
  });

  it('provider failure triggers labelled fallback mode and preserves all tutoring flow rules', async () => {
    const srv = await startTestServer(async () => {
      const err = new Error('429 Too Many Requests');
      err.status = 429;
      throw err;
    });

    try {
      const sess = await postJson(`${srv.baseUrl}/api/session`, {});
      const t1 = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: sess.data.signedStateToken,
        message: 'It checks 3, 8, 12, 17, 23, 31 sequentially.',
      });
      assert.equal(t1.status, 200);
      assert.equal(t1.data.fallbackMode, true);
      assert.equal(t1.data.messageType, 'hint_1');
      assert.equal(t1.data.publicState.turn, 1);
      assert.equal(t1.data.publicState.hintsGiven, 1);

      const t2 = await postJson(`${srv.baseUrl}/api/turn`, {
        signedStateToken: t1.data.signedStateToken,
        message:
          'low=0, high=8. Iter 1 mid=4 array[4]=23 -> low=5. Iter 2 mid=6 array[6]=38 -> high=5. Iter 3 mid=5 array[5]=31 found at index 5 after 3 middle elements inspected.',
      });
      assert.equal(t2.status, 200);
      assert.equal(t2.data.fallbackMode, true);
      assert.equal(t2.data.messageType, 'summary');
      assert.equal(t2.data.summary.understandingLabel, 'Developing');
    } finally {
      await srv.close();
    }
  });

  it('fallback rule-based checker accurately distinguishes correct, partial, linear_scan, and off_topic', () => {
    const initial = createInitialState();

    const full = evaluateFallbackTurn(
      'low = 0, high = 8. Iteration 1 mid 4 (23), set low = 5. Iteration 2 mid 6 (38), set high = 5. Iteration 3 mid 5 (31). Found at index 5, 3 middle elements inspected.',
      initial
    );
    assert.deepEqual(full.assessment, {
      initial_low_high_correct: true,
      mid_sequence_correct: true,
      low_high_updates_correct: true,
      final_index_correct: true,
      middle_count_correct: true,
    });

    const partial = evaluateFallbackTurn(
      'The first mid is 4 and the value is 23. Since 31 is bigger I go right. It ends at index 5.',
      initial
    );
    assert.equal(partial.assessment.final_index_correct, true);
    assert.equal(partial.assessment.mid_sequence_correct, false);
    assert.equal(partial.proposed_action, 'hint');

    const linear = evaluateFallbackTurn(
      'Binary Search checks 3, 8, 12, 17, 23 and 31 one by one, so 6 elements are inspected.',
      initial
    );
    assert.equal(linear.misconception, 'linear_scan');
    assert.equal(linear.proposed_action, 'hint');

    const offTopic = evaluateFallbackTurn('I love pepperoni pizza!', initial);
    assert.equal(offTopic.intent, 'off_topic');
    assert.equal(offTopic.proposed_action, 'redirect');
  });
});
