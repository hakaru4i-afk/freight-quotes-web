#!/usr/bin/env bash
# Keep the dev-only npm manifest outside public Pages assets.
set -euo pipefail
cd "$(dirname "$0")/../.."
target=".github/qa-dependencies/node_modules"
# Never replace a different pre-existing dependency directory or symlink.
if [[ -e node_modules || -L node_modules ]]; then
  [[ -L node_modules && "$(readlink node_modules)" == "$target" ]] || {
    echo 'QA_NODE_MODULES_PATH_CONFLICT' >&2
    exit 1
  }
fi
npm ci --prefix .github/qa-dependencies --include=dev --ignore-scripts --no-audit --no-fund
if [[ ! -L node_modules ]]; then ln -s "$target" node_modules; fi
node --input-type=module -e 'import assert from "node:assert/strict"; import {createRequire} from "node:module"; const req=createRequire(import.meta.url); assert.equal(req("playwright/package.json").version,"1.56.1"); assert.equal(req("axe-core/package.json").version,"4.10.2"); console.log("QA_LOCKED_DEPENDENCIES_PASS");'
