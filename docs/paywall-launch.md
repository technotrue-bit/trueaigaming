# Paywall launch checklist

Games that are on Steam don't use the paywall: they play free on the site as a demo (see "Steam games: a free demo"
at the end). The paywall is for games sold here, like a submitted game whose maker wants to charge for it.

The code to sell a game on the site is done and switched off. With it off, every game plays free exactly as before.
A game locks only when **both** of these are true:

- the build sets `VITE_PAYWALL_ENABLED=true` (and the server `PAYWALL_ENABLED=true`), and
- the game is listed in `server/paid-games.mjs` with the same `priceCents` in `public/games.json`
  (`scripts/paywall.test.mjs` fails if the two lists disagree).

How it works: the play page shows a lock screen with the price. **Buy** opens Stripe's own checkout page, so card
details never reach this site. Stripe tells the site through a signed webhook (`/api/purchases?from=stripe`), and the
game is added to the player's account (`game_purchases` table), on every device where they sign in. A full refund in
Stripe locks it again. Players must be signed in with a verified email to buy. The game page shows "$X to unlock" in
place of "Free", has no "Open in a new tab" link, and doesn't preview the game in its picture.

Try the lock screen on any preview build with `?paywall=demo`, for example
`/play.html?id=flag-catch&paywall=demo`. It charges nothing and never shows on trueaigaming.com.

Steps 1 to 3 open or change accounts at outside services and are the owner's to do.

## 1. Stripe account

1. Create a Stripe account at stripe.com and finish its business details, identity check and bank account for payouts.
2. Add a refund policy and a contact email to the site's terms (Stripe asks for both on sites it pays out to).
3. Optional: turn on **Stripe Tax** if you want Stripe to work out sales tax and VAT (0.5% a sale), then set
   `STRIPE_AUTOMATIC_TAX=true` in step 4.

## 2. Supabase

Run `supabase/migrations/0007_game_purchases.sql` in the SQL Editor, once. With no rows it changes nothing.

## 3. Stripe webhook

**Stripe Dashboard → Developers → Webhooks → Add endpoint:**

- URL: `https://trueaigaming.com/api/purchases?from=stripe` (a preview build's address for testing)
- Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`

Copy the endpoint's signing secret (`whsec_...`).

## 4. Vercel environment variables

Add to **Preview** first, with Stripe's **test mode** keys. Mark the secrets as Sensitive.

| Variable | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_test_...` first, `sk_live_...` to go live) (Sensitive) |
| `STRIPE_WEBHOOK_SECRET` | The webhook's signing secret (Sensitive) |
| `PAYWALL_ENABLED`, `VITE_PAYWALL_ENABLED` | `true` |
| `STRIPE_AUTOMATIC_TAX` | `true` only if Stripe Tax is set up |

## 5. Price the game

Add the game to `server/paid-games.mjs` (for example `'some-game': { name: 'Some Game', cents: 499 }`) and give its
`public/games.json` entry `"priceCents": 499`.

## 6. Test on a preview build

Buy the game with Stripe's test card `4242 4242 4242 4242` while signed in. Check it opens, that it opens on a second
device after signing in, and that a full refund in the Stripe dashboard locks it again.

## 7. Go live

Swap in the live keys and the live webhook secret for **Production**, then redeploy.

## Known gap

The paywall locks the game on trueaigaming.com. Each game still has its own address on Vercel (for Flag Pop,
`flag-catch.vercel.app`), and that address keeps playing free. Closing it needs a small change in the game itself:
the play page hands it a signed pass from the site (the same way online match tickets work), and the game won't
start without one.

## The iOS app

Apple's rule 3.1.3(b) lets an app unlock a game bought on the website, as long as the app also sells it as an in-app
purchase, and the app mustn't point iOS players to the website to buy. `game_purchases.source` already has room
for `'apple'`, so an App Store purchase can unlock the same account later.

## How a locked game looks, and playing offline

- Locked, a paid game shows grayed out with a **Buy now · $4.99** badge on its card, its game page and its play
  screen. Once the player owns it, it shows and plays as normal.
- Tapping a locked game's card on the home page opens a pop-up (src/buy-popup.ts) with its screenshots and facts from
  its game page, the price, what buying gets you, how paying works (Stripe checkout: card, Apple Pay or Google Pay)
  and Buy now. Signed out, the button reads Sign in to buy.
- A bought game plays from the site's own copy at `/g/<id>/` (`vercel.json` passes it through to the game's own
  site), so the site's service worker (`public/sw.js`) can keep its files. On the play screen, the download button
  saves the game on the device. With a connection the newest files always load first, so updates arrive on their own.
- Installing is the browser's own step: Install in Chrome and Edge (computers and Android), or Share, then Add to Home
  Screen on iPhone and iPad. An iPhone home-screen app keeps its own sign-in, so the player signs in there once.
- Offline, a bought game opens for 30 days after the last time the site checked the account online.
- Preview test views for Flag Pop: `?paywall=demo` shows it locked, `?paywall=owned` shows it bought, with the offline
  button. Neither works on trueaigaming.com.
- Only games listed in `OFFLINE_COPIES` (src/offline.ts) have a copy; each needs its `/g/<id>/` rewrite in vercel.json.

## Steam games: a free demo

A game that is also sold on Steam plays free on the site as a demo, and is never locked by the paywall, even if it has
a price. To mark one, give its `public/games.json` entry its Steam store page:

```json
"steamUrl": "https://store.steampowered.com/app/<app id>/<name>/"
```

Only a `https://store.steampowered.com/app/<number>` address counts; anything else is ignored.

- Its card and game page show a **Free demo** badge, Play reads **Play demo**, and a **Get it on Steam** button opens
  the store page in a new tab. The play screen has a Steam button in its top bar.
- The play page opens the game with `?demo=1` added to its address. **What the demo holds is up to the game itself**:
  the game reads `demo=1` and limits itself (for example, the first world and the starter animals).
- When the demo is over, the game can send `window.parent.postMessage({ type: 'tag:demo-end' }, '*')`. The play page
  then shows "That's the end of the demo" with the Steam button and a "Play the demo again" button. It only listens to
  the game's own frame.
- The game's own address (for Flag Pop, `flag-catch.vercel.app`) opens whatever the game shows without `demo=1`. To
  keep the full game on Steam only, the game's web build should always be the demo.
- Preview test view: `?steam=demo` shows Flag Pop as a Steam game, with the button linking to Steam's store front until
  it has a store page. It never works on trueaigaming.com.
