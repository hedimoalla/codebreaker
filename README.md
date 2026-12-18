# CodeBreaker

A word puzzle in English and French. Each letter of a hidden word becomes a number (A=1 … Z=26), the numbers are shuffled and written with no separators, and you work out the word. It is plain HTML/CSS/JS with no framework, and the same `src/` folder runs on the web, in Electron, and in Capacitor (iOS/Android).

## Features

### Practice

- Three difficulty levels. Words get longer and hints fewer at round 5:

  | Level | Rounds 1–4 | Round 5 onwards |
  | --- | --- | --- |
  | Easy | 4 letters, 3 running totals | 5 letters, 2 running totals |
  | Medium | 6 letters, 2 running totals | 7 letters, 1 running total |
  | Hard | 8 letters, 1 running total | 9–11 letters, 1 running total |

- Medium unlocks after 4 words solved on Easy, and Hard after 3 on Medium. The counts are checksummed, so editing the saved data does not unlock a level.
- Three attempts per puzzle. Guesses that are not real words are free.
- Any real word with the same letters that matches the running totals is accepted.
- A warning when the digits can be read as more than one word.
- A scribble area for notes, an interactive tutorial, achievements and synthesized sound.
- Shards: a soft currency earned by solving, spent on hints.

### Daily challenge

- One 5-letter word per language per day, the same for every player. It changes at midnight UTC.
- The server picks the word and checks each guess. The word is not sent to the browser until the game ends.
- The streak counts days with at least one solved daily, in either language.
- **Daily Word Archive:** earlier daily puzzles can be played from the home screen, with the same three attempts. They don't count toward the streak. It is the one paid item (see [Payments](#payments)).
- Needs a network connection. Practice needs no server.

### Languages and accounts

- The interface, word lists, privacy policy and credits are in English and French. Accents are folded (é → E, ç → C) to fit the cipher.
- Optional cloud save, switched on in Settings or by signing in. On its own it signs in anonymously: no email or password.

## Quick start

Needs Node.js 18 or later.

```bash
npm install          # copies sql.js into src/vendor/ and builds the word database
npm run web:serve    # builds www/ and opens it at http://localhost:8080
npm start            # or run the desktop app (Electron)
npm test             # word database, difficulty, streak, cloud save and translation tests
```

`src/guard.js` discourages peeking with browser developer tools. It is off on localhost and on touch devices; add `?guard=1` to the URL to try it locally. It is a deterrent only: the real protection for the daily word is that the server keeps it.

## Project structure

```
CodeBreaker/
├── src/                        # the game, copied as is to www/
│   ├── index.html              # menu, game screen, modals
│   ├── styles.css              # layout and themes
│   ├── game.js                 # puzzles, scoring, economy, achievements, persistence
│   ├── constants.js            # difficulty tiers, rewards, streak rules
│   ├── i18n.js                 # EN/FR strings and theme switching
│   ├── tutorial.js             # interactive tutorial
│   ├── words-db.js             # word database queries (sql.js)
│   ├── supabase-client.js      # sign-in, profile and daily calls over REST
│   ├── cloud-sync.js           # merges the local and cloud profiles
│   ├── account.js              # sign-in by emailed link, buying the archive
│   ├── checkout.js             # Paddle checkout
│   ├── guard.js                # developer tools deterrent
│   ├── analytics.js            # local event log, off by default
│   ├── privacy.html            # privacy policy (EN/FR)
│   ├── credits.html            # word list credits (EN/FR)
│   ├── terms.html, refunds.html    # terms of sale and refund policy (EN/FR)
│   ├── pricing.html                # what is free, what the archive costs (EN/FR)
│   ├── legal.css, legal.js     # shared by the four pages above
│   ├── assets/                 # favicon
│   ├── data/words.sqlite       # generated, not committed
│   └── vendor/sql-js/          # generated, not committed
├── data/
│   ├── lists/                  # curated EN and FR word lists, with their licence
│   ├── words-fallback.json     # small EN list, used if data/lists/ is missing
│   ├── words-french.json       # small FR list, used if data/lists/ is missing
│   └── words-source.example.json   # template for a private EN list
├── supabase/migrations/        # database schema and server functions
├── supabase/functions/         # paddle-webhook: records purchases
├── scripts/                    # word database, word lists, web build, release helpers
├── test/                       # node --test
├── main.js, preload.js         # Electron entry point
├── mobile/                     # Capacitor config and icon
├── steam/                      # Steam upload scaffolding
├── assets/                     # app icons
└── .env.example                # settings read by the Electron app
```

