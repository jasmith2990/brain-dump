# Brain Dump online

A personal thought inbox and project tracker. The pages can be hosted anywhere, such as GitHub Pages. The notes live in a Supabase project of your own.

Powered by Jake — Thought Engine & Project Lab

## How your notes are protected

- You sign in with an email address and a password.
- The rules in `supabase/schema.sql` let an account read and change only its own notes and files.
- After the first account exists, the database refuses to create another.
- The address and key in `src/config.ts` are public by design. They open nothing without your password. Never put a `service_role` or `sb_secret_` key in this project.

## Working on it

```
npm install
npm run dev      # opens it on your computer
npm test         # runs the checks against a real Postgres engine
npm run build    # makes the website in dist/
npx vite build --mode single   # makes one HTML file in dist-single/ that opens with a double-click
```

## Using another Supabase project

Run `supabase/schema.sql` in its SQL Editor, add your user under Authentication > Users, and put its address and publishable key in `src/config.ts`.

## Good to know

- Supabase pauses free projects after about a week with little use. Resume it at supabase.com.
- Settings > Download a backup saves all thoughts, projects and files in one zip. The notes inside use the same format as the PC version's backups, and a backup `.json` from the PC version can be restored here, without its attached files.
- Thoughts written without a connection wait in the browser and are saved once it is back.
