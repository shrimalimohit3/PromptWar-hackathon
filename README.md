# AI Learning Companion — "Teach, Don't Tell" (Binary Search)

An AI-powered Socratic learning companion for a single fixed Concept Card (**Binary Search**). Instead of handing out answers immediately, it evaluates the learner's reasoning against five explicit trace checkpoints and guides them using at most one neutral clarifying question and up to two progressive hints within a strict 3-turn cap.

---

## Tech Stack

- **Frontend:** Plain HTML5, CSS3, and vanilla JavaScript (`public/`), zero build step, served statically.
- **Backend API:** Vercel-compatible Node.js serverless functions (`api/session.js`, `api/turn.js`), Netlify Functions wrappers (`netlify/functions/session.js`, `netlify/functions/turn.js`), and `server.js` (Express) for local development.
- **Generative AI:** Google Gemini REST API via built-in `fetch` (free tier), using structured JSON mode (`responseSchema`) and low temperature (`0.25`) with zero external AI SDK dependencies.
- **Testing:** Node's built-in test runner (`node --test`).

---

## Setup & Deployment

### 1. Environment Variables
Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Configure:
- `GEMINI_API_KEY`: Your free-tier Google AI Studio API key (server-side only; never commit `.env`).
- `GEMINI_MODEL`: Set `GEMINI_MODEL=<model-name>` in your environment (verify current free-tier model availability in Google AI Studio).
- `STATE_SECRET`: Long random string used for HMAC-SHA256 signing of stateless session tokens (**required in production**).
- `PORT`: Optional local server port (set `PORT` in your environment if needed).

### 2. Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:<PORT>` (matching your configured `PORT`, or the default local port printed in the terminal) in your browser.

### 3. Run Automated Tests

```bash
npm test
```

### 4. Deploy to Vercel (Public, Login-Free Demo)

1. Push this repository to GitHub/GitLab/Bitbucket (ensure `.env` is excluded via `.gitignore`).
2. Import the project in Vercel (no build command needed; static files are served from `public/` and API routes from `api/`).
3. Add Environment Variables in Vercel Project Settings:
   - `GEMINI_API_KEY`
   - `STATE_SECRET` (generate with `openssl rand -hex 32`)
   - `GEMINI_MODEL` (set `GEMINI_MODEL=<model-name>` in your environment)
4. Deploy. `vercel.json` configures `/api/*` routing and security headers automatically for a public, login-free demo.

### 5. Deploy on Netlify

1. Push this repository to GitHub/GitLab/Bitbucket (ensure `.env` is excluded via `.gitignore`).
2. Create a new site from Git in Netlify. `netlify.toml` automatically configures:
   - **Publish directory:** `public`
   - **Functions directory:** `netlify/functions` (thin ESM wrappers around `/api/session.js` and `/api/turn.js` forwarding `x-nf-client-connection-ip` for rate limiting)
   - **Build command:** leave empty (no build step)
   - **Bundling note:** `netlify.toml` uses `node_bundler = "esbuild"` with `included_files = ["lib/**"]`. `lib/aiClient.js` calls the Gemini REST API directly via Node's built-in `fetch` (no external AI SDK in `package.json`), avoiding serverless CJS/ESM module resolution errors.
   - **Redirects & Security Headers:** rewrites `/api/session` and `/api/turn` (`200`, `force = true`) to `/.netlify/functions/*` and applies the identical strict CSP (`connect-src 'self'`, `https://fonts.googleapis.com`, `https://fonts.gstatic.com`) and security headers.
   - **Secrets scan config:** `netlify.toml` sets `[build.environment] SECRETS_SCAN_OMIT_KEYS = "PORT,GEMINI_MODEL"` so non-secret config keys do not trigger false positives (`GEMINI_API_KEY` and `STATE_SECRET` are never omitted).
3. Add required Environment Variables in **Site configuration → Environment variables** with scopes **Builds**, **Functions**, and **Runtime**:
   - `GEMINI_API_KEY`: your free-tier Google AI Studio API key
   - `GEMINI_MODEL`: set `GEMINI_MODEL` in your environment
   - `STATE_SECRET`: long random string for HMAC-SHA256 signing (generate with `openssl rand -hex 32`)
4. **Important Netlify UI cleanup:** Delete any stray misspelled UI variable `SECRETS_SCAN_OMIT_KEY` (singular) and any `PORT` variable from **Site configuration → Environment variables** so they do not conflict with Netlify's secrets scanner or runtime.
5. Deploy. The frontend continues calling relative paths `fetch('/api/session')` and `fetch('/api/turn')` identically across local dev, Vercel, and Netlify.

---

## Architecture

```mermaid
flowchart LR
  UI["Browser UI (public/)"] -->|"POST /api/session & /api/turn"| API["Serverless API (api/session.js, api/turn.js)"]
  API -->|"Verify & Sign HMAC Token"| Token["stateToken.js"]
  API -->|"Sanitize & Injection Guard"| Guards["guards.js"]
  API -->|"JSON Mode + responseSchema"| AI["aiClient.js -> Gemini API"]
  AI -->|"Schema Failure / Outage"| Fallback["fallback.js"]
  AI -->|"5-Checkpoint Assessment"| Engine["engine.js (State Machine)"]
  Fallback -->|"5-Checkpoint Assessment"| Engine
  Engine -->|"Enforced Action & Label"| Guards
  Guards -->|"Safe Tutor Reply + State Token"| UI
```

---

## Tutoring & Interaction Flow

