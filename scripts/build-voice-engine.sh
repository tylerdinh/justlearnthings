#!/usr/bin/env bash
#
# Builds the voice engine that speaks in cloned voices on Windows and Linux
# (voice-engine/linux-x64.tar.xz and voice-engine/win-x64.tar.xz): ZONOS3-Mini's
# C++ engine with ggml's Vulkan backend, behind scripts/voice-engine/main.cpp.
#
#   bash scripts/build-voice-engine.sh [output folder]
#
# Dev-time only. Needs Docker and about 4 GB of disk; on an Apple silicon Mac it
# runs emulated. Both builds run in containers pinned by digest, from sources
# pinned by commit or SHA-256 (scripts/voice-engine/build.sh). After a rebuild,
# put the sizes and SHA-256s it prints into src/server/runtime/pins.ts.

set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$REPO/voice-engine}"
WORK="${VOICE_ENGINE_VOLUME:-jlt-voices-build}"
# glibc 2.28, so the Linux build runs on Ubuntu 20.04 and anything newer.
LINUX_IMAGE=quay.io/pypa/manylinux_2_28_x86_64@sha256:d325f4e0a9735c2dd2f37e20ebd5e3c062ad21de0f33cdb8b932d094662f0c05
# llvm-mingw 20261202 (UCRT, which every Windows 10 and 11 has).
WINDOWS_IMAGE=mstorsjo/llvm-mingw@sha256:069f854f06ad67c965ae0760a3f183787572bf8c4e177d33ca413bbf36779475

mkdir -p "$OUT"
docker volume create "$WORK" >/dev/null
# KEEP=1 keeps the work volume, so a second run only builds what changed.
[[ -n "${KEEP:-}" ]] || trap 'docker volume rm -f "$WORK" >/dev/null' EXIT

step() { # <image> <step>
	docker run --rm --name "$WORK-$2" --platform linux/amd64 -v "$WORK:/work" -v "$REPO/scripts/voice-engine:/src:ro" -v "$OUT:/out" \
		-e "JOBS=${JOBS:-}" "$1" bash /src/build.sh "$2"
}
step "$LINUX_IMAGE" sources
step "$LINUX_IMAGE" tools
step "$LINUX_IMAGE" linux-x64
step "$WINDOWS_IMAGE" win-x64
step "$LINUX_IMAGE" sums
