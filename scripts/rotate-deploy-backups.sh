#!/usr/bin/env bash
# Run only after the public health check. Keep incomplete or unrelated files untouched.
set -euo pipefail
cd "$HOME/backups"
export LC_ALL=C
archives=()
for file in repo-board-pre-batch1-*.tar.gz; do
  if [[ "$file" =~ ^repo-board-pre-batch1-[0-9]{8}-[0-9]{6}\.tar\.gz$ && -f "$file" && ! -L "$file" ]]; then
    archives+=("$file")
  fi
done
count=${#archives[@]}
((count > 3)) || exit 0
[[ "${archives[count-1]}" == "$1" && "$(cat latest-pre-batch1.txt)" == "$1" ]] || {
  echo '当前备份指针已变化，跳过清理' >&2
  exit 0
}
for ((i=count-3; i<count; i++)); do
  tar -tzf "${archives[i]}" repo-board/server.js repo-board/web/dist/index.html repo-board/core-api/package.json >/dev/null
done
for ((i=0; i<count-3; i++)); do
  rm -- "${archives[i]}"
done
echo "已保留最近 3 份 GPM 部署备份"
