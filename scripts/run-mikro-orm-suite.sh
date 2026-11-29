#!/usr/bin/env bash
#
# Runs MikroORM's own PostgreSQL tests against this driver, with a control
# run on `pg` in the same invocation.
#
# MikroORM's suite has no driver switch: its tests import `PostgreSqlDriver`
# from `@mikro-orm/postgresql`. This checks MikroORM out at a known version,
# applies scripts/mikro-orm-suite.patch - one resolver in vitest.config.ts
# that, when MIKRO_ORM_SUITE_DRIVER=postgrejs, answers that import with this
# driver - and runs every test file that uses PostgreSQL twice: first
# unchanged on `pg`, then on PostgreJS. A test counts as failed only when
# `pg` passes it and PostgreJS does not; scripts/compare-mikro-orm-suite.mjs
# does the counting.
#
# Isolation. MikroORM's globalSetup drops databases on 127.0.0.1:5432 and
# 5433 (`DROP DATABASE ... WITH (FORCE)`), and a few tests name those ports
# outright. So nothing runs on the host: a throwaway PostgreSQL container
# owns a network namespace, a PostGIS container joins it on port 5433, and
# the tests run in a Node container that joins it too. Inside, 127.0.0.1:5432
# is the throwaway server; a PostgreSQL on the host is never reachable. The
# containers are removed at the end, and everything else lands in $WORK_DIR.
#
# Usage: scripts/run-mikro-orm-suite.sh
#   MIKRO_ORM_VERSION   git tag to test against, without the v (default: 7.2.13)
#   WORK_DIR            where the checkout lives (default: $TMPDIR/mikro-orm-postgrejs-suite)
#   POSTGREJS_DECODING  the driver's `decoding` for the PostgreJS run (default: the driver's own)
#   KYSELY_POSTGREJS    a directory holding a built kysely-postgrejs to use instead of the
#                       npm release this repository depends on
#   SUITE_FILES         space-separated test files to run instead of every PostgreSQL one
#   SKIP_CONTROL        set to 1 to reuse the control result of an earlier run
#   EXPECTED_FAILURES   when set, succeed only if exactly this many tests fail
set -euo pipefail

MIKRO_ORM_VERSION="${MIKRO_ORM_VERSION:-7.2.13}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK_DIR="${WORK_DIR:-${TMPDIR:-/tmp}/mikro-orm-postgrejs-suite}"
WORK_DIR="${WORK_DIR%/}"
MO_DIR="$WORK_DIR/mikro-orm"
NODE_IMAGE="${NODE_IMAGE:-node:24-bookworm}"
# The images MikroORM's own docker-compose.yml runs for these two services
PG_IMAGE="pgvector/pgvector:pg16"
POSTGIS_IMAGE="imresamu/postgis:16-3.4"
PG_CONTAINER="mikro-orm-postgrejs-suite-pg"
POSTGIS_CONTAINER="mikro-orm-postgrejs-suite-postgis"

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

cleanup() {
  docker rm -f "$POSTGIS_CONTAINER" "$PG_CONTAINER" >/dev/null 2>&1 || true
}
trap cleanup EXIT

say "MikroORM $MIKRO_ORM_VERSION in $MO_DIR"
mkdir -p "$WORK_DIR"
if [ ! -d "$MO_DIR/.git" ]; then
  git clone --filter=blob:none https://github.com/mikro-orm/mikro-orm.git "$MO_DIR"
fi
git -C "$MO_DIR" fetch --tags --quiet
# Drop what an earlier run left: the patch, the redirect it adds, the driver copy.
git -C "$MO_DIR" checkout --quiet -- .
rm -rf "$MO_DIR/tests/postgrejs" "$MO_DIR/postgrejs-driver"
git -C "$MO_DIR" checkout --quiet "v$MIKRO_ORM_VERSION"

say "Building this driver"
(cd "$REPO_DIR" && npx rman build)
# Kept apart at once: anything that cleans the repository (`pnpm citest` runs
# `rman clean` first) would otherwise empty build/ under a long run.
rm -rf "$WORK_DIR/driver-build"
cp -R "$REPO_DIR/build" "$WORK_DIR/driver-build"

say "Pointing @mikro-orm/postgresql at this driver"
git -C "$MO_DIR" apply "$REPO_DIR/scripts/mikro-orm-suite.patch"

# The build goes into the checkout, outside node_modules, so that vite
# transforms it and its `@mikro-orm/postgresql` import goes through the same
# alias as the suite's: one copy of MikroORM, from packages/*/src. Its own
# dependencies are installed into that directory below, while it is still
# empty - with the build's manifest there, npm takes `postgrejs` for one of
# its peers and leaves it out - and without peers, so that kysely-postgrejs
# resolves `kysely` from the checkout as MikroORM does. It still needs a
# manifest of its own, or npm walks up to MikroORM's workspace root. The
# build is copied in after that.
mkdir -p "$MO_DIR/postgrejs-driver"
echo '{ "name": "postgrejs-driver-deps", "private": true }' >"$MO_DIR/postgrejs-driver/package.json"
POSTGREJS_VERSION="$(node -p "require('$REPO_DIR/node_modules/postgrejs/package.json').version")"
DRIVER_DEPS="postgrejs@$POSTGREJS_VERSION"
# A local directory is installed as a copy (--install-links below), not as a
# link: Node resolves a linked package's imports from where the link points,
# where there is no `postgrejs`.
if [ -n "${KYSELY_POSTGREJS:-}" ]; then
  rm -rf "$WORK_DIR/kysely-postgrejs-local"
  cp -R "$KYSELY_POSTGREJS/." "$WORK_DIR/kysely-postgrejs-local/"
  DRIVER_DEPS="$DRIVER_DEPS $WORK_DIR/kysely-postgrejs-local"
