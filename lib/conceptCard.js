/**
 * Single source of truth for the Binary Search Concept Card.
 * Injected into every AI prompt; reference answer is kept server-side
 * until the run concludes or the learner explicitly reveals the solution.
 */

export const CONCEPT_CARD = Object.freeze({
  id: 'binary-search-v1',
  topic: 'Binary Search',
  learningObjective:
    'By the end, the learner can explain how Binary Search works on a sorted array, trace the changes to its search boundaries, and identify the position of a target element.',
  notes: Object.freeze({
    summary:
      'Binary Search finds an element in a sorted collection efficiently. Instead of checking elements one by one, it repeatedly divides the search range into two halves.',
    stepsForAscendingArray: Object.freeze([
      'low = first index, high = last index.',
      'mid = floor((low + high) / 2).',
      'Compare array[mid] with target: equal -> found; array[mid] < target -> search right half, low = mid + 1; array[mid] > target -> search left half, high = mid - 1.',
      'Repeat while low <= high.',
      'If low > high, the target is not present.',
    ]),
    importantPoints: Object.freeze([
      'Input must be sorted in ascending order.',
      'Indexing starts from zero.',
      'Each iteration eliminates about half the remaining range.',
      'Time complexity is O(log n).',
      'Auxiliary space of the iterative approach is O(1).',
      'All elements are assumed distinct.',
    ]),
  }),
  practiceProblem: Object.freeze({
    array: Object.freeze([3, 8, 12, 17, 23, 31, 38, 42, 56]),
    target: 31,
    prompt: 'Explain how Binary Search locates the target.',
    requirements: Object.freeze([
      'The initial values of low and high.',
      'The mid index and array[mid] in every iteration.',
      'How low or high changes after each comparison.',
      'The final index at which the target is found.',
      'The number of middle elements inspected.',
    ]),
  }),
  referenceAnswer: Object.freeze({
    iterations: Object.freeze([
      Object.freeze({
        iteration: 1,
        low: 0,
        high: 8,
        mid: 4,
        arrayMid: 23,
        decision: '31 is greater, set low = 5',
      }),
      Object.freeze({
        iteration: 2,
        low: 5,
        high: 8,
        mid: 6,
        arrayMid: 38,
        decision: '31 is smaller, set high = 5',
      }),
      Object.freeze({
        iteration: 3,
        low: 5,
        high: 5,
        mid: 5,
        arrayMid: 31,
        decision: 'target found',
      }),
    ]),
    finalIndex: 5,
    middleInspected: 3,
    midSequence: Object.freeze([4, 6, 5]),
    finalSummary: 'found at index 5; middle elements inspected: 3; search successful.',
    equivalenceNote:
      'A correct answer gives the mid sequence 4, 6, 5, the correct low/high updates, final index 5, and 3 middle elements inspected. Equivalent explanations or tables are accepted.',
  }),
  evaluationCheckpoints: Object.freeze([
    'Why sorted input is required',
    'How mid is calculated',
    'Why one half can be discarded',
    'How low/high are updated',
    'Why it terminates when the target is found or the range becomes invalid',
  ]),
  hintProgression: Object.freeze({
    hint1:
      'Guide the learner to calculate the first middle index and compare its value with the target. Do NOT state the mid value or the final answer.',
    hint2:
      'Help the learner narrow the remaining range based on the first comparison, without directly revealing the final answer.',
  }),
  extensionIdeas: Object.freeze([
    'Trace a search where the target is absent and explain when low > high.',
    'Explain why sorted input is required for Binary Search.',
    'Explain why the time complexity of Binary Search is O(log n).',
  ]),
});

export function getPublicConceptCard() {
  return {
    id: CONCEPT_CARD.id,
    topic: CONCEPT_CARD.topic,
    learningObjective: CONCEPT_CARD.learningObjective,
    practiceProblem: CONCEPT_CARD.practiceProblem,
  };
}
