# 👩‍🍳 SousChef: A Hands-Free Voice Interface for Kitchen Recipe Navigation

> [!NOTE]
> **Active Development:** SousChef is an active work-in-progress. Features, voice models, and interactions are still evolving. Try the live build on [GitHub Pages](https://jds0uza.github.io/recipe-reader/).

<!-- TODO: Record a 20-second video demo (with ElevenLabs Bella voice) and embed here -->

When cooking, it's difficult to constantly tap a screen with messy hands or remember exact ingredient measurements. SousChef solves this with a voice interface for recipe navigation.

Works offline out of the box using your browser's built-in voice, with a plug-and-play architecture ready for ElevenLabs AI voices to bring warmth and natural, human narration to the kitchen.

1. **Messy hands & distance:** Users stand several feet away from the screen; once the mic is active, navigation operates via voice commands so you do not have to touch greasy screens.
2. **Deterministic step progression:** The state machine guarantees steps are read in order without skipping ahead or losing state.
3. **Echo filtering & barge-in:** While the assistant speaks, incoming speech is checked against the active readout with an 850ms decay cooldown so speaker audio does not self-trigger commands, while explicit interruptions (*"Stop"*, *"Next step"*) still break through.
4. **Inactivity:** The app stays reliable during long sessions by pausing listening when the browser tab is minimized, recycling speech listeners, and sleeping after 5 minutes of inactivity.
5. **Zero external dependencies:** Runs entirely on native browser Web APIs and modern Node.js with built-in TypeScript support—no npm packages or build step to install.
6. **Kitchen-first UI:** Designed and prototyped in **Figma** with large typography and high-contrast buttons readable from across the counter, built with clean semantic HTML and CSS.

---

## 🧭 How It Works: Deterministic State Machine

Unlike conversational chatbots that can lose track of where you are or hallucinate steps, SousChef operates on a strict finite state machine. Cooking progress is 100% deterministic:

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> READY: loadRecipe(recipe)
    READY --> READING_STEP: start() / next_step()
    READING_STEP --> AWAITING_INPUT: finish_reading_step() / TTS onEnd
    AWAITING_INPUT --> READING_STEP: next / previous / repeat / jump_to_step
    AWAITING_INPUT --> COMPLETED: next_step() [at final step]
    COMPLETED --> READING_STEP: next_step() [Restart]
    COMPLETED --> READY: loadRecipe()
```

---

## ✨ Key Features

- **Deterministic Step Traversal:** Formal `next_step()`, `previous_step()`, `repeat_step()`, and `jump_to_step()` methods with bounds checking, transition guards, and audit history logging.
- **Hands-Free Kitchen Timers & Step Duration Detection:** Set multiple concurrent timers by voice (*"Set a timer for 10 minutes"*, *"Set pasta timer for 8 minutes"*, *"How much time is left?"*, *"Cancel timer"*). SousChef automatically parses duration ranges in step text (e.g., *"Bake for 20 to 25 minutes"*) and renders interactive one-tap quick-start timer chips with synthesized Web Audio alarms.
- **Instant Interrupt / Stop:** Saying *"Stop"*, *"Pause"*, or *"Quiet"* immediately cuts off text-to-speech audio, silences active timer alarms, and cancels speech queues.
- **Echo Filtering & Barge-In:** Incoming speech is filtered against the current spoken readout (with an 850ms post-speech cooldown) to ignore speaker echo while still allowing explicit interruptions like *"Stop"* or *"Next step"*.
- **Natural Ingredient Inquiries:** Ask *"How much butter do I need?"* or *"How many eggs?"* at any time; SousChef extracts phonetic ingredient quantities without interrupting step progress.
- **Zero-Dependency Schema.org Recipe Extractor:** Ingest any recipe URL supporting Schema.org/Recipe JSON-LD, or start right away with the preloaded offline sample (*Classic Chewy Chocolate Chip Cookies*).
- **Swappable Audio Architecture:**
  - `TTSProvider` and `STTProvider` interfaces.
  - Active offline implementation: Native `window.speechSynthesis` and `window.SpeechRecognition`.
  - Ready-to-use adapter: `ElevenLabsTTSAdapter` for ultra-realistic studio voices.
  - **Zero-cost offline fallback:** When ElevenLabs is unconfigured, rate-limited, or offline, the app automatically falls back to browser speech synthesis.

---

## 🍳 Ingesting Any Recipe

SousChef makes it easy to load recipes from anywhere, even on static hosts like GitHub Pages where external sites typically block third-party browser scraping:

1. **Direct URL Import (Jina AI Reader Gateway):**
   - Paste any recipe link into the URL input and click **Go!**.
   - In static hosting mode, SousChef queries a CORS-safe reader gateway to extract either the underlying Schema.org JSON-LD or clean Markdown instructions without hitting browser CORS blocks.
2. **1-Click Browser Bookmarklet ("Cook with SousChef"):**
   - Drag the **Cook with SousChef** bookmarklet from the app into your browser's bookmarks bar.
   - Whenever you are browsing a recipe on *any* site (including paywalled or bot-gated pages), click the bookmarklet to open SousChef with the full recipe instantly extracted and ready to cook.
3. **Direct Text Paste:**
   - Switch to the **Paste text** tab to paste unstructured ingredients and instructions copied from emails, notes, or cookbooks.

---

## 🚀 Getting Started

Requires **Node.js 22.6+** (uses built-in `--experimental-strip-types` with zero npm dependencies).

Run tests:
```bash
npm test
```

Start the local server:
```bash
npm start
```

Open your browser at:
```
http://localhost:3000
```

> **Browser note:** Voice commands use the Web Speech API (Chrome, Edge, or Safari; not Firefox) and require `http://localhost:3000` or HTTPS (like [GitHub Pages](https://jds0uza.github.io/recipe-reader/))—browsers block microphone access on `file://` URLs. Headphones improve mid-sentence voice interruptions over laptop speakers.

### Voice Commands & Shortcuts

- **Progression:** `"Next"`, `"Next step"`, `"Next up"`, `"What's next"`, `"Done"`
- **Repetition:** `"Repeat"`, `"Say that again"`, `"One more time"`, `"What was that"`
- **Backtracking:** `"Back"`, `"Previous step"`, `"Go back"`, `"Last step"`
- **Navigation:** `"Jump to step 4"`, `"Go to step 2"`
- **Cooking Timers:** `"Set a 10 minute timer"`, `"Set pasta timer for 8 minutes"`, `"Start timer"`, `"Check timer"`, `"Cancel timer"`
- **Interruption / Stop:** `"Stop"`, `"Pause"`, `"Quiet"`, `"Be quiet"`, `"Silence"`
- **Ingredient Queries:** `"How much butter do I need?"`, `"How many eggs?"`, `"List ingredients"`
- **Keyboard Shortcuts:** `→` / `←` (next / previous step), `Space` / `Esc` / `S` (stop speech), `M` (toggle mic)

