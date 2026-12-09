---
'@tanstack/svelte-store': patch
---

Fix `useSelector` missing store changes made before it subscribes, such as a write from a child component's `$effect` during mount.
