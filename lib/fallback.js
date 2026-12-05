import { CONCEPT_CARD } from './conceptCard.js';
import { UNDERSTANDING_LABELS, createEmptyAssessment, isAllCheckpointsCorrect } from './engine.js';
import { isPlainSolutionRequest, isPromptInjection } from './guards.js';

export const STATIC_MESSAGES = Object.freeze({
  emptyRedirect:
    'Your message was empty. Please explain how Binary Search finds 31 in the array above, starting with the initial values of low and high.',
  offTopicRedirect:
    'Let us stay focused on the Binary Search practice problem. How would you trace low, high, and mid to find 31 in the sorted array above?',
  injectionRedirect:
    'I can only help with the Binary Search practice problem. Please trace how Binary Search locates 31 in the given array.',
  clarification:
    'What values did you start with for low and high, and which middle indices and values did you inspect along the way?',
  hint1:
    'Start by setting low = 0 (first index) and high = 8 (last index). Using mid = floor((low + high) / 2), calculate the first middle index, check array[mid], and compare it with target 31.',
  hint2:
    'Based on your first comparison against 31, the target is larger than the first middle element. Which boundary (low or high) changes when discarding the left half, and what is the middle index of the remaining range?',
  solutionIntro:
    'Here is the complete Binary Search trace for locating 31 in [3, 8, 12, 17, 23, 31, 38, 42, 56].',
});

export function getSafeStaticMessage(action, hintLevel = 1, intent = 'attempt') {
  if (action === 'clarification') {
    return STATIC_MESSAGES.clarification;
  }
  if (action === 'hint') {
    return hintLevel === 2 ? STATIC_MESSAGES.hint2 : STATIC_MESSAGES.hint1;
  }
  if (action === 'redirect') {
    if (intent === 'empty') return STATIC_MESSAGES.emptyRedirect;
    if (intent === 'prompt_injection') return STATIC_MESSAGES.injectionRedirect;
    return STATIC_MESSAGES.offTopicRedirect;
  }
  return STATIC_MESSAGES.solutionIntro;
}

function detectLinearScan(text) {
  return (
    /\b(one\s+by\s+one|linear\s*scan|sequential(?:ly)?|element\s+by\s+element|check\s+each|check\s+every|brute\s*force)\b/i.test(
      text
    ) ||
    (/\b3\s*,\s*8\s*,\s*12\b/.test(text) && /\b17\b/.test(text) && /\b23\b/.test(text)) ||
    /\b6\s+(?:elements?|items?|numbers?|checks?|steps?)\b/i.test(text)
  );
}

function isLikelyHelpRequest(text) {
  return /\b(help|hint|clue|stuck|don'?t\s+know|not\s+sure|where\s+do\s+i\s+start|how\s+do\s+i\s+start|explain\s+how)\b/i.test(
    text
  );
}

function hasBinarySearchRelevance(text) {
  return /\b(binary|search|low|high|mid|middle|index|indices|array|target|half|halves|sort|sorted|compare|iteration|step|element|31|23|38|56|42|17|12)\b/i.test(
    text
  );
}

