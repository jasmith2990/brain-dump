# Brain Dump online

A personal thought inbox and project tracker. The pages can be hosted anywhere, such as GitHub Pages. The notes live in a Supabase project of your own.

Powered by Jake — Thought Engine & Project Lab

## How your notes are protected

- You sign in with an email address and a password.
- The rules in `supabase/` let an account read and change only its own personal notes and files, and those of shared spaces it belongs to.
- After the first account exists, the database only accepts email addresses that the owner of a shared space approved.
- The address and key in `src/config.ts` are public by design. They open nothing without your password. Never put a `service_role` or `sb_secret_` key in this project.

## Shared spaces

A shared space has its own inbox, projects and files, which everyone in it can see and change. Personal notes stay personal. To start one, run this in Supabase's SQL Editor:

```
select private.start_space('Our venture', 'you@example.com', 'Your name');
```

Then open the space in the app and go to Settings > People to add someone's name and email address. After that, create their login in Supabase under Authentication > Users.

Whoever runs the Supabase project can look up any note in its database, including other people's personal ones.

## Working on it

```
npm install
npm run dev      # opens it on your computer
npm test         # runs the checks against a real Postgres engine
npm run build    # makes the website in dist/
npx vite build --mode single   # makes one HTML file in dist-single/ that opens with a double-click
```

## Using another Supabase project

Run `supabase/schema.sql` and then `supabase/shared-spaces.sql` in its SQL Editor, add your user under Authentication > Users, and put its address and publishable key in `src/config.ts`.

## Good to know

- Supabase pauses free projects after about a week with little use. Resume it at supabase.com.
- Settings > Download a backup saves all thoughts, projects and files of the open space in one zip. The notes inside use the same format as the PC version's backups, and a backup `.json` from the PC version can be restored here, without its attached files.
- The music button at the top plays `public/music.mp3` in the background. It is off until switched on, separately on each device. To change the track, replace that file. The track is not free to reuse.
- Thoughts written without a connection wait in the browser and are saved once it is back.
