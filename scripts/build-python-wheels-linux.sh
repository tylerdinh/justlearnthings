#!/usr/bin/env bash
#
# Builds the Linux x64 wheels in python/wheels/ that PyPI has only as source,
# so the video env installs with no compiler and no cairo or pango packages:
# pycairo and ManimPango, with every library they use built from pinned sources
# and bundled into the wheels. The Mac's wheels: build-python-wheels.sh.
#
#   bash scripts/build-python-wheels-linux.sh
#
# Dev-time only. Needs Docker (on a Mac too); everything happens in a pinned
# manylinux container that is removed afterwards. manylinux_2_28 (glibc 2.28)
# covers Ubuntu 20.04 and later, and is what PyTorch's wheels need anyway.
# Every source is checked by SHA-256. Afterwards, re-lock
# python/video-requirements-linux-x64.lock (see python/README.md).

set -euo pipefail

IMAGE=quay.io/pypa/manylinux_2_28_x86_64@sha256:d325f4e0a9735c2dd2f37e20ebd5e3c062ad21de0f33cdb8b932d094662f0c05 # 2026.12.05-4

die() { echo "build-python-wheels-linux: $*" >&2; exit 1; }

if [[ "${1:-}" != --in-container ]]; then
	command -v docker >/dev/null || die "docker is required"
	REPO="$(cd "$(dirname "$0")/.." && pwd)"
	exec docker run --rm --platform linux/amd64 --name jlt-python-wheels \
		-v "$REPO/scripts/build-python-wheels-linux.sh:/build.sh:ro" -v "$REPO/python/wheels:/out" \
		-e OWNER="$(id -u):$(id -g)" "$IMAGE" bash /build.sh --in-container
fi

# The same cairo, pixman, freetype and libpng as the Mac's pycairo wheel, and
# the same pango as ManimPango's own Mac wheel.
CAIRO=1.18.6
CAIRO_SHA=1c767308174337a74694da0f3ec069c271452163a1ef4540964c50c301f157d4
PIXMAN=0.46.4
PIXMAN_SHA=a098c33924754ad43f981b740f6d576c70f9ed1006e12221b1845431ebce1239
FREETYPE=2.14.3
FREETYPE_SHA=36bc4f1cc413335368ee656c42afca65c5a3987e8768cc28cf11ba775e785a5f
LIBPNG=1.6.59
LIBPNG_SHA=d80dd2a38a37f803cb9b6ac7b14bd6e74ddc3b654780a8380bdf93523fdb4389
PANGO=1.58.2
PANGO_SHA=342385b6ca3b7c73455d7c80a13b7dbe4489e00bc3bd4c5bd6ed4dce421e374a
ZLIB=1.3.2
ZLIB_SHA=d7a0654783a4da529d1bb793b7ad9c3318020af77667bcae35f95d0e42a792f3
EXPAT=2.11.0
EXPAT_SHA=61e7614b602201c28a189dafee78f5bceaee192bbde46a930752ff09cf5542fa
FONTCONFIG=2.18.4
FONTCONFIG_SHA=95013637eff5f81d4871dd16cd098c273264c16d0f9f0b27cc43b81b2794bee3
PCRE2=10.49
PCRE2_SHA=53c156e1ba416a20da8e65395daa132da0d80e76910424caca3fcdae7831d384
LIBFFI=3.8.3
LIBFFI_SHA=ec4eced49619165c5a18a66b00a0a501250e74eb1b0e7b6547c8beabf95a98e2
GLIB=2.90.2
GLIB_SHA=edf473b4f5ee70a31d2410622ee605dc4a2c8c46dbc0ec53c9abbaf3960232fd
FRIBIDI=1.0.18
FRIBIDI_SHA=1de5e8073d035388b71d0b2d452b1da1f8caeea8a7702997b401fe1b6250727f
HARFBUZZ=15.2.0
HARFBUZZ_SHA=e2ec49090744383cdbe7df808c1cedaafba06a97be8dc4211fe546ba585f12cb
# A build tool of fontconfig's, not bundled.
GPERF=3.3
GPERF_SHA=fd87e0aba7e43ae054837afd6cd4db03a3f2693deb3619085e6ed9d8d9604ad8

