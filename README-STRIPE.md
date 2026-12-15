# Headroom Mastering — Stripe paywall ($15 per master)

Flow: upload a track → it gets mastered → hear the finished master as a
full-length preview (soft beep every 15 seconds) → pay $15 with Stripe →
the 24-bit WAV download unlocks immediately.

## What changed
- `server.js` — preview rendering + endpoint, Stripe Checkout session
  creation, payment verification on return, webhook handler, download
  gated behind payment (HTTP 402 until paid).
- `public/app.js` — preview player and "Download master — $15.00" button on
  completed jobs; confirms payment when Stripe redirects back.
- `package.json` — adds the `stripe` dependency.
- `.env.example` — the new environment variables.

The paywall only turns on when `STRIPE_SECRET_KEY` is set. Without it the
app runs exactly as before (free downloads), so nothing breaks before the
keys are in.

## Setup
1. Copy these files over the repo (`server.js`, `public/app.js`,
   `package.json`, `.env.example`).
2. `npm install`
3. Get your keys: https://dashboard.stripe.com/apikeys
   (Developers → API keys). Lost the secret key? Reveal it there, or roll
   it to create a new one. Start with **test** keys (`sk_test_...`).
4. Create `.env` from `.env.example` and fill in `STRIPE_SECRET_KEY`.
5. `npm start`, upload a track, listen to the preview, pay with Stripe's
   test card `4242 4242 4242 4242` (any future expiry, any CVC).
6. For production: swap in live keys (`sk_live_...`), set
   `PUBLIC_BASE_URL` to the site's real URL, and add a webhook endpoint in
   Stripe (Developers → Webhooks) pointing at
   `https://YOUR-DOMAIN/api/stripe/webhook`, event
   `checkout.session.completed`. Put its signing secret (`whsec_...`) in
   `STRIPE_WEBHOOK_SECRET`. The webhook marks jobs paid even if the buyer
   closes the tab before returning; the return-page verification covers the
   normal path either way.

## Price
`PRICE_CENTS=1500` in `.env` ($15.00). Change it there, no code edit.

## Notes
- Stripe takes its cut per sale (2.9% + 30¢ in the US), so a $15 master
  nets about $14.27.
- Jobs and paid status live in `data/jobs.json` on the server's disk, same
  as before. Whoever hosts it needs persistent disk, or paid jobs reset on
  redeploy.
- There are no user accounts: anyone with the job link who paid can
  download. Fine for v1; accounts come later if volume justifies it.
