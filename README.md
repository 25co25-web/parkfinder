# ParkFinder

Parking marketplace: customers find and book slots, owners list parking, attendants handle entry/exit, admins moderate.

![stack](https://img.shields.io/badge/stack-HTML%20%7C%20CSS%20%7C%20JS%20%7C%20Supabase-blue) ![license](https://img.shields.io/badge/license-MIT-green)

Parking marketplace: HTML, CSS, vanilla JS (ES modules) and Supabase. Maps use Leaflet + OpenStreetMap; directions open Google Maps. No paid map keys.

> **Quick start:** see [SETUP_WITH_AI.md](SETUP_WITH_AI.md) to get this running with any AI assistant.

## Setup
1. Create a Supabase project.
2. SQL editor: run `supabase/schema.sql`, then `supabase/policies.sql` (also creates the `parking-photos` storage bucket).
3. Auth > Providers: enable **Phone** for customers (needs an SMS provider such as Twilio) and **Email** for everyone else. For quick testing, turn off "Confirm email".
4. Edit `js/config.js`: set `SUPABASE_URL` and `SUPABASE_ANON_KEY` (public anon key only; never the service-role key). No other config is needed.
5. Serve over http, not file:// (ES modules): `npx serve .` or `python3 -m http.server`.
6. Optional demo listings: register an owner at `pages/owner-register.html` with email `owner@example.com`, then run `supabase/seed.sql`. It adds listings only; no fake bookings or reviews.

## First admin (secure)
Roles cannot be self-assigned. Sign up any email user (Auth > Users > Add user), then in the SQL editor:
`update profiles set role='admin' where email='you@example.com';`

## Attendants
Create the user in Auth > Users, then `update profiles set role='attendant' where email='...';` (or use Admin > Users to change the role of an existing account). The owner assigns them to a parking in Owner > Attendants.

## How booking safety works
- Clients cannot write to `bookings`. Only `create_booking`, `extend_booking`, `cancel_booking`, `attendant_enter` and `attendant_exit` can.
- `bookings.blocked` = booking window + 1 hour cooldown (set by trigger; shrinks to exit time + 1h on early exit).
- A GiST exclusion constraint forbids overlapping `blocked` ranges per slot, so concurrent bookings and extensions cannot double-book. Extensions that would touch a later reservation or its cooldown are rejected.
- Customers cannot read `parking_slots` or other people's bookings. They call `available_slots()`, which returns free slots only.
- Countdowns are computed from stored timestamps, so they survive refreshes.
- Payments are demo records, not real transactions.

## Pages
`index`, `explore`, `parking-details`, `booking`, `login` (customer OTP + owner/attendant/admin email), `owner-register`, `customer`, `owner`, `attendant`, `admin`.

## Known limits
- Customer favourites are stored in the Supabase user profile metadata (no extra table).
- Monthly bookings cannot be extended. Extensions are max 24 hours each.
- Expired status is applied lazily (on booking/entry calls); the UI also computes it from timestamps. You can schedule `select sweep_expired();` with pg_cron if you want it eager.

## Deploy
GitHub Pages: Settings → Pages → deploy from `main` / root. Add the Pages URL to Supabase Auth → URL Configuration.

## License
MIT — see [LICENSE](LICENSE).
