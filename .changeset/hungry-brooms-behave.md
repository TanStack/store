---
'@tanstack/store': patch
---

Keep notifying subscribers when one throws, then rethrow the first uncaught error from the batch callback or subscribers. This avoids deferring notifications to an unrelated store update.
