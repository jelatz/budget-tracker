# DESIGN.md — Budget Tracker (Crisp Minimal Fintech Revamp)

## 1. Aesthetic Direction & Domain Fit
- **Domain & Purpose:** Personal cashflow, bills, debt payoff, and Financial Freedom planning ledger built for everyday Filipino PHP earners juggling liquid banks, e-wallets, credit cards, multi-term installment loans, and semi-monthly paydays.
- **Visual Mood & Polarity:** Adaptive Light-first Crisp Minimal Fintech (Wise / Apple Wallet clarity) with full deep Slate dark-mode parity — calm soft-neutral canvas, pure-white grouped sheets, whisper-thin hairlines, and charcoal primary controls so financial figures breathe effortlessly.
- **Core Principle:** One hero number per screen, flat grouped white sheets with `1px` hairlines instead of nested bordered cards, calm charcoal actions, and progressive disclosure (every detail stays one tap away).

## 2. Color Tokens (1 Neutral Scale + Calm Charcoal Action + 1 Accent + Semantic Status Only)
| Token | Light Hex | Dark Hex | Usage |
| :--- | :--- | :--- | :--- |
| `bg-canvas` (`ledger-canvas`) | `#F7F8FA` | `#0A0D12` | Soft neutral app and page background |
| `bg-surface` (`ledger-surface`) | `#FFFFFF` | `#121721` | Flat grouped sheets, modals, drawers, bottom nav |
| `bg-subtle` (`ledger-subtle`) | `#F1F4F8` | `#1A2130` | Active chip track, subtle icon wells, skeletons |
| `bg-selected` (`ledger-selected`) | `#E5EAF1` | `#232C3D` | Pressed row fill and selected neutral states |
| `border-default` (`ledger-border`) | `#EAEEF4` | `#1E2633` | `1px` inset row hairlines and quiet sheet edges |
| `border-strong` (`ledger-border-strong`) | `#CBD5E1` | `#334155` | Input outlines and emphasized hairlines |
| `text-primary` (`ledger-ink`) | `#0F172A` | `#F8FAFC` | Headings, body, key currency figures (`>= 7:1` on canvas/surface) |
| `text-secondary` (`ledger-ink-secondary`) | `#475569` | `#94A3B8` | Labels, metadata, due dates (`>= 4.5:1` on canvas/surface) |
| `text-muted` (`ledger-ink-muted`) | `#64748B` | `#64748B` | Placeholders and disabled captions only |
| `action-primary` (`ledger-action`) | `#111827` | `#F8FAFC` | Calm charcoal primary CTAs & integrated `+` button (text `#FFFFFF` / `#0A0D12`) |
| `accent-primary` (`brand-500` / `400`) | `#2563EB` | `#60A5FA` | Active nav state, progress bars, inline links, `:focus-visible` rings only |
| `accent-soft` (`brand-50` / `950`) | `#EFF6FF` | `#14233C` | Active nav/stage subtle tint |
| `status-positive` (`ledger-pine`) | `#047857` | `#34D399` | Income credits, synced icon, completed stages |
| `status-negative` (`ledger-terracotta`) | `#DC2626` | `#F87171` | Overdue bills, credit card debt warnings |
| `status-warning` (`ledger-ochre`) | `#B45309` | `#FBBF24` | Upcoming dues nearing deadline |
| `status-info` (`ledger-teal`) | `#0369A1` | `#38BDF8` | Neutral informational callouts |

## 3. Typography Scale & Font Pairing
- **Headings:** System display sans (`var(--font-display)` / `system-ui`), weights `600–700`, tracking `-0.02em` to `-0.03em` on page titles and hero figures.
- **Body / UI:** System sans (`var(--font-display)` / `system-ui`), base `14px–15px`, line-height `1.45–1.55`.
- **Figures / Money:** `tabular-nums` (`TABULAR_NUMS_STYLE`) on **every** peso amount, day count, percentage, installment count, and date so columns align cleanly without jitter.
- **Scale:**
  - `hero-figure`: `34px–38px / 700 / -0.03em` (one hero number per screen)
  - `page-title`: `22px–24px / 700 / -0.02em` (`Home`, `Debts`, `Accounts`, `Spending`)
  - `section-header`: `13px / 600` (quiet sentence-case muted label above grouped sheets — avoid uppercase eyebrows everywhere)
  - `row-title`: `15px / 600`
  - `row-meta`: `13px / 400`
  - `numeric-amount`: `15px–16px / 600–700`

