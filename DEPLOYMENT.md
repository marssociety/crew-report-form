# Deployment Guide — Phobos Server

Deploy the Mars Society Crew Report application to `crew-reports.marssociety.org` on the **phobos** server for testing and evaluation.

## Architecture

```
                    crew-reports.marssociety.org
                              │
                              ▼
                    ┌─────────────────────┐
                    │  Nginx (port 80/443)│
                    │                     │
                    │  /api/*  ──► proxy  │──► Node.js :3001
                    │  /health ──► proxy  │──► Node.js :3001
                    │  /*      ──► static │──► /var/www/crew-reports/frontend/build/
                    └─────────────────────┘
                              │
                    ┌─────────────────────┐
                    │  Backend (PM2)      │
                    │  - Express API      │
                    │  - PostgreSQL       │
                    └─────────────────────┘
```

Single-server setup: Nginx serves the React frontend as static files and reverse-proxies API requests to the Node.js backend.

---

## Prerequisites

- SSH access to phobos
- DNS A record: `crew-reports.marssociety.org` → phobos IP
- Node.js 24 installed on phobos
- PostgreSQL 15+ installed and running, or a hosted PostgreSQL database
- PM2 process manager (`sudo npm install -g pm2`)

---

## Step 1: Clone the Repository

```bash
ssh user@phobos

sudo mkdir -p /var/www/crew-reports
sudo chown $USER:$USER /var/www/crew-reports
cd /var/www/crew-reports
git clone https://github.com/YOUR-USERNAME/crew-report-form.git .
```

---

## Step 2: Set Up PostgreSQL

The live form does not use a database on the server. It shares the crew report archive's database on Neon,
and connects with a limited login. For that setup skip this step and read "Database setup" and
"Limited database login" below. This step is for a database of the form's own.

```bash
# Install PostgreSQL (if not already installed)
sudo apt install -y postgresql postgresql-contrib

# Create the database and user
sudo -u postgres psql << EOF
CREATE DATABASE crew_reports;
CREATE USER crew_app WITH PASSWORD 'YOUR_SECURE_PASSWORD';
GRANT ALL PRIVILEGES ON DATABASE crew_reports TO crew_app;
ALTER DATABASE crew_reports OWNER TO crew_app;
EOF
```

## Step 3: Build and Start the Backend

```bash
cd /var/www/crew-reports/backend

# Install dependencies
npm ci

# Create environment file
cat > .env << EOF
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://crew_app:YOUR_SECURE_PASSWORD@localhost:5432/crew_reports
STATION_PASSWORD='CHOOSE_ONE_FOR_CREWS'
EOF
chmod 600 .env

# Build TypeScript
npm run build

# Create the tables, then the form's view and group role. See "Database setup" below.
# The server does not do this itself, and will not start until it has been done.
# This works here because DATABASE_URL above is the owner of a database of the form's own.
# On the shared database, skip these two commands: an administrator runs them elsewhere.
set -a; . ./.env; set +a
npm run migrate
npm run migrate:access

# Start with PM2. The backend does not read .env itself, so it was loaded into the shell above.
pm2 start dist/index.js --name crew-reports
pm2 save

# Verify it's running
curl http://localhost:3001/health
# Expected: {"status":"healthy","timestamp":"..."}
```

### Changing passwords, or adding them to an existing server

Edit `backend/.env`, then load the passwords and save them in PM2. Everyone has to log in again.
`ADMIN_PASSWORD` is optional and no longer unlocks anything (see "What the form no longer does").
This loads only the passwords, so the running server keeps its current `DATABASE_URL`.

```bash
cd /var/www/crew-reports/backend
set -a; . <(grep -E '^(STATION|ADMIN)_PASSWORD=' .env); set +a
pm2 restart crew-reports --update-env
pm2 save
```

Do this **before** deploying the version that adds the login. That version will not start without `STATION_PASSWORD`.
Build and publish the frontend at the same time, because the old frontend cannot log in.

Set PM2 to start on boot:

```bash
pm2 startup
# Run the command it outputs (will look like: sudo env PATH=... pm2 startup ...)
pm2 save
```

---

## Database setup

The server never creates or changes tables. When it starts it only checks that it can connect and that the
tables, columns and rights it needs are there. If not, it stops and prints what is missing.
An administrator sets the database up with two commands, run in `backend/` after `npm run build`:

