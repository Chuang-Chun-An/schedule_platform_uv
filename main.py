import argparse
from pathlib import Path

from schedule_platform.data import read_catalog
from schedule_platform.service import ScheduleService
from schedule_platform.store import SnapshotStore
from schedule_platform.server import create_server


def main():
    parser = argparse.ArgumentParser(description="工程時程資訊平台：完整本機應用")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    print("工程時程資訊平台：檢查發布月版與獨立基準…", flush=True)
    store = SnapshotStore(root, read_catalog(root))
    store.seed()
    service = ScheduleService(store)
    if not service.catalog["projects"]:
        # 公開版初次啟動時，使用獨立的模擬工程建立範例月報。
        from tools import field_trial
        field_trial.create(service)
        for month in field_trial.UPDATES:
            field_trial.publish(service, field_trial.payload(service, month))
    server = create_server(service, root, args.port)
    print(f"請開啟 http://127.0.0.1:{server.server_port} ／ 按 Ctrl+C 停止", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止本機展示服務。")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
