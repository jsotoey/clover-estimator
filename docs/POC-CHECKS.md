# Proof of concept checks (run on the sandbox before any promote)

## Booking (public page `/book/leal-glass`)
- [ ] Page loads on a phone, times show Mon-Sat mornings only, nothing under 24 hours, nothing past 14 days
- [ ] Bad email is rejected; a non-image photo is rejected; a past time is rejected
- [ ] A valid booking with a photo returns success, sends the confirmation email, and shows in the staff app Visits
- [ ] The customer link `/manage/<id>` shows the visit and photos, accepts more photos, reschedules and cancels
- [ ] Cancelling reopens the slot
- [ ] The visit appears on the shop calendar and a change there syncs back

## Phone (Retell chat test, then one voice call by Jon)
- [ ] Shattered glass, calm caller: normal booking, urgent false
- [ ] Shattered glass, scared caller: safety line first, then urgent message
- [ ] Address check reads back house number, town, state, ZIP digit by digit
- [ ] Email is spelled back; take_message and end_call run
- [ ] Spanish caller gets the callback line
- [ ] Call shows in the staff app Calls screen and gets an AI write-up in the Command Center

## Clover (Leal's real account, no card payments)
- [ ] Items import loaded, NJ Sales Tax 6.625% is default and shows on items
- [ ] Tips 5, 10, 15, 18 plus custom; receipt logo and footer
- [ ] An estimate can be created and converted to an invoice; mark paid (no real card)

## Before any switch on Leal
- [ ] Jon's explicit go on each of: booking button, phone assistant, returning-customer card
