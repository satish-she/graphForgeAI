import tempfile
import time
import unittest
from pathlib import Path

from connectors.connectors.local_folder_connector import LocalFolderConnector


class LocalFolderConnectorIncrementalSyncTests(unittest.TestCase):
    def test_incremental_scan_only_checks_recent_files(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            root = Path(tmpdir)
            stale = root / "stale.txt"
            fresh = root / "fresh.txt"

            stale.write_text("old content", encoding="utf-8")
            fresh.write_text("new content", encoding="utf-8")

            old_ts = time.time() - (10 * 24 * 60 * 60)
            new_ts = time.time()
            stale.touch()
            fresh.touch()
            stale.stat()
            fresh.stat()

            import os
            os.utime(stale, (old_ts, old_ts))
            os.utime(fresh, (new_ts, new_ts))

            connector = LocalFolderConnector(str(root))
            files = list(connector._iter_candidate_files(root, mode="incremental"))

            self.assertIn(fresh, files)
            self.assertNotIn(stale, files)


if __name__ == "__main__":
    unittest.main()
