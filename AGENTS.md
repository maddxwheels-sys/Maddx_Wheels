## Shop
- Cars, categories and the homepage video URL live in Supabase tables (cars, categories, site_settings); the owner edits them at /admin. Why: owner uploads daily without code changes.
- Admin = 'admin' row in user_roles; the first account to sign up gets it via trigger. Why: owner self-onboards; roles never on profiles.
- Uploads go to the private `media` bucket and are stored as 10-year signed URLs. Why: workspace blocks public buckets.
- Customer checkout calls the `place_order` database function, which validates the signed-in user's saved profile and calculates totals from current car rows. Why: clients must not set prices, payment state or another customer's order.
