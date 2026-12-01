# Your data, and how to get it back

## What happened

An earlier bundle zip shipped a `workspace/` folder that contained a
database (`studio.db`, `studio.db-wal`, `studio.db-shm`) full of test
assets. Unzipping it over an existing install replaced that install's
database, and the library appeared to be gone.

The project files themselves were never the database's to lose: every
asset is mirrored to `workspace/projects/<name>/manifest.json` on every
change, and that mirror is complete — the asset row, its branches, every
revision and the chat history.

## What this build does about it

1. **This zip carries no database.** No `studio.db`, no `-wal`, no
   `-shm`, no `settings.json`. There is nothing in it that can overwrite
   your workspace's own files. The zip DOES carry `workspace/projects/`
   with your assets restored into it — unzipping it over your install
   puts your project files back on disk.

2. **The boot rebuilds the index from disk.** On every start, the server
   imports any project on disk that the database does not know about,
   and — for assets the database knows under the wrong head — re-adopts
   the disk version. Your library comes back by itself the first time
   you run `python3 studio_server.py`.

3. **Backups, automatically.** A rotating snapshot of the database plus
   every project file is written to `workspace/backups/` on boot and
   every few hours while the server runs (the newest 12 are kept).
   The SETUP tab has a BACKUPS card: back up now, list, restore.
   From a terminal:
   ```
   python3 studio_server.py --list-backups
   python3 studio_server.py --backup-now
   python3 studio_server.py --restore-backup db-20261130-131440.zip
   ```

## If you still have a projects folder or zip somewhere

Copy it into `workspace/projects/` (each asset is its own folder with a
`manifest.json` inside) and restart the server — or hit
`POST /api/rebuild` — and everything in it comes back the same way.
