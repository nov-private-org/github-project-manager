"""Read a single weekly Codex meter. No thread, prompt or reset-credit operations."""
import hashlib
import json
import os
import selectors
import subprocess
import time

PLANS = {'prolite': 'Pro 100', 'pro': 'Pro', 'promax': 'Pro 500',
         'plus': 'Plus', 'free': 'Free', 'team': 'Team', 'business': 'Business',
         'enterprise': 'Enterprise', 'edu': 'Edu', 'go': 'Go'}


def read_limits(binary):
    proc = subprocess.Popen([binary, 'app-server', '--listen', 'stdio://'], stdin=subprocess.PIPE,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0)
    try:
        def send(method, params, rid=None):
            msg = dict(method=method, params=params)
            if rid:
                msg['id'] = rid
            proc.stdin.write((json.dumps(msg)+'\n').encode())

        send('initialize', {'clientInfo': {'name': 'gpm_usage', 'version': '1.0.0'}}, 1)
        end = time.monotonic()+16
        pending = b''
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            while time.monotonic() < end and selector.select(max(0, end-time.monotonic())):
                chunk = os.read(proc.stdout.fileno(), 65536)
                if not chunk:
                    break
                pending += chunk
                while b'\n' in pending:
                    line, pending = pending.split(b'\n', 1)
                    msg = json.loads(line)
                    if msg.get('error'):
                        return None
                    if msg.get('id') == 1:
                        send('initialized', {})
                        send('account/rateLimits/read', {'excludeResetCreditDetails': True}, 2)
                    elif msg.get('id') == 2:
                        return msg.get('result')
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()
        proc.stdin.close()


def verified(result, folder, now):
    if not result or not result.get('accountId'):
        return None
    data = (result.get('rateLimitsByLimitId') or {}).get('codex') or result.get('rateLimits')
    if not data or data.get('limitId') != 'codex':
        return None
    plan = PLANS.get(data.get('planType'))
    for meter in [data.get('primary'), data.get('secondary')]:
        if not meter or meter.get('windowDurationMins') != 10080:
            continue
        used, reset = meter.get('usedPercent'), meter.get('resetsAt')
        if not plan or not isinstance(used, (int, float)) or not 0 <= used <= 100:
            return None
        if not isinstance(reset, int) or not now < reset <= now+604860:
            return None
        # Keep the first verified account binding on the Mac only.
        binding = folder / 'codex-owner'
        fingerprint = hashlib.sha256(result['accountId'].encode()).hexdigest()
        if not binding.exists():
            with binding.open('x') as file:
                file.write(fingerprint)
        if binding.read_text() != fingerprint:
            return None
        return dict(at=now, used=used, reset=reset, plan=plan, verified=True)