| Command | Applies | What it does |
|---|---|---|
| `npm run migrate` | `src/database/schema.sql` | Creates the tables, indexes, triggers and views that are missing. Changes nothing that already exists. |
| `npm run migrate:rules` | `src/database/report_rules.sql` | Changes the rule against sending a report twice, on a database made before 30 December 2026. |
| `npm run migrate:access` | `src/database/form_access.sql` | Creates the `form_reports` view and the `form_submitter` group role, and grants that role what the form needs. |

Both are safe to repeat, and each runs in one transaction, so it is applied completely or not at all.

**They need a login that owns the tables.** Give it in `MIGRATE_DATABASE_URL`. `DATABASE_URL` is used only when
`MIGRATE_DATABASE_URL` is not set, which suits a local database where the server itself connects as the owner.
The commands say which setting they used, and refuse with a clear message if the login is not the owner.

On the shared database, keep the owner connection string off the web server. Run the commands from an
administrator's computer, in a checkout of the version being deployed. To pass the connection string without it
being shown or saved in the shell history:

```bash
cd backend
npm ci && npm run build
read -rs MIGRATE_DATABASE_URL && export MIGRATE_DATABASE_URL   # paste the owner connection string, then Enter
npm run migrate:access
unset MIGRATE_DATABASE_URL
```

**Rules for the shared database**

- Try every change on a Neon branch first and compare the database before and after. Run it on the live
  database only with approval, and after confirming that a backup exists.
- `npm run migrate` is not needed there for this release, because every table and column already exists.
  On a copy of the live database it changed no table, index, constraint, function, trigger or view.
- `npm run migrate:access` adds one view (`form_reports`), one role (`form_submitter`) and that role's grants.
  It changes no existing table, index, function or view.
- `schema.sql` must only ever add things that are missing. Keep the index names `idx_reports_dedup` and
  `idx_reports_dedup_no_sol`: an index is created only when its name is missing, so under another name a second,
  conflicting rule would be added beside the archive's own.
- A restore from a backup does not bring back roles or grants. Run `npm run migrate:access` again afterwards,
  and create the login again.

---

## Limited database login

The server should connect as a login that can do only what the form does. `npm run migrate:access` creates the
group role `form_submitter`, which can:

- read and add reports through the `form_reports` view, which shows only reports filed through the form;
- read missions (`crews`, a fixed list of columns), `roles` and `equipment`.

It cannot read the `reports` table, so no imported archive report is reachable. It cannot change or delete a
report, cannot add, change or delete a mission, cannot read people or reviews, and cannot create or alter
tables. PostgreSQL lets every login create temporary tables of its own. They hold no archive data.

### Create the login

The password is never written in a file in this repository. Connect as the owner with `psql`, and first run
`\set HISTFILE /dev/null` so that the password is not saved in psql's history.

```sql
CREATE ROLE crew_reports_form LOGIN IN ROLE form_submitter CONNECTION LIMIT 10;
ALTER ROLE crew_reports_form SET statement_timeout = '30s';
ALTER ROLE crew_reports_form PASSWORD 'PASTE_A_NEW_RANDOM_PASSWORD';
```

- Make the password with `openssl rand -hex 24`. Use it nowhere else. Neon refuses a weak password.
- Create the login with SQL as shown. Do not create it in the Neon console, CLI or API: a role made there
  is put in Neon's administrator group and can create roles and read every table, which defeats the purpose.
- psql's `\password` command cannot be used on Neon. It sends the password already hashed, and Neon accepts
  only a plain one.

Check what the login is. It must show no special rights and only `form_submitter`:

```sql
SELECT r.rolname, r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls,
       (SELECT string_agg(g.rolname, ', ') FROM pg_auth_members m JOIN pg_roles g ON g.oid = m.roleid
        WHERE m.member = r.oid) AS member_of
FROM pg_roles r WHERE r.rolname = 'crew_reports_form';
```

The server's `DATABASE_URL` is the same connection string as the owner's, with the user name and password
replaced by this login's.

It can also run one function, `form_add_photo`, which attaches a photograph to a photo report filed in the last
15 minutes. The photograph starts as pending review.

### Photographs

Originals go to the private `originals` container of the Society's image storage account on Azure. The resized
public copies are made later, when a reviewer approves the photograph. Set these in `backend/.env`:

