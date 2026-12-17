#!/usr/bin/env bash
# One step of ../build-voice-engine.sh, inside its container: /work is the work volume, /src this folder, /out the output.
set -euo pipefail

ZONOS_COMMIT=a50e14117d99181ba7f28047b451ba03ba1a09a9 # the Mac's, too (build-python-wheels.sh)
SHADERC_COMMIT=a990be083b48bd2357fe0c2db553ca92ac125494 # v2026.5, and what its DEPS file names:
GLSLANG_COMMIT=d1af4663be4afac702c852479b233a93272165b9
SPIRV_TOOLS_COMMIT=bae21b0eccf2959ae63addd37723403a30eb1070
SPIRV_HEADERS_COMMIT=fb1379425b16e58dcbdda7be0f8604a7f5cdce78
VULKAN_HEADERS_COMMIT=6802bb4733b63ed5efd3adb308a6c885ef180ea1 # vulkan-sdk-1.4.363.0
VULKAN_LOADER_COMMIT=fa218055ff4948b159f31d43f800c808a13d51df # vulkan-sdk-1.4.363.0
RUST=https://static.rust-lang.org/dist/2026-11-27
RUST_PARTS=(
	"rustc-1.100.1-x86_64-unknown-linux-gnu e8e8f0a79da23a7526aea34f2da59e96ea8f51e4ef5e5a3831f71f41e63a495e"
	"cargo-1.100.1-x86_64-unknown-linux-gnu f0a81f7ea2e3238e85fadb3b9f5bc03111ed368697a04dd350567f6ed836d638"
	"rust-std-1.100.1-x86_64-unknown-linux-gnu 27c6ff8ce7d6a968dc98c74e0c214a92a1e7b61d7c2b027189040bc649a4bdc1"
	"rust-std-1.100.1-x86_64-pc-windows-gnullvm 3bb7db0c0ccd10dd6f4c4f15929d0a0f7552e6972a3957121c3252d69369d3d7"
)

SRC=/work/src TOOLS=/work/tools
ZONOS=$SRC/zonos
JOBS="${JOBS:-$(nproc)}"
STEP="$1"
export CARGO_HOME=/work/cargo GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0='*'

die() { echo "voice-engine: $*" >&2; exit 1; }

# log <cmd...>: runs quietly; on failure shows the end of what it said.
log() {
	"$@" >"/work/$STEP.log" 2>&1 || { tail -60 "/work/$STEP.log" >&2; die "failed: $*"; }
}

# at <folder> <repository> <commit>
at() {
	[[ "$(git -C "$1" rev-parse HEAD 2>/dev/null)" == "$3" ]] && return
	rm -rf "$1" && git init -q "$1"
	git -C "$1" fetch -q --depth 1 "https://github.com/$2" "$3"
	git -C "$1" checkout -q FETCH_HEAD
	[[ "$(git -C "$1" rev-parse HEAD)" == "$3" ]] || die "$2 is not at $3"
}

sources() {
	echo "• sources"
	mkdir -p "$SRC"
	at "$ZONOS" Zyphra/ZONOS3-Mini "$ZONOS_COMMIT"
	# Both at the commits the pinned commit records.
	git -C "$ZONOS" submodule --quiet update --init --force --depth 1 servers/ggml/ggml third_party/zyphra-textnorm
	git -C "$ZONOS" checkout -q -f
	git -C "$ZONOS" apply /src/patches/zonos3.patch
	# ZONOS3-Mini's CMake applies this one with its own patches for ggml.
	cp /src/patches/ggml-*.patch "$ZONOS/servers/ggml/patches/"
	at "$SRC/shaderc" google/shaderc "$SHADERC_COMMIT"
	at "$SRC/shaderc/third_party/glslang" KhronosGroup/glslang "$GLSLANG_COMMIT"
	at "$SRC/shaderc/third_party/spirv-tools" KhronosGroup/SPIRV-Tools "$SPIRV_TOOLS_COMMIT"
	at "$SRC/shaderc/third_party/spirv-headers" KhronosGroup/SPIRV-Headers "$SPIRV_HEADERS_COMMIT"
	at "$SRC/vulkan-headers" KhronosGroup/Vulkan-Headers "$VULKAN_HEADERS_COMMIT"
	at "$SRC/vulkan-loader" KhronosGroup/Vulkan-Loader "$VULKAN_LOADER_COMMIT"
}

