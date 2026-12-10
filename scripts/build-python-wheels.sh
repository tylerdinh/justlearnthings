#!/usr/bin/env bash
#
# Builds the wheels in python/wheels/ that PyPI does not have: docopt (which
# every platform's video env uses; PyPI has only its sdist).
#
#   bash scripts/build-python-wheels.sh
#
# With `zonos`, builds the voice clone env's wheels instead: ZONOS3-Mini's
# workspace packages zonos3, zonos3-mlx and fusealign-hub (pure Python, not on
# PyPI) from the pinned commit, and argbind, julius and randomname (PyPI has
# only their sdists), then re-locks python/zonos-requirements.lock with the
# versions ZONOS3-Mini's own uv.lock pins:
#
#   bash scripts/build-python-wheels.sh zonos
#
# Dev-time only (Apple silicon Mac with the Xcode command line tools and uv).
# Every source is checked by SHA-256 (ZONOS3-Mini by its git commit); everything
# is built into a temp folder that is removed afterwards. After rebuilding
# docopt, re-lock the video locks in python/ (see python/README.md).

set -euo pipefail

WHAT="${1:-docopt}"
[[ "$WHAT" == docopt || "$WHAT" == zonos ]] || { echo "usage: build-python-wheels.sh [zonos]" >&2; exit 2; }

die() { echo "build-python-wheels: $*" >&2; exit 1; }

[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || die "run this on an Apple silicon Mac"
for tool in uv cc git; do
	command -v "$tool" >/dev/null || die "$tool is required"
done

REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$REPO/python/wheels"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/lh-wheels.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
SRC="$WORK/src"
mkdir -p "$SRC" "$WORK/dist"

export MACOSX_DEPLOYMENT_TARGET=14.0
# uv keeps its Python and cache inside the temp folder.
export UV_CACHE_DIR="$WORK/uv-cache" UV_PYTHON_INSTALL_DIR="$WORK/python"

ZONOS_REPO=https://github.com/Zyphra/ZONOS3-Mini
ZONOS_COMMIT=a50e14117d99181ba7f28047b451ba03ba1a09a9

# log <cmd...>: runs quietly into build.log; on failure shows its tail.
log() {
	"$@" >>"$WORK/build.log" 2>&1 || { tail -40 "$WORK/build.log" >&2; die "failed: $*"; }
}

echo "• build tools"
uv venv -q "$WORK/venv" --python 3.12.12 --managed-python --no-config
PY="$WORK/venv/bin/python"
uv pip install -q --python "$PY" --no-config \
	pip==26.3 setuptools==84.2.1 wheel==0.48.0
export PATH="$WORK/venv/bin:$PATH"

if [[ "$WHAT" == zonos ]]; then
	echo "• ZONOS3-Mini $ZONOS_COMMIT"
	Z="$SRC/zonos"
	log git clone -q --filter=blob:none --no-checkout "$ZONOS_REPO" "$Z"
	log git -C "$Z" checkout -q "$ZONOS_COMMIT"
	[[ "$(git -C "$Z" rev-parse HEAD)" == "$ZONOS_COMMIT" ]] || die "ZONOS3-Mini is not at $ZONOS_COMMIT"
	# fusealign-hub is a submodule, at the commit the pinned commit records.
	log git -C "$Z" submodule update -q --init third_party/fusealign-multilingual
	# Wheels with the commit's time in their zip entries, so a rebuild gives the same files.
	export SOURCE_DATE_EPOCH="$(git -C "$Z" log -1 --format=%ct)"
	for pkg in model servers/mlx third_party/fusealign-multilingual; do
		log "$PY" -m pip wheel --no-deps --no-build-isolation --no-cache-dir --isolated "$Z/$pkg" -w "$WORK/dist"
	done
	# Hash-checked sdists of dependencies PyPI has no wheels for (the versions ZONOS3-Mini's uv.lock pins).
	cat >"$WORK/zonos-sdists.txt" <<'EOF'
argbind==0.3.9 --hash=sha256:1b159c04af56858a91d59c7a47bc9ea39d96adfce1d7fcfa38050d7ac9815745
julius==0.2.7 --hash=sha256:3c0f5f5306d7d6016fcc95196b274cae6f07e2c9596eed314e4e7641554fbb08
randomname==0.2.1 --hash=sha256:b79b98302ba4479164b0a4f87995b7bebbd1d91012aeda483341e3e58ace520e
EOF
	log "$PY" -m pip wheel --no-deps --no-binary :all: --no-build-isolation --require-hashes \
		-r "$WORK/zonos-sdists.txt" -w "$WORK/dist" --no-cache-dir --isolated
	ZONOS_WHEELS=(zonos3-0.1.0 zonos3_mlx-0.1.0 fusealign_hub-0.1.0 argbind-0.3.9 julius-0.2.7 randomname-0.2.1)
	for w in "${ZONOS_WHEELS[@]}"; do
		rm -f "$OUT/$w"-*.whl
		cp "$WORK/dist/$w"-*.whl "$OUT"/ || die "no $w wheel: $(ls "$WORK/dist")"
	done
	mkdir -p "$OUT/LICENSES/zonos3-mini"
	cp "$Z/LICENSE" "$Z/NOTICE" "$OUT/LICENSES/zonos3-mini/"
	cp "$Z/third_party/fusealign-multilingual/LICENSE" "$OUT/LICENSES/zonos3-mini/fusealign-LICENSE"

	echo "• lock"
	# The versions ZONOS3-Mini's uv.lock resolves for zonos3-mlx (its own packages left out: they're the wheels above).
	log uv export --project "$Z" --frozen --no-config --package zonos3-mlx --no-dev --no-hashes \
		--no-emit-workspace --no-emit-local --no-annotate --no-header -o "$WORK/zonos-constraints.txt"
	# From scratch: an existing lock would keep the hashes of wheels just rebuilt.
	rm -f "$REPO/python/zonos-requirements.lock"
	(cd "$REPO/python" && log uv pip compile --no-config --generate-hashes --python-version 3.12 \
		--python-platform aarch64-apple-darwin -c "$WORK/zonos-constraints.txt" \
		--custom-compile-command "bash scripts/build-python-wheels.sh zonos" \
		zonos-requirements.in -o zonos-requirements.lock)
	# Name the constraints by where they come from, not by this run's temp folder.
	sed -i '' "s|-c $WORK/zonos-constraints.txt|ZONOS3-Mini's uv.lock|" "$REPO/python/zonos-requirements.lock"
	for w in "${ZONOS_WHEELS[@]}"; do ls -l "$OUT/$w"-*.whl; done
	exit 0
fi

# Hash-checked sdist, the same file python/video-requirements.lock pinned before.
cat >"$WORK/sdists.txt" <<'EOF'
docopt==0.6.2 --hash=sha256:49b3a825280bd66b3aa83585ef59c4a8c82f2c8a522dbe754a8bc8d08c85c491
EOF

echo "• wheels"
log "$PY" -m pip wheel --no-deps --no-binary :all: --no-build-isolation --require-hashes \
	-r "$WORK/sdists.txt" -w "$WORK/dist" --no-cache-dir --isolated
rm -f "$OUT"/docopt-*.whl
cp "$WORK/dist"/docopt-*.whl "$OUT"/
ls -l "$OUT"/docopt-*.whl
