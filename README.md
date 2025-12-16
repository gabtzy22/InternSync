# InternSync

InternSync is a simple, local-only Internship Hours Calculator + Calendar.

## Pages

- Main: create/select a local profile (required hours, workdays, expected daily hours)
- Calculator: add/edit day logs with breaks (non-working time)
- Calendar: month view to mark days worked and edit day logs

## Local saving

All data is stored in your browser using `localStorage`.

## Backend Sync (Node.js + JSON file)

InternSync can sync the Main + Calendar data to a local JSON file through a small Node.js API (no accounts). The Calculator page remains a simulation and is not synced.

1. Install dependencies:
  - `npm install`
2. Start the server:
  - `npm start`
3. Open the app:
  - `http://localhost:5177/index.html`
4. Verify the backend API is reachable:
  - `http://localhost:5177/api/health`

Data file:
- Stored at `data/store.json` by default.
- You can override the folder with env var `INTERNSYNC_DATA_DIR`.

## Run

For backend sync, run the Node server and open the app from it:

- `npm start`
- open `http://localhost:5177/index.html`

Local-only mode (no backend sync):

- You can open `index.html` directly, or
- Serve the folder:

If your browser blocks localStorage in file mode, serve the folder:

- PowerShell (Windows):
  - `python -m http.server 5500`
  - open `http://localhost:5500/`

## Notes

- Finish date is forecasted using:
  - your profile `Hours required`
  - your profile `Internship start date`
  - your selected `Working days`
  - your `Expected hours per working day` for future (not-yet-logged) days
  - your actual logged hours for days you have logged
