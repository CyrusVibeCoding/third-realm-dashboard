# Third Realm Productions Dashboard

The public dashboard reads the same board for every visitor. It checks for updates every 30 seconds and saves the theme preference per browser.

Anyone can create a shared task using **Add task**. Project administrators can edit existing tasks and manage members in the [Supabase Table Editor](https://supabase.com/dashboard/project/gwlgkojgaenkixstfjlp/editor). Completion timestamps are set automatically when a task moves to Done, and tasks move to Archive after 48 hours.

Tasks from the earlier browser-only board remain in the browser profile that created them. They were not uploaded to the public board.

For local development, serve this directory with `python -m http.server 8000` and open `http://localhost:8000`.
