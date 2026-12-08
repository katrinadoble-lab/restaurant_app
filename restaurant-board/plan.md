# plan.md: Restaurant board (sprint MVP)

Read this file first if you are an AI agent joining the project.

## What it is
A mobile-friendly web app, like Goodreads but for restaurants and cafes.

## Stack
- Frontend: plain HTML + CSS + JavaScript (`index.html`, `style.css`, `app.js`, `config.js`). No framework, no build step.
- Supabase JS loaded from CDN.
- Backend: Supabase (Auth with email + password, Postgres, Storage bucket `post-photos`).
- Hosting: Netlify static site from the GitHub repo (publish dir `.`, no build command).

## Scope: what a user can do
1. Sign up, log in and log out with email + password.
2. A logged-in user posts a restaurant or cafe: name, address, photos (optional, up to 4).
3. Anyone sees the feed (newest first) and post pages.
4. A logged-in user comments, upvotes or downvotes (one vote per post), and reports a post.
5. The post owner edits or deletes their own post.
6. An admin sees reported posts and removes a post or dismisses its reports.
7. Admins are set by hand in the database.

## Not today
Groups and group admins, recommendations, ad space for restaurants, profiles and avatars, search, map, editing or deleting comments, password reset, email confirmation.

## Who may do what (enforced by Row Level Security in `supabase/schema.sql`)
| Table | Read | Create | Edit | Delete |
| --- | --- | --- | --- | --- |
| profiles | everyone | trigger on sign-up | nobody (admin flag by hand) | cascades with the user |
| posts | everyone | logged in, as self | owner | owner or admin |
| comments | everyone | logged in, as self | nobody | cascades with the post |
| votes | everyone | logged in, as self | owner | owner |
| reports | admins only | logged in, as self | nobody | admin |

## Phases
### Phase 1: Database (DB teammate)
- [ ] Run `supabase/schema.sql` in the Supabase SQL editor
- [ ] Auth → Email provider: turn **Confirm email OFF** for today
- [ ] Check that the tables and the `post-photos` bucket exist

### Phase 2: Connect and deploy an empty app
- [ ] Put the Project URL and **publishable** key in `config.js`
- [ ] Push to GitHub. Netlify deploys from the repo
- [ ] Open the Netlify link in a private window on a phone

### Phase 3: Core features (code already written, verify each one)
- [ ] Sign up, log in, log out
- [ ] Create a post with and without photos
- [ ] Feed shows newest first
- [ ] Post page: comment, upvote, downvote, undo a vote
- [ ] Owner edits and deletes a post
- [ ] Report a post

### Phase 4: Admin
- [ ] Make one account admin (SQL at the bottom of `schema.sql`)
- [ ] Reports page: remove a post, dismiss reports

### Phase 5: Test like a stranger
- [ ] User B tries to edit or delete user A's post (should fail even without the button)
- [ ] Empty inputs, 5,000 characters, double-click, back button, logged out
- [ ] Supabase Security Advisor: read it and fix one finding

## Surprise log
| # | What the AI did | Did we ask for it? | Kept or reverted |
| --- | --- | --- | --- |
| 1 | Added a "display name" field to sign-up so posts show an author without exposing emails | No | |
| 2 | Users can remove/add photos when editing a post | No (spec just says "edit") | |
| 3 | Limits: name 120, address 200, comment 1000, report reason 500 chars, max 4 photos × 5 MB | No | |
| 4 | Admin "Dismiss reports" button next to "Remove post" | No | |
