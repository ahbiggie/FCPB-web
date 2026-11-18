# ADR-003: Server-Rendered Frontend with Server-to-Server API Calls

## Status
Accepted

## Context
Station supervisors operate in outdoor fuel forecourts on 360px Android smartphones over unreliable 3G mobile networks. Modern single-page applications (SPAs) bundle heavy JavaScript runtimes, store sensitive API tokens in browser storage, require client-side build pipelines, and can fail completely on constrained devices.

## Decision
The web application is implemented as a standalone Node/Express server rendering semantic HTML and CSS with auto-escaping server templates (D13). The web server maintains user sessions in httpOnly, Secure, SameSite=Lax cookies and proxies forecourt operations server-to-server to the REST API. Client JavaScript is strictly limited to one tiny script (`<15kb`) and a service worker exclusively for the offline sticker cache and sync queue (F15).

## Consequences
- Fast initial page load under 100kb payload, fully performant on slow 3G connections.
- Zero API token or secret exposure to client-side browser memory or local storage.
- Standard form posts with CSRF protection; pages function cleanly even if client-side JavaScript is disabled while online.
- Browser never executes or duplicates financial, pricing, or loyalty engine business rules.
