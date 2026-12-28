from datetime import date, timedelta


def prior_month(month: str) -> str:
    return (date.fromisoformat(month + "-01") - timedelta(days=1)).isoformat()[:7]


def day_difference(current: str | None, previous: str | None) -> int | None:
    return (date.fromisoformat(current) - date.fromisoformat(previous)).days if current and previous else None


def activity_date(activity: dict) -> str | None:
    return activity.get("actual_finish") or activity.get("finish") or activity.get("start")


def default_window(month: str) -> dict:
    year, number = map(int, month.split("-"))
    end_month = year * 12 + number - 1 + 3
    end = date(end_month // 12, end_month % 12 + 1, 1) - timedelta(days=1)
    return {"start": f"{month}-01", "end": end.isoformat()}


def overlaps(activity: dict, start: str, end: str) -> bool:
    left = activity.get("start") or activity.get("finish")
    right = activity.get("finish") or activity.get("start")
    return bool(left and right and left <= end and right >= start)
