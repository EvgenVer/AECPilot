"""OUR `hermes` for the agent's terminal: only what routines need (D-165, owner 2026-09-30).

The donor's bot routines run `hermes -p <bot> chat ...`, so `hermes` must be on the PATH
of the core's processes (D-141, task 3G.18). But the same command also changes the
core's configuration: on 30.09.2026 the agent ran `printf 'y\\n' | hermes mcp add ...`
and installed an MCP server past the consent card. So this gate lets through `chat`
(with `-p/--profile` before it) and `--version`/`--help`, and refuses everything else
with a message the agent can relay. Direct `hermes.exe ...` and `python -m hermes_cli`
are refused by the core itself (`approvals.deny`, written by the app).

`mcp` is let through again (task T108, owner 2026-11-30, PRODUCT UR23): the agent adds MCP
servers the way upstream Hermes does. The person's «yes» before it is a prompt rule
(`plugins/aec_secret_filter`, section `aec-product`), not a lock in this gate.

One more command is answered here, without the core (task T66, owner 2026-11-12): the
document skills ask `hermes pm environment documents --extra documents --extra
documents-pdf` for their interpreter, and upstream builds it from the network. The payload
carries that environment already (`runtime/payload/docs_env.py`), so the gate prints its
launcher — a bare interpreter, the core is not on its path — and nothing else of `pm`.
"""

import os
import subprocess
import sys

REFUSAL = (
    "AECPilot: из терминала агента команда `hermes` работает только как "
    "`hermes -p <специалист> chat ...` и `hermes mcp ...` для своего профиля. Сервер, "
    "которому нужен ключ или токен (`--env`, `--auth header`), и серверы других "
    "специалистов человек подключает сам в окне MCP-серверов: ключ там хранится "
    "зашифрованным. Остальные настройки ядра (плагины, навыки, каналы, конфиг) меняет "
    "человек в окне приложения — назовите ему путь, а не выполняйте сами.\n"
)

DOCS_COMMAND = [
    "pm",
    "environment",
    "documents",
    "--extra",
    "documents",
    "--extra",
    "documents-pdf",
]
DOCS_MISSING = (
    "AECPilot: окружение библиотек документов не установлено (нет runtime/core/docs-env). "
    "Переустановите приложение или, в разработке, выполните `node runtime/setup.mjs`.\n"
)


def runtime_dir() -> str:
    return os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), os.pardir))


def docs_request(args: list[str]) -> bool:
    """Exactly the skills' command: the two extras in either order, nothing else."""
    if args[:3] != DOCS_COMMAND[:3] or len(args) != len(DOCS_COMMAND):
        return False
    rest = args[3:]
    return rest[0::2] == ["--extra", "--extra"] and sorted(rest[1::2]) == sorted(
        ["documents", "documents-pdf"]
    )


def docs_python() -> str | None:
    """The documents environment's launcher, forward slashes (bash runs it on Windows)."""
    launcher = os.path.join(runtime_dir(), "core", "docs-env", "python")
    return launcher.replace("\\", "/") if os.path.isfile(launcher) else None


def mcp_writes_secret(rest: list[str]) -> bool:
    """`hermes mcp add` options that put a secret into config.yaml in clear text (stage 5
    security review, PRODUCT C10): `--env KEY=VALUE` and the header auth's key. Only the
    options before `--args` are the core's; what follows belongs to the server's command."""
    own = rest[: rest.index("--args")] if "--args" in rest else rest
    for index, arg in enumerate(own):
        if arg == "--env" or arg.startswith("--env="):
            return True
        if arg == "--auth=header" or (
            arg == "--auth" and index + 1 < len(own) and own[index + 1] == "header"
        ):
            return True
    return False


def allowed(args: list[str]) -> bool:
    index = 0
    profile = False
    while index < len(args):
        arg = args[index]
        if arg in ("-p", "--profile"):
            profile = True
            index += 2
            continue
        if arg.startswith("--profile="):
            profile = True
            index += 1
            continue
        if arg in ("--version", "-V", "version", "--help", "-h"):
            return True
        if arg == "mcp":
            # Only the agent's own profile, and no secret in clear text (stage 5 review):
            # a server that needs a key is added by the person in the MCP window.
            return not profile and not mcp_writes_secret(args[index + 1 :])
        return arg == "chat"
    return False


def core_binary() -> str:
    runtime = runtime_dir()
    # The staged core payload (installed tree, or a working copy after setup.mjs,
    # task T21.2): its launcher, as its manifest names it.
    manifest = os.path.join(runtime, "core", "manifest.json")
    if os.path.exists(manifest):
        import json

        with open(manifest, encoding="utf-8-sig") as handle:
            relative = json.load(handle)["runtime"]["commands"]["hermes"]
        return os.path.normpath(os.path.join(runtime, "core", *relative.split("/")))
    venv = os.path.join(runtime, ".hermes-venv")
    windows = os.path.join(venv, "Scripts", "hermes.exe")
    return os.path.normpath(
        windows if os.path.exists(windows) else os.path.join(venv, "bin", "hermes")
    )


def main() -> int:
    args = sys.argv[1:]
    if docs_request(args):
        launcher = docs_python()
        if launcher is None:
            sys.stderr.buffer.write(DOCS_MISSING.encode("utf-8"))
            sys.stderr.flush()
            return 1
        sys.stdout.write(launcher + "\n")
        sys.stdout.flush()
        return 0
    if not allowed(args):
        # UTF-8 bytes: the core's terminal decodes output as UTF-8, a Windows console
        # codepage would turn the Russian text into mojibake for the agent.
        sys.stderr.buffer.write(REFUSAL.encode("utf-8"))
        sys.stderr.flush()
        return 2
    if (
        "chat" in args
        and ("-c" in args or "--continue" in args)
        and "--create-if-missing" not in args
    ):
        args.append("--create-if-missing")
    return subprocess.call([core_binary(), *args])


if __name__ == "__main__":
    sys.exit(main())
