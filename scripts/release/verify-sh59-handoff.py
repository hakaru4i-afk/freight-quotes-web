"""Verify the sole historical SH59 handoff as inert data; never extract archives."""
import hashlib
import json
import pathlib
import re
import stat
import subprocess
import sys
import zipfile

REPO = "hakaru4i-afk/freight-quotes-web"
RUN = 44907714960
HEAD = "34b68e1761d4416519fe757106418e2ddc633372"
SOURCE = "6e0a465b2b031558989f62b38dc7939797434686"
BACKEND = "092decf57d97fabdefa35bba0593890f52d34ef6"
BUNDLE = "2875f4dc43dcc61a8b191edcf70281d7f1b8875847bc9e0b276160bdfe6b0b87"
LOCK = "sh59-tested-source-lock.json"
TAR = "sh59-tested-test-assets.tar.gz"
RECEIPT = "sh59-isolated-staging-import.json"
LIMIT = 1024 * 1024 * 1024

def require(ok, code):
    if not ok:
        raise ValueError(code)

def metadata(run, listing):
    require(run.get("id") == RUN and run.get("run_attempt") == 1
            and run.get("workflow_id") == 425713499
            and run.get("path") == ".github/workflows/sh59-verified-handoff.yml"
            and run.get("head_sha") == HEAD
            and run.get("head_branch") == "release/sh59-clean-handoff-20261121"
            and run.get("event") == "pull_request" and run.get("status") == "completed"
            and run.get("conclusion") == "success"
            and run.get("repository", {}).get("full_name") == REPO
            and run.get("head_repository", {}).get("full_name") == REPO
            and all(run.get(k, {}).get("id") == 349383214 and
                    run[k].get("login") == "hakaru4i-afk" for k in ("actor", "triggering_actor")),
            "SH59_HANDOFF_RUN_NOT_PINNED")
    rows = listing.get("artifacts", [])
    require(listing.get("total_count") == len(rows) and len(rows) <= 100, "SH59_HANDOFF_LIST_INCOMPLETE")
    selected = [a for a in rows if a.get("name") == "sh59-immutable-tested-source-handoff"]
    require(len(selected) == 1, "SH59_HANDOFF_ARTIFACT_UNAVAILABLE")
    a = selected[0]
    require(a.get("expired") is False and type(a.get("id")) is int and a["id"] > 0
            and type(a.get("size_in_bytes")) is int and 0 < a["size_in_bytes"] <= LIMIT
            and a.get("workflow_run", {}).get("id") == RUN
            and a["workflow_run"].get("head_sha") == HEAD,
            "SH59_HANDOFF_ARTIFACT_NOT_BOUND")
    return a["id"]

def git(source, *args):
    return subprocess.check_output(["git", "-C", str(source), *args], text=True).strip()

def checked_infos(z):
    infos = z.infolist()
    require(len(infos) == 4 and {i.filename for i in infos} == {LOCK, TAR, RECEIPT, "SHA256SUMS"},
            "SH59_HANDOFF_UNEXPECTED_ENTRIES")
    for i in infos:
        mode = i.external_attr >> 16
        require(not i.is_dir() and (stat.S_IFMT(mode) in (0, stat.S_IFREG)) and not i.flag_bits & 1,
                "SH59_HANDOFF_NONREGULAR_ENTRY")
        require(0 < i.file_size <= (LIMIT if i.filename == TAR else 256 * 1024), "SH59_HANDOFF_ENTRY_SIZE")
    return {i.filename: i for i in infos}

def verify(path, source, out):
    require(path.is_file() and path.stat().st_size <= LIMIT, "SH59_HANDOFF_ZIP_SIZE")
    require(git(source, "rev-parse", "HEAD") == SOURCE and
            git(source, "status", "--porcelain", "--untracked-files=no") == "", "SH59_SOURCE_NOT_PINNED")
    tree = git(source, "rev-parse", "HEAD:test")
    with zipfile.ZipFile(path) as z:
        infos = checked_infos(z)
        manifest = z.read(infos["SHA256SUMS"]).decode("ascii").splitlines()
        sums = {}
        for line in manifest:
            m = re.fullmatch(r"([0-9a-f]{64}) [ *](.+)", line)
            require(m is not None and m[2] in (LOCK, TAR) and m[2] not in sums, "SH59_HANDOFF_CHECKSUM_LIST")
            sums[m[2]] = m[1]
        require(set(sums) == {LOCK, TAR}, "SH59_HANDOFF_CHECKSUM_LIST")
        for name in (LOCK, TAR):
            h = hashlib.sha256()
            with z.open(infos[name]) as stream:
                for block in iter(lambda: stream.read(1024 * 1024), b""):
                    h.update(block)
            require(h.hexdigest() == sums[name], "SH59_HANDOFF_CHECKSUM_MISMATCH")
        lock_bytes = z.read(infos[LOCK])
        lock = json.loads(lock_bytes)
        receipt = json.loads(z.read(infos[RECEIPT]))
    require(lock.get("state") == "TESTED_SOURCE_HANDOFF_NOT_DEPLOYED" and lock.get("frontendSha") == SOURCE
            and lock.get("frontendTestTreeSha") == tree and lock.get("backendSha") == BACKEND
            and lock.get("apiBundleSha256") == BUNDLE and lock.get("apiVersion") == 20
            and lock.get("businessVersion") == "SH-01.30.59 v"
            and lock.get("verifiedScenarios") == 37 and lock.get("productionAuthorized") is False
            and lock.get("requiresExplicitOwnerApproval") is True
            and all(type(lock.get(k)) is int and lock[k] > 0 for k in ("auditRunId", "protectedRunId")),
            "SH59_HANDOFF_LOCK_NOT_BOUND")
    require(receipt.get("result") == "PASS" and receipt.get("scope") == "ISOLATED_STAGING_IMPORT"
            and receipt.get("productionAuthorized") is False
            and receipt.get("frontendTree") == tree
            and all(receipt.get(k) == lock.get(k) for k in
                    ("frontendSha", "backendSha", "apiVersion", "apiBundleSha256", "auditRunId", "protectedRunId"))
            and receipt.get("appSha256") == lock.get("assets", {}).get("test/app.js"),
            "SH59_HANDOFF_RECEIPT_NOT_BOUND")
    for name in ("test/index.html", "test/app.js", "test/staging-manifest.json"):
        p = source / name
        require(p.is_file() and not p.is_symlink() and hashlib.sha256(p.read_bytes()).hexdigest() ==
                lock.get("assets", {}).get(name), "SH59_HANDOFF_CHECKOUT_ASSET_MISMATCH")
    with out.open("xb") as f:
        f.write(lock_bytes)

if __name__ == "__main__":
    try:
        if len(sys.argv) == 4 and sys.argv[1] == "metadata":
            print(metadata(*(json.loads(pathlib.Path(p).read_text()) for p in sys.argv[2:])))
        elif len(sys.argv) == 5 and sys.argv[1] == "verify":
            verify(*(pathlib.Path(p) for p in sys.argv[2:]))
            print("SH59_HANDOFF_INERT_RECEIPT_VERIFIED")
        else:
            raise ValueError("SH59_HANDOFF_USAGE")
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError, zipfile.BadZipFile):
        # Never echo external receipt data, archive paths or tokens.
        sys.exit("SH59_HANDOFF_BLOCKED")
