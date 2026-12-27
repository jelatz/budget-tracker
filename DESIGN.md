# DESIGN.md — Budget Tracker (Financial Freedom Home)

## 1. Aesthetic Direction & Domain Fit
- **Domain & Purpose:** Personal cashflow, debt payoff, and Financial Freedom planning ledger built for everyday Filipino PHP earners juggling liquid banks, credit cards, multi-term installment loans, and semi-monthly paydays.
- **Visual Mood & Polarity:** Adaptive (Crisp White light-first default + deep Slate dark mode parity) — daylight clarity inspired by clinical personal ledgers, prioritizing immediate comprehension over decorative dashboards.
- **Core Principle:** Lead with one calm number, one next milestone, and one concrete action per block; use whitespace, alignment, and `tabular-nums` before borders or fills.

## 2. Color Tokens (1 Neutral Scale + 1 Accent + Semantic Status Only)
| Token | Light Hex | Dark Hex | Usage |
| :--- | :--- | :--- | :--- |
| `bg-canvas` (`ledger-canvas`) | `#FFFFFF` | `#090B10` | Page and app background |
| `bg-surface` (`ledger-surface`) | `#FFFFFF` | `#11151E` | Cards, panels, drawers, sheets |
| `bg-subtle` (`ledger-subtle`) | `#F4F6F9` | `#191F2C` | Inner metric wells, empty states, skeletons |
| `bg-selected` (`ledger-selected`) | `#E2E8F0` | `#232B3B` | Active chip or pressed row fill |
| `border-default` (`ledger-border`) | `#E2E8F0` | `#232A38` | `1px` dividers and card outlines |
| `border-strong` (`ledger-border-strong`) | `#CBD5E1` | `#354054` | Input outlines and emphasized hairlines |
| `text-primary` (`ledger-ink`) | `#0F172A` | `#F8FAFC` | Headings, body, key currency figures (`>= 7:1` on canvas) |
| `text-secondary` (`ledger-ink-secondary`) | `#475569` | `#94A3B8` | Labels, metadata, due dates (`>= 4.5:1` on canvas) |
| `text-muted` (`ledger-ink-muted`) | `#64748B` | `#64748B` | Placeholders and disabled captions only |
| `accent-primary` (`brand-500` / `400`) | `#2563EB` | `#60A5FA` | Primary CTA, active nav, progress fills, focus rings |
| `accent-soft` (`brand-50` / `950`) | `#EFF6FF` | `#14233C` | Tinted primary action wells and active stage chip |
| `status-positive` (`ledger-pine`) | `#047857` | `#34D399` | Liquid cash, completed stages, cashflow relief unlocked |
| `status-negative` (`ledger-terracotta`) | `#DC2626` | `#F87171` | Debt balances, overdue bills, high DTI warning |
| `status-warning` (`ledger-ochre`) | `#B45309` | `#FBBF24` | Upcoming dues, caution stage thresholds |
| `status-info` (`ledger-teal`) | `#0369A1` | `#38BDF8` | Neutral informational callouts |

## 3. Typography Scale & Font Pairing
- **Headings:** System display sans (`var(--font-display)` / `system-ui`), weights `600–700`, tracking `-0.02em` on page titles and hero figures.
- **Body / UI:** System sans (`var(--font-display)` / `system-ui`), base `14px`–`15px`, line-height `1.45–1.55`.
- **Figures / Money:** `tabular-nums` (`TABULAR_NUMS_STYLE`) on **every** peso amount, day count, percentage, runway month, and debt-free date so columns align cleanly without jitter.
- **Scale:**
  - `page-title`: `24px–28px / 700` (`Home`)
  - `hero-figure`: `30px–36px / 700` (`Safe to Spend` / `Stage Title`)
  - `section-title`: `16px / 700` (`Financial Freedom`, `Next Payday & Upcoming Dues`)
  - `metric-value`: `16px–20px / 700` (`Net Liquid`, `Essential Runway`, `Debt Load`)
  - `body`: `14px / 400–500`
  - `caption`: `11px–12px / 600` (uppercase tracked labels used sparingly for section eyebrows only)

## 4. Layout, Grid & Density
- **Breakpoints & Ergonomics:** Single-column mobile flow (`360px–430px`) scaling smoothly into centered max-width `1152px` (`WebMaxPageWidth`) desktop grid with persistent sidebar nav. Verified across all 8 presets (`360×780`, `390×844`, `430×932`, `844×390`, `768×1024`, `1024×768`, `1280×800`, `1440×900`).
- **Home Vertical Rhythm (Block Order):**
  1. `SafeToSpendCard` — Immediate cash left until next payday (`+Liquid` minus `-Due before payday`).
  2. `FinancialFreedomCard` — 4-stage Financial Freedom ladder, next cashflow relief milestone, next concrete best move, and 3 compact metrics (`Net Liquid`, `Essential Runway`, `Debt Load`).
  3. `RemainingPayablesCard` — Next payday countdown + due-before-payday bills/cards with inline `Pay` / `Pay Bill` actions.
  4. `SpendingOverviewCard` — Today/month spending vs monthly budget cap.
  5. `QuickBalanceStrip` — `Cash & Banks` vs `Total Debt` links to `/accounts` and `/commitments`.
