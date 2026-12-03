---
'@tanstack/store': patch
---

Make `compareShallow` and `compareDeep` smaller and faster. Each can now be tree-shaken on its own, and importing both is smaller than before. Comparing plain objects, arrays and Maps is about 30–45% faster, and `compareDeep` on `Set`s is linear when elements are shared by reference instead of rescanning the other set for every element. Results are unchanged.
