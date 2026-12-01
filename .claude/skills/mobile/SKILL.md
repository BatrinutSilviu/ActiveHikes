---
name: mobile
description: Check and fix how a change looks and works on phones (360–390 px wide, touch). Run it on every big change that touches what people see (a new or reworked page, form, table, dialog or navigation), before the review passes; also when the user says something is hard to use on a phone.
---

# Make the change work on phones

Most people open this app on a phone. A big change isn't finished until its pages work at 360 px and
390 px wide. Fix what you find in the same change; ask the user only when a fix means dropping or hiding
something they may want on phones.

## 1. List what changed on screen

From the diff: every page, tab, form, dialog, table and menu the change adds or alters, and the states
worth seeing (empty, a long list, long names, an error, a form opened, a section expanded).

## 2. Check each one against this list

- **No sideways scrolling of the page.** Nothing wider than the screen: fixed widths, long words or
  links, wide inputs, rows of buttons. Wide tables scroll inside their own wrapper, or better, put
  secondary columns under the row title on phones.
- **Rows of buttons** wrap or stack, none cut off. A row's actions stay reachable without scrolling the
  table sideways.
- **Tap targets** at least ~40 px tall (buttons, tabs, links in lists, checkboxes with their label),
  with space between them.
- **Inputs** 16 px text (stops iOS zooming in), the right keyboard (`type="number"`, `inputmode`,
  `type="date"`), labels above fields, forms in one column.
- **Dialogs** fit the screen and scroll inside; their buttons stay visible; closing works.
- **Long text** (names, event titles, notes, amounts) wraps instead of overflowing or being cut off with
  no way to read it.
- **Long lists** are filtered, grouped or paged, not hundreds of rows.
- **Fixed or sticky bars** don't cover content or the keyboard's input.
- **Nothing important only on hover** (tooltips, hover menus): phones have no hover.
- **Charts** readable (labels not overlapping), or a simpler view on phones.

## 3. Look at it on a phone screen

How to run it in this app is below. `check.mjs` (next to this file) opens pages in headless Chrome as a
phone at 390 px and 360 px, reports anything wider than the screen and small tap targets, and saves a
screenshot of each page:

```bash
node .claude/skills/mobile/check.mjs <base url> <scratchpad>/mobile <path> [<path> …] [--cookie name=value] [--click "Tab or button text"]
```

Look at the screenshots yourself (Read the PNGs): the script only finds overflow and small targets, not
a cramped or confusing layout. If the Chrome browser tools are connected, you can also use them with a
390 px window. Put screenshots and any copy of data in the scratchpad, and delete data copies when done.

## 4. Fix, re-check, report

Fix in the app's existing styles and components (reuse its phone breakpoint and patterns, don't add a
new system). Re-run the check after fixing. In the final message, say in one line per item what was
fixed for phones, or that it was already fine.

## How to run it in ActiveHikes

This repo doesn't allow builds or a dev server of Claude's own (see CLAUDE.md), so:

1. Do step 2 on the code. Tailwind is mobile-first: unprefixed classes are the phone layout, `sm:` /
   `md:` / `lg:` add the bigger ones. Look for `flex-wrap` on button rows, `min-w-0` and `break-words` on
   long names, full-width buttons in forms, no fixed widths over 360 px, `text-base` (16 px) on inputs.
2. Once the deploy is live, run `check.mjs` against the live site for the public pages the change
   touched (plain page loads, no login), and look at the screenshots. For pages behind a login, ask
   the user for a phone screenshot when unsure.
