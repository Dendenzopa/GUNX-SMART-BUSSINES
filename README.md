# GUNX

Current reset baseline: the official GUNX logo and a single Sign In screen.

## Run
1. Copy `.env.example` to `.env.local`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Run `npm install`, then `npm run start`.

Only Supabase Auth is used by this baseline. Business tables and application migrations have been reset; new features will be rebuilt from a clean foundation.
