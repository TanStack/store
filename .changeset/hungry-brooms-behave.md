---
'@tanstack/store': patch
---

Finish notifying subscribers before rethrowing the first subscriber error, so pending notifications cannot spill into an unrelated store update.
