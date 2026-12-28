"""Экспорт отчёта в Word и PDF на библиотеках из поставки (задача T151, UR80).

Кнопку «Экспорт» в окне ядро выполняет своим скриптом навыка `microsoft-office`
(`hermes_cli/web_routers/report_export.py`), а интерпретатор для него ищет среди сред,
которые `hermes pm` собирает из сети. В AECPilot эти библиотеки уже лежат в поставке
(`runtime/core/docs-env`, задача T66), сетевой сборки нет — и ядро предлагало бы только
Markdown. Две правки в его же модуле, в памяти процесса (файлы ядра не трогаем):

* интерпретатор — голый CPython поставки: ядра на его пути нет (D-165);
* скрипт — наш `runtime/bin/export_report.py`: добавляет библиотеки поставки и запускает
  их скрипт без изменений.

Где лежит `runtime/bin`, говорит файл `runtime.json` рядом с плагином — его пишет установка
фильтра (`runtime/register-secret-filter.mjs`).
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

RUNTIME_FILE = "runtime.json"
SCRIPT = "export_report.py"
_FLAG = "_aec_shipped_documents"


def runtime_bin(plugin_dir: Path | None = None) -> Path | None:
    marker = (plugin_dir or Path(__file__).parent) / RUNTIME_FILE
    try:
        raw = json.loads(marker.read_text(encoding="utf-8")).get("bin")
    except (OSError, ValueError, AttributeError):
        return None
    return Path(raw) if isinstance(raw, str) and raw else None


def shipped_python(bin_dir: Path) -> Path | None:
    """Интерпретатор поставки — если рядом есть и библиотеки документов."""
    core = bin_dir.parent / "core"
    if not (core / "docs-env" / "site").is_dir() or not (bin_dir / SCRIPT).is_file():
        return None
    for tool in sorted((core / "tools").glob("python-*")):
        for relative in ("python.exe", "bin/python3"):
            if (tool / relative).is_file():
                return tool / relative
    return None


def install(module: Any | None = None, plugin_dir: Path | None = None) -> bool:
    """Обе правки; `False` — поставки нет или устройство ядра изменилось (подъём пина)."""
    try:
        bin_dir = runtime_bin(plugin_dir)
        python = shipped_python(bin_dir) if bin_dir else None
        if bin_dir is None or python is None:
            return False
        if module is None:
            from hermes_cli.web_routers import report_export as module
        if getattr(module, _FLAG, False):
            return True
        # Оба имени читаются до правки: переименованное ядром даёт отказ, а не полправки.
        original_script = module._helper_script
        assert callable(module._documents_python)
        run = module._run_helper

        def run_helper(interpreter: Path, args: list[str]) -> dict:
            return run(interpreter, [str(original_script()), *args])

        module._documents_python = lambda: python
        module._helper_script = lambda: bin_dir / SCRIPT
        module._run_helper = run_helper
        setattr(module, _FLAG, True)
        return True
    except Exception as error:
        logger.warning("aec-secret-filter: экспорт отчёта остался как у ядра (%s)", error)
        return False
