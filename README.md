# Third Realm Productions Dashboard

An account-free task board with assignments, priorities, due dates, comments, and image attachments. Completed tasks move to Archive after 48 hours.

Tasks, member names, comments, and attachments are saved in IndexedDB in the current browser profile. Each browser has its own board. Clearing site data removes the board.

The dashboard opens at the GitHub Pages root. For local development, serve this directory with `python -m http.server 8000` and open `http://localhost:8000`.
