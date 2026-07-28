---
name: Obfuscator validation
description: Durable testing rule for generated Lua output and decoder token boundaries
---

Generated Lua must be checked with a real Lua/Luau parser and a runtime smoke test, not only TypeScript compilation. Decoder templates must include explicit separators around keywords such as `end`; otherwise a variable ending in `_` can merge into an identifier like `variable_end`, producing a runtime failure even when the Lua remains lexically valid.

**Why:** The default obfuscation path for a trivial `print("Hello World!")` produced decoder expressions where a variable and `end` were concatenated, so the generated script was not functionally correct.

**How to apply:** Keep a minimal `print` fixture plus string-encryption and default-option fixtures. Validate syntax in CI with Lua/Luau tooling and execute the decoded result when possible.