tools() {
	mkdir -p "$TOOLS/bin" "$TOOLS/lib"
	local headers
	for headers in vulkan-headers shaderc/third_party/spirv-headers; do
		log cmake -S "$SRC/$headers" -B /work/headers -DCMAKE_INSTALL_PREFIX="$TOOLS" -DSPIRV_HEADERS_ENABLE_TESTS=OFF
		log cmake --install /work/headers
		rm -rf /work/headers
	done
	if [[ ! -x $TOOLS/bin/glslc ]]; then
		echo "• glslc, which compiles the GPU programs"
		log cmake -S "$SRC/shaderc" -B /work/shaderc -DCMAKE_BUILD_TYPE=Release -DSHADERC_SKIP_TESTS=ON -DSHADERC_SKIP_EXAMPLES=ON \
			-DSHADERC_SKIP_COPYRIGHT_CHECK=ON -DSPIRV_SKIP_TESTS=ON -DSPIRV_WERROR=OFF -DCMAKE_EXE_LINKER_FLAGS="-static-libstdc++ -static-libgcc"
		log cmake --build /work/shaderc -j "$JOBS" --target glslc_exe
		cp /work/shaderc/glslc/glslc "$TOOLS/bin/" && strip "$TOOLS/bin/glslc"
		rm -rf /work/shaderc
	fi
	if [[ ! -f $TOOLS/lib/pc-windows-gnullvm.a ]]; then
		echo "• text normaliser (Rust)"
		local part
		mkdir -p /work/rust
		for part in "${RUST_PARTS[@]}"; do
			curl -sSfL --retry 3 -o /work/rust.tar.xz "$RUST/${part% *}.tar.xz"
			echo "${part#* }  /work/rust.tar.xz" | sha256sum -c - >/dev/null || die "checksum mismatch for ${part% *}"
			tar -xJf /work/rust.tar.xz -C /work/rust
			log bash "/work/rust/${part% *}/install.sh" --prefix=/work/rust/sysroot --disable-ldconfig --without=rust-docs,clippy-preview,rustfmt-preview
			rm -rf "/work/rust/${part% *}" /work/rust.tar.xz
		done
		# English only: the app narrates in English, and the other 42 languages are most of the library.
		for target in unknown-linux-gnu pc-windows-gnullvm; do
			(cd "$ZONOS/third_party/zyphra-textnorm" && PATH="/work/rust/sysroot/bin:$PATH" RUSTFLAGS="--remap-path-prefix=/work=." log cargo rustc \
				--release --locked --lib -p zyphra-textnorm --no-default-features --features capi,lang-en --crate-type staticlib \
				--target "x86_64-$target" --target-dir /work/textnorm)
			cp "/work/textnorm/x86_64-$target/release/libzyphra_textnorm.a" "$TOOLS/lib/$target.a"
		done
		rm -rf /work/rust /work/textnorm
	fi
}

ENGINE=(-S /src -DCMAKE_BUILD_TYPE=Release "-DZONOS=$ZONOS" "-DVulkan_GLSLC_EXECUTABLE=$TOOLS/bin/glslc"
	"-DVulkan_INCLUDE_DIR=$TOOLS/include" "-DCMAKE_PREFIX_PATH=$TOOLS" "-DCMAKE_C_FLAGS=-ffile-prefix-map=/work=." "-DCMAKE_CXX_FLAGS=-ffile-prefix-map=/work=. -I$TOOLS/include")

