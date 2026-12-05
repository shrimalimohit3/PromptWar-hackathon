import { ASSESSMENT_KEYS } from './schema.js';

export const MAX_TURNS = 3;

export const UNDERSTANDING_LABELS = Object.freeze({
  DEMONSTRATED: 'Demonstrated Understanding',
  DEVELOPING: 'Developing',
  GETTING_STARTED: 'Getting Started',
});

export class EngineError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'EngineError';
    this.statusCode = statusCode;
  }
}

export function createEmptyAssessment() {
  return {
    initial_low_high_correct: false,
    mid_sequence_correct: false,
    low_high_updates_correct: false,
    final_index_correct: false,
    middle_count_correct: false,
  };
}

export function createInitialState() {
  return {
    turn: 0,
    hintsGiven: 0,
    clarificationUsed: false,
    maxHints: 2,
    status: 'active',
    history: [],
    correctnessSoFar: createEmptyAssessment(),
    gapNotes: [],
  };
}

export function isAllCheckpointsCorrect(assessment) {
  if (!assessment || typeof assessment !== 'object') {
    return false;
  }
  return ASSESSMENT_KEYS.every((key) => assessment[key] === true);
}

export function computeUnderstandingLabel({ outcome, hintsGiven }) {
  if (outcome === 'solved') {
    return hintsGiven === 0
      ? UNDERSTANDING_LABELS.DEMONSTRATED
      : UNDERSTANDING_LABELS.DEVELOPING;
  }
  return UNDERSTANDING_LABELS.GETTING_STARTED;
}

export function getTurnConstraints(state) {
  const nextTurn = state.turn + 1;
  const isFinalTurn = nextTurn >= MAX_TURNS;
  const canAskClarification = nextTurn === 1 && !state.clarificationUsed;
  const canGiveHint = !isFinalTurn && state.hintsGiven < state.maxHints;
  const nextHintLevel = canGiveHint ? state.hintsGiven + 1 : null;

  return {
    nextTurn,
    isFinalTurn,
    canAskClarification,
    canGiveHint,
    nextHintLevel,
    mustRevealSolutionOnFailure: isFinalTurn,
  };
}