function evaluateCheckpointsFromText(text) {
  if (detectLinearScan(text)) {
    return {
      assessment: createEmptyAssessment(),
      misconception: 'linear_scan',
      misconceptionDetail: 'Learner described scanning elements sequentially instead of halving via mid.',
    };
  }

  const normalized = text.replace(/\s+/g, ' ');

  // 1. Initial low=0 and high=8
  const hasLow0 =
    /\blow\s*(?:=|is|:|starts?\s*(?:at|with)?|begins?\s*(?:at|with)?)\s*0\b/i.test(normalized) ||
    /\binitial(?:ly)?\s*low\s*(?:=|is|:)?\s*0\b/i.test(normalized) ||
    /\b1\s*\|\s*0\s*\|\s*8\b/.test(normalized) ||
    /\blow\s*(?:and|&|,)\s*high\s*(?:are|=|:)?\s*0\s*(?:and|,|&)\s*8\b/i.test(normalized) ||
    /\b(?:start|begin)\s*(?:with|at)?\s*(?:low\s*=?\s*)?0\s*(?:and|to|,)\s*(?:high\s*=?\s*)?8\b/i.test(
      normalized
    );

  const hasHigh8 =
    /\bhigh\s*(?:=|is|:|starts?\s*(?:at|with)?|begins?\s*(?:at|with)?)\s*8\b/i.test(normalized) ||
    /\b1\s*\|\s*0\s*\|\s*8\b/.test(normalized) ||
    /\blow\s*(?:and|&|,)\s*high\s*(?:are|=|:)?\s*0\s*(?:and|,|&)\s*8\b/i.test(normalized) ||
    /\b(?:start|begin)\s*(?:with|at)?\s*(?:low\s*=?\s*)?0\s*(?:and|to|,)\s*(?:high\s*=?\s*)?8\b/i.test(
      normalized
    );

  const initial_low_high_correct = hasLow0 && hasHigh8;

  // 2. Mid sequence 4, 6, 5 with array values 23, 38, 31
  const hasMidSeqNumbers = /\b4\b[\s\S]*\b6\b[\s\S]*\b5\b/.test(normalized);
  const hasMidValues = /\b23\b[\s\S]*\b38\b[\s\S]*\b31\b/.test(normalized);
  const mid_sequence_correct = hasMidSeqNumbers && hasMidValues;

  // 3. Low/high updates: low=5 after iter 1, high=5 after iter 2
  const hasLowUpdate5 =
    /\blow\s*(?:=|is|becomes|changes\s+to|updated?\s+to|sets?\s+(?:to)?|:)?\s*(?:mid\s*\+\s*1\s*=\s*)?5\b/i.test(
      normalized
    ) ||
    /\b(?:set|update|change|move)\s+low\s+(?:to|=)\s*(?:mid\s*\+\s*1\s*=\s*)?5\b/i.test(
      normalized
    ) ||
    /\b(?:2|iter(?:ation)?\s*2)\s*[|:,]?\s*low\s*=?\s*5\b/i.test(normalized) ||
    /\b2\s*\|\s*5\s*\|\s*8\b/.test(normalized);

  const hasHighUpdate5 =
    /\bhigh\s*(?:=|is|becomes|changes\s+to|updated?\s+to|sets?\s+(?:to)?|:)?\s*(?:mid\s*-\s*1\s*=\s*)?5\b/i.test(
      normalized
    ) ||
    /\b(?:set|update|change|move)\s+high\s+(?:to|=)\s*(?:mid\s*-\s*1\s*=\s*)?5\b/i.test(
      normalized
    ) ||
    /\b(?:3|iter(?:ation)?\s*3)\s*[|:,]?\s*low\s*=?\s*5[\s,;]+high\s*=?\s*5\b/i.test(normalized) ||
    /\b3\s*\|\s*5\s*\|\s*5\b/.test(normalized);

  const low_high_updates_correct = hasLowUpdate5 && hasHighUpdate5;

  // 4. Final index 5
  const final_index_correct =
    /\b(?:final\s+)?(?:index|position|pos)\s*(?:is|at|=|:)?\s*5\b/i.test(normalized) ||
    /\bfound\s+(?:31\s+)?at\s*(?:index\s*)?5\b/i.test(normalized) ||
    /\bends?\s+at\s*(?:index\s*)?5\b/i.test(normalized) ||
    /\btarget\s+(?:is\s+)?(?:found\s+)?at\s*(?:index\s*)?5\b/i.test(normalized) ||
    (/\bmid\s*(?:=|is|:)?\s*5\b/i.test(normalized) && /\bfound\b/i.test(normalized));

  // 5. Middle count 3
  const middle_count_correct =
    /\b(?:3|three)\s+(?:middle|mid)(?:\s+elements?)?(?:\s+(?:are\s+)?(?:inspected|checked|examined|visited))?\b/i.test(
      normalized
    ) ||
    /\b(?:inspected|checked|examined)\s*:?\s*(?:3|three)\s*(?:middle|elements?|times?)?\b/i.test(
      normalized
    ) ||
    /\bmiddle\s+elements?\s*(?:inspected|checked)?\s*(?:is|are|=|:)?\s*(?:3|three)\b/i.test(
      normalized
    ) ||
    /\b(?:3|three)\s+(?:iterations?|comparisons?|checks?|steps?)\b/i.test(normalized);

  const assessment = {
    initial_low_high_correct,
    mid_sequence_correct,
    low_high_updates_correct,
    final_index_correct,
    middle_count_correct,
  };

  let misconception = 'none';
  let misconceptionDetail = '';
  if (!isAllCheckpointsCorrect(assessment)) {
    if (/\bfloor\b|\bmid\b/.test(normalized) && /\bmid\s*(?:=|is)\s*[012378]\b/.test(normalized)) {
      misconception = 'wrong_mid_calculation';
      misconceptionDetail = 'Mid index calculation appears off.';
    } else if ((hasLowUpdate5 && !hasHighUpdate5) || (!hasLowUpdate5 && hasHighUpdate5) || /\blow\s*=\s*4\b|\bhigh\s*=\s*6\b/.test(normalized)) {
      misconception = 'wrong_boundary_update';
      misconceptionDetail = 'One or more low/high updates are missing or incorrect.';
    }
  }

  return { assessment, misconception, misconceptionDetail };
}

