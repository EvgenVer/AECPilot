"""Run the core's report export script on the documents libraries of the payload (task T151).

The core starts it with an interpreter of its own choosing; `plugins/aec_secret_filter/
documents_env.py` points that at the payload's bare CPython and at this file. The libraries
live beside it in `core/docs-env/site` (`runtime/payload/docs_env.py`), and the core's child
environment drops PYTHONPATH, so they are added here.

    <payload python> export_report.py <their report_export.py> [their arguments...]
"""

import os
import runpy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.normpath(os.path.join(HERE, os.pardir, "core", "docs-env", "site"))

if __name__ == "__main__":
    script = sys.argv[1]
    # Their script imports its neighbours, as when it is started directly.
    sys.path[0] = os.path.dirname(os.path.abspath(script))
    sys.path.insert(1, SITE)
    sys.argv = sys.argv[1:]
    runpy.run_path(script, run_name="__main__")
