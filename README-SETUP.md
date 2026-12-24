# Setting up the CCVC website

This guide is for the person who connects the website to its database and puts it online.
It takes about an hour, once. After that the committee changes everything from the admin area
(`/admin`), and nobody needs to touch code. Their guide is [`ADMIN-GUIDE.md`](ADMIN-GUIDE.md).

You need:

- the club's Gmail account (used for Supabase, Resend and sign-in emails);
- access to this GitHub repository;
- the club's domain name and access to its DNS settings, if you use a custom address.

Nothing needs installing on your computer. Everything below happens in web browsers.

---

## How it fits together

| Piece | What it does | Cost |
|---|---|---|
| **GitHub Pages** | Hosts the website files (plain HTML, CSS and JavaScript; no build step). | Free |
| **Supabase** | The database, admin sign-in (email links, no passwords) and photo storage. | Free tier is plenty |
| **Resend** | Sends contact-form messages to the club Gmail. Optional: messages are always kept in the admin area anyway. | Free tier is plenty |

`config.js` is the only file with connection settings. While it's blank, the site runs in **demo
mode** using the sample content in `assets/data/demo/`. That's how it looks before you start.

---

## 1. Create the Supabase project

1. Go to <https://supabase.com>, sign up with the **club Gmail**, and create a new project.
   - Name: `ccvc-website`.
   - Database password: generate one and keep it in the club's password manager. The website
     never uses it.
   - Region: **Sydney (ap-southeast-2)**.
2. Wait a minute or two for the project to start.

## 2. Load the database

1. Open `supabase/schema.sql` in this repository.
2. **Edit the admin email near the bottom** (search for `IMPORTANT`). Replace
   `secretary.ccvc@gmail.com` with the email of the first person who should be able to sign in.
   More admins can be added later from the admin area.
3. In Supabase, go to **SQL Editor → New query**, paste the whole file, and press **Run**.
   You should see "Success. No rows returned".

The file is safe to run again later. It never deletes content and only adds starting content to
empty tables. It creates:

- every table, with Row Level Security on all of them;
- the photo storage bucket `media`;
- the starting content copied from the old test site.

## 3. Only let admins sign in

1. Go to **Authentication → Hooks → Before User Created → Add hook**.
2. Choose **Postgres function** → schema `public` → `hook_before_user_created`, then save.

This stops anyone outside the admin list from even creating a login. Without the hook, strangers
could sign in but still couldn't see or change anything. The hook just keeps things tidy.

## 4. Sign-in emails

The admin area signs people in with a one-time link sent by email.

**URL settings.** Go to **Authentication → URL Configuration**:

- **Site URL**: your website address, e.g. `https://www.ccvc.com.au`.
- **Redirect URLs**: add the admin address. Include every address the site is reachable at:
  - `https://www.ccvc.com.au/admin/`
  - `https://<github-user>.github.io/<repo>/admin/` (only if you use the github.io address)

**Send the emails from the club Gmail. Strongly recommended.** Supabase's built-in email
service only allows a few emails an hour and is meant for testing. To use Gmail instead:

1. On the club Google account, turn on **2-Step Verification**, then create an
   **App password** (Google Account → Security → App passwords).
2. In Supabase, go to **Authentication → Emails → SMTP Settings** and enable custom SMTP:

   | Setting | Value |
   |---|---|
   | Host | `smtp.gmail.com` |
   | Port | `465` |
   | Username | the club Gmail address |
   | Password | the app password from step 1 |
   | Sender email | the club Gmail address |
   | Sender name | `CCVC Website` |

3. Optional: under **Emails → Templates → Magic Link**, change the wording, for example:
   subject "Your CCVC admin sign-in link", and body "Tap the link to sign in to the CCVC admin
   area: {{ .ConfirmationURL }}". Keep `{{ .ConfirmationURL }}`.

The link works when opened on a different device from the one it was requested on, so a
committee member can request it on a laptop and tap it on their phone.

## 5. Connect the website

1. In Supabase, go to **Project Settings → API**. Copy the **Project URL** and the
   **anon / publishable** key.
2. In GitHub, open `config.js`, press the pencil icon, and paste them in:

   ```js
   supabaseUrl: 'https://abcdefgh.supabase.co',
   supabaseAnonKey: 'eyJ...',
   ```

3. Commit the change.

The anon key is designed to be public. It can only do what the database's security rules allow.
**Never** paste the `service_role` / secret key into `config.js` or anywhere else in this
repository.

## 6. Put the site online (GitHub Pages)

1. In GitHub, go to **Settings → Pages → Build and deployment**.
2. Choose **Deploy from a branch**, branch `main`, folder `/ (root)`, and save.
3. After a minute the site is live at `https://<github-user>.github.io/<repo>/`.

**Custom domain** (e.g. `www.ccvc.com.au`):

