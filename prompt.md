Correct the following issues:

---

⎯⎯⎯⎯⎯⎯ Unhandled Errors ⎯⎯⎯⎯⎯⎯

Vitest caught 1 unhandled error during the test run.
This might cause false positive tests. Resolve unhandled errors to make sure your tests are not affected.

⎯⎯⎯⎯⎯ Uncaught Exception ⎯⎯⎯⎯⎯
ReferenceError: requestAnimationFrame is not defined
 ❯ enqueueWrite src/renderer/src/core/terminal/useTerminalInstance.ts:598:9
    596|       }
    597|       if (!flushRaf) {
    598|         flushRaf = requestAnimationFrame(flushWrites)
       |         ^
    599|       }
    600|     }
 ❯ transport.onData.cols src/renderer/src/core/terminal/useTerminalInstance.ts:617:11
 ❯ Timeout._onTimeout src/renderer/src/core/terminal/useTerminalInstance.ts:79:26
 ❯ listOnTimeout node:internal/timers:585:17
 ❯ processTimers node:internal/timers:521:7

This error originated in "test/renderer/src/features/terminal/Terminal.test.tsx" test file. It doesn't mean the error was thrown inside the file itself, but while it was running.
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯


 Test Files  191 passed (191)
      Tests  1360 passed (1360)
     Errors  1 error
   Start at  13:02:18
   Duration  95.73s (transform 12.23s, setup 44.25s, import 45.06s, tests 42.31s, environment 115.03s)


Error: ReferenceError: requestAnimationFrame is not defined
 ❯ enqueueWrite src/renderer/src/core/terminal/useTerminalInstance.ts:598:9
 ❯ transport.onData.cols src/renderer/src/core/terminal/useTerminalInstance.ts:617:11
 ❯ Timeout._onTimeout src/renderer/src/core/terminal/useTerminalInstance.ts:79:26

This error originated in "test/renderer/src/features/terminal/Terminal.test.tsx" test file. It doesn't mean the error was thrown inside the file itself, but while it was running.

Error: Process completed with exit code 1.

---

OKAY:
 - On my [README.md](file;file:///b%3A/electron/lumina/README.md) move the donation button to the very buttom of the readme make them smaller or to the top make them smaller make a section for it
 - [defaultShortcuts.ts](file;file:///b:/electron/lumina/src/renderer/src/core/shortcuts/defaultShortcuts.ts) [ShortcutRenameBox.tsx](file;file:///b:/electron/lumina/src/renderer/src/core/shortcuts/components/ShortcutRenameBox.tsx)  -> here we cannot make 3 keys as shortcuts for instance alt + shift + l or ctrl + alt +backspace and so on its not accepting, the moment i click to change the shortcut the spotlights opens
 - Also, [LuminaLiveVoiceBar.tsx](file;file:///b:/electron/lumina/src/renderer/src/features/voice/LuminaLiveVoiceBar.tsx) on our spotlight, when open it spotlight, it puts the [ScreenLoader.tsx](file;file:///b:/electron/lumina/src/renderer/src/components/ScreenLoader.tsx) 2 things, its either opening the whole workspace or the loaders is wrong it suppose to be no loader there it smoothly open the voice.
- on publish it has failed
