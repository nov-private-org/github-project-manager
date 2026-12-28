"""Mirror only the verified Codex weekly meter from the owner's GPM server."""
import json
import os
from pathlib import Path
import subprocess
import time

REMOTE = """python3 -c 'import json, pathlib
q=json.loads((pathlib.Path.home()/".local/share/gpm-briefing/latest.json").read_text()).get("quota") or {}
print(json.dumps({k:q.get(k) for k in ("verified","plan","at","used","reset")}))'"""


def main():
    os.umask(0o077)
    payload = subprocess.check_output([
        'ssh', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=6',
        'ubuntu@110.42.226.78', REMOTE], timeout=12)
    q = json.loads(payload)
    folder = Path.home() / '.local/share/gpm-briefing'
    folder.mkdir(parents=True, exist_ok=True)
    dest = folder / 'weekly.json'
    if q.get('verified') is not True or q['reset'] <= time.time():
        dest.unlink(missing_ok=True)
        return
    tmp = dest.with_suffix('.tmp')
    tmp.write_text(json.dumps(q))
    tmp.replace(dest)


if __name__ == '__main__':
    main()
