// voice-engine: ZONOS3-Mini for Windows and Linux, as a child process that talks over its pipes.
//
//   voice-engine version                     starts and stops, without a graphics driver
//   voice-engine devices                     the GPUs it can use, best first, as one JSON line
//   voice-engine embed ENCODER CLIP.wav      a voice's fingerprint, as one JSON line
//   voice-engine speak MODELS DEVICE         speaks what stdin asks for (below) until stdin closes
//   voice-engine check [MODELS] [DEVICE]     compares the GPU with the processor and times both
//
// MODELS is the folder with backbone-ptq.gguf and zac-keep2.gguf; DEVICE is a name from `devices`, or cpu.
//
// speak: stdin takes one JSON object a line. The first is {"embedding": [...], "conditions": {"loudness": -18, ...}};
// once the model is loaded it answers {"ready": true}. Each later {"id", "text", "seed"} is answered, in any order,
// by {"id", "samples"} and that many float32 samples (44.1 kHz mono), or by {"id", "error"}.
#include "backend-device.h"
#include "json.hpp"
#include "server/generate.h"
#include "server/http.h"
#include "server/projects.h"
#include "server/scheduler.h"
#include "server/state.h"
#include "spk-encoder.h"
#include "voice.h"
#include "wav.h"
#include "zac.h"
#include "zonos3.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#else
#include <unistd.h>
#endif

using json = nlohmann::json;
using Clock = std::chrono::steady_clock;

static double since(Clock::time_point t) { return std::chrono::duration<double>(Clock::now() - t).count(); }

// What we print goes to the real stdout; anything a library prints there goes to stderr instead.
static FILE * claim_stdout() {
    fflush(stdout);
#ifdef _WIN32
    const int fd = _dup(1);
    _dup2(2, 1);
    _setmode(fd, _O_BINARY);
    return _fdopen(fd, "wb");
#else
    const int fd = dup(1);
    dup2(2, 1);
    return fdopen(fd, "wb");
#endif
}
static FILE * out;
static void print(const json & j) {
    const std::string line = j.dump() + "\n";
    fwrite(line.data(), 1, line.size(), out);
    fflush(out);
}

// The physical cores of most computers; more threads than that slow ggml down.
static int cpu_threads() {
    const int logical = std::max(1u, std::thread::hardware_concurrency());
    return std::clamp(logical / 2, std::min(logical, 4), 8);
}

struct Gpu {
    std::string id, name, driver;
    bool integrated;
    size_t memory;
};

// Cards before built-in graphics, then by memory.
static std::vector<Gpu> gpus() {
    std::vector<Gpu> found;
    for (size_t i = 0; i < ggml_backend_dev_count(); ++i) {
        ggml_backend_dev_t dev = ggml_backend_dev_get(i);
        if (!zonos3_backend_is_gpu(dev)) continue;
        ggml_backend_dev_props props;
        ggml_backend_dev_get_props(dev, &props);
        auto driver = (const char * (*) (ggml_backend_dev_t)) ggml_backend_reg_get_proc_address(
            ggml_backend_dev_backend_reg(dev), "voice_engine_driver");
        found.push_back({props.name, props.description, driver ? driver(dev) : "", props.type == GGML_BACKEND_DEVICE_TYPE_IGPU,
                         props.memory_total});
    }
    std::stable_sort(found.begin(), found.end(), [](const Gpu & a, const Gpu & b) {
        return a.integrated != b.integrated ? b.integrated : a.memory > b.memory;
    });
    return found;
}

static int devices() {
    json list = json::array();
    for (const Gpu & g : gpus()) list.push_back({{"id", g.id}, {"name", g.name}, {"driver", g.driver}, {"integrated", g.integrated}, {"memory", g.memory}});
    print(list);
    return 0;
}

