---
name: LuarGuard Brand Identity Alignment
description: How the LuarGuard logo colors dictate the dashboard theme.
---

## Decision
The uploaded LuarGuard logo is the authoritative brand asset. Its color palette — deep blue background with silver/gray shield and stars — is the source of truth for the dashboard theme.

**Why:** The logo's visual identity is blue + silver, so the accent color is silver-blue (`#c0c7d6`) and the base background is very dark navy (`#020617`) echoing the logo's deep blue tones while preserving the glassmorphism aesthetic.

**How to apply:**
- The logo file lives in `artifacts/dashboard/public/luarguard-logo.png` and is referenced via the asset system (`@/assets/luarguard-logo.png.asset.json`) which resolves to `/luarguard-logo.png` at runtime.
- Keep the glass-card treatment (white-transparent + blur) and only shift accent colors when the logo or brand changes.
- Use the primary accent color (`#c0c7d6`) for CTAs, active states, badges, and hover glows.
- Avoid introducing unrelated accent colors (e.g. emerald greens) unless they serve a semantic purpose and the user explicitly requests them.
- The CSS lives in `artifacts/dashboard/src/styles.css` (imported by main.tsx) — NOT `index.css` (which is the default scaffold CSS, not used).
