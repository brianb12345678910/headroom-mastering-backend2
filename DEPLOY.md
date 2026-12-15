# Deploying Headroom Mastering

The app needs: Node + FFmpeg (the `Dockerfile` handles both), a persistent
disk for uploads/masters/job data, and HTTPS for Stripe. Two good hosts:

## Option A — Fly.io (cheapest, ~$4.14/month)
512MB machine $3.69/mo + 3GB volume $0.45/mo. Needs a card on file and the
`flyctl` command-line tool.

```bash
# one-time: install flyctl, sign up / log in
curl -L https://fly.io/install.sh | sh
fly auth signup        # or: fly auth login

# from this repo folder:
fly launch --no-deploy --copy-config   # creates the app from fly.toml
fly volumes create headroom_data --size 3 --region iad
fly secrets set STRIPE_SECRET_KEY=sk_test_... PUBLIC_BASE_URL=https://headroom-mastering.fly.dev
fly deploy
```

Then add the Stripe webhook (below) and set its secret:
`fly secrets set STRIPE_WEBHOOK_SECRET=whsec_...`

## Option B — Railway ($5/month, all clicks, no command line)
Hobby plan is $5/mo and includes $5 of usage; a small app like this fits
inside it. Deploys straight from GitHub.

1. railway.com → sign up with GitHub → New Project → Deploy from GitHub repo
   → pick `headroom-mastering-backend2`. It detects the Dockerfile.
2. Service → Settings → Volumes → add a volume mounted at `/data`.
3. Service → Variables → add:
   - `DATA_DIR` = `/data`
   - `PRICE_CENTS` = `1500`
   - `STRIPE_SECRET_KEY` = your key (test first: `sk_test_...`)
   - `PUBLIC_BASE_URL` = the public URL Railway gives the service
     (Settings → Networking → Generate Domain)
4. Redeploy. Add the Stripe webhook (below), then set
   `STRIPE_WEBHOOK_SECRET` the same way.

## Stripe webhook (either host)
Stripe dashboard → Developers → Webhooks → Add endpoint:
- URL: `https://YOUR-DOMAIN/api/stripe/webhook`
- Event: `checkout.session.completed`
Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.

## Go-live checklist
1. Test with `sk_test_...` keys and card `4242 4242 4242 4242`.
2. Swap in live keys (`sk_live_...`) and a live-mode webhook secret.
3. Upload a real track, pay $15 for real, confirm the WAV unlocks and the
   money lands in Stripe. Refund yourself from the Stripe dashboard.
