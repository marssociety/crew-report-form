#!/usr/bin/env python3
"""Dump the crew reports database and store it in a private Azure container.

Reads BACKUP_DATABASE_URL, BACKUP_ACCOUNT and BACKUP_SAS from ~/.crew-backup.env.
The backup needs a login that can read every table. The form's own login in backend/.env is
limited to the form's reports and cannot, so the backup has a connection setting of its own.
If BACKUP_DATABASE_URL is not set, DATABASE_URL from backend/.env is used, as before.
The token can only add new files, so this server cannot read, change or delete old backups.
Exits with an error, and says why, unless the backup was checked and stored.
"""
import datetime as dt, os, pathlib, re, subprocess, sys, tempfile
import urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
BIN = pathlib.Path(os.environ.get("PG_BIN", "/usr/lib/postgresql/17/bin"))

def settings(path):
    out = {}
    for line in pathlib.Path(path).read_text().splitlines():
        m = re.match(r"\s*([A-Z_]+)=(.*)$", line)
        if m: out[m[1]] = m[2].strip().strip("'\"")
    return out

def connection(url):
    """Connection details as environment variables, so the password is not visible in the process list."""
    u = urllib.parse.urlsplit(url); q = dict(urllib.parse.parse_qsl(u.query)); d = urllib.parse.unquote
    env = {"PGHOST": u.hostname.replace("-pooler.", ".", 1),   # pg_dump needs Neon's direct address
           "PGPORT": str(u.port or 5432), "PGUSER": d(u.username or ""), "PGPASSWORD": d(u.password or ""),
           "PGDATABASE": d(u.path.lstrip("/")), "PGCONNECT_TIMEOUT": "30"}
    if "sslmode" in q: env["PGSSLMODE"] = q["sslmode"]
    return {**os.environ, **env}

def database_url(cfg, form_env):
    """The backup's own connection if it has one, otherwise the form's."""
    return cfg.get("BACKUP_DATABASE_URL") or settings(form_env)["DATABASE_URL"]

def run(*cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, timeout=1800, **kw)
    if r.returncode: raise RuntimeError(f"{pathlib.Path(cmd[0]).name} failed: {r.stderr.decode(errors='replace').strip()[:500]}")
    return r.stdout

def count_reports(path):
    rows, inside = 0, False
    for line in run(str(BIN / "pg_restore"), "--data-only", "--table=reports", "--file=-", path).split(b"\n"):
        if line.startswith(b"COPY public.reports "): inside = True
        elif line == b"\\.": inside = False
        elif inside: rows += 1
    return rows

def main():
    cfg = settings(pathlib.Path.home() / ".crew-backup.env")
    db = database_url(cfg, ROOT / "backend/.env")
    now = dt.datetime.now(dt.timezone.utc)
    with tempfile.TemporaryDirectory() as tmp:   # readable by this user only, removed at the end
        path = os.path.join(tmp, "crew_reports.dump")
        run(str(BIN / "pg_dump"), "--format=custom", "--no-owner", "--no-privileges", "--file=" + path, env=connection(db))
        rows = count_reports(path)
        if not rows: raise RuntimeError("the dump holds no reports, so it was not stored")
        data = pathlib.Path(path).read_bytes()
    name = f"crew_reports/{now:%Y/%m}/crew_reports-{now:%Y%m%dT%H%M%SZ}.dump"
    base = cfg.get("BACKUP_URL") or f"https://{cfg['BACKUP_ACCOUNT']}.blob.core.windows.net"
    req = urllib.request.Request(f"{base}/backups/{name}?{cfg['BACKUP_SAS'].lstrip('?')}", data=data, method="PUT",
        headers={"x-ms-blob-type": "BlockBlob", "Content-Type": "application/octet-stream", "If-None-Match": "*"})
    try:
        with urllib.request.urlopen(req, timeout=600): pass
    except urllib.error.HTTPError as e:   # the address holds the token, so do not print it
        raise RuntimeError(f"Azure refused the upload: {e.code} {e.headers.get('x-ms-error-code')}") from None
    print(f"{now:%Y-%m-%d %H:%M} UTC OK {name} {rows} reports {len(data) / 1e6:.1f} MB")

if __name__ == "__main__":
    try: main()
    except Exception as e:
        print(f"{dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M} UTC FAILED {type(e).__name__}: {e}", flush=True); sys.exit(1)
