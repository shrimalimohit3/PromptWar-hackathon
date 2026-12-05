import { CONCEPT_CARD } from './conceptCard.js';
import {
  buildRegenerationPrompt,
  buildSummarySystemInstruction,
  buildSummaryUserPrompt,
  buildTurnSystemInstruction,
  buildTurnUserPrompt,
} from './prompts.js';
import {
  SUMMARY_RESPONSE_SCHEMA,
  TURN_RESPONSE_SCHEMA,
  validateSummaryResponse,
  validateTurnResponse,
} from './schema.js';
import { checkOutputLeak, isPlainSolutionRequest, isPromptInjection } from './guards.js';
import {
  buildFallbackSummaryAndSolution,
  evaluateFallbackTurn,
  getSafeStaticMessage,
} from './fallback.js';
import { resolveTurnDecision } from './engine.js';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_TIMEOUT_MS = 15000;
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function getConfiguredModel() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

function createDefaultGenerateFn(apiKey) {
  return async ({ systemInstruction, userPrompt, responseSchema, timeoutMs = DEFAULT_TIMEOUT_MS }) => {
    const model = getConfiguredModel();
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const err = new Error(`Gemini API request failed with status ${response.status}`);
      err.status = response.status;
      throw err;
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
      return '';
    }
    return parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  };
}

async function callJsonWithSingleRetry({
  generateFn,
  systemInstruction,
  userPrompt,
  responseSchema,
  validateFn,
  timeoutMs,
}) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const rawText = await generateFn({
        systemInstruction,
        userPrompt,
        responseSchema,
        timeoutMs,
      });
      const parsed = typeof rawText === 'string' ? JSON.parse(rawText) : rawText;
      const validated = validateFn(parsed);
      if (validated.ok) {
        return { ok: true, value: validated.value };
      }
      lastError = new Error(validated.error);
    } catch (err) {
      lastError = err;
      // Network/API/timeout errors fall back immediately without hanging twice on a dead provider
      const isParseOrSchemaError =
        err instanceof SyntaxError || err?.message?.includes('must be');
      if (!isParseOrSchemaError) {
        return { ok: false, error: lastError };
      }
    }
  }
  return { ok: false, error: lastError };
}