OUT=/out
WORK=/work
SRC="$WORK/src"
# Compiled into the libraries as where to look for modules, so not a folder just anyone can write to.
PREFIX=/opt/jlt-video-libs
mkdir -p "$SRC" "$WORK/dist" "$WORK/repaired" "$PREFIX"

export CFLAGS="-O2 -g0 -ffunction-sections -fdata-sections" CXXFLAGS="-O2 -g0 -ffunction-sections -fdata-sections"
export LDFLAGS="-L$PREFIX/lib -Wl,--gc-sections -Wl,--as-needed -Wl,-s"
export CPPFLAGS="-I$PREFIX/include"
# Only our prefix is visible to pkg-config, so nothing links the container's libraries.
export PKG_CONFIG_LIBDIR="$PREFIX/lib/pkgconfig"
export PKG_CONFIG_PATH=""
export LD_LIBRARY_PATH="$PREFIX/lib"
# Fixed times inside the wheels, not those of the build.
export SOURCE_DATE_EPOCH=1764547200

# log <cmd...>: runs quietly into build.log; on failure shows its tail.
log() {
	"$@" >>"$WORK/build.log" 2>&1 || { tail -60 "$WORK/build.log" >&2; die "failed: $*"; }
}

# fetch <url> <sha256>: downloads into $SRC, checks the hash, unpacks.
fetch() {
	local file="$SRC/${1##*/}"
	curl -sSfL --retry 3 -o "$file" "$1"
	echo "$2  $file" | sha256sum -c - >/dev/null || die "checksum mismatch for ${1##*/}"
	tar -xf "$file" -C "$SRC"
}

# autotools <folder> <configure args...>
autotools() {
	echo "• $1"
	(cd "$SRC/$1" && log ./configure --prefix="$PREFIX" "${@:2}" && log make -j"$(nproc)" && log make install)
}

# mesonic <folder> <meson options...>
mesonic() {
	echo "• $1"
	log meson setup "$SRC/$1-build" "$SRC/$1" --prefix="$PREFIX" --libdir=lib --buildtype=release -Doptimization=2 \
		--default-library=shared --wrap-mode=nofallback "${@:2}"
	log ninja -C "$SRC/$1-build" install
}

echo "• build tools"
log /opt/python/cp312-cp312/bin/python -m venv "$WORK/venv"
PY="$WORK/venv/bin/python"
log "$PY" -m pip install --no-cache-dir \
	pip==26.3 setuptools==84.2.1 wheel==0.48.0 meson==1.12.1 meson-python==0.22.1 ninja==1.13.2 packaging==26.4 cython==3.0.12
export PATH="$WORK/venv/bin:$WORK/tools/bin:$PATH"
fetch "https://ftp.gnu.org/gnu/gperf/gperf-$GPERF.tar.gz" "$GPERF_SHA"
(cd "$SRC/gperf-$GPERF" && log ./configure --prefix="$WORK/tools" && log make && log make install)

fetch "https://github.com/madler/zlib/releases/download/v$ZLIB/zlib-$ZLIB.tar.xz" "$ZLIB_SHA"
autotools "zlib-$ZLIB"

fetch "https://download.sourceforge.net/libpng/libpng-$LIBPNG.tar.xz" "$LIBPNG_SHA"
autotools "libpng-$LIBPNG" --disable-static --enable-shared --disable-tools

fetch "https://download.savannah.gnu.org/releases/freetype/freetype-$FREETYPE.tar.xz" "$FREETYPE_SHA"
# With PNG, unlike the Mac's: Linux's colour emoji font is made of PNGs.
mesonic "freetype-$FREETYPE" -Dbrotli=disabled -Dbzip2=disabled -Dharfbuzz=disabled -Dpng=enabled -Dzlib=system -Dtests=disabled

fetch "https://github.com/libexpat/libexpat/releases/download/R_${EXPAT//./_}/expat-$EXPAT.tar.xz" "$EXPAT_SHA"
autotools "expat-$EXPAT" --disable-static --without-xmlwf --without-examples --without-tests --without-docbook

