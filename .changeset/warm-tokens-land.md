---
'@kf/tokens': minor
---

Ship the design tokens as generated CSS (KF-S0-FE-002).

- `@kf/tokens/tokens.css` holds the `--kf-*` variables for light and dark, switched by the `.dark` class. A `.light` subtree opts out, which gate mode needs.
- `@kf/tokens/preset.css` is the Tailwind 4 preset. It clears Tailwind's default scales, so a class outside the token set generates no CSS.
- Arabic line heights, the mobile display size and reduced-motion durations are handled in the variables, not in components.