## 4. Layout, Grid, Navigation & Progressive Disclosure
- **Breakpoints & Ergonomics:** Single-column mobile flow (`360px–430px`) scaling into a centered max-width `1152px` (`WebMaxPageWidth`) desktop grid with persistent sidebar nav. Verified across all 8 presets (`360×780`, `390×844`, `430×932`, `844×390`, `768×1024`, `1024×768`, `1280×800`, `1440×900`).
- **Mobile Bottom Navigation (5-Slot Bar):** `Home`, `Spending`, integrated center charcoal `+` Quick Log button, `Debts`, `Accounts` — completely eliminates the overlapping floating `+` FAB and duplicate header CTA buttons. Desktop retains sidebar nav with a single clean `Log Spend` button.
- **Compact Single Top Bar (`52px`):** Screen title on left; quiet sync status icon + menu/settings icon (plus subtle `+` add icon on `Debts` and `Accounts`) on right — removes double stacked headers.
- **Screen Architecture (Open-Canvas Hero + Flat Grouped Sheets):**
  1. **Home (`/dashboard`):**
     - Open-canvas Hero (no outer card border): `Safe to spend until Jan 8`, hero `₱34,612.59`, expandable single cash-minus-dues line (`₱47,858.27 cash − ₱13,245.68 due`), and 2 quiet summary pills (`Net Liquid ₱28,886` and `Freedom · Stage 1 ›` opening the full Financial Freedom sheet on tap).
     - `Coming Up` flat white grouped sheet (`1px` inset `#EAEEF4` hairlines): Next Payday row (`BloomGardens Payday · Jan 8` with `Log` chip) + up to 4 due-before-payday rows with quiet inline `Pay` action + `See all debts ›` footer link.
     - `January Spending` flat white grouped sheet: total spent vs monthly cap bar + top 3 category rows + `View activity ›`.
  2. **Debts & Bills (`/debts`):**
     - Open-canvas Hero (no stacked KPI cards): `Total remaining debt`, hero `₱578,270.47`, single sub-line `₱13,245.68 due before payday · ₱13,608.00 card bills`.
     - Compact filter pill row (`All`, `Cards`, `Loans`, `Bills`) with a collapsible `Search` icon toggle (search input expands only when tapped).
     - Flat white grouped sheets per section (`Credit Cards`, `Loans & Bills`) with clean hairline-separated 2-line rows (**zero nested inner gray boxes**; tapping any card/loan opens its detail/action sheet; paid-off items live inside a collapsed `Paid off (1) ›` disclosure row).
  3. **Accounts (`/accounts`):**
     - Clean segmented switch (`Accounts` | `Paydays`); Backup stays in Settings.
     - Open-canvas Hero: `Liquid cash`, hero `₱47,858.27`, muted sub-line `Net liquid ₱28,886.36 across 9 accounts`.
     - Flat white grouped sheets by type (`Banks & Cash`, `Credit Cards`) with single-line rows (monochrome vector icon + name + right-aligned `tabular-nums` balance + chevron; tapping opens Set Balance / Transactions / Edit action sheet — no inline edit/delete clutter).
  4. **Spending (`/transactions`):**
     - Compact month switcher (`‹ January 2027 ›`) above open-canvas Hero (`₱4,500.00` spent + single sub-line `Today ₱4,500.00 · Income ₱0.00`).
     - Concise type chips (`All`, `Expense`, `Income`, `Transfer`) + collapsible search/filter sheet trigger.
     - Date-grouped flat white ledger sheets (`Today · Jan 1`, `Dec 31`) with hairline-separated rows.
- **Spacing:** Strict `4px` / `8px` scale (`4, 8, 12, 16, 20, 24, 32`). Sheet internal row padding `14px–16px` horizontal, `12px–14px` vertical; vertical gap between sections `20px–24px`.
- **Safe Area & Touch Targets:** `SafeAreaView` with `edges={['top', 'left', 'right']}` inside `AppTabs`; every tappable control, row, and icon button meets `>= 44×44` pt/px hit area; mobile inputs `>= 16px`.
- **Radii:** Grouped sheets `16px`, controls & inputs `10px–12px`, pills/chips/center `+` button `9999px`.

