# Sandbox first, then Leal: how updates move

**Sandbox** = the Fixro Test store (slug `leal-glass`, store 2) with its own Retell agent "Fixro Test Receptionist".
**Live** = Leal Glass & Mirror (slug `leal-glass-and-mirror`, store 3). Nothing reaches Leal's customers without Jon's explicit go.

## What is shared and what is per store
| Piece | Where it lives | How it reaches Leal |
|---|---|---|
| App code (booking page, staff app, Calls, Command Center) | this repo, the branch Railway's web service is set to (check Railway, it may not be `claude/milestones-1-2`) | Railway deploys from that branch. One app serves every store, so a push reaches Leal's app too. Per-store switches decide what Leal's customers see. |
| Per-store switches | database (`merchants.phone_assistant`, `settings.returningLookup`, booking on/off) | All default OFF. Turned on per store by Jon. |
| Phone assistant prompt | `prompts/retell/receptionist.prompt.txt` | Same text, applied to Leal's agent after the sandbox passes |
| Clover items, tax, tips, receipts | Clover dashboard | `Leal-Glass-and-Mirror-clover-items-import.xlsx` is the template for any new shop |
| Website | `~/Fixro/leal-glass-site-v2/` on Vercel | Jon runs the deploy command himself |

## Promote steps
1. Build and test on the sandbox (Fixro Test). Run `pnpm test && pnpm typecheck` and `pnpm build` in `apps/web`.
2. Run the checks in `docs/POC-CHECKS.md` against the sandbox. All must pass.
3. Jon says "push". The branch deploys.
4. Re-run the booking checks from a browser against Leal's public page only for read-only items (page loads, times show). Do not create test bookings on Leal's calendar.
5. Jon says "go" for any switch that changes what Leal's customers see (booking button, phone assistant, returning card).

## Rules
- Never edit Leal's Retell agent or Clover settings without writing the same change here or in the checklist.
- Secrets live only in Railway/Retell variables. Never in the repo.
- `DRY_RUN` stays true.