else
  KYSELY_POSTGREJS_VERSION="$(node -p "require('$REPO_DIR/node_modules/kysely-postgrejs/package.json').version")"
  DRIVER_DEPS="$DRIVER_DEPS kysely-postgrejs@$KYSELY_POSTGREJS_VERSION"
fi

say "Starting a throwaway PostgreSQL and PostGIS"
cleanup
docker run -d --name "$PG_CONTAINER" -e POSTGRES_HOST_AUTH_METHOD=trust "$PG_IMAGE" >/dev/null
docker run -d --name "$POSTGIS_CONTAINER" --network "container:$PG_CONTAINER" \
  -e POSTGRES_HOST_AUTH_METHOD=trust "$POSTGIS_IMAGE" -c port=5433 >/dev/null
for port in 5432 5433; do
  ready=
  for _ in $(seq 1 90); do
    if docker exec "$PG_CONTAINER" pg_isready -q -h 127.0.0.1 -p "$port" 2>/dev/null; then
      ready=1
      break
    fi
    sleep 1
  done
  [ -n "$ready" ] || {
    echo "PostgreSQL on port $port did not become ready" >&2
    exit 1
  }
done

# Every test file that uses PostgreSQL, by the import that the redirect catches.
if [ -n "${SUITE_FILES:-}" ]; then
  FILES="$SUITE_FILES"
else
  FILES="$(cd "$MO_DIR" && grep -rlE "@mikro-orm/postgresql|PostgreSqlDriver" tests --include='*.test.ts' |
    grep -v '^tests/features/decorators/es/' | sort | tr '\n' ' ')"
fi
printf '%s\n' $FILES >"$WORK_DIR/files.txt"
say "$(wc -l <"$WORK_DIR/files.txt" | tr -d ' ') test files"

# Runs a command in the Node container, inside the throwaway network.
in_node() {
  docker run --rm --network "container:$PG_CONTAINER" \
    -v "$WORK_DIR:$WORK_DIR" -w "$MO_DIR" \
    -e CI=1 -e MIKRO_ORM_SUITE_DRIVER -e POSTGREJS_DECODING \
    "$NODE_IMAGE" bash -c "$1"
}

say "Installing MikroORM's dependencies and the driver's"
# Three tries: a dropped TLS connection to the registry was the most common
# reason for a run to end here.
installed=
for attempt in 1 2 3; do
  if in_node "corepack enable && yarn install --immutable &&
    cd postgrejs-driver && npm install --no-save --no-package-lock --legacy-peer-deps --install-links --no-audit --no-fund $DRIVER_DEPS" \
    >"$WORK_DIR/install.log" 2>&1; then
    installed=1
    break
  fi
  echo "Install attempt $attempt failed" >&2
done
[ -n "$installed" ] || {
  tail -40 "$WORK_DIR/install.log" >&2
  echo "Installing failed; the whole log is in $WORK_DIR/install.log" >&2
  exit 1
}
cp -R "$WORK_DIR/driver-build/." "$MO_DIR/postgrejs-driver/"

run_suite() {
  local name="$1"
  say "Running the suite on $name"
  rm -f "$WORK_DIR/$name.json"
  # vitest exits non-zero whenever a test fails, which is expected here.
  in_node "npx vitest run --project legacy --reporter=dot --reporter=json \
    --outputFile.json='$WORK_DIR/$name.json' $FILES" 2>&1 | tee "$WORK_DIR/$name.log" || true
  [ -s "$WORK_DIR/$name.json" ] || {
    echo "The $name run wrote no results: it did not get as far as running." >&2
    exit 1
  }
}

if [ "${SKIP_CONTROL:-}" != "1" ] || [ ! -s "$WORK_DIR/pg.json" ]; then
  MIKRO_ORM_SUITE_DRIVER=pg run_suite pg
fi
MIKRO_ORM_SUITE_DRIVER=postgrejs run_suite postgrejs

say "Comparing"
node "$REPO_DIR/scripts/compare-mikro-orm-suite.mjs" \
  "$WORK_DIR/pg.json" "$WORK_DIR/postgrejs.json" "$WORK_DIR/regressions.txt"
failing="$(sed -n 's/^failing: //p' "$WORK_DIR/regressions.txt")"

if [ -z "${EXPECTED_FAILURES:-}" ]; then
  [ "$failing" = 0 ]
  exit
fi
say "$failing failing, $EXPECTED_FAILURES expected"
if [ "$failing" != "$EXPECTED_FAILURES" ]; then
  echo "The set of failures moved. Go through $WORK_DIR/regressions.txt and" >&2
  echo "update EXPECTED_FAILURES, or fix what regressed." >&2
  exit 1
fi
