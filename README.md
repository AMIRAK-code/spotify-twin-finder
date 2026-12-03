# Audio Twin Finder

Spotify tells you your "audio twin" is close to some city, with an age, star sign,
listening time and join date — but not who they are. This site lets both twins find
each other. No sign-up.

## How it works

1. **Twin card** – upload the "Your audio twin is close to…" screenshot. The text is
   read **in your browser** with Tesseract.js (images are never uploaded). The card
   layout is fixed, so the reader uses label anchors (`close to`, `Age`, `Usually
   listens`) and falls back to the card's fixed regions. You can also type everything in.
2. **Top 2 artists** – upload the artists card (names are picked by text size) or type them.
3. **About you** – the same fields, about yourself.
4. **Check** – every value is editable before saving.
5. **Contact** – optional social handle and/or email.
6. **Matches** – you get a private link to check back later or remove your entry.

## Privacy model

- The `twin_entries` table has RLS on and **no policies**: the browser can't read it.
- The site only calls `security definer` functions (`supabase/migrations/001_init.sql`):
  - `submit_twin_entry` stores an entry and returns a secret.
  - `find_twin_matches(secret)` returns contact details only for entries that fit as
    twins: same star sign, age ±1, same join year, and a score ≥ 7/11 on city,
    country, age, sign, listening time and join month.
  - `delete_my_twin_entry(secret)` removes it.

## Develop

```bash
npm install
cp .env.example .env.local   # fill in your Supabase URL + anon key
npm run dev
```

## Deploy

Live at **https://spotifytwin.amir.party** (Cloudflare) and
https://amirak-code.github.io/spotify-twin-finder/ (GitHub Pages).

- **GitHub Pages**: GitHub Actions builds and publishes on every push to `main`
  (repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`).
- **Cloudflare**: `npm run build && npx wrangler deploy` (Workers static assets,
  custom domain set in `wrangler.jsonc`; needs `.env.local` for the build).

Not affiliated with Spotify.
