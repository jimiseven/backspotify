# SpotMyBackup
Backup and restore your Spotify playlists and Liked Songs.

This is a static, browser-only app designed for GitHub Pages. It uses Spotify OAuth **Authorization Code + PKCE**.

No credentials are stored on a server.

## Files

- **`index.html`**: main app
- **`callback.html`**: OAuth redirect page
- **`assets/`**: JS/CSS
- **`legacy-index.html`**: old unmaintained version

## Spotify Dashboard setup

1. Create an app in the Spotify Developer Dashboard.
2. Copy the **Client ID**.
3. Add a Redirect URI:

   - `https://YOUR_GITHUB_USER.github.io/YOUR_REPO/callback.html`

   Or when testing locally:

   - `http://localhost:8080/callback.html`

## Usage

1. Open `index.html`.
2. Paste **Client ID** and **Redirect URI**, then click **Save config**.
3. Click **Login for export** and then **Export to JSON**.
4. Click **Login for import**, choose the JSON file, then run **Dry run (compare)** and **Import now**.

## Notes

- Import does not delete anything. It creates missing playlists and adds missing tracks.
- If you want the app to be usable by anyone, your Spotify app must be configured to allow public users (not only testers).
