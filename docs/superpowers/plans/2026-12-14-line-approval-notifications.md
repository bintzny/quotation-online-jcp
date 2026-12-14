# LINE approval notifications — implementation plan

**Goal:** Executives and quotation owners get approval notifications in LINE, through a new internal Official Account.
**Architecture:** Pure rules in `domain/line.ts`; HTTP client in `server/line.ts`; linking, webhook handling and sending in `services/line.ts`. Sending happens after commit (`after()` in server actions, awaited in the cron job).
**Tech stack:** Next 16 route handler, Prisma 7, LINE Messaging API by `fetch` (no SDK), `qrcode` (already installed).
**Spec:** ../specs/2026-12-14-line-approval-notifications-design.md
**Execution:** native, in this session.

## Global constraints
- No approve button in LINE; never send minimum prices.
- LINE failures never throw into the approval flow. Never log tokens, LINE user IDs or customer data.
- All UI text in `src/messages/{th,en}.json`. Files are CRLF, `deploy/**` LF.

## Review focus
1. Code typed with lower case, spaces, no prefix dash, or pasted inside a sentence → still links.
2. Blank/very long reason or customer name → the message stays valid (LINE answers 400 on empty text).
3. LINE account already linked to another user → refused, the code stays usable.
4. Same webhook delivered twice, or a malformed event among good ones → no crash, answer 200.
5. Executive also owns the quotation, or is deactivated → not messaged.

## Tasks
- [x] 1. `domain/line.ts` + `tests/unit/line.test.ts`: `verifyLineSignature(raw, header, secret)`, `newLinkCode()`, `extractLinkCode(text)`, `hashLinkCode(code)`, `oaMessageUrl`, `addFriendUrl`, `approvalLineMessage(kind, d)`; env-check warnings.
- [x] 2. Schema `LineLink`, `LineLinkCode` + migration `line_link`.
- [x] 3. `server/line.ts` (`lineEnabled`, `pushMessage`, `replyText`, `botInfo`, `quotaUsage`) and `services/line.ts` (`createLinkCode`, `claimLinkCode`, `handleLineEvents`, `unlinkLine`, `sendApprovalLine`); `POST /api/line/webhook`.
- [x] 4. Call `sendApprovalLine` from submit, decide and the reminder job.
- [x] 5. Profile card, admin settings section, TH/EN text.
- [x] 6. `tests/smoke/line.mjs` with a fake LINE server, against a production build.
- [x] 7. compose, env.template, .env.example, render.yaml, deploy.md, architecture, README, requirements, roadmap.