- **Spacing:** Strict `4px` / `8px` scale (`4, 8, 12, 16, 20, 24, 32`). Card internal padding `16px–20px`; vertical gap between Home blocks `16px–20px`.
- **Safe Area & Touch Targets:** `SafeAreaView` with `edges={['top', 'left', 'right']}` inside `AppTabs`; every tappable button/row/link meets `>= 44×44` pt/px hit target.
- **Radii:** Controls `10px–12px`, cards `16px–20px`, progress segments `9999px`, chips/pills `9999px` (status only).

## 5. Component Rules & Required States
- **Buttons:** One emphasized primary CTA per section/card using solid `brand-500` (e.g., `Log Spend` on header, `Pay Bill` or `Add Accounts` inside empty/action slots); secondary text links use `brand-500` / `brand-400` with neutral `chevronRight` `AppIcon` (never raw `→` text arrows).
- **Icons:** Strictly `AppIcon` (MaterialIcons-backed named vector set: `target`, `shield`, `calendar`, `checkCircle`, `chevronRight`, `warning`). Zero emoji UI chrome inside `FinancialFreedomCard`.
- **Dark/Light Parity:** Consume `Colors` / `useTheme()` and NativeWind `dark:` `ledger-*` / `brand-*` classes exclusively — zero hardcoded hex literals in components.
- **11-State Coverage (`FinancialFreedomCard` & Home):**
  1. Cold load: Theme-matched pulsing/neutral skeleton blocks matching populated card height (zero layout jump).
  2. Populated: 4-stage horizontal bar, stage title + rationale, Next Cashflow Relief callout (month, unlocked `/mo`, 6-month relief preview, estimated debt-free month), Next Best Move action row, and 3-stat horizontal strip.
  3. Empty: Zero accounts and zero commitments displays concise onboarding guidance + `Add Account` primary CTA routing to `/accounts`.
  4. Filtered no-results: `N/A` on Home summary card (no client-side search filter on this block; filters live on `/spending` and `/accounts`).
  5. In-flight lock: N/A for pure read-only derived metrics; quick-action navigation routes without duplicate triggers; mutations on sibling `RemainingPayablesCard` keep existing in-flight locks.
  6. Validation preserving input: `N/A` (no form inputs inside `FinancialFreedomCard`).
  7. Network/server error retry: Displays clear error state with `Retry` button (`>= 44px`) wired to `refresh()`/`reload()`.
  8. Auth/session expired: Handled by global `AuthGate` preserving redirect context; card renders no sensitive numbers when unauthenticated.
  9. Destructive confirmation: `N/A` (card performs read-only analysis and navigation only; no destructive mutations).
  10. Offline/stale sync: Reflects local SQLite/state immediately while header/sidebar shows sync badge (`Cloud Synced` / offline status).
  11. Viewport & keyboard modes: Clean reflow down to `360px` width (3-stat row wraps gracefully if narrow, `numberOfLines` + `flex-1 min-w-0` prevent clipping), `accessibilityRole` + `accessibilityLabel` on all interactive controls, `:focus-visible` outline on web.

## 6. Copy, Voice & Realistic Data
- **Tone:** Direct, calm, encouraging, mathematically honest — never preachy, hype-driven, or vague.
- **Copy Examples:**
  - `STAGE 1 OF 4 · STABILIZE`
  - `Pay off Maribank CC` — `Frees ₱4,608.00/mo pressure and reduces revolving utilization`
  - `Next Relief: Mar 2027` — `Unlocks ₱7,299.98/mo` (`₱25,380.98/mo freed within 6 mos`)
  - `Est. Debt-Free: Nov 2028`
- **Forbidden:** Zero fake stats, stock personas, or AI buzzwords (`Supercharge`, `Unlock potential`, `Elevate`, `Seamless`, `No bloat. Just speed.`). Never render raw route paths (`/accounts`, `/commitments`) as subtitles.

## 7. Motion & Interaction Budget
- `150ms–200ms ease-out` opacity/background feedback on pressables; static layout sections render immediately at `opacity: 1` (no scroll-fade reveals, no `hover:scale-105`, no `animate-ping` dots).

## 8. Explicit Anti-Slop Do's & Don'ts
- **DO:** Keep 1 primary accent (`#2563EB`), semantic pine/terracotta/ochre strictly for financial meaning, `tabular-nums` on every figure, and `>= 44×44` tap targets.
- **DON'T:** No purple/indigo gradients, `bg-clip-text` headlines, `blur-3xl` orbs, glassmorphism, `✨`/emoji UI chrome, rainbow icon boxes, `border-l-4` stripe stacks, `→` CTA arrows, or reflexive 3-card SaaS hero grids.