| Name | Value |
|---|---|
| `IMAGE_STORAGE_ACCOUNT` | The storage account's name |
| `IMAGE_ORIGINALS_SAS` | A token that can read, list and add in `originals`, and nothing else. A secret. It expires |

Without them the form works, except that a report with photographs is refused with a message asking the crew to
email them. A report can hold 12 photographs of 25 MB each, so Nginx needs `client_max_body_size` of 128 MB or more.
Larger sets get a message to split the report.

### What the form no longer does

With any login, this version of the API refuses the following and says where the action is done instead:

| Request | Answer |
|---|---|
| `DELETE /api/reports/<type>/:id` | 405. A report is withdrawn in the archive review tool. Deleting the row would also delete its review and its published copy. |
| `POST`, `PUT`, `DELETE` on `/api/crews` | 405. Missions are managed in the archive review tool. |
| `POST`, `PUT`, `DELETE` on `/api/crew-members`, `/api/crew-assignments`, `/api/equipment` | 405. |
| Reading rosters, crew members, crew roles or `/api/stats` with the limited login | 403. The login may not read them. |

So `ADMIN_PASSWORD` no longer unlocks anything. It can be left out of `backend/.env`.

### Switching the live server from the owner login to the limited login

Do the steps in this order. Each one leaves the form working, so it is safe to stop between them.

1. **Rehearse on a Neon branch** made from the live database: run `npm run migrate:access`, create a login,
   start this version against the branch with that login, submit a report of each type, list and search.
   Then run the archive's `queue_reports(TRUE)` as the owner and check each report has a pending review.
2. **Confirm last night's backup** is in storage (`tail -3 ~/crew-backup.log`).
3. **Apply the access SQL to the live database** with the owner connection: `npm run migrate:access`.
   The version now running is not affected. It never reads the new view.
4. **Create the login** `crew_reports_form` as above, and run the check query.
5. **Give the backup its own connection.** On the server, add `BACKUP_DATABASE_URL` to `~/.crew-backup.env`
   (see "Nightly Backup") and run the backup once by hand. Do this before step 7: the limited login cannot
   take a backup, so a backup that still reads `backend/.env` would start failing that night.
   Anything else on the server that takes an owner connection from `backend/.env`, such as a nightly review
   queue job, needs its own setting first too.
6. **Deploy this version, still on the owner login.** Pull, build the backend and the frontend, restart
   ("Updating the Application"). In `pm2 logs crew-reports` expect "Database connected and ready", and a warning
   that the login can do more than the form needs. Check that the form logs in and lists reports.
   Changing the code and the login separately means that if something is wrong, you know which one it was.
7. **Switch the login.** Keep a copy of the current `DATABASE_URL` line somewhere safe that is not the server.
   Edit `backend/.env`, set `DATABASE_URL` to the limited login's connection string, then:

   ```bash
   cd /var/www/crew-reports/backend
   set -a; . ./.env; set +a
   pm2 restart crew-reports --update-env
   pm2 save
   pm2 logs crew-reports --lines 20
   ```

   Expect "Database connected and ready" with no warning. If it prints "The database is not ready for this
   server", it lists what is missing, and the form is down until that is fixed or step 7 is undone.
8. **Check the live form:** `/health`, log in, open View Reports and Crews. With approval, file one report
   clearly marked as a test and confirm it is listed. The archive's administrator removes it afterwards with the
   owner connection, because the form cannot.
9. **Tidy up.** The owner connection string has been on this server in `backend/.env` and in PM2's saved
   environment. Consider giving the owner a new password in Neon once the switch has held for a day, and
   update `BACKUP_DATABASE_URL` at the same time.

**To undo step 7:** put the previous `DATABASE_URL` line back and repeat the restart commands.
**To undo step 6:** check out the previous commit, rebuild the backend and the frontend, and restart. The previous
version needs the owner login, because it applies the schema each time it starts. The view and the role from
step 3 do it no harm and can stay.

---

## Step 4: Build the Frontend

```bash
cd /var/www/crew-reports/frontend

# Set the production API URL (same domain, Nginx will proxy)
cat > .env.production << EOF
REACT_APP_API_URL=https://crew-reports.marssociety.org
EOF

# Install dependencies and build
npm ci
npm run build
```

The built files will be in `frontend/build/`.

---

