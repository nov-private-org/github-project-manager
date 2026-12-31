#!/usr/bin/env bash
# Run ON the authorized GPM host, before deployment and while dispatch is
# paused. Creates a new retained backup; never rotates, deletes, uploads,
# restarts services, applies migrations or changes the running system.
set -euo pipefail
umask 077
[[ "${1:-}" == "--perform" ]] || { echo 'Usage: owner-profile-backup.sh --perform' >&2; exit 2; }
: "${GPM_UPGRADE_BACKUP_ROOT:?set an owner-verified private backup root outside the project and config tree}"
: "${GPM_UPGRADE_KEY_FILE:?set existing owner-controlled encryption key file outside the backup directory}"
: "${GPM_UPGRADE_DATABASE_URL:?set authorized backup DB URL (not printed)}"
: "${GPM_UPGRADE_CODE_DIR:=$HOME/repo-board}"
: "${GPM_UPGRADE_CONFIG_DIR:=$HOME/.repo-board}"
[[ -d "$GPM_UPGRADE_CODE_DIR" && -d "$GPM_UPGRADE_CONFIG_DIR" && -f "$GPM_UPGRADE_KEY_FILE" && ! -L "$GPM_UPGRADE_KEY_FILE" ]] || { echo 'missing code/config/key' >&2; exit 1; }
[[ $(stat -c %a "$GPM_UPGRADE_KEY_FILE") == 600 ]] || { echo 'encryption key mode must be 600' >&2; exit 1; }
mkdir -p "$GPM_UPGRADE_BACKUP_ROOT"
backupRoot=$(realpath "$GPM_UPGRADE_BACKUP_ROOT")
code=$(realpath "$GPM_UPGRADE_CODE_DIR")
cfg=$(realpath "$GPM_UPGRADE_CONFIG_DIR")
key=$(realpath "$GPM_UPGRADE_KEY_FILE")
[[ "$backupRoot/" != "$code/"* && "$backupRoot/" != "$cfg/"* && "$key" != "$backupRoot/"* ]] || { echo 'backup root/key containment invalid' >&2;exit 1; }
[[ "$(basename "$code")" == repo-board ]] || { echo 'expected existing GPM repo-board deployment directory' >&2;exit 1; }
for f in server.js core-api/migrations.sql web/dist/index.html; do [[ -f "$code/$f" ]] || { echo "missing required deployed file" >&2; exit 1; }; done
dest=$(mktemp -d "$backupRoot/gpm-owner-preupgrade-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
chmod 700 "$dest"
export GPM_UPGRADE_DEST="$dest"
export GPM_UPGRADE_CODE_DIR="$code"
export GPM_UPGRADE_CONFIG_DIR="$cfg"
export GPM_UPGRADE_KEY_FILE="$key"
node - <<'NODE'
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const p=process.env.GPM_UPGRADE_CODE_DIR;
const h=f=>crypto.createHash('sha256').update(fs.readFileSync(path.join(p,f))).digest('hex');
fs.writeFileSync(path.join(process.env.GPM_UPGRADE_DEST,'baseline.json'),JSON.stringify({serverSha256:h('server.js'),migrationSha256:h('core-api/migrations.sql'),indexSha256:h('web/dist/index.html')}),{mode:0o600,flag:'wx'});
fs.writeFileSync(path.join(process.env.GPM_UPGRADE_DEST,'started-at.txt'),new Date().toISOString()+'\n',{mode:0o600,flag:'wx'});
NODE
# libpq environment avoids putting the connection string in process arguments.
# Require normal TCP/Unix PG URL, reject unrecognized query options rather than
# silently changing TLS/connection behavior.
node - <<'NODE' | gzip -9 | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$key" > "$dest/database.dump.gz.enc.part"
const {spawn}=require('child_process');
const u=new URL(process.env.GPM_UPGRADE_DATABASE_URL);
if(!['postgres:','postgresql:'].includes(u.protocol))throw new Error('not a PostgreSQL URL');
const env={...process.env};
delete env.GPM_UPGRADE_DATABASE_URL;
const fields={PGHOST:u.hostname,PGPORT:u.port||'5432',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),PGDATABASE:decodeURIComponent(u.pathname.slice(1))};
const allowed={sslmode:'PGSSLMODE',sslrootcert:'PGSSLROOTCERT',sslcert:'PGSSLCERT',sslkey:'PGSSLKEY',host:'PGHOST',port:'PGPORT',connect_timeout:'PGCONNECT_TIMEOUT',application_name:'PGAPPNAME'};
for(const [k,v] of u.searchParams) {if(!allowed[k])throw new Error('unrecognized PostgreSQL URL option');fields[allowed[k]]=v;}
Object.assign(env,fields);
// A short-lived read-only REPEATABLE READ transaction may export a snapshot
// while the operator computes a matching source fingerprint. pg_dump imports
// that snapshot; no production table lock, write or service stop is required.
const snapshot=process.env.GPM_UPGRADE_DB_SNAPSHOT;
delete env.GPM_UPGRADE_DB_SNAPSHOT;
const args=['-Fc','--no-password'];
if(snapshot!==undefined){
  if(!/^[0-9A-Fa-f]+-[0-9A-Fa-f]+-[0-9]+$/.test(snapshot)) throw new Error('invalid exported snapshot identifier');
  args.push('--snapshot='+snapshot);
}
const child=spawn('pg_dump',args,{env,stdio:['ignore','inherit','ignore']});
child.on('error',()=>{console.error('pg_dump could not start');process.exitCode=1});
child.on('exit',code=>{if(code!==0){console.error('pg_dump failed');process.exitCode=1}});
NODE
mv "$dest/database.dump.gz.enc.part" "$dest/database.dump.gz.enc"
# Existing deployment source archive (ordinary code only). Config/state is
# separately encrypted, including runtime state, credentials and data files.
tar -czf "$dest/code.tar.gz.part" --exclude=repo-board/.git --exclude=repo-board/.commandcode --exclude=repo-board/web/node_modules --exclude=repo-board/core-api/node_modules --exclude=repo-board/node_modules --exclude=repo-board/build-dmg --exclude=repo-board/build-release --exclude=repo-board/server.log --exclude=repo-board/nohup.out --exclude=repo-board/随身笔记.md -C "$(dirname "$code")" repo-board
mv "$dest/code.tar.gz.part" "$dest/code.tar.gz"
# deploy.sh never deploys .commandcode. Historical copies may nonetheless
# exist on the host and contain private tooling configuration. Preserve them
# verbatim in the encrypted config/state stream, not in the plain code tar.
private_members=(-C "$(dirname "$cfg")" "$(basename "$cfg")")
if [[ -e "$code/.commandcode" || -L "$code/.commandcode" ]]; then
  [[ -d "$code/.commandcode" && ! -L "$code/.commandcode" ]] || { echo 'unexpected .commandcode type; stop before deployment' >&2; exit 1; }
  private_members+=(-C "$(dirname "$code")" repo-board/.commandcode)
fi
tar -czf - --exclude="$(basename "$cfg")/backups" "${private_members[@]}" |
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$key" > "$dest/config-state.tar.gz.enc.part"
mv "$dest/config-state.tar.gz.enc.part" "$dest/config-state.tar.gz.enc"
# Validate all streams without ever materializing plaintext DB/config.
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$key" -in "$dest/config-state.tar.gz.enc" | gzip -t
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$key" -in "$dest/config-state.tar.gz.enc" | tar -tzf - >/dev/null
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$key" -in "$dest/database.dump.gz.enc" | gzip -t
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$key" -in "$dest/database.dump.gz.enc" | gzip -dc | {
  set +e; pg_restore -l >/dev/null; rc=$?; cat >/dev/null; exit "$rc";
}
tar -tzf "$dest/code.tar.gz" >/dev/null
(cd "$dest" && sha256sum baseline.json started-at.txt database.dump.gz.enc code.tar.gz config-state.tar.gz.enc > SHA256SUMS)
echo "Backup artifacts created and integrity checked: $dest"
echo "No deployment performed. Independently verify code baseline and isolated full DB restore before migration."
