---
'@tanstack/store': patch
---

Split `compareShallow` and `compareDeep` into independent implementations so bundlers can tree-shake whichever one is unused
