#!/bin/sh
set -e
cd "$(dirname "$0")/.."
npm run build
node --test tests/*.test.mjs
