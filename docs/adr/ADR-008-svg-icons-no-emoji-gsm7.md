# ADR-008: SVG Icons, No Emoji, GSM-7 SMS

## Status
Accepted (PRD v1.5: D26; supersedes the "₦" wording of F7-AC3 for SMS)

## Context
The v1.4 web app used emoji as icons. Emoji render differently (or not at all) across Android versions, cannot be styled, and are read aloud inconsistently by screen readers. In SMS, a single character outside GSM-7 (an emoji, but also "₦", a curly apostrophe or most accented letters) forces UCS-2 encoding. That cuts a message part from 160 to 70 characters and roughly doubles the Termii cost per message.

## Decision
1. No emoji in the web app, templates, seed data or SMS templates (D26). As a build rule beyond D26, test fixtures hold no literal emoji either. A test that needs an emoji as input writes it as a code-point escape (for example `'\u{1F69A}'`), so the source file stays emoji-free and the scan in item 5 still passes.
2. The web app uses one vendored SVG sprite, `public/icons.svg`, holding only the icons it uses from **Tabler Icons** (MIT licence, licence header kept in the file). Icons are referenced with `<svg><use href="/icons.svg#name">`, carry `aria-hidden="true"`, and always sit beside a visible text label. No CDN. Lucide, the PRD's example, was not used: it is ISC-licensed, and D26 requires MIT.
3. SMS bodies stay within the GSM-7 basic character set (not the extension table, whose characters count double). Because "₦" is not in GSM-7, SMS write amounts as `NGN 1,250.00` (the ISO 4217 code, which cannot be misread the way a bare "N1,250" can). This overrides the "₦" wording of F7-AC3; the F7-AC3 test checks "NGN" and the 160-character limit is re-measured with it.
4. Values inserted into SMS at runtime (company, owner and driver names) go through one `toGsm7()` function: letters not in the GSM-7 basic set lose their accent (é, ñ and the others already in it are kept), curly quotes and dashes become plain ones, and anything else, including extension-table characters, becomes "?". The message is never silently switched to UCS-2. Messages are never split into parts: inserted values are truncated by the template, and the whole body is capped at 160 characters as F7-AC3 requires.
5. Automated tests fail the build if any template, seed, SMS template or fixture contains an emoji, if any SMS template renders a non-GSM-7 character, or if a name with an emoji or accent produces a non-GSM-7 SMS.
6. Keeping commit messages and log text free of emoji is a team convention, not part of D26, and is not machine-checked.

## Consequences
- Consistent icons on every phone and a predictable SMS cost.
- Adding an icon means copying its `<symbol>` from Tabler into the sprite.
- SMS show `NGN` instead of `₦`, and an unusual name may show "?" in an SMS; the web app still shows `₦` and the full name.
