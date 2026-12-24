# CCVC website

Website + visual admin for Central Coast Volleyball Club (NSW, Australia). Handed over to
non-technical committee volunteers, so simplicity and plain English beat cleverness.

## Stack and layout
- Static site on GitHub Pages. **No build step**: plain HTML/CSS/ES modules. Keep it that way.
- Supabase (Postgres + Auth magic link + Storage). All DB objects live in `supabase/schema.sql`
  (idempotent: safe to re-run). Email via Edge Function `supabase/functions/contact` + Resend.
- `config.js` is the only file with connection settings. Blank Supabase settings = demo mode
  using `assets/data/demo/*.json` (regenerate with `supabase/tests/export-demo.sh`).
- Public pages load with ONE RPC (`get_public_page`) via plain `fetch` in `assets/js/data.js`;
  only the admin area loads supabase-js / SortableJS (versions pinned in config.js). The schedule
  planner (`admin/screens/schedule.js`) and colour pickers (`admin/screens/theme.js`, native inputs) are our own code.
- Visual editor: `admin/screens/pages.js` edits a page's blocks in the `drafts` table and previews them by
  loading the real page file with `?edit=1` in an iframe (`admin/editor/preview.js`). Section edit forms
  live in `admin/editor/library.js`; a new section type needs a renderer AND a library entry.
- Pages are JSON lists of blocks (`{id, type, hidden, data}`); the same renderers in
  `assets/js/blocks/` draw the public page and the editor preview.

## Rules
- Every table has RLS. Public can read published/visible rows and INSERT orders/contact messages,
  never read them. Writes require `public.is_admin()`. Add a test in `supabase/tests/rls-test.sql`
  for any new table or policy.
- Dates/times are Australia/Sydney local `date`/`time` values handled as strings
  (`assets/js/lib/dates.js`); never convert through the browser's time zone.
- Never build HTML from data with string concatenation without escaping; use the helpers in
  `assets/js/lib/dom.js`. Admin users must never be able to inject raw HTML.
- Use relative URLs everywhere (the site may live at a custom domain or a `/repo/` subpath).
- Australian English, AUD, plain-English admin labels ("Save", "Section", not "Commit", "Component").
- Mobile-first, WCAG 2.2 AA, colours only via CSS variables in `assets/css/tokens.css`.

## Checks before saying work is done
- `npm test` (unit tests, Node 22, no dependencies)
- `npm run test:db` (schema + RLS tests on a local Postgres 15+)
- For UI changes: screenshots at 360px and 1280px with the preinstalled Playwright, keyboard pass.
<!-- dev-toolkit:begin (managed by claude-dev-toolkit `apply`; edit outside these markers) -->
## Development toolkit

This repository uses the **dev-toolkit** Claude Code plugin (marketplace `claude-dev-toolkit`).

**Workflow skills** (loaded automatically when relevant, or call them by name):
`dev-toolkit:feature-development`, `dev-toolkit:systematic-debugging`, `dev-toolkit:test-driven-development`,
`dev-toolkit:frontend-engineering`, `dev-toolkit:api-development`, `dev-toolkit:database-design`,
`dev-toolkit:docker-deployment`, `dev-toolkit:performance-optimisation`, `dev-toolkit:git-workflow`,
`dev-toolkit:code-quality-review`, `dev-toolkit:security-audit`.

**Agents** — delegate only when it saves context or adds a second opinion, not for small edits:
- `software-architect`: plan a non-trivial or cross-cutting change (read-only).
- `senior-developer`: implement a well-scoped, planned step end to end.
- `debugger`: chase a specific failure to its root cause.
- `test-engineer`: add missing tests or fix flaky ones.
- `code-reviewer` then `security-reviewer`: review significant changes before committing.

**Working rules**
- Explore before editing; follow existing patterns; keep changes focused.
- No fix without a reproduced failure and a named root cause.
- Run typecheck, lint and tests before saying work is done; report exactly what was verified.
- Never commit secrets or `.env` files; ask before destructive git or data operations.
<!-- dev-toolkit:end -->