## Supabase (daily challenge and cloud save)

The project URL and anon key are set in [src/supabase-client.js](src/supabase-client.js) (`PROJECT_URL`, `ANON_KEY`). The anon key is meant to be public; row-level security and the server functions control what it can reach.

To use your own project:

1. Create a project at [supabase.com](https://supabase.com).
2. Put its URL and anon key (**Settings → API**) in `src/supabase-client.js`.
3. Under **Authentication**, enable anonymous sign-ins. Both the daily and cloud save need them.
4. In the **SQL Editor**, run every file in `supabase/migrations/` in filename order:

   | Migration | Purpose |
   | --- | --- |
   | `20250920000001_init.sql` | Profiles and ranked-mode tables |
   | `20250920000002_daily_challenges.sql` | Daily challenge table |
   | `20260923000001_daily_word_pool.sql` | Daily word pool and scheduled jobs (`pg_cron`) |
   | `20261006000001_enforce_rls.sql` | Row-level security |
   | `20261006000002_daily_challenges_read_policy.sql` | Read policy for daily challenges |
   | `20261214000001_daily_word_pool_expand.sql` | More pool words |
   | `20261216000001_profiles_grants.sql` | Cloud save access |
   | `20261216000002_daily_word_pool_trim.sql` | Keeps only everyday words in the pool |
   | `20261216000003_server_daily.sql` | Server-side daily (`daily_start`, `daily_guess`) |
   | `20261216000004_daily_alternates.sql` | Accepted anagrams of pool words |
   | `20261216000005_daily_lockdown.sql` | Stops the daily word being read directly |
   | `20261217000001_delete_my_data.sql` | Lets players delete their online data |
   | `20261217000002_daily_archive.sql` | Daily Word Archive, checked on the server |

On a project that already has players, run `daily_lockdown` only after the version of the app that uses the server-side daily is live.

## Word lists

Words are not hardcoded in JavaScript. `npm run db:build` compiles them into `src/data/words.sqlite`, which [`sql.js`](https://github.com/sql-js/sql.js) queries in the browser.

| Language | Accepted guesses | Puzzle answers | Daily pool |
| --- | --- | --- | --- |
| English | about 140,000 | 7,200 | about 1,100 |
| French | about 98,000 | 7,000 | about 900 |

Words are 4 to 11 letters. The database has one table:

```sql
words(lang, word, length, common)   -- primary key (lang, word); common = 1 means it can be an answer
```

- **Remove an answer:** add it to `data/lists/exclude.en.txt` or `exclude.fr.txt`, then run `npm run db:build`. It stays a valid guess.
- **Regenerate the lists** from the public sources: `npm run words:curate -- --src <dir>`. See [data/lists/CREDITS.md](data/lists/CREDITS.md) for the files to download.
- **Private English list:** if `data/words-source.json` exists (gitignored), its words are added as answers. Builds made with it differ from builds made from a fresh clone.
- **Daily words** live in Supabase, not in this database. After adding words to the pool, run `node scripts/build-daily-alternates.js` and apply the regenerated SQL.

## Building

`npm run db:build` output and `src/vendor/` are not committed, so run `npm install` before building on a new machine or CI host.

### Web

```bash
npm run build        # deletes and rewrites www/
```

Upload the contents of `www/` to any static host (Cloudflare Pages, Netlify, GitHub Pages, itch.io). The daily challenge and cloud save also need the Supabase project above.

### Desktop (Electron)

```bash
npm run build:win
npm run build:mac    # on macOS only
npm run build:linux
```

Output goes to `dist/`. Configuration is in `electron-builder.json`.

### iOS / Android (Capacitor)

```bash
npm run cap:add:android      # once
npm run cap:add:ios          # once, macOS with Xcode
npm run cap:sync             # after changing src/
npm run cap:open:android     # or cap:open:ios
```

Run `npm run cap:assets` after changing `mobile/resources/icon.png`.

### Steam

See [steam/README.md](steam/README.md). `.\scripts\build-steam.ps1` builds and stages the Windows app; uploading needs your own Steamworks AppID and SDK.

## Payments

The only item for sale is the Daily Word Archive; everything else is free and there are no ads. It is sold through [Paddle](https://www.paddle.com) (currently its **sandbox**, so no real money):

1. The player signs in with Google or an emailed link ([src/account.js](src/account.js)). Their anonymous account becomes a permanent one, or they return to the one they already have.
2. Paddle's checkout opens over the game ([src/checkout.js](src/checkout.js)), carrying the account's ID.
3. Paddle calls [supabase/functions/paddle-webhook](supabase/functions/paddle-webhook/index.ts), which records the purchase. Refunds and chargebacks remove access.
4. The database checks that record before serving any archived puzzle (`archive_allowed()`).

In sandbox mode the Buy button only appears on `localhost`, because test cards are free to use.

Supabase setup:

- Run `supabase/migrations/20261217000003_purchases.sql` in the SQL editor.
- Deploy the `paddle-webhook` Edge Function with **Verify JWT off**, and set the secret `PADDLE_WEBHOOK_SECRET`.
- Authentication: enable **Manual linking**, and add the game's address to **URL Configuration** (Site URL and Redirect URLs).
- Google sign-in: create a Web application OAuth client in Google Cloud. Add the game's addresses under **Authorized JavaScript origins** (for local work, both `http://localhost` and `http://localhost:8123`) and `https://<project ref>.supabase.co/auth/v1/callback` under redirect URIs. Enable Supabase's Google provider with its ID and secret, and set the same client ID in `src/google-signin.js`.
- Without custom SMTP, sign-in emails only reach the project's own team members, about 2 an hour.

Paddle setup: set a **Default payment link** under Checkout settings, and add a notification destination for `transaction.completed`, `adjustment.created` and `adjustment.updated` pointing to the function.

Going live:

- In `src/checkout.js`, set `environment` to `production` and use the live client-side token and price ID.
- Set the live webhook secret and `PADDLE_PRICE_ID` in Supabase.
- Delete the test purchases: `delete from purchases;`
- Set up custom SMTP so real players receive sign-in emails.
- Web only: the packaged desktop and mobile apps do not offer sign-in or checkout.

## Privacy and data

| Feature | Stored on the device | Sent to Supabase |
| --- | --- | --- |
| Practice | Progress and settings | Nothing |
| Daily challenge | Result and streak | Anonymous ID, time opened, wrong guesses, whether it was solved or finished |
| Cloud save (on after signing in, or opt-in) | Progress and settings | Anonymous ID and game progress |
| Signing in or buying | Sign-in token | Email address (with Google, also name and picture), transaction number and date |

**Settings → Delete my online data** removes the anonymous account and everything stored under it.

Progress is kept in `localStorage` (web and mobile) or a `save.json` file (Electron). The published policy is [src/privacy.html](src/privacy.html); update it when what is collected changes.

## Not built yet

- Leaderboard and ranked mode (some tables exist).
- Real payments.

Practice progress and shards are calculated on the device, so a player can edit them. The level locks stop ordinary tricks, not someone who rewrites the game's code in their browser. Do not use them for rankings or paid items as they stand.

## License

MIT, see [LICENSE](LICENSE). The word lists are not covered by it: see [data/lists/LICENSE.md](data/lists/LICENSE.md).
