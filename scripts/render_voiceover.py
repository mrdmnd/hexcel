#!/usr/bin/env python3
"""Render HEXcel's scene-based neural voiceover and timing metadata."""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import wave
from pathlib import Path

import edge_tts
import imageio_ffmpeg


ROOT = Path(__file__).resolve().parents[1]
DEMO_DIR = ROOT / "demo"
AUDIO_DIR = DEMO_DIR / "audio"
TIMELINE_PATH = DEMO_DIR / "timeline.json"
RESOLVED_PATH = DEMO_DIR / "timeline.resolved.json"
VOICEOVER_WAV = DEMO_DIR / "HEXcel-voiceover.wav"
VOICEOVER_MP3 = DEMO_DIR / "HEXcel-voiceover.mp3"
CAPTIONS_PATH = DEMO_DIR / "HEXcel-voiceover.srt"

VOICE = os.environ.get("HEXCEL_VOICE", "en-US-AndrewMultilingualNeural")
RATE = os.environ.get("HEXCEL_VOICE_RATE", "+8%")
PITCH = os.environ.get("HEXCEL_VOICE_PITCH", "+2Hz")
SAMPLE_RATE = 48_000
CHANNELS = 2
SAMPLE_WIDTH = 2
INITIAL_SILENCE = 0.7


def run(*command: str) -> None:
    subprocess.run(command, check=True)


def silence(frame_count: int) -> bytes:
    return b"\0" * frame_count * CHANNELS * SAMPLE_WIDTH


def srt_timestamp(seconds: float) -> str:
    milliseconds = round(seconds * 1000)
    hours, milliseconds = divmod(milliseconds, 3_600_000)
    minutes, milliseconds = divmod(milliseconds, 60_000)
    whole_seconds, milliseconds = divmod(milliseconds, 1000)
    return f"{hours:02}:{minutes:02}:{whole_seconds:02},{milliseconds:03}"


async def render_segments(timeline: list[dict], ffmpeg: str) -> list[Path]:
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    wav_paths: list[Path] = []

    for index, scene in enumerate(timeline, start=1):
        stem = f"{index:02}-{scene['id']}"
        mp3_path = AUDIO_DIR / f"{stem}.mp3"
        wav_path = AUDIO_DIR / f"{stem}.wav"
        print(f"Voicing {index}/{len(timeline)}: {scene['title']}")
        communicate = edge_tts.Communicate(
            scene["narration"],
            VOICE,
            rate=RATE,
            pitch=PITCH,
        )
        await communicate.save(str(mp3_path))
        run(
            ffmpeg,
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(mp3_path),
            "-ar",
            str(SAMPLE_RATE),
            "-ac",
            str(CHANNELS),
            "-c:a",
            "pcm_s16le",
            str(wav_path),
        )
        wav_paths.append(wav_path)

    return wav_paths


def assemble_voiceover(timeline: list[dict], wav_paths: list[Path], ffmpeg: str) -> list[dict]:
    cursor = INITIAL_SILENCE
    resolved: list[dict] = []
    captions: list[str] = []

    with wave.open(str(VOICEOVER_WAV), "wb") as output:
        output.setnchannels(CHANNELS)
        output.setsampwidth(SAMPLE_WIDTH)
        output.setframerate(SAMPLE_RATE)
        output.writeframes(silence(round(INITIAL_SILENCE * SAMPLE_RATE)))

        for index, (scene, wav_path) in enumerate(zip(timeline, wav_paths, strict=True), start=1):
            with wave.open(str(wav_path), "rb") as segment:
                if (
                    segment.getnchannels() != CHANNELS
                    or segment.getsampwidth() != SAMPLE_WIDTH
                    or segment.getframerate() != SAMPLE_RATE
                ):
                    raise RuntimeError(f"Unexpected PCM format in {wav_path}")
                frame_count = segment.getnframes()
                audio = segment.readframes(frame_count)

            duration = frame_count / SAMPLE_RATE
            narration_start = cursor
            narration_end = narration_start + duration
            gap_after = float(scene.get("gap_after", 0.45))
            slot_end = narration_end + gap_after

            output.writeframes(audio)
            output.writeframes(silence(round(gap_after * SAMPLE_RATE)))

            resolved_scene = {
                **scene,
                "index": index,
                "start": round(narration_start, 3),
                "end": round(narration_end, 3),
                "duration": round(duration, 3),
                "slot_end": round(slot_end, 3),
            }
            resolved.append(resolved_scene)
            captions.extend(
                [
                    str(index),
                    f"{srt_timestamp(narration_start)} --> {srt_timestamp(narration_end)}",
                    scene["narration"],
                    "",
                ]
            )
            cursor = slot_end

    RESOLVED_PATH.write_text(json.dumps(resolved, indent=2) + "\n", encoding="utf-8")
    CAPTIONS_PATH.write_text("\n".join(captions), encoding="utf-8")
    run(
        ffmpeg,
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(VOICEOVER_WAV),
        "-c:a",
        "libmp3lame",
        "-b:a",
        "192k",
        str(VOICEOVER_MP3),
    )
    return resolved


async def main() -> None:
    timeline = json.loads(TIMELINE_PATH.read_text(encoding="utf-8"))
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    wav_paths = await render_segments(timeline, ffmpeg)
    resolved = assemble_voiceover(timeline, wav_paths, ffmpeg)
    total_duration = resolved[-1]["slot_end"] if resolved else 0
    print(f"Voiceover ready: {VOICEOVER_MP3}")
    print(f"Duration: {total_duration:.1f}s · Voice: {VOICE} · Rate: {RATE}")


if __name__ == "__main__":
    asyncio.run(main())
