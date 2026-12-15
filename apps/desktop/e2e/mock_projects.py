"""The core's projects for the mock gateway (task T125, SPEC UR68).

The sidebar's project list is drawn from `projects.list` and `projects.tree`, so the
stand keeps the projects the window creates, in the core's own shapes
(`hermes_cli/projects_db.py` `Project.to_dict`, `tui_gateway/project_tree.py`). Chats of
the stand have no folder, so every project node is empty and its chats stay in the flat list.
"""

import time

PROJECTS: list[dict] = []


class NoSuchProject(KeyError):
    """The core answers 5062 for an id it does not know."""


def _find(params: dict) -> dict:
    wanted = str(params.get("id") or "")
    for project in PROJECTS:
        if wanted and wanted in (project["id"], project["slug"]):
            return project
    raise NoSuchProject(wanted)


def _payload() -> dict:
    return {"projects": PROJECTS, "active_id": None}


def _create(params: dict) -> dict:
    now = int(time.time())
    number = len(PROJECTS) + 1
    folders = [str(folder) for folder in params.get("folders") or []]
    primary = params.get("primary_path") or (folders[0] if folders else None)
    project = {
        "id": f"p_mock_{number}_{now}",
        "slug": f"mock-{number}",
        "name": str(params.get("name") or ""),
        "description": params.get("description"),
        "icon": params.get("icon"),
        "color": params.get("color"),
        "board_slug": None,
        "primary_path": primary,
        "archived": False,
        "created_at": now,
        "folders": [
            {"path": path, "label": None, "is_primary": path == primary, "added_at": now}
            for path in folders
        ],
    }
    PROJECTS.append(project)
    return {"project": project}


def _update(params: dict) -> dict:
    project = _find(params)
    project.update({key: params[key] for key in ("name", "icon", "color") if key in params})
    return {"project": project}


def _delete(params: dict) -> dict:
    PROJECTS.remove(_find(params))
    return _payload()


def _node(project: dict) -> dict:
    return {
        "id": project["id"],
        "label": project["name"],
        "path": project["primary_path"],
        "color": project["color"],
        "icon": project["icon"],
        "isAuto": False,
        "isNoProject": False,
        "sessionCount": 0,
        "lastActive": 0,
        "totalTokens": 0,
        "totalCostUsd": 0,
        "repos": [],
        "previewSessions": [],
        "sessionIds": [],
    }


def _project_sessions(params: dict) -> dict:
    wanted = params.get("project_id")
    return {"project": next((_node(p) for p in PROJECTS if p["id"] == wanted), None)}


_HANDLERS = {
    "projects.list": lambda _params: _payload(),
    "projects.create": _create,
    "projects.update": _update,
    "projects.delete": _delete,
    "projects.set_active": lambda params: {"active_id": params.get("id")},
    "projects.tree": lambda _params: {
        "projects": [_node(project) for project in PROJECTS],
        "active_id": None,
        "scoped_session_ids": [],
    },
    "projects.project_sessions": _project_sessions,
}

METHODS = frozenset(_HANDLERS)


def answer(method: str, params: dict) -> dict:
    return _HANDLERS[method](params)
