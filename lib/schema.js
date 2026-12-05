const Type = Object.freeze({
  OBJECT: 'OBJECT',
  STRING: 'STRING',
  BOOLEAN: 'BOOLEAN',
  ARRAY: 'ARRAY',
});

export const TURN_INTENTS = Object.freeze([
  'attempt',
  'clarification_response',
  'concept_question',
  'off_topic',
  'empty',
  'prompt_injection',
  'solution_request',
]);

export const MISCONCEPTIONS = Object.freeze([
  'none',
  'linear_scan',
  'ignores_sorted_requirement',
  'wrong_mid_calculation',
  'wrong_boundary_update',
  'off_by_one',
  'other',
]);

export const PROPOSED_ACTIONS = Object.freeze(['clarify', 'hint', 'redirect', 'none']);

export const ASSESSMENT_KEYS = Object.freeze([
  'initial_low_high_correct',
  'mid_sequence_correct',
  'low_high_updates_correct',
  'final_index_correct',
  'middle_count_correct',
]);

export const TURN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    intent: {
      type: Type.STRING,
      enum: [...TURN_INTENTS],
    },
    assessment: {
      type: Type.OBJECT,
      properties: {
        initial_low_high_correct: { type: Type.BOOLEAN },
        mid_sequence_correct: { type: Type.BOOLEAN },
        low_high_updates_correct: { type: Type.BOOLEAN },
        final_index_correct: { type: Type.BOOLEAN },
        middle_count_correct: { type: Type.BOOLEAN },
      },
      required: [...ASSESSMENT_KEYS],
    },
    missing_information: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    misconception: {
      type: Type.STRING,
      enum: [...MISCONCEPTIONS],
    },
    misconception_detail: {
      type: Type.STRING,
    },
    tutor_message: {
      type: Type.STRING,
    },
    proposed_action: {
      type: Type.STRING,
      enum: [...PROPOSED_ACTIONS],
    },
  },
  required: [
    'intent',
    'assessment',
    'missing_information',
    'misconception',
    'misconception_detail',
    'tutor_message',
    'proposed_action',
  ],
};

export const SUMMARY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary_explanation: { type: Type.STRING },
    next_step: { type: Type.STRING },
    solution_explanation: { type: Type.STRING },
  },
  required: ['summary_explanation', 'next_step', 'solution_explanation'],
};

export function validateTurnResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Turn response must be an object.' };
  }
  if (!TURN_INTENTS.includes(data.intent)) {
    return { ok: false, error: 'Invalid intent.' };
  }
  if (!data.assessment || typeof data.assessment !== 'object' || Array.isArray(data.assessment)) {
    return { ok: false, error: 'Assessment must be an object.' };
  }
  for (const key of ASSESSMENT_KEYS) {
    if (typeof data.assessment[key] !== 'boolean') {
      return { ok: false, error: `Assessment field ${key} must be boolean.` };
    }
  }
  if (!Array.isArray(data.missing_information)) {
    return { ok: false, error: 'missing_information must be an array.' };
  }
  for (const item of data.missing_information) {
    if (typeof item !== 'string') {
      return { ok: false, error: 'missing_information items must be strings.' };
    }
  }
  if (!MISCONCEPTIONS.includes(data.misconception)) {
    return { ok: false, error: 'Invalid misconception.' };
  }
  if (typeof data.misconception_detail !== 'string') {
    return { ok: false, error: 'misconception_detail must be a string.' };
  }
  if (typeof data.tutor_message !== 'string' || data.tutor_message.trim().length === 0) {
    return { ok: false, error: 'tutor_message must be a non-empty string.' };
  }
  if (!PROPOSED_ACTIONS.includes(data.proposed_action)) {
    return { ok: false, error: 'Invalid proposed_action.' };
  }
  return {
    ok: true,
    value: {
      intent: data.intent,
      assessment: {
        initial_low_high_correct: data.assessment.initial_low_high_correct,
        mid_sequence_correct: data.assessment.mid_sequence_correct,
        low_high_updates_correct: data.assessment.low_high_updates_correct,
        final_index_correct: data.assessment.final_index_correct,
        middle_count_correct: data.assessment.middle_count_correct,
      },
      missing_information: data.missing_information.slice(0, 8).map((s) => s.trim()),
      misconception: data.misconception,
      misconception_detail: data.misconception_detail.trim(),
      tutor_message: data.tutor_message.trim(),
      proposed_action: data.proposed_action,
    },
  };
}

export function validateSummaryResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Summary response must be an object.' };
  }
  const fields = ['summary_explanation', 'next_step', 'solution_explanation'];
  for (const field of fields) {
    if (typeof data[field] !== 'string' || data[field].trim().length === 0) {
      return { ok: false, error: `${field} must be a non-empty string.` };
    }
  }
  return {
    ok: true,
    value: {
      summary_explanation: data.summary_explanation.trim(),
      next_step: data.next_step.trim(),
      solution_explanation: data.solution_explanation.trim(),
    },
  };
}