fetch "https://gitlab.freedesktop.org/api/v4/projects/890/packages/generic/fontconfig/$FONTCONFIG/fontconfig-$FONTCONFIG.tar.xz" "$FONTCONFIG_SHA"
# The computer's own font settings, fonts and font cache, where every distribution keeps them.
mesonic "fontconfig-$FONTCONFIG" --sysconfdir=/etc --localstatedir=/var --datadir=/usr/share \
	-Ddefault-fonts-dirs=/usr/share/fonts,/usr/local/share/fonts -Dadditional-fonts-dirs=no -Dcache-dir=/var/cache/fontconfig \
	-Dxml-backend=expat -Ddoc=disabled -Dnls=disabled -Dtests=disabled -Dtools=disabled -Dcache-build=disabled

fetch "https://cairographics.org/releases/pixman-$PIXMAN.tar.xz" "$PIXMAN_SHA"
mesonic "pixman-$PIXMAN" -Dgtk=disabled -Dlibpng=disabled -Dtests=disabled -Ddemos=disabled -Dopenmp=disabled

fetch "https://cairographics.org/releases/cairo-$CAIRO.tar.xz" "$CAIRO_SHA"
# Image, PNG, SVG, PDF and PostScript surfaces with FreeType fonts found by fontconfig; no X11.
mesonic "cairo-$CAIRO" -Dfontconfig=enabled -Dfreetype=enabled -Dpng=enabled -Dzlib=enabled \
	-Dxcb=disabled -Dxlib=disabled -Dglib=disabled -Dlzo=disabled -Dspectre=disabled -Dsymbol-lookup=disabled -Dtests=disabled

fetch "https://github.com/PCRE2Project/pcre2/releases/download/pcre2-$PCRE2/pcre2-$PCRE2.tar.bz2" "$PCRE2_SHA"
autotools "pcre2-$PCRE2" --disable-static --disable-jit

fetch "https://github.com/libffi/libffi/releases/download/v$LIBFFI/libffi-$LIBFFI.tar.gz" "$LIBFFI_SHA"
autotools "libffi-$LIBFFI" --disable-static --disable-docs --disable-multi-os-directory

fetch "https://download.gnome.org/sources/glib/${GLIB%.*}/glib-$GLIB.tar.xz" "$GLIB_SHA"
mesonic "glib-$GLIB" -Dselinux=disabled -Dxattr=false -Dlibmount=disabled -Dman-pages=disabled -Ddtrace=disabled -Dsystemtap=disabled \
	-Dsysprof=disabled -Dtests=false -Dnls=disabled -Dglib_debug=disabled -Dlibelf=disabled -Dintrospection=disabled

fetch "https://github.com/fribidi/fribidi/releases/download/v$FRIBIDI/fribidi-$FRIBIDI.tar.xz" "$FRIBIDI_SHA"
mesonic "fribidi-$FRIBIDI" -Ddocs=false -Dbin=false -Dtests=false

fetch "https://github.com/harfbuzz/harfbuzz/releases/download/$HARFBUZZ/harfbuzz-$HARFBUZZ.tar.xz" "$HARFBUZZ_SHA"
mesonic "harfbuzz-$HARFBUZZ" -Dglib=enabled -Dfreetype=enabled -Dgobject=disabled -Dcairo=disabled -Dchafa=disabled -Dpng=disabled \
	-Dzlib=disabled -Dicu=disabled -Draster=disabled -Dvector=disabled -Dgpu=disabled -Dsubset=disabled \
	-Dtests=disabled -Dintrospection=disabled -Ddocs=disabled -Dutilities=disabled

fetch "https://download.gnome.org/sources/pango/${PANGO%.*}/pango-$PANGO.tar.xz" "$PANGO_SHA"
mesonic "pango-$PANGO" -Dfontconfig=enabled -Dfreetype=enabled -Dcairo=enabled -Dxft=disabled -Dlibthai=disabled -Dsysprof=disabled \
	-Dintrospection=disabled -Dbuild-testsuite=false -Dbuild-examples=false