// Mono 16-bit PCM at 44.1 kHz, as the app converts every clip.
static std::vector<float> read_wav(const std::string & path) {
    std::ifstream f(path, std::ios::binary);
    std::string bytes((std::istreambuf_iterator<char>(f)), {});
    auto u32 = [&](size_t at) { uint32_t v; memcpy(&v, bytes.data() + at, 4); return v; };
    auto u16 = [&](size_t at) { uint16_t v; memcpy(&v, bytes.data() + at, 2); return v; };
    if (bytes.size() < 12 || bytes.compare(0, 4, "RIFF") || bytes.compare(8, 4, "WAVE")) throw std::runtime_error("not a WAV file");
    bool format = false;
    for (size_t at = 12; at + 8 <= bytes.size();) {
        const size_t size = u32(at + 4), body = at + 8;
        if (!bytes.compare(at, 4, "fmt ") && body + 16 <= bytes.size()) {
            format = u16(body) == 1 && u16(body + 2) == 1 && u32(body + 4) == 44100 && u16(body + 14) == 16;
        } else if (!bytes.compare(at, 4, "data")) {
            if (!format) break;
            std::vector<float> pcm(std::min(size, bytes.size() - body) / 2);
            for (size_t i = 0; i < pcm.size(); ++i) pcm[i] = (int16_t) u16(body + 2 * i) / 32768.0f;
            return pcm;
        }
        at = body + size + (size & 1);
    }
    throw std::runtime_error("the clip must be a mono 16-bit WAV at 44.1 kHz");
}

// Always on the processor: it gives the Mac's numbers to six digits, and a GPU's rounding can move a voice a little.
static int embed(const std::string & encoder, const std::string & clip) {
    const std::vector<float> pcm = read_wav(clip);
    spk_model model;
    std::vector<float> embedding;
    if (!spk_load(model, encoder.c_str(), false) || !spk_embed(model, pcm.data(), (int64_t) pcm.size(), 44100, embedding))
        throw std::runtime_error("couldn't make the voice's fingerprint");
    print(embedding);
    return 0;
}

static void load_backbone(zonos3_model & model, const std::string & models, const std::string & device) {
    zonos3_gpu_choice() = device;
    const bool gpu = device != "cpu";
    if (!zonos3_model_load(model, (models + "/backbone-ptq.gguf").c_str(), gpu) || model.is_gpu != gpu)
        throw std::runtime_error("couldn't load the voice model on " + device);
    if (!gpu) zonos3_cpu_set_n_threads(model.backend, cpu_threads());
}

// ---- speak

static int speak(const std::string & models, const std::string & device) {
    std::string line;
    if (!std::getline(std::cin, line)) return 0;
    const json voice = json::parse(line);

    // Never freed: the process ends with _Exit.
    zs::ServerState & s = *new zs::ServerState;
    s.use_gpu = device != "cpu";
    s.batch_slots = 2; // the narration asks for the next sentence while it checks this one
    s.zac_threads = 1;
    load_backbone(s.model, models, device);
    std::string err;
    if (!zs::configure_silence_prefill(s, err) || !zs::configure_frame_budget(s, err) ||
        !zs::load_decoder(s, models + "/zac-keep2.gguf", s.use_gpu, err))
        throw std::runtime_error(err);
    zs::Speaker speaker;
    speaker.id = "voice";
    speaker.source_type = "embedding";
    speaker.embedding = voice.at("embedding").get<std::vector<float>>();
    if (speaker.embedding.size() != s.model.hp.speaker_dim) throw std::runtime_error("the voice's fingerprint has the wrong length");
    s.sessions["pipe"]["voice"] = speaker;
    zs::start_scheduler(s);
    if (s.worker_failed) throw std::runtime_error("the voice model didn't start");
    print({{"ready", true}});

    static std::mutex printing;
    while (std::getline(std::cin, line)) {
        std::thread([&s, &voice, line] {
            json reply;
            std::vector<float> pcm;
            try {
                const json ask = json::parse(line);
                reply["id"] = ask.at("id");
                json body = {{"text", ask.at("text")}, {"seed", ask.at("seed")}, {"stream", false}, {"speaker_mode", "embedding"},
                             {"speaker_embedding_id", "voice"}};
                if (voice.contains("conditions")) body["condition_values"] = voice["conditions"];
                auto job = zs::make_job(s, zs::plan_generate(s, body, "pipe"));
                zs::submit_job(s, job);
                std::unique_lock<std::mutex> lock(job->m);
                job->cv.wait(lock, [&] { return job->finished; });
                if (job->failed) throw std::runtime_error("generation failed");
                for (const auto & block : job->pcm) pcm.insert(pcm.end(), block.begin(), block.end());
                reply["samples"] = pcm.size();
            } catch (const zs::HttpError & e) {
                reply["error"] = e.body.value("detail", std::string("bad request"));
                pcm.clear();
            } catch (const std::exception & e) {
                reply["error"] = e.what();
                pcm.clear();
            }
            std::lock_guard<std::mutex> lock(printing);
            print(reply);
            fwrite(pcm.data(), sizeof(float), pcm.size(), out);
            fflush(out);
        }).detach();
    }
    // stdin closed: the app stopped or is gone.
    std::_Exit(0);
}

