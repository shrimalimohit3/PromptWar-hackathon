(() => {
  const MAX_CHARS = 1200;
  const NEAR_LIMIT_CHARS = 1050;

  const elements = {
    fallbackBanner: document.getElementById('fallback-banner'),
    errorBanner: document.getElementById('error-banner'),
    errorMessage: document.getElementById('error-message'),
    statusTurn: document.getElementById('status-turn'),
    statusHints: document.getElementById('status-hints'),
    statusClarification: document.getElementById('status-clarification'),
    miniTurn: document.getElementById('mini-turn'),
    turnDotsPill: document.getElementById('turn-dots-pill'),
    conversationLog: document.getElementById('conversation-log'),
    turnForm: document.getElementById('turn-form'),
    learnerInput: document.getElementById('learner-input'),
    charCounter: document.getElementById('char-counter'),
    submitBtn: document.getElementById('submit-btn'),
    showSolutionBtn: document.getElementById('show-solution-btn'),
    solutionSection: document.getElementById('solution-section'),
    solutionTableBody: document.getElementById('solution-table-body'),
    solutionStatIndex: document.getElementById('solution-stat-index'),
    solutionStatInspected: document.getElementById('solution-stat-inspected'),
    solutionFinalSummary: document.getElementById('solution-final-summary'),
    solutionExplanation: document.getElementById('solution-explanation'),
    summarySection: document.getElementById('summary-section'),
    understandingBadge: document.getElementById('understanding-badge'),
    summaryExplanation: document.getElementById('summary-explanation'),
    summaryNextStep: document.getElementById('summary-next-step'),
    newRunBtn: document.getElementById('new-run-btn'),
    navNewRunBtn: document.getElementById('nav-new-run-btn'),
    startPracticeBtn: document.getElementById('start-practice-btn'),
  };

  let signedStateToken = null;
  let isPending = false;
  let runCompleted = false;
  let typingNode = null;

  const MESSAGE_BADGE_MAP = {
    hint_1: { text: 'Hint 1', className: 'badge-hint-1' },
    hint_2: { text: 'Hint 2', className: 'badge-hint-2' },
    clarification: { text: 'Clarifying question', className: 'badge-clarification' },
    redirect: { text: 'Redirect', className: 'badge-redirect' },
    solution: { text: 'Solution', className: 'badge-solution' },
    summary: { text: 'Summary', className: 'badge-summary' },
  };

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  function scrollToTarget(target, { focus = false } = {}) {
    if (!target) return;
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
    });
    if (focus && !target.disabled) {
      target.focus({ preventScroll: true });
    }
  }

  function showError(message) {
    const clean = typeof message === 'string' ? message.trim() : '';
    if (!clean) {
      clearError();
      return;
    }
    elements.errorMessage.textContent = clean;
    elements.errorBanner.hidden = false;
  }

  function clearError() {
    elements.errorMessage.textContent = '';
    elements.errorBanner.hidden = true;
  }

  function updateCharCounter() {
    const length = elements.learnerInput.value.length;
    elements.charCounter.textContent = `${length} / ${MAX_CHARS}`;
    elements.charCounter.classList.toggle('is-near-limit', length >= NEAR_LIMIT_CHARS);
  }

  function syncControls() {
    const disabled = isPending || runCompleted || !signedStateToken;
    elements.learnerInput.disabled = disabled;
    elements.submitBtn.disabled = disabled;
    elements.showSolutionBtn.disabled = disabled;
    if (elements.navNewRunBtn) {
      elements.navNewRunBtn.disabled = isPending;
    }
    elements.submitBtn.textContent = isPending ? 'Sending...' : 'Submit Answer';
  }

  function updateStatusBar(publicState) {
    const turnText = `${publicState.turn}/${publicState.maxTurns}`;
    elements.statusTurn.textContent = turnText;
    elements.statusHints.textContent = `${publicState.hintsGiven}/2`;
    elements.statusClarification.textContent = publicState.clarificationUsed ? 'Yes' : 'No';
    if (elements.miniTurn) {
      elements.miniTurn.textContent = turnText;
    }
    if (elements.turnDotsPill) {
      elements.turnDotsPill.setAttribute(
        'aria-label',
        `Turn ${publicState.turn} of ${publicState.maxTurns}`
      );
      const dots = elements.turnDotsPill.querySelectorAll('.turn-dot');
      dots.forEach((dot, idx) => {
        dot.setAttribute('data-active', idx < publicState.turn ? 'true' : 'false');
      });
    }
  }

  function scrollChatToBottom() {
    elements.conversationLog.scrollTo({
      top: elements.conversationLog.scrollHeight,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  function showTypingIndicator() {
    removeTypingIndicator();
    const article = document.createElement('article');
    article.className = 'message message-tutor';
    article.setAttribute('aria-hidden', 'true');

    const avatar = document.createElement('div');
    avatar.className = 'tutor-avatar';
    avatar.textContent = 'T';

    const content = document.createElement('div');
    content.className = 'message-content';

    const dots = document.createElement('div');
    dots.className = 'typing-dots';
    for (let i = 0; i < 3; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'typing-dot';
      dots.appendChild(dot);
    }

    content.appendChild(dots);
    article.appendChild(avatar);
    article.appendChild(content);
    elements.conversationLog.appendChild(article);
    typingNode = article;
    scrollChatToBottom();
  }

  function removeTypingIndicator() {
    if (typingNode && typingNode.parentNode) {
      typingNode.parentNode.removeChild(typingNode);
    }
    typingNode = null;
  }

  function appendMessage({ role, text, messageType }) {
    const article = document.createElement('article');
    article.className = `message ${role === 'learner' ? 'message-learner' : 'message-tutor'}`;

    if (role === 'tutor') {
      const avatar = document.createElement('div');
      avatar.className = 'tutor-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = 'T';
      article.appendChild(avatar);
    }

    const content = document.createElement('div');
    content.className = 'message-content';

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

    content.appendChild(meta);
    content.appendChild(body);
    article.appendChild(content);
    elements.conversationLog.appendChild(article);
    scrollChatToBottom();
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

    if (elements.solutionStatIndex) {
      elements.solutionStatIndex.textContent = String(solution.finalIndex ?? 5);
    }
    if (elements.solutionStatInspected) {
      elements.solutionStatInspected.textContent = String(solution.middleInspected ?? 3);
    }

    elements.solutionFinalSummary.textContent = `Final result: ${solution.finalSummary || 'found at index 5; middle elements inspected: 3; search successful.'}`;
    elements.solutionExplanation.textContent = solution.explanation || '';
    elements.solutionSection.hidden = false;
  }

  function renderSummary(summary) {
    if (!summary) return;
    const label = summary.understandingLabel;
    elements.understandingBadge.replaceChildren();
    elements.understandingBadge.className = 'understanding-badge';

    const icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');

    if (label === 'Demonstrated Understanding') {
      elements.understandingBadge.classList.add('label-demonstrated');
      icon.textContent = '✓';
    } else if (label === 'Developing') {
      elements.understandingBadge.classList.add('label-developing');
      icon.textContent = '◐';
    } else {
      elements.understandingBadge.classList.add('label-getting-started');
      icon.textContent = '◎';
    }

    const labelText = document.createElement('span');
    labelText.textContent = label;
    elements.understandingBadge.appendChild(icon);
    elements.understandingBadge.appendChild(labelText);

    elements.summaryExplanation.textContent = summary.explanation;
    elements.summaryNextStep.textContent = summary.nextStep;
    elements.summarySection.hidden = false;
  }

  function resetUiForNewRun() {
    clearError();
    removeTypingIndicator();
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

  async function startNewRun({ focusInput = true } = {}) {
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
      if (!runCompleted && focusInput) {
        elements.learnerInput.focus({ preventScroll: true });
      }
    }
  }

  async function submitTurn({ action, message }) {
    if (isPending || runCompleted || !signedStateToken) return;

    clearError();
    isPending = true;
    syncControls();
    showTypingIndicator();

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

      removeTypingIndicator();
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
      removeTypingIndicator();
      showError(
        err.message || 'Network error while contacting the tutor. Please check your connection.'
      );
    } finally {
      removeTypingIndicator();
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

  if (elements.navNewRunBtn) {
    elements.navNewRunBtn.addEventListener('click', () => {
      startNewRun();
    });
  }

  if (elements.startPracticeBtn) {
    elements.startPracticeBtn.addEventListener('click', () => {
      scrollToTarget(elements.learnerInput, { focus: true });
    });
  }

  startNewRun({ focusInput: false });
})();