# pack <platform>: /work/<platform>/pack as one archive, the same bytes for the same files.
pack() {
	local dir="/work/$1/pack" z="$ZONOS" l
	l="$dir/LICENSES"
	mkdir -p "$l"
	cp "$z/LICENSE" "$l/zonos3-mini-LICENSE" && cp "$z/NOTICE" "$l/zonos3-mini-NOTICE"
	cp "$z/servers/ggml/ggml/LICENSE" "$l/ggml-LICENSE"
	cp "$z/third_party/zyphra-textnorm/LICENSE" "$l/zyphra-textnorm-LICENSE"
	cp "$z/third_party/zyphra-textnorm/NOTICE" "$l/zyphra-textnorm-NOTICE"
	cp -R "$z/third_party/zyphra-textnorm/licenses" "$l/zyphra-textnorm"
	cp "$z/servers/ggml/vendor/lmdb/LICENSE" "$l/lmdb-LICENSE"
	cp "$z/servers/ggml/vendor/json-schema-validator/LICENSE" "$l/json-schema-validator-LICENSE"
	sed -n '2,/^\*\//p' "$z/servers/ggml/vendor/pocketfft_hdronly.hpp" | sed '$d' >"$l/pocketfft-LICENSE"
	cp /src/NOTICES.txt "$l/"
	[[ "$1" != linux-x64 ]] || cp "$SRC/vulkan-loader/LICENSE.txt" "$l/vulkan-loader-LICENSE"
	find "$dir" -type d -exec chmod 755 {} + && find "$dir" -type f -exec chmod 644 {} +
	chmod 755 "$dir"/voice-engine*
	(cd "$dir" && find . -type f | LC_ALL=C sort | tar -c --no-recursion --owner=0 --group=0 --numeric-owner --mtime=@0 --format=ustar -T - | xz -9e --threads=1 >"/out/$1.tar.xz")
}

linux() {
	echo "• Linux x64"
	if [[ ! -f $TOOLS/lib/libvulkan.so.1 ]]; then
		# Vulkan's loader, so a desktop without the libvulkan1 package still finds its graphics driver.
		log cmake -S "$SRC/vulkan-loader" -B /work/vulkan -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH="$TOOLS" \
			-DBUILD_WSI_XCB_SUPPORT=OFF -DBUILD_WSI_XLIB_SUPPORT=OFF -DBUILD_WSI_XLIB_XRANDR_SUPPORT=OFF -DBUILD_WSI_WAYLAND_SUPPORT=OFF \
			-DCMAKE_INSTALL_PREFIX=/usr -DCMAKE_INSTALL_SYSCONFDIR=/etc -DBUILD_TESTS=OFF
		log cmake --build /work/vulkan -j "$JOBS"
		cp -L /work/vulkan/loader/libvulkan.so.1 "$TOOLS/lib/" && ln -sf libvulkan.so.1 "$TOOLS/lib/libvulkan.so"
	fi
	local static="-static-libstdc++ -static-libgcc"
	log cmake "${ENGINE[@]}" -B /work/linux-x64 "-DTEXTNORM_LIB=$TOOLS/lib/unknown-linux-gnu.a" "-DVulkan_LIBRARY=$TOOLS/lib/libvulkan.so" \
		"-DCMAKE_EXE_LINKER_FLAGS=$static" "-DCMAKE_SHARED_LINKER_FLAGS=$static" "-DCMAKE_MODULE_LINKER_FLAGS=$static" \
		-DCMAKE_BUILD_WITH_INSTALL_RPATH=ON '-DCMAKE_INSTALL_RPATH=$ORIGIN;$ORIGIN/..'
	log cmake --build /work/linux-x64 -j "$JOBS" --target voice-engine
	local dir=/work/linux-x64/pack
	rm -rf "$dir" && mkdir -p "$dir/gpu"
	cp /work/linux-x64/voice-engine "$dir/"
	local lib
	for lib in ggml ggml-base; do cp -L "$(find /work/linux-x64 -name "lib$lib.so.0" | head -1)" "$dir/"; done
	find /work/linux-x64 -name 'libggml-cpu-*.so' -not -path '*/pack/*' -exec cp {} "$dir/" \;
	cp "$(find /work/linux-x64 -name libggml-vulkan.so -not -path '*/pack/*' | head -1)" "$TOOLS/lib/libvulkan.so.1" "$dir/gpu/"
	find "$dir" -type f -exec strip --strip-unneeded {} +
	# Nothing newer than glibc 2.28, and no library a desktop may lack.
	local f need
	while IFS= read -r f; do
		need=$(objdump -p "$f" | awk '/NEEDED/ {print $2}' | grep -v -x -E 'lib(c|m|dl|pthread|rt)\.so\.[0-9]+|ld-linux-x86-64\.so\.2|libggml(-base)?\.so\.0|libvulkan\.so\.1' || true)
		[[ -z "$need" ]] || die "$(basename "$f") needs $need"
	done < <(find "$dir" -type f)
	pack linux-x64
}

