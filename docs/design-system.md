# GUNX SMART BUSINESS — Foundation Design System

**Status:** Phase 1 foundation baseline  
**Audience:** product, design and engineering  
**Product standard:** flagship business platform; Tanzania-first, international-ready.

## Product principles

1. **Clarity before decoration.** The next best action and the business-critical number must be obvious.
2. **One coherent system.** Owner, staff and platform administration share visual language, not permissions or data.
3. **Operational speed.** Common tasks must require few taps and remain usable on lower-powered Android devices.
4. **Truthful data.** Never animate fabricated business metrics or display demo values as live business data.
5. **Accessible by default.** Readable contrast, scalable text, minimum 44pt touch targets, clear focus/pressed/disabled states.
6. **Progressive disclosure.** Advanced controls stay available without crowding the primary workflow.

## Brand tokens

- Primary: deep navy `#0B1F3A`; deepest canvas `#07172B`.
- Action/success: emerald `#0F9D72` / `#21B987`.
- Profit/highlight: restrained gold `#D6AD55`.
- Light canvas: `#F4F7FB`; dark canvas: `#07172B`.
- Text and surfaces must come from `src/design/tokens.ts`; avoid introducing one-off hex values in new components.

## Layout and responsive rules

- Mobile-first; use a single-column flow on narrow phones.
- Use 2-column KPI layouts only when each card retains readable labels and values; use 3+ columns only when width permits.
- Tablet content max width: 1120px; desktop content max width: 1280px; wide analytics workspaces may use up to 1440px. Center content rather than stretching lines across the viewport.
- Standard mobile gutter: 16px; tablet gutter: 24px; desktop gutter: 32px. Section gaps: 20px mobile/tablet and 24px desktop.
- At 1024px and above, prefer a persistent desktop navigation rail or clearly grouped horizontal navigation, wider data tables and multi-column work areas; do not simply scale phone cards.
- At 1440px and above, cap content width and preserve readable line lengths. Keep key actions visible without requiring a bottom-of-page scroll.
- Desktop layouts must retain a usable compact mode when the browser window is resized or split-screened.
- Minimum interactive target: 44px.
- Bottom navigation is reserved for the highest-frequency destinations; secondary modules live in a clearly grouped More/Modules area.
- Avoid horizontal overflow, nested scrolling, duplicate shortcuts and repeated KPI cards.

## Typography

Use a consistent hierarchy: Display 30, Title 24, Heading 18, Body 15, Supporting 13, Caption 11. Use semibold/bold for hierarchy, not all-caps everywhere. Currency and quantities should use tabular figures where supported and never truncate critical totals without a way to inspect them.

## Components

- Cards: consistent radius, border, padding and elevation; no blur effects.
- Buttons: primary emerald action, secondary outlined/neutral, destructive red; show loading and disabled states.
- Inputs: persistent labels, visible validation, keyboard-appropriate input mode.
- Status: text + icon/shape; never rely on color alone.
- Empty/loading/error states: explain what happened and the next safe action.
- Charts: label axes/periods and show source freshness; do not fabricate values to make a chart look live.

## Theme behavior

- Light and dark themes use the same semantic tokens and hierarchy.
- Persist the user's explicit theme choice; support system preference only as the initial default if that can be introduced without changing existing account/session behavior.
- Verify contrast and component states in both modes.

## Navigation and role boundaries

- Keep exactly three dashboard experiences: Owner, Staff and Super Admin.
- Owner navigation exposes only the active tenant's authorized modules.
- Staff navigation is generated from verified role/permission grants.
- Super Admin navigation is platform administration only; never add routine access to private tenant transactions, customers, staff records or profit.
- Hiding a menu item is not authorization; backend RLS/RPC remains authoritative.

## Performance budgets and acceptance checks

- No unbounded history fetches for dashboard charts; request bounded ranges/aggregates and paginate detail lists.
- Avoid rerendering the whole application for local input state.
- Defer non-critical panels and expensive charts until needed.
- Images must be resized/compressed for their display size and cached appropriately.
- Test on a low-memory Android device and narrow viewport (360dp), plus tablet/web.
- Every phase-one screen passes: no clipped text, no horizontal overflow, keyboard-safe forms, visible loading/error states, both themes, SW/EN labels, and role-safe navigation.
- CI acceptance: TypeScript check, Expo web export, relevant unit/contract tests, Android build verification. A successful web export alone is not a production release certificate.

## Rollout discipline

Foundation changes are developed on a feature branch. Preserve authentication, database schema, tenant policies, existing POS/Stock workflows and the approved logo. No production deploy or merge until review and CI pass.