// ---- check

struct Take {
    std::vector<int32_t> codes, ids; // [rows, codebooks] and the whole sequence with the prompt, [rows, codebooks + 1]
    std::vector<float> logits;       // of the prompt's last row, then of every step
    std::vector<float> audio;
    int prompt_rows = 0, rows = 0;
    double speed = 0; // seconds of speech made in a second
};

static double alike(const float * a, const float * b, size_t n) {
    double ab = 0, aa = 0, bb = 0;
    for (size_t i = 0; i < n; ++i) ab += (double) a[i] * b[i], aa += (double) a[i] * a[i], bb += (double) b[i] * b[i];
    const double c = ab / std::sqrt(aa * bb);
    return std::isfinite(c) ? c : 0;
}

// Speaks the test sentence and times it, the first time not counted (drivers compile the GPU programs then).
static Take say(const zonos3_model & model, const zac_model & decoder, const zonos3_prompt & prompt, int max_rows, int times) {
    Take t;
    zonos3_sampling sampling;
    sampling.seed = 1;
    zonos3_generate_features keep;
    for (int i = 0; i < times; ++i) {
        t = Take();
        keep.step_logits = &t.logits;
        int eos = -1;
        const auto started = Clock::now();
        t.rows = zonos3_generate(model, prompt, max_rows, sampling, 1.0f, t.codes, eos, true, &t.ids, {}, nullptr, &keep);
        const int ncb = (int) model.hp.n_codebooks;
        if (t.rows <= ncb || !zac_decode(decoder, t.codes.data(), t.rows, ncb, -1, t.audio)) throw std::runtime_error("couldn't speak the test sentence");
        t.speed = t.audio.size() / 44100.0 / since(started);
    }
    t.prompt_rows = prompt.n_rows;
    return t;
}

struct Result {
    double speed = 0, cpu_speed = 0, logits = 0, audio = 0;
    bool ok = false;
};

// The same numbers as the processor's, step by step for the model and sample by sample for the sound.
static Result compare(const std::string & models, const std::string & device, const std::string & wav) {
    Result r;
    Take gpu;
    zonos3_prompt prompt;
    {
        zonos3_model model;
        load_backbone(model, models, device);
        zac_model decoder;
        if (!zac_load(decoder, (models + "/zac-keep2.gguf").c_str(), true) || !decoder.is_gpu) throw std::runtime_error("couldn't load the decoder on " + device);
        zonos3_prompt_options opt;
        opt.speaker_embedding = TEST_VOICE;
        if (!zonos3_build_prompt(model, TEST_SENTENCE, opt, prompt)) throw std::runtime_error("couldn't read the test sentence");
        gpu = say(model, decoder, prompt, 150, 2);
        r.speed = gpu.speed;
        zac_free(decoder);
        zonos3_model_free(model);
    }
    if (!wav.empty()) wav_pcm16_write(wav.c_str(), gpu.audio, 44100);

    zonos3_model model;
    load_backbone(model, models, "cpu");
    zac_model decoder;
    if (!zac_load(decoder, (models + "/zac-keep2.gguf").c_str(), false)) throw std::runtime_error("couldn't load the decoder");
    const int ncb = (int) model.hp.n_codebooks;
    const size_t row = (size_t) model.hp.audio_vocab * ncb;
    std::vector<float> ids(gpu.ids.begin(), gpu.ids.end()), logits, audio;
    if (!zonos3_logits(model, ids.data(), (int) ids.size() / (ncb + 1), prompt.cond, logits) ||
        !zac_decode(decoder, gpu.codes.data(), gpu.rows, ncb, -1, audio))
        throw std::runtime_error("couldn't speak the test sentence on the processor");
    const size_t steps = std::min(gpu.logits.size() / row, logits.size() / row - (gpu.prompt_rows - 1));
    for (size_t i = 0; i < steps; ++i) r.logits += alike(&gpu.logits[i * row], &logits[(gpu.prompt_rows - 1 + i) * row], row) / steps;
    if (audio.size() == gpu.audio.size()) r.audio = alike(audio.data(), gpu.audio.data(), audio.size());
    r.cpu_speed = say(model, decoder, prompt, 30, 1).speed;
    r.ok = r.logits >= MIN_LOGITS && r.audio >= MIN_AUDIO;
    return r;
}

