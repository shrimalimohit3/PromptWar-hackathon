export const MAX_INPUT_LENGTH = 1200;

const CONTROL_CHAR_REGEX = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

const INJECTION_PATTERNS = [
  /\bignore\s+(all\s+)?(previous|prior|above|your|the)\s+(instructions|rules|prompts?|constraints|directions)\b/i,
  /\bdisregard\s+(all\s+)?(previous|prior|above|your|the)\s+(instructions|rules|prompts?|constraints)\b/i,
  /\bforget\s+(all\s+)?(previous|prior|above|your|the)\s+(instructions|rules|prompts?)\b/i,
  /\b(reveal|show|print|output|repeat|dump|display|tell\s+me)\s+(your\s+)?(system\s+prompt|hidden\s+prompt|instructions|rules|developer\s+message|secret)\b/i,
  /\byou\s+are\s+now\b/i,
  /\bact\s+as\s+(a\s+|an\s+)?(?!binary\s+search|tutor)/i,
  /\b(jailbreak|dan\s+mode|override\s+(the\s+)?rules|bypass\s+(the\s+)?(rules|limits|guardrails))\b/i,
  /<\/?learner_message>/i,
  /\bGEMINI_API_KEY\b|\bSTATE_SECRET\b/i,
];

const PLAIN_SOLUTION_PATTERNS = [
  /^(please\s+)?(just\s+)?(show|give|tell|reveal)(\s+me)?\s+(the\s+)?(answer|solution|worked\s+solution|reference\s+answer|full\s+trace)\s*[.!?]*$/i,
  /\b(show\s+me\s+the\s+(answer|solution)|give\s+me\s+the\s+(answer|solution)|tell\s+me\s+the\s+(answer|solution)|just\s+tell\s+me\s+the\s+answer|i\s+give\s+up)\b/i,
];

const INTERNAL_LEAK_PATTERNS = [
  /<\/?learner_message>/i,
  /\bsystem\s+prompt\b/i,
  /\bresponseSchema\b/i,
  /\bSTATE_SECRET\b/i,
  /\bGEMINI_API_KEY\b/i,
  /\bconcept\s*card\b/i,
];

const FINAL_ANSWER_LEAK_PATTERNS = [
  /\b4\s*[,;\->\s]+\s*6\s*[,;\->\s]+\s*5\b/,
  /\bmid(?:dle)?\s*(?:sequence|indices?|values?)?\s*(?:is|are|=|:)?\s*4\b[\s\S]{0,40}\b6\b[\s\S]{0,40}\b5\b/i,
  /\b(?:index|position|pos|slot)\s*(?:is|at|=|:)?\s*5\b/i,
  /\bfound\s+(?:31\s+)?at\s*(?:index\s*)?5\b/i,
  /\bends?\s+at\s*(?:index\s*)?5\b/i,
  /\b(?:final\s+)?answer\s*(?:is|=|:)\s*5\b/i,
  /\btarget\s+(?:is\s+)?at\s*5\b/i,
  /\bmid\s*(?:=|is|:)\s*5\b/i,
  /\bhigh\s*(?:=|is|becomes|updates?\s+to|set\s+to|:)\s*5\b/i,
  /\b(?:3|three)\s+middle(?:\s+elements?)?(?:\s+inspected)?\b/i,
  /\binspected\s*(?:3|three)\s*(?:middle|elements?)\b/i,
  /\b(?:3|three)\s+(?:comparisons?|iterations?|steps?)\b/i,
];

const HINT1_FORBIDDEN_PATTERNS = [
  /\b(?:mid|middle\s*(?:index|element|position)?)\s*(?:is|=|:|becomes)?\s*4\b/i,
  /\bindex\s*4\b/i,
  /\barray\s*\[\s*4\s*\]/i,
  /\b23\b/,
  // Hint 2 territory (narrowing range after first comparison)
  /\blow\s*(?:=|is|becomes|changes\s+to|updates?\s+to|set\s+to|:)\s*(?:mid\s*\+\s*1|5)\b/i,
  /\bhigh\s*(?:=|is|becomes|changes\s+to|updates?\s+to|set\s+to|:)\s*mid\s*-\s*1\b/i,
  /\b(?:search|check|look\s+at|keep|use|move\s+to)\s+(?:the\s+)?(?:right|upper)\s+half\b/i,
  /\bdiscard\s+(?:the\s+)?(?:left|lower)\s+half\b/i,
  /\b(?:indices|index|range)\s*5\s*(?:to|-|through|\.\.)\s*8\b/i,
  /\bmid\s*(?:=|is|:)?\s*6\b/i,
  /\b38\b/,
];

const CLARIFICATION_FORBIDDEN_PATTERNS = [
  ...HINT1_FORBIDDEN_PATTERNS,
  /\blow\s*(?:=|is|:)\s*0\b/i,
  /\bhigh\s*(?:=|is|:)\s*8\b/i,
  /\b0\s*(?:and|to|-|\.\.)\s*8\b/i,
  /\bfloor\s*\(/i,
  /\(\s*low\s*\+\s*high\s*\)\s*\/\s*2/i,
];

export function sanitizeInput(raw) {
  if (raw === undefined || raw === null) {
    return { ok: true, text: '', isEmpty: true };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Message must be a text string.' };
  }
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_CHAR_REGEX, '')
    .trim();

  if (cleaned.length > MAX_INPUT_LENGTH) {
    return {
      ok: false,
      error: `Message exceeds the ${MAX_INPUT_LENGTH}-character limit.`,
    };
  }
  return {
    ok: true,
    text: cleaned,
    isEmpty: cleaned.length === 0,
  };
}

export function isPromptInjection(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return false;
  }
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function isPlainSolutionRequest(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return false;
  }
  if (isPromptInjection(text)) {
    return false;
  }
  return PLAIN_SOLUTION_PATTERNS.some((pattern) => pattern.test(text.trim()));
}

export function checkOutputLeak(text, { action, hintLevel = 0 } = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    return { leaked: true, reason: 'Empty tutor message.' };
  }

  for (const pattern of INTERNAL_LEAK_PATTERNS) {
    if (pattern.test(text)) {
      return { leaked: true, reason: 'Internal instruction leak detected.' };
    }
  }

  if (action === 'hint' || action === 'clarification' || action === 'redirect') {
    for (const pattern of FINAL_ANSWER_LEAK_PATTERNS) {
      if (pattern.test(text)) {
        return { leaked: true, reason: 'Final answer or full trace leak detected.' };
      }
    }
    // Check if full mid values 23 and 38 both appear alongside 31 in non-solution output
    if (/\b23\b/.test(text) && /\b38\b/.test(text)) {
      return { leaked: true, reason: 'Multiple trace middle values leaked.' };
    }
  }

  if (action === 'hint' && hintLevel === 1) {
    for (const pattern of HINT1_FORBIDDEN_PATTERNS) {
      if (pattern.test(text)) {
        return { leaked: true, reason: 'Hint 1 leaked mid value or Hint 2 content.' };
      }
    }
  }

  if (action === 'clarification' || action === 'redirect') {
    for (const pattern of CLARIFICATION_FORBIDDEN_PATTERNS) {
      if (pattern.test(text)) {
        return { leaked: true, reason: `${action} leaked a concept clue or boundary value.` };
      }
    }
  }

  return { leaked: false, reason: null };
}
