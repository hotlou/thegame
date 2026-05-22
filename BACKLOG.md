# Backlog

Post-event items to address once the 2026 D-I College Championships are over.

## Move database to its own Neon project

Today `DATABASE_URL` points at the `neon-blue-queen` Neon project (originally
provisioned for another app), with TheGame isolated inside its own
`thegame` schema. This works but couples our lifecycle to an unrelated
project — backups, branch limits, IP allowlists, and quota are all shared.

Once the event wraps:

- Create a dedicated Neon project for TheGame (e.g. `thegame-prod`).
- `pg_dump` the `thegame` schema from `neon-blue-queen`.
- Restore into the new project's default `public` schema (or keep
  `thegame` if we want symmetry with replay/test).
- Update Vercel `DATABASE_URL` (Production + Preview) to point at the
  new project. Keep the old one available until the cutover is
  verified, then revoke.
- Drop the `thegame` schema from `neon-blue-queen` once confident.
- Update `README.md` to remove the "shared Neon database" guidance now
  that we own the project.
