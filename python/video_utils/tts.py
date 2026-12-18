"""One entry point for narration: the narrator (Phonon 31m as Preston, tts_phonon), paced to 150 words a minute.

    from video_utils.tts import generate_and_save
    timing = generate_and_save(SCENES, AUDIO_DIR, model_dir=..., voice_file=..., whisper_model=...)              # full video
    timing = generate_and_save(SCENES, AUDIO_DIR, short=True, model_dir=..., voice_file=..., whisper_model=...)  # short

The narration lands near 150 words a minute through Phonon's own rate (duration_delta), which keeps its intonation;
video_utils.pace stretches only what still misses by over 8 %.
"""


def generate_and_save(scenes: dict, audio_dir, short: bool = False, **kw) -> dict:
    """Narrate (tts_phonon.generate_and_save, which takes `kw`), then pace what's left (video_utils.pace)."""
    from video_utils import tts_phonon
    from video_utils.pace import apply_pace
    return apply_pace(tts_phonon.generate_and_save(scenes, audio_dir, short, **kw), audio_dir)
