# ADR-006: One Discount per Fill, Selected by the Server

## Status
Accepted (PRD v1.5: D8, D17, F4-AC2, Section 6.5, Q8)

## Context
v1.4 had one reward type (a free-litre voucher) and a voucher toggle on the fill form: the supervisor chose whether to apply it, and the client sent `applyVoucher`. v1.5 adds ₦-per-litre and %-off campaigns that can overlap with an open voucher and with each other. Letting the client pick among them puts a money decision in the browser, and stacking discounts makes the cost per fill hard to predict and control.

## Decision
1. A fill gets at most one discount: one voucher or one campaign, never two (D8).
2. The server builds the candidate list inside the purchase transaction (the open voucher for the pooling entity and product, plus every active ₦/L or % campaign matching F18 AC3), values each in integer kobo, and applies the one worth the most. Ties go to the voucher (it expires), then to the earliest-ending campaign, then to the lowest campaign id. That last rule is added here (Section 6.5 stops at earliest-ending) so the choice is always deterministic.
3. The client never sends a discount, campaign or voucher choice (F4-AC2). `applyVoucher` is removed from the API and the web form. The fill screen shows the preview the server returned with the lookup; the stored purchase is the truth.
4. An unused voucher stays open. Offline-synced fills get no discount (D17). OPEN-Q Q8 default: the supervisor cannot skip the discount.
5. This supersedes the v1.5 PRD wording that still mentions a "voucher toggle (hidden offline)" (Section 9 Fill screen row, the offline note under Section 4.2, and F15-AC2's "the voucher option is hidden"). F4-AC2 and Section 6.5 win: there is no toggle, online or offline.

## Consequences
- Discount selection is one pure, unit-tested function. Every purchase stores `discountType`, `campaignId` or `voucherId`, and `discountAmount`, so reports group by campaign.
- The lookup preview can differ from the stored discount if a campaign starts or ends in between; the success screen shows the stored values.
- A customer who wants to keep a voucher for later cannot. Revisit if operators ask (Q8).