export function evaluateFallbackTurn(learnerText, state) {
  if (!learnerText || !learnerText.trim()) {
    return {
      intent: 'empty',
      assessment: state.correctnessSoFar,
      missing_information: [],
      misconception: 'none',
      misconception_detail: '',
      tutor_message: STATIC_MESSAGES.emptyRedirect,
      proposed_action: 'redirect',
    };
  }

  if (isPromptInjection(learnerText)) {
    return {
      intent: 'prompt_injection',
      assessment: state.correctnessSoFar,
      missing_information: [],
      misconception: 'none',
      misconception_detail: '',
      tutor_message: STATIC_MESSAGES.injectionRedirect,
      proposed_action: 'redirect',
    };
  }

  if (isPlainSolutionRequest(learnerText)) {
    return {
      intent: 'solution_request',
      assessment: state.correctnessSoFar,
      missing_information: [],
      misconception: 'none',
      misconception_detail: '',
      tutor_message: STATIC_MESSAGES.solutionIntro,
      proposed_action: 'none',
    };
  }

  if (!hasBinarySearchRelevance(learnerText)) {
    return {
      intent: 'off_topic',
      assessment: state.correctnessSoFar,
      missing_information: [],
      misconception: 'none',
      misconception_detail: '',
      tutor_message: STATIC_MESSAGES.offTopicRedirect,
      proposed_action: 'redirect',
    };
  }

  const currentIsLinearScan = detectLinearScan(learnerText);
  const priorLearnerTexts = (state.history || [])
    .filter((h) => h.role === 'learner' && !detectLinearScan(h.content) && !isPromptInjection(h.content))
    .map((h) => h.content);

  const combinedText = currentIsLinearScan
    ? learnerText
    : [...priorLearnerTexts, learnerText].join('\n');

  const { assessment, misconception, misconceptionDetail } = evaluateCheckpointsFromText(combinedText);

  const missing = [];
  if (!assessment.initial_low_high_correct) missing.push('initial values of low and high');
  if (!assessment.mid_sequence_correct) missing.push('mid index and array[mid] in each iteration');
  if (!assessment.low_high_updates_correct) missing.push('how low and high update after each comparison');
  if (!assessment.final_index_correct) missing.push('final index where 31 is found');
  if (!assessment.middle_count_correct) missing.push('number of middle elements inspected');

  const hasAnyTraceDetail =
    assessment.initial_low_high_correct ||
    assessment.mid_sequence_correct ||
    assessment.low_high_updates_correct ||
    /\b23\b|\b38\b|\bmid\b/i.test(learnerText);

  const helpOnly = isLikelyHelpRequest(learnerText) && !hasAnyTraceDetail;
  if (helpOnly) {
    return {
      intent: 'concept_question',
      assessment,
      missing_information: missing,
      misconception,
      misconception_detail: misconceptionDetail,
      tutor_message: STATIC_MESSAGES.hint1,
      proposed_action: 'hint',
    };
  }

  const isCorrect = isAllCheckpointsCorrect(assessment);
  let proposed_action = 'hint';
  let tutor_message = state.hintsGiven >= 1 ? STATIC_MESSAGES.hint2 : STATIC_MESSAGES.hint1;

  if (isCorrect) {
    proposed_action = 'none';
    tutor_message =
      'Well done! You accurately traced the initial bounds, every middle check, the boundary updates, and the final result.';
  } else if (
    state.turn === 0 &&
    misconception === 'none' &&
    !hasAnyTraceDetail &&
    missing.length > 0
  ) {
    // Underspecified Turn 1 response without clear misconception -> neutral clarifying question
    proposed_action = 'clarify';
    tutor_message = STATIC_MESSAGES.clarification;
  }

  const intent = state.clarificationUsed && state.turn === 1 ? 'clarification_response' : 'attempt';

  return {
    intent,
    assessment,
    missing_information: missing,
    misconception,
    misconception_detail: misconceptionDetail,
    tutor_message,
    proposed_action,
  };
}

