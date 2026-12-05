(() => {
  const MAX_CHARS = 1200;

  const elements = {
    fallbackBanner: document.getElementById('fallback-banner'),
    errorBanner: document.getElementById('error-banner'),
    errorMessage: document.getElementById('error-message'),
    statusTurn: document.getElementById('status-turn'),
    statusHints: document.getElementById('status-hints'),
    statusClarification: document.getElementById('status-clarification'),
    conversationLog: document.getElementById('conversation-log'),
    turnForm: document.getElementById('turn-form'),
    learnerInput: document.getElementById('learner-input'),
    charCounter: document.getElementById('char-counter'),
    submitBtn: document.getElementById('submit-btn'),
    showSolutionBtn: document.getElementById('show-solution-btn'),
    solutionSection: document.getElementById('solution-section'),
    solutionTableBody: document.getElementById('solution-table-body'),
    solutionFinalSummary: document.getElementById('solution-final-summary'),
    solutionExplanation: document.getElementById('solution-explanation'),
    summarySection: document.getElementById('summary-section'),
    understandingBadge: document.getElementById('understanding-badge'),
    summaryExplanation: document.getElementById('summary-explanation'),
    summaryNextStep: document.getElementById('summary-next-step'),
    newRunBtn: document.getElementById('new-run-btn'),
  };

  let signedStateToken = null;
  let isPending = false;
  let runCompleted = false;

  const MESSAGE_BADGE_MAP = {
    hint_1: { text: 'Hint 1', className: 'badge-hint' },
    hint_2: { text: 'Hint 2', className: 'badge-hint' },
    clarification: { text: 'Clarifying question', className: 'badge-clarification' },
    redirect: { text: 'Redirect', className: 'badge-redirect' },
    solution: { text: 'Solution', className: 'badge-solution' },
    summary: { text: 'Summary', className: 'badge-summary' },
  };

  function showError(message) {
    elements.errorMessage.textContent = message;
    elements.errorBanner.hidden = false;
  }

  function clearError() {
    elements.errorMessage.textContent = '';
    elements.errorBanner.hidden = true;
  }

  function updateCharCounter() {
    const length = elements.learnerInput.value.length;
    elements.charCounter.textContent = `${length} / ${MAX_CHARS}`;
  }

  function syncControls() {
    const disabled = isPending || runCompleted || !signedStateToken;
    elements.learnerInput.disabled = disabled;
    elements.submitBtn.disabled = disabled;
    elements.showSolutionBtn.disabled = disabled;
    elements.submitBtn.textContent = isPending ? 'Sending...' : 'Submit Answer';
  }

  function updateStatusBar(publicState) {
    elements.statusTurn.textContent = `${publicState.turn}/${publicState.maxTurns}`;
    elements.statusHints.textContent = `${publicState.hintsGiven}/2`;
    elements.statusClarification.textContent = publicState.clarificationUsed ? 'Yes' : 'No';
  }

  function appendMessage({ role, text, messageType }) {
    const article = document.createElement('article');
    article.className = `message ${role === 'learner' ? 'message-learner' : 'message-tutor'}`;

    const meta = document.createElement('div');
    meta.className = 'message-meta';

    const roleSpan = document.createElement('span');
    roleSpan.className = 'role-label';
    roleSpan.textContent = role === 'learner' ? 'You' : 'Tutor';
    meta.appendChild(roleSpan);

    if (role === 'tutor' && messageType && MESSAGE_BADGE_MAP[messageType]) {
      const badgeInfo = MESSAGE_BADGE_MAP[messageType];
      const badge = document.createElement('span');
      badge.className = `badge ${badgeInfo.className}`;
      badge.textContent = badgeInfo.text;
      meta.appendChild(badge);
    } else if (role === 'tutor' && messageType === 'welcome') {
      const badge = document.createElement('span');
      badge.className = 'badge badge-welcome';
      badge.textContent = 'Ready';
      meta.appendChild(badge);
    }

    const body = document.createElement('p');
    body.className = 'message-body';
    body.textContent = text;

    article.appendChild(meta);
    article.appendChild(body);
    elements.conversationLog.appendChild(article);
    elements.conversationLog.scrollTop = elements.conversationLog.scrollHeight;
  }

  function renderSolution(solution) {
    if (!solution) return;
    elements.solutionTableBody.replaceChildren();

    for (const row of solution.iterations || []) {
      const tr = document.createElement('tr');
      const values = [
        String(row.iteration),
        String(row.low),
        String(row.high),
        String(row.mid),
        String(row.arrayMid),
        String(row.decision),
      ];
      for (const val of values) {
        const td = document.createElement('td');
        td.textContent = val;
        tr.appendChild(td);
      }
      elements.solutionTableBody.appendChild(tr);
    }

    elements.solutionFinalSummary.textContent = `Final result: ${solution.finalSummary || 'found at index 5; middle elements inspected: 3; search successful.'}`;
    elements.solutionExplanation.textContent = solution.explanation || '';
    elements.solutionSection.hidden = false;
  }

  function renderSummary(summary) {
    if (!summary) return;
    const label = summary.understandingLabel;
    elements.understandingBadge.textContent = label;
    elements.understandingBadge.className = 'understanding-badge';

    if (label === 'Demonstrated Understanding') {
      elements.understandingBadge.classList.add('label-demonstrated');
    } else if (label === 'Developing') {
      elements.understandingBadge.classList.add('label-developing');
    } else {
      elements.understandingBadge.classList.add('label-getting-started');
    }

    elements.summaryExplanation.textContent = summary.explanation;
    elements.summaryNextStep.textContent = summary.nextStep;
    elements.summarySection.hidden = false;
  }

  function resetUiForNewRun() {
    clearError();
    elements.fallbackBanner.hidden = true;
    elements.solutionSection.hidden = true;
    elements.solutionTableBody.replaceChildren();
    elements.solutionFinalSummary.textContent = '';
    elements.solutionExplanation.textContent = '';
    elements.summarySection.hidden = true;
    elements.summaryExplanation.textContent = '';
    elements.summaryNextStep.textContent = '';
    elements.learnerInput.value = '';
    updateCharCounter();

    elements.conversationLog.replaceChildren();
    appendMessage({
      role: 'tutor',
      text: 'Walk me through how Binary Search finds 31 in the array above. Take your best shot — I will guide you with questions or hints if anything is missing.',
      messageType: 'welcome',
    });
  }

  async function startNewRun() {
    isPending = true;
    runCompleted = false;
    signedStateToken = null;
    syncControls();
    resetUiForNewRun();

    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Could not start a new session.');
      }

      signedStateToken = data.signedStateToken;
      updateStatusBar(data.publicState);
    } catch (err) {
      showError(err.message || 'Network error starting session. Please reload and try again.');
    } finally {
      isPending = false;
      syncControls();
      if (!runCompleted) {
        elements.learnerInput.focus();
      }
    }
  }

  async function submitTurn({ action, message }) {
    if (isPending || runCompleted || !signedStateToken) return;

    clearError();
    isPending = true;
    syncControls();

    const displayText =
      action === 'show_solution'
        ? 'Show me the worked solution.'
        : message.trim()
          ? message
          : '(Submitted empty message)';

    try {
      const response = await fetch('/api/turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signedStateToken,
          action,
          message,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Unable to process your turn. Please try again.');
      }

      appendMessage({ role: 'learner', text: displayText });
      if (action !== 'show_solution') {
        elements.learnerInput.value = '';
        updateCharCounter();
      }

      signedStateToken = data.signedStateToken;
      updateStatusBar(data.publicState);

      if (data.fallbackMode) {
        elements.fallbackBanner.hidden = false;
      }

      appendMessage({
        role: 'tutor',
        text: data.tutorMessage,
        messageType: data.messageType,
      });

      if (data.solution) {
        renderSolution(data.solution);
      }

      if (data.summary) {
        renderSummary(data.summary);
      }

      if (data.publicState?.status === 'completed') {
        runCompleted = true;
      }
    } catch (err) {
      showError(
        err.message || 'Network error while contacting the tutor. Please check your connection.'
      );
    } finally {
      isPending = false;
      syncControls();
    }
  }

  elements.learnerInput.addEventListener('input', updateCharCounter);

  elements.learnerInput.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      elements.turnForm.requestSubmit();
    }
  });

  elements.turnForm.addEventListener('submit', (event) => {
    event.preventDefault();
    submitTurn({ action: 'message', message: elements.learnerInput.value });
  });

  elements.showSolutionBtn.addEventListener('click', () => {
    submitTurn({ action: 'show_solution', message: '' });
  });

  elements.newRunBtn.addEventListener('click', () => {
    startNewRun();
  });

  startNewRun();
})();