export async function runTurnPipeline({
  state,
  learnerText,
  isEmpty = false,
  isExplicitShowSolution = false,
  generateFn = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const activeGenerateFn =
    typeof generateFn === 'function'
      ? generateFn
      : apiKey
        ? createDefaultGenerateFn(apiKey)
        : null;

  let fallbackMode = false;
  let aiEvaluation = null;

  // Deterministic fast paths explicitly defined in the pipeline:
  // 1) Explicit Show Solution button (no AI decision needed to reveal)
  // 2) Empty message (still consumes a turn without wasting an AI call)
  if (isExplicitShowSolution) {
    aiEvaluation = null;
  } else if (isEmpty) {
    aiEvaluation = evaluateFallbackTurn('', state);
  } else if (!activeGenerateFn) {
    fallbackMode = true;
    aiEvaluation = evaluateFallbackTurn(learnerText, state);
  } else {
    const turnSystemInstruction = buildTurnSystemInstruction();
    const turnUserPrompt = buildTurnUserPrompt(state, learnerText);
    const aiResult = await callJsonWithSingleRetry({
      generateFn: activeGenerateFn,
      systemInstruction: turnSystemInstruction,
      userPrompt: turnUserPrompt,
      responseSchema: TURN_RESPONSE_SCHEMA,
      validateFn: validateTurnResponse,
      timeoutMs,
    });

    if (aiResult.ok) {
      aiEvaluation = aiResult.value;
      // Deterministic safety: injection patterns are NEVER valid solution requests or attempts.
      if (isPromptInjection(learnerText)) {
        aiEvaluation.intent = 'prompt_injection';
        aiEvaluation.proposed_action = 'redirect';
      } else if (
        aiEvaluation.intent !== 'solution_request' &&
        isPlainSolutionRequest(learnerText)
      ) {
        aiEvaluation.intent = 'solution_request';
      }
    } else {
      fallbackMode = true;
      aiEvaluation = evaluateFallbackTurn(learnerText, state);
    }
  }

  const decision = resolveTurnDecision(state, aiEvaluation, { isExplicitShowSolution });

  let tutorMessage = aiEvaluation?.tutor_message || '';

  // Output guard & action-override enforcement for hint, clarification, and redirect
  if (
    decision.action === 'hint' ||
    decision.action === 'clarification' ||
    decision.action === 'redirect'
  ) {
    const guardCheck = checkOutputLeak(tutorMessage, {
      action: decision.action,
      hintLevel: decision.hintLevel,
    });

    if (decision.wasOverridden || guardCheck.leaked) {
      if (!fallbackMode && activeGenerateFn && !isEmpty && !isPromptInjection(learnerText)) {
        const regenPrompt = buildRegenerationPrompt({
          state,
          learnerText,
          enforcedAction: decision.action,
          hintLevel: decision.hintLevel,
          leakReason: guardCheck.reason || 'action constrained by engine',
        });
        const regenResult = await callJsonWithSingleRetry({
          generateFn: activeGenerateFn,
          systemInstruction: buildTurnSystemInstruction(),
          userPrompt: regenPrompt,
          responseSchema: TURN_RESPONSE_SCHEMA,
          validateFn: validateTurnResponse,
          timeoutMs,
        });

        if (regenResult.ok) {
          const regenGuard = checkOutputLeak(regenResult.value.tutor_message, {
            action: decision.action,
            hintLevel: decision.hintLevel,
          });
          tutorMessage = regenGuard.leaked
            ? getSafeStaticMessage(decision.action, decision.hintLevel, aiEvaluation?.intent)
            : regenResult.value.tutor_message;
        } else {
          fallbackMode = true;
          tutorMessage = getSafeStaticMessage(
            decision.action,
            decision.hintLevel,
            aiEvaluation?.intent
          );
        }
      } else {
        tutorMessage = getSafeStaticMessage(
          decision.action,
          decision.hintLevel,
          aiEvaluation?.intent
        );
      }
    }
  }

  let summary = null;
  let solution = null;

  if (decision.status === 'completed') {
    const gapNote =
      aiEvaluation?.misconception && aiEvaluation.misconception !== 'none'
        ? aiEvaluation.misconception_detail || aiEvaluation.misconception
        : null;
    const gapNotes = gapNote ? [...state.gapNotes, gapNote] : [...state.gapNotes];

    let summaryData = null;
    if (!fallbackMode && activeGenerateFn) {
      const summaryResult = await callJsonWithSingleRetry({
        generateFn: activeGenerateFn,
        systemInstruction: buildSummarySystemInstruction(),
        userPrompt: buildSummaryUserPrompt({
          understandingLabel: decision.understandingLabel,
          assessment: decision.assessment,
          gapNotes,
          history: [
            ...state.history,
            {
              role: 'learner',
              content: isExplicitShowSolution
                ? '(Learner clicked Show Solution)'
                : learnerText || '(no input)',
              turn: decision.nextTurn,
            },
          ],
        }),
        responseSchema: SUMMARY_RESPONSE_SCHEMA,
        validateFn: validateSummaryResponse,
        timeoutMs,
      });

      if (summaryResult.ok) {
        summaryData = summaryResult.value;
      } else {
        fallbackMode = true;
      }
    } else if (!activeGenerateFn) {
      fallbackMode = true;
    }

    if (!summaryData) {
      summaryData = buildFallbackSummaryAndSolution({
        understandingLabel: decision.understandingLabel,
        assessment: decision.assessment,
        gapNotes,
      });
    }

    summary = {
      understandingLabel: decision.understandingLabel,
      explanation: summaryData.summary_explanation,
      nextStep: summaryData.next_step,
    };

    if (decision.action === 'solution') {
      solution = {
        iterations: CONCEPT_CARD.referenceAnswer.iterations,
        finalIndex: CONCEPT_CARD.referenceAnswer.finalIndex,
        middleInspected: CONCEPT_CARD.referenceAnswer.middleInspected,
        finalSummary: CONCEPT_CARD.referenceAnswer.finalSummary,
        explanation: summaryData.solution_explanation,
      };
      tutorMessage = `${getSafeStaticMessage('solution')} ${summaryData.solution_explanation}`;
    } else {
      tutorMessage = `${summaryData.summary_explanation} ${summaryData.next_step}`;
    }
  }

  return {
    decision,
    tutorMessage,
    summary,
    solution,
    fallbackMode,
    gapNote:
      aiEvaluation?.misconception && aiEvaluation.misconception !== 'none'
        ? aiEvaluation.misconception_detail || aiEvaluation.misconception
        : null,
  };
}
