"""Serve a frozen, read-only preview. Only --public launches a Quick Tunnel."""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys

from schedule_platform.preview import preview_server


ROOT = Path(__file__).resolve().parent
STOP = ROOT / 'tmp' / 'stop-preview'


def stop_stamp():
    return STOP.stat().st_mtime_ns if STOP.exists() else None


def tunnel(port: int):
    binary = ROOT / 'tmp' / 'cloudflared.exe'
    executable = str(binary) if binary.is_file() else shutil.which('cloudflared')
    if not executable:
        raise SystemExit('請先安裝 cloudflared，或放入 tmp/cloudflared.exe。')
    return subprocess.Popen(
        [executable, 'tunnel', '--no-autoupdate', '--url', f'http://127.0.0.1:{port}'],
        stdin=subprocess.DEVNULL, stdout=sys.stdout, stderr=subprocess.STDOUT,
        creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--public', action='store_true', help='公開原始工程資料給所有持有連結的人')
    group.add_argument('--stop', action='store_true', help='停止此專案執行中的分享及預覽')
    args = parser.parse_args()
    if args.stop:
        STOP.parent.mkdir(exist_ok=True)
        STOP.touch()
        print('已送出停止分享指令。')
        return
    stamp = stop_stamp()
    with preview_server(ROOT) as server:
        server.timeout = 0.5
        print(f'唯讀預覽 http://127.0.0.1:{server.server_port}  ｜  停止請執行 uv run share.py --stop', flush=True)
        process = None
        try:
            if args.public:
                print('公開唯讀試用，任何持有臨時網址者均能查看原始資料。', flush=True)
                process = tunnel(server.server_port)
            while stamp == stop_stamp():
                if process is not None and process.poll() is not None:
                    raise SystemExit(f'臨時連線已結束，代碼 {process.returncode}')
                server.handle_request()
        except KeyboardInterrupt:
            pass
        finally:
            if process is not None and process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
            print('唯讀預覽已停止。', flush=True)


if __name__ == '__main__':
    main()
