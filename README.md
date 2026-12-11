# Fitness Collective

A free, suburb-based skill swap for exercise in Australia. Members list what they can teach and want to learn,
host free sessions in local parks, and RSVP to sessions near them.

- **Website:** plain HTML, CSS and JavaScript (no build step), hosted on GitHub Pages.
- **Data and sign-in:** Supabase (Postgres with row level security, email + password auth).
- **Suburbs:** `suburbs.json`, built from Matthew Proctor's Australian postcodes dataset.

## Set up

1. In Supabase, open **SQL Editor**, paste `supabase/schema.sql`, and run it.
2. In **Authentication → URL Configuration**, set the Site URL to the live site address.
3. Put the project URL and publishable (anon) key in `config.js`.

## Run locally

```
python3 -m http.server 8080
```
then open http://localhost:8080.
