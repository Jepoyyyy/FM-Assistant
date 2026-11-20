# Neo-Brutalist Technical UI Playbook

Apply this design system for utilitarian, editorial technical developer interfaces (agenticskills.io style).

## Core Rules
1. **Zero Border Radius**: Every element must use `rounded-none` (cards, inputs, badges, modals, buttons).
2. **Hairline Borders**: High-contrast, sharp 1px borders (`border border-[#e5e5e5]` or `border-[#0a0a0a]`). Structure containers like technical grid layouts.
3. **Color Palette**:
   - Surface: `#ffffff`, subtle `#fafafa`, terminal/dark `#0a0a0a`.
   - Text: High-contrast `#0a0a0a` or `#171717`, secondary `#6b6b6b`.
   - Accent: High-visibility orange (`#ff5722` or `#f97316`) for interactive elements, highlights, and active badges.
4. **Typography Hierarchy**:
   - Technical metadata, timestamps, tags, labels: `font-mono uppercase tracking-wider text-[10px]` or `text-xs`.
   - Headings & Copy: Clean grotesque sans-serif (`Geist Sans` or `Inter`) with tight tracking (`tracking-tight`).
5. **Shadows & Depth**: No blurred box-shadows. Use either `shadow-none` or hard drop shadows such as `shadow-[2px_2px_0px_#0a0a0a]`.
6. **Anti-Patterns**: Never use gradients, pill-shaped buttons, rounded borders (`rounded-md`, `rounded-full`), or soft blurred shadows.
