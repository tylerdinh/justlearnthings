# The voice engine: main.cpp on top of ZONOS3-Mini's own C++ engine. Built by ../build-voice-engine.sh.
#   ZONOS  the patched ZONOS3-Mini checkout
cmake_minimum_required(VERSION 3.25)
project(voice-engine C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# No -march=native: every CPU variant is its own library, and ggml loads the best one that runs here. The Vulkan
# library is loaded the same way, so a computer without Vulkan still starts.
set(BUILD_SHARED_LIBS ON)
set(GGML_BACKEND_DL ON)
set(GGML_NATIVE OFF)
set(GGML_CPU_ALL_VARIANTS ON)
set(GGML_VULKAN ON)
set(GGML_OPENMP OFF) # ggml's own threads: nothing to install
set(BUILD_TESTING OFF)

add_subdirectory(${ZONOS}/servers/ggml zonos EXCLUDE_FROM_ALL)

add_executable(voice-engine main.cpp)
target_link_libraries(voice-engine PRIVATE zonos3-server-core)
if (WIN32)
    target_sources(voice-engine PRIVATE windows.rc)
endif()