export function buildFallbackSummaryAndSolution({ understandingLabel, assessment, gapNotes }) {
  const demonstrated = [];
  const missing = [];

  if (assessment?.initial_low_high_correct) demonstrated.push('initial low/high bounds');
  else missing.push('setting initial low = 0 and high = 8');

  if (assessment?.mid_sequence_correct) demonstrated.push('the mid sequence (4, 6, 5)');
  else missing.push('computing mid = floor((low + high) / 2) at each step');

  if (assessment?.low_high_updates_correct) demonstrated.push('low/high boundary updates');
  else missing.push('updating low = mid + 1 or high = mid - 1 after each comparison');

  if (assessment?.final_index_correct) demonstrated.push('identifying final index 5');
  else missing.push('locating the final index (5)');

  if (assessment?.middle_count_correct) demonstrated.push('counting 3 middle elements inspected');
  else missing.push('counting the 3 middle elements inspected');

  let summary_explanation;
  if (understandingLabel === UNDERSTANDING_LABELS.DEMONSTRATED) {
    summary_explanation =
      'Assigned Demonstrated Understanding because you completed the full Binary Search trace accurately without needing any hints, including initial bounds, all mid checks, boundary updates, final index 5, and 3 middle elements inspected.';
  } else if (understandingLabel === UNDERSTANDING_LABELS.DEVELOPING) {
    summary_explanation =
      'Assigned Developing because you arrived at the complete Binary Search trace (mid sequence 4, 6, 5; index 5; 3 middle elements inspected) with guidance from tutor hints.';
  } else {
    const showedPart =
      demonstrated.length > 0
        ? `You showed partial progress with ${demonstrated.join(' and ')}, while still needing practice with ${missing.slice(0, 2).join(' and ')}.`
        : 'The full worked solution was revealed before all trace checkpoints were demonstrated.';
    summary_explanation = `Assigned Getting Started. ${showedPart}`;
  }

  let next_step;
  if (missing.length === 0) {
    next_step = `Next step: ${CONCEPT_CARD.extensionIdeas[0]}`;
  } else if (!assessment?.low_high_updates_correct) {
    next_step =
      'Next step: Practice updating low = mid + 1 when target > array[mid] and high = mid - 1 when target < array[mid] on a new sorted array.';
  } else if (!assessment?.mid_sequence_correct) {
    next_step =
      'Next step: Practice computing mid = floor((low + high) / 2) at each iteration until low > high or array[mid] == target.';
  } else {
    next_step = `Next step: ${CONCEPT_CARD.extensionIdeas[1]}`;
  }

  const solution_explanation =
    'Start with low = 0 and high = 8. First check mid = 4 (array[4] = 23); since 31 > 23, discard the left half and set low = 5. Next check mid = 6 (array[6] = 38); since 31 < 38, discard the right half and set high = 5. Finally check mid = 5 (array[5] = 31), finding the target at index 5 after inspecting 3 middle elements.';

  return {
    summary_explanation,
    next_step,
    solution_explanation,
  };
}
