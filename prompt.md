# Lumina AI Agent Improvement Roadmap

A focused, 5-part upgrade plan to make Lumina's AI agent faster, smarter, more reliable, and regression-proof across all providers (DeepSeek, Gemini, Claude, OpenAI, Ollama) and Live Voice.

---

## Checklist

- [x] **1. Shrink & sharpen the system prompt**
  - **Files:** `src/renderer/src/features/AI/services/prompt/promptDirectives.ts`
  - **Goal:** Cut redundant/competing boilerplate (~40% leaner) while preserving every core rule (conversational override, opt-in folders, `.canvas` creation, `writeSiteFile` step order, read-only local drive access, interactive badges, memory, and web search).

- [x] **2. Replace fragile regex intent gating with tool-first routing**
  - **Files:** `src/renderer/src/features/AI/services/intentRouter.ts`, `src/renderer/src/features/AI/services/prompt/promptOrchestrator.ts`
  - **Goal:** Stop `CONVERSATIONAL_EXPLAIN` from injecting `"DO NOT call file tools"` on normal queries so native tool calling decides naturally; only suppress workspace writes when the user explicitly asks to *"just talk / don't write"*.

- [x] **3. Add structured self-verification feedback on edits**
  - **Files:** `src/renderer/src/features/AI/tools/updateFile.ts`, `src/renderer/src/features/AI/tools/createFile.ts`, `src/renderer/src/features/AI/tools/appendToFile.ts`, `src/renderer/src/features/AI/tools/createCanvasDiagram.ts`
  - **Goal:** Return compact verification metadata (`verified`, `lineCount`, `charDelta`, `headings`, or recovery hints when a `search` / `sectionHeader` misses) so the agent can self-correct on the next step.

- [x] **4. Live mid-session context sync for Live Voice**
  - **Files:** `src/renderer/src/features/voice/LuminaGeminiLiveEngine.ts`, `src/renderer/src/features/voice/LuminaLiveWorkspaceContext.ts`
  - **Goal:** Automatically push a silent `clientContent` (`turnComplete: false`) note update to Gemini Live whenever the user switches to a different note mid-call, keeping voice awareness synced in real time.

- [x] **5. Automated agent evaluation suite**
  - **Files:** `src/renderer/src/features/AI/__tests__/LuminaAgentEval.test.ts`
  - **Goal:** Add a fast Vitest suite covering intent routing, zero false refusals, prompt hygiene, Gemini tool schema sanitization, `.canvas` tool interception, and Live Voice tool execution — verified with `npm run test:run` and `npm run typecheck`.
