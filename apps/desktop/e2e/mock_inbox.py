"""Routines and the Inbox for the mock core (task T126, SPEC UR69).

What the core does (`cron/inbox.py`, `gateway/session_inbox.py`), reduced to what the window
can see: a triggered job whose destination is `inbox` files its run's own session, unread;
`inbox.read` clears the mark; the run's session is then an ordinary chat. The reply itself on
the real core is proved by `runtime/inbox-probe.mjs`.
"""

import time

JOBS: list[dict] = []
ITEMS: list[dict] = []
ANSWER = "Со вчера появилось два новых листа"


def create(body: dict) -> dict:
    job = {
        "id": f"job{len(JOBS) + 1}",
        "name": body.get("name") or "",
        "prompt": body.get("prompt") or "",
        "schedule": {"kind": "cron", "expr": body.get("schedule") or ""},
        "schedule_display": body.get("schedule") or "",
        "deliver": body.get("deliver") or "local",
        "context_from": body.get("context_from"),
        "enabled": True,
        "state": "scheduled",
        "profile": "default",
        "no_agent": False,
        "last_status": None,
        "last_run_at": None,
        "next_run_at": None,
    }
    JOBS.append(job)
    return job


def find(job_id: str) -> dict | None:
    return next((job for job in JOBS if job["id"] == job_id), None)


def run(job: dict) -> str | None:
    """One finished run. The id of its session when it went to the Inbox."""
    job.update(
        last_status="ok", last_run_at=time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime())
    )
    if "inbox" not in job["deliver"].split(","):
        return None
    session_id = f"local-inbox-{len(ITEMS) + 1}"
    ITEMS.insert(
        0,
        {
            "session_id": session_id,
            "job_id": job["id"],
            "job_name": job["name"] or job["id"],
            "delivered_at": time.time(),
            "preview": ANSWER,
            "unread": True,
            "running": False,
        },
    )
    return session_id


def listing() -> dict:
    return {"items": ITEMS, "unread_count": sum(item["unread"] for item in ITEMS)}


def mark(params: dict) -> dict | None:
    for item in ITEMS:
        if item["session_id"] == params.get("session_id"):
            item["unread"] = params.get("read") is False
            return {"session_id": item["session_id"], "unread": item["unread"]}
    return None