windows() {
	echo "• Windows x64"
	local t=x86_64-w64-mingw32
	"$t-dlltool" -d "$SRC/vulkan-loader/loader/vulkan-1.def" -D vulkan-1.dll -l "$TOOLS/lib/libvulkan-1.dll.a"
	# -static: the C++ library goes inside, so there is no Visual C++ redistributable to install.
	local static="-static -s -Wl,--no-insert-timestamp"
	log cmake "${ENGINE[@]}" -B /work/win-x64 -DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=AMD64 "-DCMAKE_C_COMPILER=$t-clang" "-DCMAKE_CXX_COMPILER=$t-clang++" \
		"-DCMAKE_RC_COMPILER=$t-windres" "-DTEXTNORM_LIB=$TOOLS/lib/pc-windows-gnullvm.a" "-DVulkan_LIBRARY=$TOOLS/lib/libvulkan-1.dll.a" \
		"-DGGML_VULKAN_SHADERS_GEN_TOOLCHAIN=/src/host.cmake" \
		"-DCMAKE_EXE_LINKER_FLAGS=$static" "-DCMAKE_SHARED_LINKER_FLAGS=$static" "-DCMAKE_MODULE_LINKER_FLAGS=$static"
	log cmake --build /work/win-x64 -j "$JOBS" --target voice-engine
	local dir=/work/win-x64/pack
	rm -rf "$dir" && mkdir -p "$dir/gpu"
	find /work/win-x64 \( -name 'voice-engine.exe' -o -name 'ggml.dll' -o -name 'ggml-base.dll' -o -name 'ggml-cpu-*.dll' \) -not -path '*/pack/*' -exec cp {} "$dir/" \;
	cp "$(find /work/win-x64 -name ggml-vulkan.dll -not -path '*/pack/*' | head -1)" "$dir/gpu/"
	# Only what Windows 10 has, and vulkan-1.dll from the graphics driver.
	local f need
	while IFS= read -r f; do
		need=$("$t-objdump" -p "$f" | awk '/DLL Name:/ {print tolower($3)}' | grep -v -x -E 'api-ms-win-crt-[a-z0-9-]+\.dll|(kernel32|advapi32|ws2_32|ntdll|bcrypt|bcryptprimitives|userenv|shell32|ole32|api-ms-win-core-synch-l1-2-0)(\.dll)?|ggml(-base)?\.dll|vulkan-1\.dll' || true)
		[[ -z "$need" ]] || die "$(basename "$f") needs $need"
	done < <(find "$dir" -type f)
	pack win-x64
}

sums() {
	(cd /out && for f in linux-x64.tar.xz win-x64.tar.xz; do [[ ! -f $f ]] || echo "$f: sha256 $(sha256sum "$f" | cut -d' ' -f1), bytes $(stat -c %s "$f")"; done)
}

case "$1" in
	sources | tools | sums) "$1" ;;
	linux-x64) linux ;;
	win-x64) windows ;;
	*) die "unknown step $1" ;;
esac
