# Interface conventions

How Securo's screens behave, for anyone changing the frontend. This is a living guide (ADR 0075): when a pull request changes one of these conventions, it updates this file in the same pull request. Colours, fonts and radii come from the theme tokens in `frontend/src/index.css` and `frontend/src/lib/themes.ts`; the components are in `frontend/src/components/ui/`.

## Hints

- **A control's explanation is a styled hint, never the native `title`.** The native one shows after about a second, in the operating system's style, and never on touch. Wrap the control in `Hint` from `frontend/src/components/ui/tooltip.tsx`: `<Hint label={t('...')}>{control}</Hint>`. It also works around a Radix trigger rendered `asChild`, such as a popover's.
- **An icon-only control keeps its own `aria-label`.** The hint is the visible part of the same name, not a replacement for it.
- **A control whose text can hide keeps its hint at every width.** This covers a label shown only from `sm` up, and a collapsed sidebar. With the text gone, the hint is what still names the control.
- **An abbreviated label names itself in full** in its hint (`3M` → "Last 3 months", `W` → "Weekly"), worded for the screen it is on. On a forward-looking screen, `3M` means the coming months.
- **One look for every tooltip.** `TooltipContent` uses the chart tooltips' surface: card background, thin border, 0.75rem corners, a soft shadow, 12px text, no arrow. A screen does not restyle it, and its contents assume that surface (no classes drawn for a dark block).
- **One timing.** `TooltipProvider` is mounted once in `frontend/src/App.tsx`. It waits 400 ms before the first hint, with a 300 ms skip window so neighbours open at once. The enter animation keys on `delayed-open` / `instant-open`, which is how Radix marks an open tooltip.
- **No `cursor-help`.** A "?" icon is a hint trigger like any other: it lights up on hover and shows its hint. The pointer stays as it is.
- Hints do not show on touch. A control that needs more than its icon on a phone needs a visible label there.

## Dropdowns and selectors

- **Use the shared kit for new or changed dropdowns.** A form value uses `Select` from `frontend/src/components/ui/select.tsx`; a list of actions uses `DropdownMenu` from `frontend/src/components/ui/dropdown-menu.tsx`. Category, payee and other searchable pickers keep their existing shared components. Do not build another menu or add a native `<select>` for the same interaction. Migrate older controls when their screen is changed, rather than restyling unrelated pages.
- **Every dropdown except a date picker is searchable.** With the list open, typing locates options without requiring a visible search field; preserve the shared Radix type-ahead in selects and action menus, with a meaningful `textValue` when icons or flags precede the label. Searchable category/payee pickers keep their existing search field. Calendar/date pickers are exempt.
- **One surface and alignment.** Use the theme’s popover surface and foreground, a thin border, 0.75rem corners and a soft shadow. A select opens by its trigger, at least as wide as it, with its height bounded by the available viewport; the options scroll inside it. Keep labels readable on narrow screens and the chevron separate from the value.
- **Selection stays visible while another option is hovered.** Keep the selected item’s checkmark and a selected background; hover and keyboard focus use the accent surface. A disabled item cannot be picked or gain a hover state. Triggers keep the shared kit's border (`border-input` on `Select`, `border-border` on calendar and month controls).
- **Keyboard and focus behavior comes from the shared kit.** Give every trigger a visible, associated label (or an accessible name for an icon action). Preserve arrows, type-ahead, Enter/Space on triggers, Enter to select and Escape to close; text inputs keep Space for the search query. Closing returns focus to the trigger. Opening a menu inside a modal does not close the form or discard its fields.
- **Currency options start with their international code.** Show the code before the name (for example, `BRL — Brazilian Real`); a flag is decorative. Sort currency options alphabetically by code, including a saved currency temporarily missing from the loaded list. The shared `CurrencySelect` in `frontend/src/components/currency-select.tsx` uses a visible search field: typing any part of a code or name filters the list immediately, ignoring case and accents. Preserve the names supplied by the currency catalogue; platform-localized names are a fallback when no catalogue name is available and may also serve as search aliases. Filtering keeps alphabetical order and the panel’s height so the search field does not jump. The currency list hides its scrollbar while keeping wheel, touch and keyboard scrolling; it does not disable overflow.
- **Optional means a visible way to choose none.** An optional selector offers a translated “None” option; a required selector shows a placeholder until a value is chosen and keeps form validation. Long searchable lists reuse a searchable picker rather than shrinking or clipping the menu.

