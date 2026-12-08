# Setup for the Supabase / GitHub / Netlify teammates

The frontend code is done. Your job is to connect it. Steps 1–6 take about 15 minutes.

## 1. GitHub
Put **all files of this folder** in the repo root, so `index.html` sits at the top level, next to `app.js`, `style.css`, `config.js`, `netlify.toml`, `plan.md` and `supabase/schema.sql`.

## 2. Supabase: database
Dashboard → **SQL Editor** → New query → paste the whole `supabase/schema.sql` → **Run**.
It creates 5 tables (`profiles`, `posts`, `comments`, `votes`, `reports`), access rules (RLS), a sign-up trigger, and the photo bucket `post-photos`.
It can be run again safely.

> If your team already created its own tables, **do not** rename columns to match yours. The code depends on the exact names in `schema.sql`. Drop your tables and run this file instead (they are empty anyway).

## 3. Supabase: auth settings for today
- Authentication → Sign In / Providers → **Email**: enabled, **Confirm email = OFF**.
  Otherwise the other team gets "check your email" and the built-in sender only allows a few emails per hour.
- Authentication → URL Configuration → Site URL = your Netlify URL (once you have it).

## 4. Keys into `config.js`
Project Settings → API keys (or the **Connect** button):
- `SUPABASE_URL`: Project URL, like `https://abcd1234.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`: the **publishable** key (`sb_publishable_…`) or, on older projects, the **anon public** key.

The publishable key is meant to be public, so it is fine in the repo. **Never** use the `secret` / `service_role` key: not in the code, not in chat, not in an AI tool.

## 5. Netlify
Add new site → Import from GitHub → pick the repo.
- Build command: *(empty)*
- Publish directory: `.`
(`netlify.toml` already sets this.) No environment variables are needed.

Open the `*.netlify.app` link in a **private window** on a phone. You should see the feed, empty, with "Sign up" at the top.

## 6. Make an admin
Sign up in the app first, then in the SQL Editor:
```sql
update public.profiles set is_admin = true
where id = (select id from auth.users where email = 'YOUR-EMAIL@example.com');
```
Log out and in again. A **Reports** button appears in the top bar.

## 7. Check it works
- Two accounts (second browser or phone): A posts, B comments and votes, B reports, admin removes.
- B opens A's post and tries edit: `#/edit/<post id>` must say "You can only edit your own posts", and saving must fail.
- Dashboard → Advisors → **Security Advisor**: read what it says.

## Running locally (optional)
Any static server works, for example the VS Code "Live Server" extension, or `npx serve .` in this folder. Opening `index.html` by double-click mostly works too.

---

## Prompt for your AI agent (if it has the Supabase MCP connected)

Copy this into your AI tool:

```
Read plan.md and SETUP-FOR-TEAMMATES.md in this repo first.

Our frontend is plain HTML/JS (no framework) and talks to Supabase directly
with the publishable key. Your job is ONLY the Supabase side. Do not change
app.js, index.html or style.css.

1. Apply supabase/schema.sql to our Supabase project exactly as written (as a migration).
   Do not rename any table, column or constraint: the frontend depends on
   the constraint names posts_user_id_fkey, comments_user_id_fkey and
   reports_post_id_fkey.
2. List the tables and RLS policies afterwards and show them to us.
3. Confirm the storage bucket "post-photos" exists and is public.
4. Tell us the Project URL and where to find the publishable key. Do NOT
   print or ask for the secret / service_role key.
5. Run the security advisor and summarise what it says in plain words.
6. Before you change anything that is not in schema.sql, ask us first.
Check the current Supabase docs instead of guessing if something has changed.
```
