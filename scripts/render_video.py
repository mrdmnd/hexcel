#!/usr/bin/env python3
"""Combine the scripted browser capture, narration, and subtitle track."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import imageio_ffmpeg


ROOT = Path(__file__).resolve().parents[1]
DEMO_DIR = ROOT / "demo"
BUILD_DIR = DEMO_DIR / "build"
VIDEO_INPUT = BUILD_DIR / "HEXcel-demo-silent.webm"
AUDIO_INPUT = DEMO_DIR / "HEXcel-voiceover.wav"
CAPTIONS_INPUT = DEMO_DIR / "HEXcel-voiceover.srt"
TIMELINE_INPUT = DEMO_DIR / "timeline.resolved.json"
VIDEO_OUTPUT = DEMO_DIR / "HEXcel-demo.mp4"
POSTER_OUTPUT = DEMO_DIR / "HEXcel-demo-poster.png"


def run(*command: str) -> None:
    subprocess.run(command, check=True)


def main() -> None:
    timeline = json.loads(TIMELINE_INPUT.read_text(encoding="utf-8"))
    if not timeline:
        raise RuntimeError("Resolved timeline is empty")
    for source in (VIDEO_INPUT, AUDIO_INPUT, CAPTIONS_INPUT):
        if not source.exists():
            raise FileNotFoundError(source)

    duration = float(timeline[-1]["slot_end"])
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    run(
        ffmpeg,
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(VIDEO_INPUT),
        "-i",
        str(AUDIO_INPUT),
        "-i",
        str(CAPTIONS_INPUT),
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-map",
        "2:s:0",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-r",
        "30",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-af",
        "loudnorm=I=-16:LRA=7:TP=-1.5",
        "-c:s",
        "mov_text",
        "-metadata",
        "title=HEXcel — The Spreadsheet With More Edge Cases",
        "-metadata",
        "comment=A gag software demo; not affiliated with Hex Technologies, Inc.",
        "-metadata:s:s:0",
        "language=eng",
        "-t",
        f"{duration:.3f}",
        "-movflags",
        "+faststart",
        str(VIDEO_OUTPUT),
    )
    run(
        ffmpeg,
        "-y",
        "-loglevel",
        "error",
        "-ss",
        "2.5",
        "-i",
        str(VIDEO_OUTPUT),
        "-frames:v",
        "1",
        str(POSTER_OUTPUT),
    )
    run(
        ffmpeg,
        "-v",
        "error",
        "-i",
        str(VIDEO_OUTPUT),
        "-f",
        "null",
        "-",
    )
    size_mb = VIDEO_OUTPUT.stat().st_size / (1024 * 1024)
    print(f"Final demo ready: {VIDEO_OUTPUT}")
    print(f"Duration: {duration:.1f}s · Size: {size_mb:.1f} MB · Captions: embedded")


if __name__ == "__main__":
    main()