## Contrast

- **A control holds 3:1 against what surrounds it** (WCAG 1.4.11, non-text contrast). This applies to its boundary, and to the parts that show its state: a switch's track and knob, a checkbox's box, a selected segment.
- **Check it in both themes against the tokens, not by eye.** A pull request that claims a contrast gives the computed ratio for each theme. Light-theme pairs that fail for controls:

  | Pair | Ratio |
  |------|-------|
  | `--muted` on `--card` | 1.10:1 |
  | `--input` / `--border` on `--card` | 1.19:1 |

  These pass:

  | Pair | Light | Dark |
  |------|-------|------|
  | `--muted-foreground` on `--card` | 4.76:1 | 5.53:1 |
  | `--primary` on `--card` | 4.47:1 | 5.98:1 |

- Text follows WCAG's text contrast (4.5:1 for body text).
- **Outlined controls keep the theme's light border.** Buttons, inputs, selects, date and month pickers draw their boundary with `--input` / `--border`, as the shared kit sets it; do not recolor it to `--muted-foreground` to reach 3:1. The dark outline changed the look of every screen that uses the shared controls and was reverted.

## Responding to a click

- **A click shows its effect in the next frame.** When what it opens takes long to render (a tab with charts, on a slower machine), the control marks itself from its own state and the rest renders as a transition (`startTransition`). Rendered inside the click, the page stays frozen with the old choice marked, as if the click had not been taken. The report tabs (`ReportTabList` in `frontend/src/pages/reports.tsx`) do this.
- **What a transition defers is checked where it is used, not only where it is set.** Until a transition commits, other clicks still see the state from before it, so a value that must fit the current view (a report's interval) is held to that view's options at render. `reports.tsx` derives `interval` and `rangeKey` from what was picked and what the active tab offers. A fallback range also uses offset 0: an offset belongs to the picked preset, so its dates, navigation and saved range must not carry that offset into a different preset. `frontend/src/pages/reports.test.tsx` covers overlapping tab switches and valid remembered offsets.
- **Animations stay.** A chart's entry animation is not the delay to remove; the delay is the time before anything changes.

## Touch targets

- **A control on a phone is at least 44 × 44 px to tap, whatever the size of its icon.** The phone header's buttons (menu, search, notifications, assistant, privacy, user menu) are 44 px boxes around icons that keep their 18–20 px (`MOBILE_HEADER_BUTTON` in `frontend/src/components/app-layout.tsx`). Negative margins on the first and last keep the icons where the bar's padding puts them, and the bar keeps its 56 px height.
- **A badge sits on the icon, not on the target's corner.** A count anchored to a 44 px box floats away from the icon it belongs to; `NotificationBell` takes `badgeOnIcon` for that.
- **When the targets don't fit, text goes before the targets shrink.** The app's name next to the logo is hidden under 336 px, or under 384 px when the assistant's button makes five targets; the link keeps its accessible name.
- **A row of segments that can't fit wraps, it doesn't squeeze.** Each segment keeps its 44 px target and its label on one line. The Performance period buttons (`frontend/src/components/portfolio-performance.tsx`) wrap four to a row on a phone, a label longer than a quarter of the row taking the room it needs, and sit seven in a row from `sm` up, where a long label wraps inside its button. The return method toggle next to them takes its own row on a phone, and when one label doesn't fit half of it ("Ponderado pelo dinheiro" at 390 px) the two buttons stack.
- **On a phone, a page's tabs stay on one row.** The row fills the width, and when a language's labels don't fit it scrolls by swipe inside itself, as on Reports and Notifications. The Assets tabs (`frontend/src/pages/assets.tsx`) also bring the open tab into view, by scrolling the bar and never the page. A tab's decorative icon goes before its label does.

## Hover and states

- **Hover reads apart from the active state.** Hovering a control changes it visibly, and differently from how it looks when on or selected. A selected segment that only "gets more selected" on hover is not a hover state.
- **A disabled control looks disabled and does not react to hover.**

## Layout stability

- **The page does not move sideways when its height changes.** The document scrolls and the content is centred, so `html` reserves the scrollbar's gutter (`scrollbar-gutter: stable` in `frontend/src/index.css`). Without it, a page short enough to lose its scrollbar (a tab while it loads, or a short one) sits half a scrollbar to the right of the others.
- **A dialog does not squeeze the page.** Radix stands in for the scrollbar it hides with a `margin-right` on `body[data-scroll-locked]`; with the gutter reserved that would count it twice, so `index.css` sets it back to 0, inside `@supports (scrollbar-gutter: stable)`: a browser that cannot reserve the gutter (Safari before 18.2) keeps Radix's margin.
- **Text that changes while the user drags does not move the layout.** Whether a control wraps onto its own line must not depend on text that a drag changes (dates, a figure); otherwise it wraps on and off as the text changes and moves what is under the pointer or finger. The performance chart's "Clear selection" sits on the label line above the figure, with a negative margin so it doesn't make that line taller. It stays laid out with no period, only hidden, and the label reserves the width of its other state's text, so the button wraps (on a narrow phone) or doesn't the same way whether a period is selected or not (`frontend/src/components/portfolio-performance.tsx`).
- **A component that sizes itself from its own width keeps its height until it has measured.** Before the first measurement it reserves the height it will have at least, and it measures in a layout effect, so it never paints an empty frame. An empty frame collapses the page for that moment, and the browser sends a scrolled page back to the top. `CashflowSankey` in `frontend/src/components/reports/CashflowSankey.tsx` does this.

- **A calendar reserves room for six weeks.** Changing between five- and six-week months keeps the day grid’s height, so the navigation arrows stay in place and a constrained popup does not switch sides just because the month changed. `frontend/src/components/ui/calendar.tsx` reserves this space. Date-picker popups are bounded by the available viewport height and scroll internally on short windows.

## Optional dates

- **An optional date can be cleared without closing its form.** Opt into `DatePickerInput`’s `clearable` action for nullable dates. Clearing closes the calendar and returns an empty value; the form stays open. Required dates do not offer this action. The recurring form uses it for its end date.

## Recurring screens

- The recurring page and its create/edit, price-history and delete dialogs use styled hints for icon actions, associated form labels and the shared `Switch` for on/off settings. Card-detected recurring items show their last charge as text, including on touch, and keep full merchant names readable on a phone.
- Measured in the default theme’s light/dark modes: selected calendar text (`card` on `foreground`) holds 17.85:1 / 15.71:1; primary recurring actions (`card` on `accent-foreground`) hold 6.29:1 / 8.95:1. Income/expense text uses emerald/rose 700 in light mode and 400 in dark mode (at least 5.36:1 / 6.24:1 against the card).
- Shared calendar/month controls keep a distinct selected state and full month names in hints. Their navigation and modal close actions retain accessible names. Focusing a dialog’s close button or a calendar/month navigation button does not automatically open its hint: that extra layer would consume the first Escape instead of closing the dialog or picker. Hover still shows the hint. `frontend/src/components/month-stepper.test.tsx` and the recurring page/component tests cover the existing interactions.

## Dashboard widgets

- **A credit card's figure is what it asks for on its next due date.** The card's open bill (`open_bill_total`, the figure the card's page shows for that bill) leads, and the widget's total and what is left after paying add up those bills. The card's balance is a second line in `text-muted-foreground` (4.76:1 light, 5.53:1 dark on `--card`), shown only when it differs from the bill. It is labelled as the balance, not as the used limit: a connected card's balance is its used limit, installments due on later bills included, but a manual card's leaves out charges dated after today. A card with no known bill shows its balance. A shared credit line is one row: it owes what is left of its cards' open bills once the line's payments are counted (`line_open_bill_total`), and its balance while that is unknown. `CreditCardsWidget` in `frontend/src/components/dashboard-widgets.tsx` does this, covered by `frontend/src/components/dashboard-widgets.test.tsx`.

## Assistant workspace and Ask panel

- **The Assistant is one workspace plus one quick panel.** `/assistant` renders full-bleed outside `AppLayout` with its own 304px thread rail, 52px thread header, 720px answer lane and 316px context card. The main sidebar carries one top-level `Assistant` item when the assistant is available, with the `⌘J` shortcut. Management pages (`/agents`, `/agents/:id`, `/agents/providers`) also carry their own shell outside `AppLayout` and look like quiet settings pages.
- **Status is always a word plus an icon or dot, never colour alone.** `StatusChip` tones are run (blue, slow ring, `Working · 0:12`), warn (amber, clock, `Waiting for you`), ok (emerald, check, `Applied`), neutral (square, `Stopped`; x, `Dismissed`). Timers floor to whole seconds; durations read `12s` or `1m 05s`. A thread without a title says `New thread`, never `Untitled`.
- **Work folds, prose answers.** A finished turn shows `Worked for 12s · 3 steps` and expands into the real tool steps only. A running turn shows a shimmering `Working for 0:12` with real steps and Stop in the composer. User turns are right-aligned graphite bubbles using logical alignment and `dir="auto"` so English text stays readable in RTL; assistant answers are Markdown prose, not bubbles.
- **One decision point per proposal.** The proposal card owns `Apply change` and `Dismiss`; Dismiss is final and applied rows link to the created object. Reversible applied changes also offer `Undo` (create kinds, link/unlink transfers, archive/restore, categorize, and update kinds whose old values are in the payload). Undo reverses the change through the domain APIs, marks the resolution `undone`, shows `Undone · Changes reversed`, and is hidden for irreversible changes. The context card may say `Waiting for you` and focus the proposal in the thread, but never duplicates the buttons. Proposal decisions live on the server through `/api/agents/conversations/:id/proposals` (ADR 0103) and the `/undone` route, not only in the browser.
- **Answers can carry inline figures.** Assistant Markdown renders fenced `securo-stats` (a typographic stat row of 2 to 3 headline figures), `securo-bars` (ranked bars for the parts of an amount, proportional to the largest) and `securo-source` (one muted source line) in place of the code block. Invalid blocks fall back to the raw code block. Regular GFM tables use the same compact hairline style. The runtime prompt tells the agent to emit these blocks only with exact tool values. Storybook: `Agents/Answer blocks`.
- **Token usage is a quiet hint, not chrome.** A completed assistant turn with `input_tokens` / `output_tokens` shows the summed counts beside Copy (`1,234 in · 312 out`) inside a styled hint with the input/output breakdown. Turns without token counts show nothing.
- **Answers carry quiet actions beside Copy.** Completed answers show Helpful and Not helpful thumbs with styled hints and `aria-pressed`, stored on the message through `/api/agents/conversations/:id/messages/:messageId/feedback` (ADR 0105). The latest completed turn also offers Regenerate, which runs `/api/agents/conversations/:id/regenerate` and replaces the last answer in place without duplicating the question; a question sent with attachments cannot be regenerated because the files are not stored. Viewers can use both; failed ratings revert with a toast. Buttons keep 44px targets on phones and 32px from `md` up.
- **Suggested next questions sit under the answer.** The model may end an answer with a `securo-followups` fence; it renders as quiet outline chips in a labelled group (`Suggested follow-ups`), capped at 3 items of 120 characters, wrapping with 44px phone targets and compact 32px chips from `sm` up. Invalid blocks fall back to the code block and an empty list renders nothing. Clicking a chip fills and focuses the composer without sending; it works in the workspace and Ask panel for viewers too. No client-side fallback set of suggestions is added after an answer; the draft hero and empty Ask panel keep their own starter questions.
- **History keeps persisted turn facts.** A completed or stopped turn uses `turn_duration_ms` and `turn_stopped` from its user message for its fold and header/context status; timestamp derivation is only a fallback. A stopped historical turn renders the stopped fold and quiet body. The context card's Page context row shows the conversation's persisted `page_context_label`, or `None` when absent.
- **The composer is a glass card pinned to the bottom.** Autosizing textarea (54px to 160px), attach, voice, agent picker and a circular Send that becomes a red square Stop while a run is active. Controls keep 44px targets on phones and 32px on desktop. Empty-thread prompts fill the composer; they are never fake history.
- **Viewers get read-only chat.** When the assistant is enabled, viewers keep the Assistant workspace, Ask panel and AgentButton. The backend gives them only built-in read tools and no proposals or memory writes; the UI shows a quiet `Read only` chip and omits rename, delete, Apply, Dismiss, memory Undo and title generation. Write routes stay write-gated.
- **The Ask panel is docked, not floating.** `⌘J` opens a 600px Radix dialog panel at the inline end with a dimmed, blurred backdrop, the same timeline and composer as the workspace, a live page-context chip and compact History. On phones it is a full-screen sheet. Opening a page from a navigate card navigates behind the panel and keeps it docked. Expand goes to `/assistant?thread=:id` or `/assistant/new?agent=:id`. Motion respects `prefers-reduced-motion`.
- **The context card is quiet.** It shows Agent, Waiting for you only while a proposal is unresolved (or the last change once resolved), This thread, Context counts and Usage when a real quota exists. On a new thread it shows what the agent can use, with a `Not set up` line when those are empty. It has no Apply, Dismiss or provider metadata beyond the model subline.
- **The Assistant off page explains the server switch.** `/assistant` and `/assistant/new` render `AssistantOff` when the feature flag is off, not a redirect. It says an administrator turned the assistant off and offers `Back to Securo`; superusers also see the exact `AGENTS_ENABLED=true` server setting, a copy action and the restart note. No fake in-app toggle is shown because the switch is environment-only.
- **Inline answer figures live in the agent component map.** `components/agents/answer-blocks.tsx` and `components/agents/answer-blocks.test.tsx` cover the stat row, bars and source line; the `Agents/Answer blocks` Storybook stories show the rendered answer.

## Agent management pages

- **One management shell for Agents, Agent studio and AI providers.** The 236px rail, 52px breadcrumb header and Open Assistant action are shared. On narrow screens the rail becomes a horizontal strip. The studio is tabbed by URL (`?tab=profile|knowledge|tools|routines`), with old `?tab=chat` links landing in the Assistant workspace.
- **Read-only roles see the same pages without write controls.** New agent, templates, Default switches, uploads, tool toggles, Save and Delete are hidden or disabled, while Open chat and Settings stay. Read-only people see a `Read only` status word, not disabled-looking clickable controls. Viewers keep the Assistant workspace and Ask panel with no Apply, Dismiss, Undo, rename or delete controls; the backend filters their tools to built-in reads and refuses proposal and memory writes (ADR 0104).
- **Switches carry a visible label and hint, and empty states are one quiet line plus one action.** Knowledge, memory, tools and routines use `EmptyLine` with the add or upload action kept. Agent rows and management summaries show only data the API actually has; do not invent tool counts, usage links or health.
- **Provider health is the last explicit test, persisted on the server.** Rows read `Connected`, `Unreachable` or `Not tested` from `last_test_ok`, with the last test time and detail. Test runs on demand and refreshes the row. Generated MCP tokens stay in memory and masked in the DOM; copy writes the real value to the clipboard. Secrets never render again after save.
- **Agent and provider hints use the same conventions as the rest of the app.** Icon buttons have `aria-label` and a styled `Hint`, never a native `title`. Management pages use theme tokens, not fixed colours, so dark and light keep the same hierarchy.

## Keeping this current

Add a section when a pull request settles a new convention: a component's sizes, an icon button's hover, a switch's colours. Remove a line when the code stops doing it. A convention that a test or lint rule enforces names that test or rule here.
