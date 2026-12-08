// What main.cpp needs of the system, and what `check` says.
#pragma once

#include "exe-path.h"

#include <cstdlib>
#include <filesystem>
#include <string>

inline void set_env(const char * name, const std::string & value) {
#ifdef _WIN32
    _putenv_s(name, value.c_str());
#else
    setenv(name, value.c_str(), 1);
#endif
}

inline std::filesystem::path exe_dir() { return zonos3_exe_dir(); }
// The models where the app installs them, beside this folder.
inline std::string default_models() { return (exe_dir() / ".." / "zonos").lexically_normal().string(); }

inline const char * TEST_SENTENCE = "The quick brown fox jumps over the lazy dog, then rests in the shade until noon.";
// A working GPU rounds a little differently from the processor; a broken one gives nothing like it.
inline constexpr double MIN_LOGITS = 0.98, MIN_AUDIO = 0.95;
// ZONOS3-Mini's own sample voice, assets/default_voices/AmericanFemale (MIT).
inline constexpr float TEST_VOICE[192] = {
    -0.1879f, 0.2324f, 0.1369f, 0.1021f, -0.1138f, -0.1089f, -0.0460f, 0.3820f, -0.7159f, -0.1168f, 0.3889f, -0.0555f,
    -0.2073f, 0.1525f, 0.5587f, 0.0038f, 0.1805f, 0.3724f, -0.3417f, 0.2445f, -0.1490f, 0.1538f, -0.3922f, 0.4316f,
    -0.1188f, 0.1071f, -0.0711f, 0.6245f, -0.3501f, -0.1430f, 0.1581f, 0.3980f, 0.0363f, -0.6194f, 0.4235f, 0.1204f,
    0.0759f, 0.2566f, -0.1686f, -0.4421f, 0.0947f, -0.0010f, 0.2200f, -0.0592f, 0.2753f, 0.4218f, -0.0929f, -0.0276f,
    0.0788f, -0.2467f, 0.0708f, 0.4633f, 0.4794f, -0.1441f, -0.5469f, 0.0106f, 0.0430f, 0.3286f, 0.3576f, 0.0329f,
    -0.7856f, -0.1218f, -0.3593f, 0.1667f, -0.4176f, 0.1504f, 0.2221f, 0.0909f, -0.4293f, 0.3928f, -0.2317f, -0.0046f,
    0.7666f, 0.3507f, 0.1952f, -0.1876f, -0.6434f, 0.2701f, -0.0949f, -0.2561f, -0.2875f, 0.0731f, -0.2080f, -0.3317f,
    -0.0869f, 0.2565f, 0.3976f, 0.0317f, -0.4341f, -0.4438f, 0.7132f, -0.1237f, -0.6164f, -0.2915f, 0.5378f, 0.0032f,
    0.3557f, -0.0124f, 0.4079f, -0.4712f, -0.5569f, -0.0615f, -0.0348f, 0.2341f, -0.2083f, 0.2637f, -0.2947f, 0.2410f,
    -0.2208f, -0.1541f, -0.1695f, -0.4154f, -0.0887f, -0.0074f, 0.1422f, 0.3929f, -0.0420f, 0.1881f, 0.2347f, -0.0839f,
    0.4076f, 0.3782f, -0.1696f, 0.3183f, -0.1501f, -0.1600f, 0.1479f, 0.0566f, -0.0249f, 0.4612f, 0.0401f, 0.0426f,
    0.3092f, -0.0789f, 0.1069f, -0.5622f, -0.3594f, 0.0557f, -0.3279f, -0.3963f, -0.1859f, -0.1276f, 0.2411f, -0.0139f,
    0.0589f, 0.0727f, -0.0037f, 0.2534f, -0.3929f, -0.0939f, 0.0017f, 0.0845f, -0.0954f, -0.0623f, 0.0638f, -0.2161f,
    -0.0267f, -0.0513f, 0.3131f, 0.0633f, -0.1495f, 0.1464f, 0.1641f, -0.2924f, 0.2701f, -0.1466f, 0.1894f, 1.0089f,
    0.2270f, 0.5909f, -0.1394f, 0.4680f, -0.1437f, 0.2971f, 0.5316f, -0.1267f, 0.0010f, 0.0519f, 0.5588f, -0.2864f,
    -0.2596f, 0.7039f, 0.1107f, 0.4767f, 0.2569f, 0.2502f, -0.3745f, 0.0805f, -0.1431f, -0.2126f, 0.1328f, 0.2350f,
};