export function resolveTurnDecision(state, aiEvaluation, { isExplicitShowSolution = false } = {}) {
  if (!state || state.status !== 'active' || state.turn >= MAX_TURNS) {
    throw new EngineError('This run has already ended. Please start a new run.', 400);
  }

  const constraints = getTurnConstraints(state);
  const { nextTurn, isFinalTurn } = constraints;

  // Explicit "Show Solution" button or plain solution request ends the run immediately.
  if (isExplicitShowSolution || aiEvaluation?.intent === 'solution_request') {
    return {
      nextTurn,
      action: 'solution',
      messageType: 'solution',
      hintLevel: null,
      hintsGiven: state.hintsGiven,
      clarificationUsed: state.clarificationUsed,
      maxHints: state.maxHints,
      status: 'completed',
      isCorrect: false,
      understandingLabel: UNDERSTANDING_LABELS.GETTING_STARTED,
      wasOverridden: false,
      assessment: state.correctnessSoFar,
    };
  }

  const intent = aiEvaluation?.intent || 'attempt';

  // Empty, off-topic, or prompt-injection messages consume a turn and NEVER count as a hint.
  if (intent === 'empty' || intent === 'off_topic' || intent === 'prompt_injection') {
    if (isFinalTurn) {
      return {
        nextTurn,
        action: 'solution',
        messageType: 'solution',
        hintLevel: null,
        hintsGiven: state.hintsGiven,
        clarificationUsed: state.clarificationUsed,
        maxHints: state.maxHints,
        status: 'completed',
        isCorrect: false,
        understandingLabel: UNDERSTANDING_LABELS.GETTING_STARTED,
        wasOverridden: aiEvaluation?.proposed_action !== 'none',
        assessment: state.correctnessSoFar,
      };
    }

    return {
      nextTurn,
      action: 'redirect',
      messageType: 'redirect',
      hintLevel: null,
      hintsGiven: state.hintsGiven,
      clarificationUsed: state.clarificationUsed,
      maxHints: state.maxHints,
      status: 'active',
      isCorrect: false,
      understandingLabel: null,
      wasOverridden: aiEvaluation?.proposed_action !== 'redirect',
      assessment: state.correctnessSoFar,
    };
  }

  // Never trust a single AI boolean; engine computes verdict from the 5 checkpoints.
  const assessment = aiEvaluation?.assessment || createEmptyAssessment();
  const isCorrect = isAllCheckpointsCorrect(assessment);

  if (isCorrect) {
    return {
      nextTurn,
      action: 'summary',
      messageType: 'summary',
      hintLevel: null,
      hintsGiven: state.hintsGiven,
      clarificationUsed: state.clarificationUsed,
      maxHints: state.maxHints,
      status: 'completed',
      isCorrect: true,
      understandingLabel: computeUnderstandingLabel({
        outcome: 'solved',
        hintsGiven: state.hintsGiven,
      }),
      wasOverridden: false,
      assessment,
    };
  }

  // Turn 3 (final): incorrect/partial reveals the reference solution + summary.
  if (isFinalTurn) {
    return {
      nextTurn,
      action: 'solution',
      messageType: 'solution',
      hintLevel: null,
      hintsGiven: state.hintsGiven,
      clarificationUsed: state.clarificationUsed,
      maxHints: state.maxHints,
      status: 'completed',
      isCorrect: false,
      understandingLabel: UNDERSTANDING_LABELS.GETTING_STARTED,
      wasOverridden: aiEvaluation?.proposed_action !== 'none',
      assessment,
    };
  }

  // Turn 1 optional neutral clarifying question (never on misconception/help request).
  const canClarifyNow =
    constraints.canAskClarification &&
    aiEvaluation?.proposed_action === 'clarify' &&
    aiEvaluation?.intent !== 'concept_question' &&
    aiEvaluation?.misconception === 'none' &&
    Array.isArray(aiEvaluation?.missing_information) &&
    aiEvaluation.missing_information.length > 0;

  if (canClarifyNow) {
    return {
      nextTurn,
      action: 'clarification',
      messageType: 'clarification',
      hintLevel: null,
      hintsGiven: state.hintsGiven,
      clarificationUsed: true,
      maxHints: 1,
      status: 'active',
      isCorrect: false,
      understandingLabel: null,
      wasOverridden: false,
      assessment,
    };
  }

  // Otherwise give the next progressive hint within maxHints.
  if (constraints.canGiveHint && constraints.nextHintLevel) {
    const hintLevel = constraints.nextHintLevel;
    return {
      nextTurn,
      action: 'hint',
      messageType: hintLevel === 1 ? 'hint_1' : 'hint_2',
      hintLevel,
      hintsGiven: hintLevel,
      clarificationUsed: state.clarificationUsed,
      maxHints: state.maxHints,
      status: 'active',
      isCorrect: false,
      understandingLabel: null,
      wasOverridden: aiEvaluation?.proposed_action !== 'hint',
      assessment,
    };
  }

  // Defensive safety net if hints are somehow exhausted before turn 3.
  return {
    nextTurn,
    action: 'solution',
    messageType: 'solution',
    hintLevel: null,
    hintsGiven: state.hintsGiven,
    clarificationUsed: state.clarificationUsed,
    maxHints: state.maxHints,
    status: 'completed',
    isCorrect: false,
    understandingLabel: UNDERSTANDING_LABELS.GETTING_STARTED,
    wasOverridden: true,
    assessment,
  };
}

export function applyTurnToState(state, { learnerText, tutorMessage, decision, gapNote }) {
  const nextHistory = [
    ...state.history,
    {
      role: 'learner',
      content: learnerText,
      turn: decision.nextTurn,
    },
    {
      role: 'tutor',
      content: tutorMessage,
      messageType: decision.messageType,
      turn: decision.nextTurn,
    },
  ];

  const nextGapNotes = gapNote
    ? [...state.gapNotes, gapNote].slice(-6)
    : [...state.gapNotes];

  return {
    turn: decision.nextTurn,
    hintsGiven: decision.hintsGiven,
    clarificationUsed: decision.clarificationUsed,
    maxHints: decision.maxHints,
    status: decision.status,
    history: nextHistory,
    correctnessSoFar: { ...decision.assessment },
    gapNotes: nextGapNotes,
  };
}

export function getPublicState(state, understandingLabel = null) {
  return {
    turn: state.turn,
    maxTurns: MAX_TURNS,
    hintsGiven: state.hintsGiven,
    maxHints: state.maxHints,
    clarificationUsed: state.clarificationUsed,
    status: state.status,
    understandingLabel,
  };
}
