---
'@tanstack/store': patch
---

Keep notifying subscribers when one throws, then rethrow the first uncaught subscriber error. This avoids deferring notifications to an unrelated store update.
