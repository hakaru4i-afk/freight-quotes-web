import hashlib
import importlib.util
import json
import pathlib
import tempfile
import unittest
import zipfile
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("handoff", pathlib.Path(__file__).resolve().parents[1] / "scripts/release/verify-sh59-handoff.py")
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)

class HandoffTest(unittest.TestCase):
    def metadata(self):
        actor = {"id": 349383214, "login": "hakaru4i-afk"}
        run = dict(id=h.RUN, run_attempt=1, workflow_id=425713499, path=".github/workflows/sh59-verified-handoff.yml",
                   head_sha=h.HEAD, head_branch="release/sh59-clean-handoff-20261121", event="pull_request",
                   status="completed", conclusion="success", repository={"full_name": h.REPO},
                   head_repository={"full_name": h.REPO}, actor=actor, triggering_actor=actor)
        artifact = dict(name="sh59-immutable-tested-source-handoff", expired=False, id=1, size_in_bytes=25,
                        workflow_run={"id": h.RUN, "head_sha": h.HEAD})
        return run, {"total_count": 1, "artifacts": [artifact]}

    def test_metadata_fails_closed(self):
        run, listing = self.metadata()
        self.assertEqual(h.metadata(run, listing), 1)
        for key, value in (("id", h.RUN+1), ("head_sha", "0"*40), ("run_attempt", 2),
                           ("head_repository", {"full_name":"other/repo"}), ("actor", {"id":2,"login":"other"})):
            with self.subTest(key=key), self.assertRaises(ValueError):
                h.metadata({**run, key:value}, listing)
        for rows in ([], [{**listing["artifacts"][0], "expired":True}], listing["artifacts"]*2):
            with self.assertRaises(ValueError):
                h.metadata(run, {"total_count":len(rows), "artifacts":rows})

    def test_zip_is_data_never_files(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            source = root / "source"
            (source/"test").mkdir(parents=True)
            assets = {}
            for name in ("test/index.html", "test/app.js", "test/staging-manifest.json"):
                value = name.encode()
                (source/name).write_bytes(value)
                assets[name] = hashlib.sha256(value).hexdigest()
            tree = "a"*40
            lock = dict(state="TESTED_SOURCE_HANDOFF_NOT_DEPLOYED", frontendSha=h.SOURCE,
                        frontendTestTreeSha=tree, backendSha=h.BACKEND, apiBundleSha256=h.BUNDLE,
                        apiVersion=20, businessVersion="SH-01.30.59 v", verifiedScenarios=37,
                        productionAuthorized=False, requiresExplicitOwnerApproval=True,
                        auditRunId=2, protectedRunId=3, assets=assets)
            receipt = {k:lock[k] for k in ("frontendSha","backendSha","apiVersion","apiBundleSha256","auditRunId","protectedRunId")}
            receipt.update(result="PASS", scope="ISOLATED_STAGING_IMPORT", productionAuthorized=False,
                           frontendTree=tree, appSha256=assets["test/app.js"])
            def create(name, extra=None, bad_receipt=False, corrupt=False):
                p=root/name
                b=json.dumps(lock).encode()
                t=b"not a tar; payload deliberately never extracted"
                sums=f"{hashlib.sha256(b).hexdigest()}  {h.LOCK}\n{hashlib.sha256(t).hexdigest()}  {h.TAR}\n"
                with zipfile.ZipFile(p, "w") as z:
                    z.writestr(h.LOCK,b)
                    z.writestr(h.TAR,t+b"bad" if corrupt else t)
                    z.writestr(h.RECEIPT,json.dumps({**receipt,"productionAuthorized":True} if bad_receipt else receipt))
                    z.writestr("SHA256SUMS",sums)
                    if extra: z.writestr(extra,"cannot escape")
                return p
            def git(_source,*args):
                return {"HEAD":h.SOURCE,"HEAD:test":tree,"--untracked-files=no":""}[args[-1]]
            with patch.object(h,"git",side_effect=git):
                h.verify(create("ok.zip"),source,root/"lock.json")
                self.assertEqual(json.loads((root/"lock.json").read_text()),lock)
                for case in (create("evil.zip",extra="../overwrite.js"),create("bad.zip",bad_receipt=True),
                             create("wrongsum.zip",corrupt=True)):
                    with self.assertRaises(ValueError):
                        h.verify(case,source,root/"bad-lock.json")
                (source/"test/app.js").write_text("wrong")
                with self.assertRaises(ValueError):
                    h.verify(root/"ok.zip",source,root/"bad-lock.json")
            self.assertFalse((root/"overwrite.js").exists())
            self.assertFalse((root/"bad-lock.json").exists())

if __name__ == "__main__":
    unittest.main()
