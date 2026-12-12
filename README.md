# HanNgu Flashcards – Sheet Sync V1
Replace wrangler.jsonc and add public/ and src/ in the existing Git repository. Remove the six old root-level public assets (now in public/). Deploy command: npx wrangler deploy. No credentials required. Google published CSV is public. /api/vocabulary is also public. The app caches the last successful CSV locally; initial fallback is the uploaded snapshot. Progress is per browser, not cross-device. Legacy IDs are mapped conservatively; ambiguous marks remain in local storage. New characters without old radical metadata are explicitly marked unknown. Nonstandard examples are shown intact. Google publishing may lag. Test live sync after deploy.

## V2.4 beta: Google sign-in and progress snapshots
- Production origin: https://hanyu-flashcards.silentnova9001.workers.dev
- Google OAuth callback: /api/auth/google/callback; scopes openid email profile only.
- Runtime variables GOOGLE_CLIENT_ID (Text) and GOOGLE_CLIENT_SECRET (Secret). Never commit credentials. keep_vars retains dashboard variables on deployment.
- Existing D1 binding DB and previously created users, auth_sessions and user_sessions tables are required. No schema changes or migration SQL required for this beta.
- Existing guest progress stays in its original localStorage key. Account progress uses a separate key per user. Import guest marks explicitly with the import button when the account has no marks. Legacy ambiguous mappings are retained, not guessed.
- Cloud progress is a snapshot in user_sessions.session_json, guarded by revision. Each account is isolated by server-side session identity; concurrent updates produce a conflict instead of silently replacing a newer revision. Choosing a version can discard changes from the other device. No per-word automatic merge yet.
- Cloud sync runs after study changes (1.5s debounce), every 30s while visible, when online, or via the progress button. Progress persists locally during interruptions. On shared devices do not leave an account signed in; local browser storage is not encrypted or access-controlled by the app.
- Voice preferences remain device-local; user_progress, user_settings and review_history tables are reserved for later structured progress, stars, levels and SRS. Current marks are known/missed, not numeric levels.
- API responses are not cached by the service worker. Google Sheet data remains public. No extra Sheets permissions.
- Test Google login, logout, two accounts, two devices, conflicts and offline recovery before public rollout. Do not clear site data; keep V1 backup. OAuth testing audience must allow the test accounts.
