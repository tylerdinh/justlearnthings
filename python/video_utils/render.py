"""Renders scenes of a scene file to MP4s in one process, so the GPU starts once for all of them.

    python render.py <scene file> <out dir> [--size WxH] [--fps N] [--preset P] Scene [Scene ...]

Prints one JSON line per scene, {"scene", "ok", "error"?}, the error with the scene file's lines it
went through; a failed scene doesn't stop the others.
Exits 1 if any failed.
"""
import argparse
import json
import sys
import traceback
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("out_dir")
    ap.add_argument("scenes", nargs="+")
    ap.add_argument("--size", help="WxH, over the scene file's own")
    ap.add_argument("--fps", type=int, help="over the scene file's own")
    ap.add_argument("--preset", default="veryfast", help="x264's encoding preset")
    args = ap.parse_args()

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from manimgx import config
    from video_utils.validate_scenes import load_scenes

    file = str(Path(args.file).resolve())
    scenes = load_scenes(args.file)  # runs the file, whose vertical() sets a short's size
    if args.size:
        config.pixel_width, config.pixel_height = (int(n) for n in args.size.split("x"))
    if args.fps:
        config.frame_rate = args.fps
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    failed = False
    for name in args.scenes:
        try:
            if name not in scenes:
                raise KeyError(f"no scene named {name} in {Path(args.file).name}")
            scenes[name]().render(out / f"{name}.mp4", preset=args.preset)
            print(json.dumps({"scene": name, "ok": True}), flush=True)
        except Exception as e:
            failed = True
            traceback.print_exc()
            lines = [f"line {f.lineno} in {f.name}: {(f.line or '').strip()}"
                     for f in traceback.extract_tb(e.__traceback__) if f.filename == file]
            print(json.dumps({"scene": name, "ok": False, "error": "\n".join([f"{type(e).__name__}: {e}", *lines])}), flush=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