echo "• wheels"
cat >"$WORK/sdists.txt" <<'EOF'
pycairo==1.29.2 --hash=sha256:3e69fff74fe64f5ba2dfa31f67c6bdf26413342574047437d2ac520d35e9a489
manimpango==0.7.1 --hash=sha256:4b2ef45b37a091ebc6775bcc660a91221f4cbd2c5361c5e872ddeb213a5c88bb
EOF
log "$PY" -m pip wheel --no-deps --no-binary :all: --no-build-isolation --require-hashes \
	-r "$WORK/sdists.txt" -w "$WORK/dist" --no-cache-dir --isolated
# auditwheel leaves out glib, expat and zlib, which it expects on every desktop. Ours are newer
# than many a desktop's, and the other libraries were built against them, so they come along.
POLICY="$(find /opt/_internal -name manylinux-policy.json -path '*auditwheel*')"
"$PY" - "$POLICY" <<'EOF'
import json, sys
policies = json.load(open(sys.argv[1]))
for p in policies:
    p["lib_whitelist"] = [x for x in p["lib_whitelist"] if not x.startswith(("libglib", "libgobject", "libgthread", "libexpat", "libz."))]
json.dump(policies, open(sys.argv[1], "w"))
EOF
# Bundles the libraries (pycairo.libs, manimpango.libs) under names ending in each file's hash. Both
# wheels hold the same cairo under the same name, so a process that imports both loads it once.
for w in "$WORK"/dist/*.whl; do
	log auditwheel repair --plat manylinux_2_28_x86_64 --only-plat --strip -z 9 -w "$WORK/repaired" "$w"
done

echo "• check"
for w in "$WORK"/repaired/*.whl; do
	dir="$WORK/check/$(basename "$w" .whl)"
	mkdir -p "$dir"
	(cd "$dir" && unzip -q "$w")
	# Every library each binary loads is glibc's, libgcc's or inside the wheel.
	while IFS= read -r -d '' bin; do
		for lib in $(patchelf --print-needed "$bin"); do
			[[ "$lib" =~ ^(lib(c|m|dl|rt|pthread|resolv)\.so\.[0-9]+|libgcc_s\.so\.1|ld-linux-x86-64\.so\.2)$ ]] && continue
			[[ -n "$(find "$dir" -name "$lib")" ]] || die "${bin#"$dir"/} loads $lib, which is not in the wheel"
		done
	done < <(find "$dir" -name '*.so*' -print0)
done
for lib in cairo freetype fontconfig; do
	[[ "$(cd "$WORK/check" && find . -name "lib$lib-*" -printf '%f\n' | sort | uniq -c | awk '{print $1}')" == 2 ]] \
		|| die "the two wheels hold different lib$lib"
done

# Only this build's files: the other wheels stay.
rm -f "$OUT"/pycairo-*-manylinux_*.whl "$OUT"/manimpango-*-manylinux_*.whl
cp "$WORK"/repaired/*.whl "$OUT"/
# licenses <name> <files...>
licenses() {
	rm -rf "$OUT/LICENSES/$1"
	mkdir -p "$OUT/LICENSES/$1"
	cp "${@:2}" "$OUT/LICENSES/$1/"
}
licenses cairo "$SRC/cairo-$CAIRO"/COPYING*
licenses pixman "$SRC/pixman-$PIXMAN/COPYING"
licenses freetype "$SRC/freetype-$FREETYPE/LICENSE.TXT" "$SRC/freetype-$FREETYPE"/docs/{FTL,GPLv2}.TXT
licenses libpng "$SRC/libpng-$LIBPNG/LICENSE"
licenses zlib "$SRC/zlib-$ZLIB/LICENSE"
licenses expat "$SRC/expat-$EXPAT/COPYING"
licenses fontconfig "$SRC/fontconfig-$FONTCONFIG/COPYING"
licenses pcre2 "$SRC/pcre2-$PCRE2"/LICENCE*
licenses libffi "$SRC/libffi-$LIBFFI/LICENSE"
licenses glib "$SRC/glib-$GLIB/COPYING"
licenses fribidi "$SRC/fribidi-$FRIBIDI/COPYING"
licenses harfbuzz "$SRC/harfbuzz-$HARFBUZZ/COPYING"
licenses pango "$SRC/pango-$PANGO/COPYING"
chown -R "$OWNER" "$OUT"/*manylinux*.whl "$OUT/LICENSES"
ls -l "$OUT"/*manylinux*.whl
