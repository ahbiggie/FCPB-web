# ADR-002: Lookup Sessions and Plate Confirmation Replace QR Scanning

## Status
Accepted

## Context
Batch 1 stickers (001–050) were pre-printed with sequential human-readable numbers only, lacking QR codes. Furthermore, outdoor optical scanning on fuel forecourts suffers from direct sunlight glare, camera smudge, and hardware latency on low-cost supervisor phones. However, manually entered sticker numbers risk accidental mistyping or deliberate number guessing.

## Decision
Vehicle identification relies on sticker numbers paired with mandatory server-side Lookup Sessions (`LookupSession`) and plate confirmation (`plateConfirm`, matching the last 3 alphanumeric characters of the vehicle plate). The server enforces rate limits (max 20 lookups/min per user), bounds session validity to 10 minutes single-use, tracks lookup duration (`submittedAt - startedAt`), and locks the session after 3 mismatched plate attempts. QR token lookup is supported as an optional future channel.

## Consequences
- Unblocks pilot deployment immediately without waiting for QR sticker reprinting or public domain SSL setup.
- Two-factor forecourt validation (physical sticker number + physical vehicle plate match) prevents number guessing and misattribution fraud.
- Forecourt operation is fast, reliable in harsh lighting, and captured with audit telemetry.
