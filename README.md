# GUNX

Current reset baseline: the official GUNX logo and a single Sign In screen.

## Run
1. Copy `.env.example` to `.env.local`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
3. Run `npm install`, then `npm run start`.

Only Supabase Auth is used by this baseline. Business tables and application migrations have been reset; new features will be rebuilt from a clean foundation.

## Google sign-in setup

Enable the Google provider in Supabase Auth with the OAuth client ID and secret from Google Cloud Console. Add Supabase's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) to Google's authorized redirect URIs, then allow the web app origin and `gunxsmartbusiness://auth/callback` in Supabase Auth's redirect URL list. The web app returns to its current origin; Android returns to the app's registered URL scheme.
