# 0013: One light design system and a sidebar workspace shell

- Status: Accepted
- Date: 2026-12-14
- Decided by: owner (reference screens supplied for the redesign)

## Context
The UI used a dark green header, serif headings and pill tabs. The owner asked for a full redesign that matches a set of reference screens, with no change to behaviour.

## Decision
- One stylesheet, `public/brand.css`: Inter, white surfaces on a cool gray canvas, 1px borders, ink and slate text, cobalt (#2563EB) actions.
- Signed-in pages use a 240px left sidebar (`public/shell.js`). Public pages use a light top header.
- Role pages show five count cards and underlined tabs. Resume review stays a full-screen three-pane view.
- Controls in the reference screens with no backend behind them (forgot password, draft roles, add-to-column) are not shown.

## Consequences
New screens reuse the classes in `brand.css` and the `ph()` page header in `public/index.html`. Do not add page-specific colours or fonts.

## Alternatives considered
Recolouring the old layout only: would not match the reference shell.

## Applies to
All files in `public/`.