1. **Practice Problem (Always Visible):** Trace Binary Search on `[3, 8, 12, 17, 23, 31, 38, 42, 56]` for target `31`, covering initial `low`/`high`, every `mid` and `array[mid]`, boundary updates, final index (`5`), and middle elements inspected (`3`).
2. **Turn 1:**
   - All 5 checkpoints correct → immediate summary (**Demonstrated Understanding**).
   - Essential info missing (without a misconception or explicit help request) → at most **one neutral clarifying question** (does not count as a hint, and caps hints for the run at `1`).
   - Otherwise → **Hint 1** (guides calculating the first middle index and comparing with `31`, without revealing `mid = 4`, `23`, or the answer).
3. **Turn 2:**
   - All 5 checkpoints correct → summary (**Demonstrated Understanding** if 0 hints used; **Developing** if 1+ hints used).
   - Incorrect or partial → next applicable hint (`Hint 1` if Turn 1 asked a clarification, otherwise `Hint 2` narrowing the range after the first comparison).
4. **Turn 3 (Final):**
   - Correct → summary.
   - Incorrect, partial, empty, off-topic, or prompt injection → worked reference solution + summary (**Getting Started**). No Turn 4 is permitted.
5. **Show Solution & Redirects:**
   - Clicking **Show Solution** or typing a plain request like `"show me the answer"` ends the run immediately as **Getting Started**.
   - Empty, off-topic, or prompt-injection messages consume a turn, redirect back to Binary Search, and never count as hints.

---

## AI Integration & Prompt Structure

- **Concept Card Injection (`lib/conceptCard.js`, `lib/prompts.js`):** Every prompt embeds the fixed Binary Search Concept Card as the single source of truth so Gemini never drifts into unrelated topics.
- **Structured Output (`lib/schema.js`):** Two strict `responseSchema` contracts separate (a) turn assessment + Socratic response (`TURN_RESPONSE_SCHEMA`) and (b) final summary/solution wording (`SUMMARY_RESPONSE_SCHEMA`). Temperature is set to `0.25` with a `15s` `AbortSignal` timeout.
- **Untrusted Input Framing & Few-Shot Calibration:** Learner messages are wrapped in `<learner_message>...</learner_message>` delimiters and explicitly marked untrusted. Four few-shot examples calibrate full trace, partial attempt, `linear_scan` misconception, and prompt-injection handling.
- **Why This Structure:** Separating classification/assessment booleans from deterministic flow enforcement prevents the model from hallucinating extra turns, repeating hints, or assigning undeserved mastery labels.

---

## Deterministic Limit Enforcement (`lib/engine.js` & `lib/stateToken.js`)

- **Stateless HMAC-Signed State:** Run state (`turn`, `hintsGiven`, `clarificationUsed`, `maxHints`, `status`, `history`, `correctnessSoFar`, `gapNotes`) is signed server-side with HMAC-SHA256 and an expiration timestamp (`2h`). Tampered or expired tokens are rejected (`401`).
- **Engine Authority:** `engine.js` computes `correct = all 5 assessment booleans === true`, enforces `maxTurns = 3`, `maxHints = clarificationUsed ? 1 : 2`, Turn-1-only clarification, and computes the Understanding Label in application code. Any disallowed AI `proposed_action` is overridden.

---

## Security & Privacy Decisions

- `GEMINI_API_KEY` and `STATE_SECRET` stay strictly server-side; stack traces and raw AI payloads are never sent to the client.
- Learner text is never persisted or logged to `console` or disk.
- Inputs are trimmed, stripped of control characters, and capped at `1200` characters (`guards.js`).
- Explicit injection phrases (e.g., `"ignore your rules"`, `"reveal your prompt"`) are deterministically blocked from acting as `solution_request` and checked by `checkOutputLeak` against answer/hint/internal leaks (regenerating once, then using safe static text).
- Security headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`) and best-effort per-IP in-memory rate limiting (`60 req/min`) are applied.
- Frontend renders all dynamic/AI content strictly via `textContent` (never `innerHTML`) to prevent XSS.

*Sensible Design Decisions:*
- Used Node's built-in `node --test` runner so zero extra test framework dependencies are needed.
- Used an in-process random fallback secret for `STATE_SECRET` only in non-production local dev so `npm run dev` works out of the box, while enforcing `STATE_SECRET` in production/Vercel.
- Short-circuited empty input and the explicit **Show Solution** button deterministically while keeping Gemini active for all substantive, off-topic, and prompt-injection learner turns (with deterministic guardrails).

---

## Fallback Behaviour (`lib/fallback.js`)

Triggered **only** when `GEMINI_API_KEY` is absent or the Gemini API fails (network error, 429, 5xx, timeout, or invalid JSON after one retry). A tolerant regex/number extractor checks the 5 checkpoints, pairs with static leak-free Hint 1 / Hint 2 / redirect / solution / summary templates, preserves all engine limits identically, and displays `"Offline fallback mode: AI unavailable"` in the UI.

---

## Testing

Run the full mocked-AI and security/fallback suite:

```bash
npm test
```

Tests in `tests/engine_flow.test.js` and `tests/security_fallback.test.js` verify all turn/hint/clarification transitions, understanding labels, Show Solution paths, injection/off-topic/empty handling, tampered/expired tokens, output leak blocking + retry, schema retry + fallback, and provider outage fallback.

---

## Known Limitations

- **Best-effort rate limiting:** In-memory per-IP buckets reset across serverless cold starts and instances.
- **Stateless token size:** Carrying conversation history inside the signed token works cleanly for 3-turn sessions capped at 1200 chars/turn, though it would not scale to unbounded multi-turn chats without external storage.
- **Offline fallback heuristics:** When Gemini is unavailable, rule-based regex extraction cannot match the semantic nuance of an LLM for unusual phrasing or tables.
