# Alotta Purchasing

Purchase orders, PO documents (PDF) and the product register for Alotta AS and Alotta Energy Chile SpA.
Temporary system until Odoo is in place.

- **App:** this repository, published with GitHub Pages.
- **Data and sign-in:** Supabase (EU region). Only the people in the `members` table can sign in.
- **Backups:** every night to the private repository `alotta-purchasing-backup`, plus "Download backup" under Settings.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app |
| `backend.js` | Sign-in and database connection |
| `config.js` | Supabase project URL and publishable key (public by design; data is protected by the database rules) |
| `supabase-setup.sql` | Database setup, run once in the Supabase SQL Editor |
| `manifest.webmanifest`, `sw.js`, `icons/` | Lets the app be installed on a PC or phone |

## Common tasks

- **Add a person:** Supabase > Table Editor > `members` > Insert row (e-mail, name), then Authentication > Users > Add user (same e-mail, Auto Confirm).
- **Remove a person:** delete their row in `members` and their user under Authentication > Users.
- **Update the product register:** in the app, Products > Update from Xledger export.
- **Restore data:** in the app, Settings > Restore from backup, using a file from the backup repository.
- **Change the app:** replace `index.html` here (Add file > Upload files). The site updates within a minute or two.

Never put the Supabase **secret** (service_role) key in this repository.
