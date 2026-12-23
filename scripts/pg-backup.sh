#!/usr/bin/env bash
# 每 7 天备份一次云端数据库，只保留最近两份（覆盖最旧的），加密存储。
# 若配置了 Cloudflare R2（rclone remote 名为 r2），额外上传一份到 R2。
set -euo pipefail
[ -f "$HOME/.repo-board/backup.env" ] && set -a && . "$HOME/.repo-board/backup.env" && set +a
: "${DATABASE_URL:?缺少 DATABASE_URL}"
KEY_FILE="${BACKUP_KEY_FILE:-$HOME/.repo-board/backup.key}"
DIR="${BACKUP_DIR:-$HOME/.repo-board/backups}"
KEEP=2
R2_REMOTE="${R2_REMOTE-r2:gpm-backups}"
mkdir -p "$DIR" && chmod 700 "$DIR"
[ -r "$KEY_FILE" ] || { openssl rand -base64 48 > "$KEY_FILE"; chmod 600 "$KEY_FILE"; }
STAMP="$(date +%Y%m%d-%H%M%S)"
NAME="gpm-$STAMP.dump.gz.enc"
TMP="$DIR/.$NAME.part"
pg_dump "$DATABASE_URL" -Fc --no-owner --no-privileges | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -salt -pass "file:$KEY_FILE" > "$TMP"
mv "$TMP" "$DIR/$NAME"
chmod 600 "$DIR/$NAME"
# 校验完整性（落临时文件，避免管道 SIGPIPE）
CHECK="$DIR/.check.tmp"
openssl enc -d -aes-256-cbc -pbkdf2 -pass "file:$KEY_FILE" < "$DIR/$NAME" | gzip -dc > "$CHECK"
pg_restore -l "$CHECK" >/dev/null
rm -f -- "$CHECK"
echo "[backup] $(date '+%F %T') 完成 $NAME"
# 只保留最近两份
cd "$DIR"
ls -1t gpm-*.dump.gz.enc 2>/dev/null | tail -n +$((KEEP+1)) | while read -r old; do rm -f -- "$old"; done
# 若配了 R2，同步过去并只留两份
if command -v rclone >/dev/null 2>&1 && rclone listremotes 2>/dev/null | grep -qx 'r2:'; then
  rclone copy "$DIR/$NAME" "$R2_REMOTE/" --checksum
  rclone ls "$R2_REMOTE/" | awk '{print $2}' | grep '^gpm-.*\.dump\.gz\.enc$' | sort -r | tail -n +$((KEEP+1)) \
    | while read -r old; do rclone deletefile "$R2_REMOTE/$old"; done
  echo "[backup] 已同步 R2"
fi
