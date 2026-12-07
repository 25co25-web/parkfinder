# Set this project up with any AI (ChatGPT, Claude, Gemini, Cursor...)

1. Upload this whole project (zip or folder) to your AI tool.
2. Paste the prompt below.
3. Follow the steps it gives you. You only need a free [Supabase](https://supabase.com) project.

## Prompt to paste

> This is a Supabase-backed web app. Help me get it running with MY OWN Supabase project.
> 1. Read the README and the SQL files in `supabase/`.
> 2. Tell me exactly what to click in the Supabase dashboard and which SQL to run, in order: `supabase/schema.sql` then `supabase/policies.sql`.
> 3. Enable Email auth (and Phone only if you have an SMS provider like Twilio). Turn OFF "Confirm email" for testing.
> 4. Show me where to paste my Project URL and anon key in `js/config.js` (never the service-role key).
> 5. Tell me how to run it locally: run `python3 -m http.server` in this folder and open http://localhost:8000 (must be http, not file://).
> 6. Tell me how to create the first admin account and test the main flow.
> If something fails, ask me for the exact error message and help me fix it.

## Quick manual setup
1. Create a Supabase project.
2. SQL Editor: run `supabase/schema.sql` then `supabase/policies.sql`.
3. Put your Project URL + anon key in `js/config.js`.
4. Enable Email auth (and Phone only if you have an SMS provider like Twilio). Turn OFF "Confirm email" for testing.
5. Run it: run `python3 -m http.server` in this folder and open http://localhost:8000 (must be http, not file://).
