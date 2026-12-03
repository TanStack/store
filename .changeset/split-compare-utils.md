---
'@tanstack/store': patch
---

Split `compareShallow` and `compareDeep` into independent implementations so bundlers can tree-shake whichever one is unused, and make `compareDeep` on `Set`s linear when elements are shared by reference instead of rescanning the other set for every element
