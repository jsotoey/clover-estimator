# Setting up a store: test, cutover, rollback

The Setup screen (`/setup`, admin only) shows each step live and opens in place. This page is the plain-words runbook behind it.
It never changes anything by itself: every switch that touches real customers needs Jon's go.

## The eight steps (same order as the screen)
1. **Clover connected.** Make an Admin employee for the bot, sign it in on the Mac mini (text code), then Stores, Clover, Start sign-in. Repeat about every 14 days. The screen warns 3 days ahead.
2. **Store details.** Name, deposit %, store PIN, booking alert email.
3. **Booking calendar.** Turn on "Booking page is on" in Stores, Settings. The calendar is created and shared automatically (view only for the alert email; upgrade to edit in settings). Owned by Fixro's Google service account, never inside the shop's Google account. Needs `GOOGLE_SERVICE_ACCOUNT_JSON` in Railway.
4. **Booking page.** Visit hours, drive gap, notice, how far ahead. Link: `/book/<slug>`.
5. **Customer emails.** Resend. A shop's own sender address needs its domain verified in Resend (DNS records at the registrar). The Fixro default sender needs nothing.
6. **Phone assistant.** Retell agent with the shared key (`AGENT_API_KEY` in Railway). Start on missed calls only.
7. **Test checks.** Read-only checks from the screen, then the booking and phone lists in `POC-CHECKS.md` by hand. Never create test bookings on a live store's calendar.
8. **Go live.** Three separate switches (booking, phone assistant, returning-customer lookup). Locked on the screen until steps 1 to 7 are ready.

## Test first (sandbox: Fixro Test, slug `leal-glass`)
Do steps 1 to 7 on the sandbox. Use Jon's own Gmail for calendar sharing. Run `POC-CHECKS.md`. Jon does one live voice call.

## Cutover (Leal, slug `leal-glass-and-mirror`)
Each line needs Jon's explicit go.
1. Repeat steps 1 to 6 on Leal. Do not book test visits on Leal's calendar.
2. Buy the Retell number (only on go) and set missed-call forwarding at Leal's carrier.
3. Website booking button: separate switch on the website, deployed by Jon.
4. Verify Leal's sending domain in Resend before turning on customer emails from `bookings@lealglassco.com`.
5. Turn on the booking switch, then the phone assistant, then the returning-customer lookup, one at a time. Watch the first day.

## Rollback
Turn the switch off (Stores, Settings for booking and phone; the website button on the website). Visits already booked stay booked. Remove carrier forwarding to stop calls reaching the assistant.

## Standing reminders
- Clover bot sign-in about every 14 days.
- `DRY_RUN` stays true unless told otherwise.
- Secrets live only in Railway and Retell variables.