1. Enter the domain under **Settings → Pages → Custom domain** and save. GitHub adds a `CNAME`
   file for you.
2. At your domain registrar, add a DNS record:
   - for `www`: a `CNAME` record pointing to `<github-user>.github.io`;
   - for the bare domain: GitHub's four `A` records (listed in GitHub's Pages documentation).
3. Once the check passes, tick **Enforce HTTPS**.
4. Add the new address to Supabase's Redirect URLs (step 4) and to `ALLOWED_ORIGINS` (step 7).

All links in the site are relative, so it works at the custom domain and at a `/repo/` sub-folder.

## 7. Contact form emails (Resend)

Skip this step if you like. With `contactForm.mode: 'database-only'` in `config.js`, messages
are only kept in the admin area under **Messages**. Even in email mode, every message is saved
there first, so nothing is lost if email fails.

1. Sign up at <https://resend.com> **with the club Gmail address**. Create an API key with
   "Sending access".
   - The club doesn't own an email domain, so Resend sends from `onboarding@resend.dev`. With
     that sender, Resend only delivers to the email you signed up with.
   - So keep the admin setting **Site settings → Contact details → Send Contact form messages
     to** as the club Gmail.
   - If the club later buys a domain, verify it in Resend and set `CONTACT_FROM` (below) to an
     address at that domain. You can then send to any address.
2. Deploy the function. In Supabase go to **Edge Functions → Deploy a new function → Via
   editor**, name it `contact`, paste in `supabase/functions/contact/index.ts`, and deploy.
   - Then open the function's settings and **turn off "Enforce JWT verification"**. The public
     form has no login.
   - If you use the Supabase CLI instead: `supabase functions deploy contact --no-verify-jwt`.
3. In **Edge Functions → Secrets**, add:

   | Name | Value |
   |---|---|
   | `RESEND_API_KEY` | the key from step 1 |
   | `ALLOWED_ORIGINS` | your site address(es), comma-separated, e.g. `https://www.ccvc.com.au,https://<github-user>.github.io` |
   | `CONTACT_FROM` | optional: only once you have your own domain |

4. Test it. Send a message from the Contact page. It should appear in the admin area under
   **Messages** and arrive in the club Gmail; check the spam folder the first time.

## 8. First sign-in and hand-over

1. Open `https://<your-site>/admin/` and sign in with the email you put in `schema.sql`.
2. Under **Site settings → Admins**, add the other committee members.
3. Replace the placeholder content still left over from the test site:
   - social links (**Site settings → Social links**);
   - phone numbers (**Committee**);
   - policy PDFs (**Site settings → Footer & policies**);
   - a sharper logo (**Site settings → Club details**). The current one is a small image taken
     from the old site.
4. Press **Publish**.
5. Send the committee [`ADMIN-GUIDE.md`](ADMIN-GUIDE.md).

---

## Looking after it

**Backups**

- Every Publish is kept in **Version history** (the latest 30).
- The free Supabase tier doesn't include automatic backups you can download. Once a term, run
  this from **SQL Editor** and save the results somewhere safe:

  ```sql
  select * from settings; select * from pages;
  ```

- Schedule, draws and orders can be exported from their admin screens as CSV.

**Pausing.** Free Supabase projects can be paused after a long period with no activity. If the
website shows "couldn't reach the club's database", open the Supabase dashboard and press
**Restore project**. Visitors see the last saved copy of each page in the meantime.

**Updating libraries.** `config.js` pins exact versions of `supabase-js` and `SortableJS` (admin
area only). Don't change them unless you need to, and test the admin area afterwards.

## For developers

- Read `CLAUDE.md` first: layout, rules (RLS on every table, no raw HTML from data, Sydney-time
  strings, relative URLs) and the checks to run.
- `npm test`: unit tests (Node 22, no dependencies to install).
- `npm run test:db`: loads `schema.sql` into a throw-away local Postgres 15+ (with small stand-ins
  for Supabase's `auth` and `storage`), twice to prove it can be re-run, then runs the security
  tests in `supabase/tests/rls-test.sql`. Never point it at the real project.
- `supabase/tests/export-demo.sh`: rebuilds the demo-mode content from `schema.sql`.
- To try the site locally, serve the folder (e.g. `python3 -m http.server`) and open
  `http://localhost:8000`. Without Supabase settings it runs in demo mode.

**Adding a section type**

1. Write a renderer in `assets/js/blocks/<type>.js`.
2. Register it in `assets/js/blocks/index.js`.
3. Add its edit form to `assets/js/admin/editor/library.js` (and to `ADD_ORDER`).
4. Run `npm test`. A test checks that every demo section opens in the editor without losing
   anything.

**Adding a page.** Copy one of the page `.html` files and change `data-page`. Then add a row to
`pages` (in `schema.sql`'s seed section and in the live database) and a menu link in **Site
settings → Menu**.