## Step 5: Configure Nginx

```bash
sudo apt install -y nginx
```

Create the site config:

```bash
sudo tee /etc/nginx/sites-available/crew-report << 'EOF'
server {
    listen 80;
    server_name crew-reports.marssociety.org;

    # Security headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-XSS-Protection "1; mode=block" always;

    # Proxy API requests to Node.js backend
    location /api/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 30s;
    }

    # Proxy health check
    location /health {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        access_log off;
    }

    # Serve React frontend (static files)
    location / {
        root /var/www/crew-reports/frontend/build;
        index index.html;
        try_files $uri $uri/ /index.html;
    }

    # Cache static assets
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        root /var/www/crew-reports/frontend/build;
        expires 7d;
        add_header Cache-Control "public, immutable";
    }
}
EOF

# Enable the site
sudo ln -sf /etc/nginx/sites-available/crew-report /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# Test and restart
sudo nginx -t
sudo systemctl restart nginx
sudo systemctl enable nginx
```

---

## Step 6: Configure Firewall

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
```

---

## Step 7: Install SSL Certificate

```bash
sudo apt install -y certbot python3-certbot-nginx

# Get certificate (will auto-update the Nginx config)
sudo certbot --nginx -d crew-reports.marssociety.org

# Verify auto-renewal
sudo certbot renew --dry-run
```

---

## Step 8: Verify Deployment

```bash
# Backend health check
curl https://crew-reports.marssociety.org/health

# API endpoint, without a login. Must print 401
curl -s -o /dev/null -w '%{http_code}\n' https://crew-reports.marssociety.org/api/reports

# Frontend (should return HTML)
curl -s https://crew-reports.marssociety.org | head -5
```

Open `https://crew-reports.marssociety.org` in a browser — you should see the login screen.

---

## Updating the Application

```bash
ssh user@phobos
cd /var/www/crew-reports

# Pull latest code
git pull origin master

# Rebuild backend
cd backend
npm ci
npm run build
pm2 restart crew-reports
pm2 logs crew-reports --lines 20   # expect "Database connected and ready"

# Rebuild frontend. Always do both: a new backend with an old frontend can break the form.
cd ../frontend
npm ci
npm run build
```

No Nginx restart is needed. It serves the build directory directly.

If a release changes `schema.sql` or `form_access.sql`, an administrator runs `npm run migrate` or
`npm run migrate:access` with the owner connection **before** the restart ("Database setup"). The server
no longer does this at startup. If it was forgotten, the server stops and says what is missing.

The GitHub workflow "Deploy backend (manual)" does the backend half of this when someone starts it by hand.
It never runs on a merge, it does not build the frontend, and it does not touch the database.

---

## Maintenance Commands

```bash
# View backend logs
pm2 logs crew-reports

# Restart backend
pm2 restart crew-reports

# Check PM2 status
pm2 status

# Monitor resources
pm2 monit

# View Nginx logs
sudo tail -f /var/log/nginx/access.log
sudo tail -f /var/log/nginx/error.log

# Backup database
pg_dump -U crew_app crew_reports > ~/crew_reports_backup_$(date +%Y%m%d).sql
```

---

## Nightly Backup

`scripts/backup/backup_neon.py` dumps the Neon database and stores it in the private `backups` container in Azure.
It checks the dump holds reports before storing it. Backups are deleted after 90 days. They contain personal details, so keep them private.

1. In Azure Cloud Shell: `SUB=<subscription id> bash azure-backup-setup.sh` (the file is in `scripts/backup/`).
2. On phobos, install the PostgreSQL 17 client, which must be at least as new as the Neon server:

   ```bash
   sudo apt install -y postgresql-common
   sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
   sudo apt install -y postgresql-client-17
   ```
3. Put the `BACKUP_ACCOUNT` and `BACKUP_SAS` lines in `~/.crew-backup.env`, then `chmod 600 ~/.crew-backup.env`.
   Add a `BACKUP_DATABASE_URL=` line too, holding a connection string for a login that can read every table.
   The backup needs one of its own, because the form's limited login in `backend/.env` cannot take a backup.
   The owner's connection string works. A read-only login would be safer, and has not been set up yet.
   Without this line the script falls back to `DATABASE_URL` in `backend/.env`, as it did before.