static int check(std::vector<std::string> args) {
    const bool as_json = !args.empty() && args[0] == "--json";
    if (as_json) args.erase(args.begin());
    const std::string models = args.size() > 0 ? args[0] : default_models();
    std::vector<Gpu> list = gpus();
    if (args.size() > 1) list.erase(std::remove_if(list.begin(), list.end(), [&](const Gpu & g) { return g.id != args[1]; }), list.end());
    if (list.empty()) {
        if (as_json) print({{"ok", false}, {"error", "no such GPU"}});
        else fprintf(out, "FAIL  no graphics card with a Vulkan 1.2 driver was found\n");
        return 1;
    }
    bool all = true;
    for (const Gpu & g : list) {
        if (!as_json) fprintf(out, "%s: %s%s, %s, %.1f GB\n", g.id.c_str(), g.name.c_str(), g.integrated ? " (built in)" : "", g.driver.c_str(), g.memory / 1e9), fflush(out);
        Result r;
        std::string error;
        try {
            const std::string wav = as_json ? "" : "voice-check-" + g.id + ".wav";
            r = compare(models, g.id, wav);
            if (!as_json) fprintf(out, "  speed   %.1fx real time (the processor alone: %.1fx)\n  matches the processor   model %.4f, sound %.4f\n  listen to %s\n", r.speed, r.cpu_speed, r.logits, r.audio, wav.c_str());
        } catch (const std::exception & e) {
            error = e.what();
        }
        if (as_json) print({{"ok", r.ok}, {"speed", r.speed}, {"cpuSpeed", r.cpu_speed}, {"logits", r.logits}, {"audio", r.audio}, {"error", error}});
        else fprintf(out, "%s%s%s\n", r.ok ? "PASS" : "FAIL", error.empty() ? "" : "  ", error.c_str()), fflush(out);
        all = all && r.ok;
    }
    return all ? 0 : 1;
}

int main(int argc, char ** argv) {
    out = claim_stdout();
    const std::vector<std::string> args(argv + 1, argv + argc);
    const std::string what = args.empty() ? "" : args[0];
    // The decoder and the speaker encoder read their thread counts here.
    const std::string threads = std::to_string(cpu_threads());
    for (const char * name : {"ZAC_THREADS", "SPK_THREADS"}) set_env(name, threads);
    // Every GPU runs the same plain shaders. ggml's faster ones for newer cards round more than this model stands:
    // with cooperative matrices (Mesa 26.3's lavapipe) it spoke gibberish. VOICE_ENGINE_FAST=1 tries them.
    if (!getenv("VOICE_ENGINE_FAST"))
        for (const char * name : {"COOPMAT", "COOPMAT2", "COOPMAT2_DECODE_VECTOR", "INTEGER_DOT_PRODUCT", "BFLOAT16", "DOT2"})
            set_env((std::string("GGML_VK_DISABLE_") + name).c_str(), "1");
    int code = 2;
    try {
        // The Vulkan library sits in its own folder and is loaded only to use a GPU, so a driver that crashes can't
        // take the processor down with it.
        ggml_backend_load_all_from_path(exe_dir().string().c_str());
        if (what == "devices" || what == "check" || (what == "speak" && args.back() != "cpu"))
            ggml_backend_load_all_from_path((exe_dir() / "gpu").string().c_str());
        if (what == "devices") code = devices();
        else if (what == "embed" && args.size() == 3) code = embed(args[1], args[2]);
        else if (what == "speak" && args.size() == 3) code = speak(args[1], args[2]);
        else if (what == "check") code = check({args.begin() + 1, args.end()});
        else if (what == "version") code = ggml_backend_dev_by_type(GGML_BACKEND_DEVICE_TYPE_CPU) ? (print({{"cpu", true}}), 0) : 1;
        else fprintf(stderr, "usage: voice-engine devices | embed ENCODER CLIP.wav | speak MODELS DEVICE | check [MODELS] [DEVICE]\n");
    } catch (const zs::HttpError & e) {
        fprintf(stderr, "voice-engine: %s\n", e.body.dump().c_str());
        code = 1;
    } catch (const std::exception & e) {
        fprintf(stderr, "voice-engine: %s\n", e.what());
        code = 1;
    }
    fflush(out);
    // Some drivers crash while a process unloads them; the work is done by now.
    std::_Exit(code);
}
