# Third Realm Productions Dashboard

The public dashboard reads the same board for every visitor. It checks for updates every 30 seconds and saves the theme preference per browser.

Project administrators manage shared tasks and members in the [Supabase Table Editor](https://supabase.com/dashboard/project/gwlgkojgaenkixstfjlp/editor). Use the `third_realm_tasks` and `third_realm_members` tables. Public access is read-only. Completion timestamps are set automatically when a task moves to Done, and tasks move to Archive after 48 hours.

Tasks from the earlier browser-only board remain in the browser profile that created them. They were not uploaded to the public board.

For local development, serve this directory with `python -m http.server 8000` and open `http://localhost:8000`.