## 5. Component Rules & Required States (11-State Checklist)
- **Buttons:** One calm charcoal (`#111827` / `#F8FAFC`) primary CTA per view/sheet with plain verb label (no decorative `→`). Inline row actions (`Pay`, `Log`) stay compact and calm (`>= 44px` hit target). Lock (`disabled` + spinner) during async submits.
- **Icons:** Strictly named vector icons (`AppIcon`). Zero emoji UI chrome, zero rainbow pastel icon boxes. Provide explicit `accessibilityRole` and `accessibilityLabel` on all custom and icon-only interactive controls.
- **Inputs:** Explicit accessible labels; inline errors (`role="alert"`, `aria-invalid="true"`) preserving user typing.
- **Dark/Light Parity:** Consume `Colors` / `useTheme()` and NativeWind `dark:` `ledger-*` / `brand-*` classes exclusively — zero hardcoded hex literals in components.
- **11-State Coverage:**
  1. **Initial / Cold Load:** Theme-matched flat skeleton rows matching final sheet geometry (zero layout shift).
  2. **Populated / Ideal:** Clean truncation (`numberOfLines={1}` + `flex-1 min-w-0`), right-aligned `tabular-nums` amounts, uneven realistic names.
  3. **Empty / First-Time:** Concise guidance + single calm charcoal primary CTA (`Add Account`, `Add Obligation`, or `Log Spend`).
  4. **Filtered / No Results:** Plain statement of active search/filter + one-tap `Clear filters` button (Debts, Accounts, Spending).
  5. **Loading / In-Flight:** Disabled duplicate submit buttons, inline spinner, optimistic vs. confirmed sync toast.
  6. **Validation / Field Errors:** Inline error messages near inputs preserving user typing across all sheets/modals.
  7. **Network / Server Error:** Non-destructive error state inside sheet with clear `Retry` button (`>= 44px`).
  8. **Auth Expired:** Handled globally by `AuthGate` preserving drafts/redirect context; zero sensitive numbers shown unauthenticated.
  9. **Destructive Confirmation:** Two-step confirmation sheet with consequence summary and `Cancel` escape (delete account/obligation/transaction, clear all, sign out with unsynced changes).
  10. **Offline / Degraded Sync:** Quiet sync icon indicator in top bar + offline/pending queue card inside Settings with last-synced timestamp.
  11. **Viewport & Input Modes:** Clean reflow `360px` to `1440px`, `KeyboardAvoidingView` + `keyboardShouldPersistTaps="handled"`, `:focus-visible` cobalt rings on web, `Escape` sheet dismissal.

## 6. Copy, Voice & Realistic Data
- **Tone:** Calm, direct, mathematically honest Filipino PHP personal ledger — never preachy, noisy, or promotional.
- **Realistic Copy:** `Safe to spend until Jan 8`, `BloomGardens Payday`, `Motorcycle · 24/36 paid`, `Helper · Every 2 wks`, `Maribank Debit`, `Unionbank CC`, `Shopee Pay Later · Next Feb 15`.
- **Forbidden:** Zero fake vanity stats (`99.9%`, `10k+`), stock personas (*Sarah Chen*, *Acme Corp*), AI buzzwords (*Supercharge*, *Unlock*, *Elevate*, *Seamless*), staccato fragments, or raw internal route paths (`/accounts`, `/debts`) as subtitles.

## 7. Motion & Interaction Budget
- `150ms–200ms ease-out` opacity/press transitions and smooth bottom-sheet presentation; `Escape` closes modals/sheets on web; respect `prefers-reduced-motion`. Static sections render immediately at `opacity: 1` (no scroll-fade reveals, no `hover:scale-105`, no `animate-ping` dots).

## 8. Explicit Anti-Slop Do's & Don'ts
- **DO:** Use open-canvas hero numbers, flat white grouped sheets on `#F7F8FA` canvas, whisper-thin `#EAEEF4` inset hairlines, calm charcoal primary actions, single cobalt accent (`#2563EB`), `tabular-nums`, vector icons only, and progressive disclosure sheets.
- **DON'T:** No card-itis, no nested gray boxes inside cards, no purple/indigo gradients, no `bg-clip-text` headlines, no `blur-3xl` orbs, no glassmorphism, no `✨`/emoji UI chrome, no rainbow pastel icon boxes, no `border-l-4` stacks, no `→` on action CTAs, no uppercase eyebrows on every block, and no floating FAB overlapping card content.