4. Test it: `python3 /var/www/crew-reports/scripts/backup/backup_neon.py`. It prints `OK` and the number of reports.
5. Run it nightly at 3:17, server time:

   ```bash
   (crontab -l 2>/dev/null; echo '17 3 * * * python3 /var/www/crew-reports/scripts/backup/backup_neon.py >> $HOME/crew-backup.log 2>&1') | crontab -
   ```

**Check it is working:** `tail -3 ~/crew-backup.log`. Nothing sends an alert if it fails. The upload token expires after one year;
run the setup script again to replace it.

**Restore:** download a `.dump` file in the Azure portal and restore it into a new, empty database, never over the live one:
`pg_restore --no-owner --dbname "<connection string of the empty database>" crew_reports-<date>.dump`

---

## Troubleshooting

### Backend won't start

If the log says `STATION_PASSWORD is not set`, see "Changing passwords" in Step 3.

If it says `The database is not ready for this server`, it lists what is missing. An administrator runs
`npm run migrate` and `npm run migrate:access` with the owner connection ("Database setup").
If it says `The database could not be reached or checked`, check `DATABASE_URL` in `backend/.env`, and that
PM2 has the current value (restart with `--update-env` after loading `.env`, as in Step 3).
While the server cannot start, PM2 keeps restarting it, so the same message repeats in the log.

```bash
pm2 logs crew-reports --lines 50
sudo lsof -i :3001        # Check if port is in use
pm2 restart crew-reports
```

### Frontend shows blank page or 404

```bash
# Verify the build exists
ls /var/www/crew-reports/frontend/build/index.html

# Check Nginx config
sudo nginx -t
sudo systemctl status nginx
```

### API calls fail (CORS or connection errors)

1. Verify backend is running: `curl http://localhost:3001/health`
2. Check that `REACT_APP_API_URL` was set before building the frontend
3. Verify Nginx is proxying correctly: `curl https://crew-reports.marssociety.org/api/reports` should ask you to log in
4. Check Nginx error log: `sudo tail -f /var/log/nginx/error.log`

### Database issues

```bash
# Check PostgreSQL is running
sudo systemctl status postgresql

# Connect to database
psql -U crew_app -d crew_reports

# Check report count
psql -U crew_app -d crew_reports -c "SELECT report_type, COUNT(*) FROM reports GROUP BY report_type;"

# Backup database
pg_dump -U crew_app crew_reports > ~/crew_reports_backup_$(date +%Y%m%d).sql
```

---

## GitHub Actions: manual backend deploy

`.github/workflows/deploy-backend.yml` deploys the backend when someone starts it by hand:
Actions, "Deploy backend (manual)", Run workflow, and type `deploy` to confirm.
It does not run on a push or a merge, so merging to `master` never deploys by itself.

On the server it pulls `master` in `/var/www/crew-reports`, runs `npm ci` and `npm run build` in `backend/`,
restarts the PM2 process `crew-reports`, and then checks `/health`.

It does not do these. Do them by hand in the same sitting:

- **Build the frontend** ("Updating the Application"). The workflow never builds it.
- **Apply database changes** ("Database setup"), before the deploy.
- Change `backend/.env`. The restart keeps the environment PM2 has saved.

**GitHub secrets it uses** (Repository, Settings, Secrets, Actions): `VM_HOST`, `VM_USERNAME`, `VM_SSH_KEY` and,
optionally, `VM_PORT`. `VM_USERNAME` must be the server user that owns the PM2 process. If `npm` or `pm2` is not
found for that user in a shell started over SSH, the workflow stops and says so. Deploy by hand in that case.

---

## Quick Start Checklist

- [ ] DNS A record for `crew-reports.marssociety.org` points to phobos
- [ ] Clone repo to `/var/www/crew-reports`
- [ ] Build the backend
- [ ] Set up the database: `npm run migrate`, then `npm run migrate:access`, with an owner connection
- [ ] Start the backend with PM2
- [ ] Build frontend with production API URL
- [ ] Configure and enable Nginx
- [ ] Open firewall ports (22, 80, 443)
- [ ] Install SSL certificate with Certbot
- [ ] Verify `https://crew-reports.marssociety.org` loads
- [ ] Verify API works: `/health` and `/api/reports`

---

**Last Updated**: December 2026
**Server**: phobos
**Domain**: crew-reports.marssociety.org
**Status**: Testing & Evaluation
