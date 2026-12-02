"""Local demo profiles/groups and full-frame landscape vlog processing."""

from __future__ import annotations

import json
import logging
import math
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.background import BackgroundTask
from demo import create_demo_router

app = FastAPI(title="TimeCapsule LAN demo")
logger = logging.getLogger("uvicorn.error")
MAX_UPLOAD_BYTES = 32 * 1024 * 1024
MAX_DURATION = 3.5  # Allow container/audio rounding around a 3-second recording.

# GitHub Pages hosts the frontend on a different origin than the API. Set
# CORS_ORIGINS to the exact Pages origin in production, for example:
# CORS_ORIGINS=https://beaniewen.github.io
cors_origins = [origin.strip() for origin in os.environ.get("CORS_ORIGINS", "*").split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def require_tools() -> None:
    if not all(shutil.which(tool) for tool in ("ffmpeg", "ffprobe")):
        raise HTTPException(503, "Install FFmpeg on the Mac, then restart the backend.")


def run(command: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(command, check=True, capture_output=True, timeout=30)


def probe(path: Path) -> dict:
    return json.loads(run([
        "ffprobe", "-v", "error", "-show_streams", "-show_format",
        "-of", "json", str(path),
    ]).stdout)


def video_stream(info: dict) -> dict:
    streams = [s for s in info["streams"] if s["codec_type"] == "video"]
    if len(streams) != 1:
        raise HTTPException(422, "Upload a recording with exactly one video stream.")
    return streams[0]


def rotation(stream: dict) -> float:
    for side in stream.get("side_data_list", []):
        if "rotation" in side:
            return float(side["rotation"])
    return float(stream.get("tags", {}).get("rotate", 0))


def duration(info: dict) -> float:
    return float(info["format"]["duration"])


def display_dimensions(stream: dict) -> tuple[int, int]:
    width, height = int(stream["width"]), int(stream["height"])
    if round(rotation(stream) / 90) % 2:
        width, height = height, width
    return width, height


def media_summary(info: dict) -> dict:
    """Log technical stream information without recording captions or filenames."""
    videos = []
    audio = []
    for stream in info.get("streams", []):
        common = {key: stream.get(key) for key in (
            "index", "codec_name", "start_time", "duration", "time_base", "nb_frames",
        )}
        if stream.get("codec_type") == "video":
            videos.append({
                **common,
                "width": stream.get("width"), "height": stream.get("height"),
                "sample_aspect_ratio": stream.get("sample_aspect_ratio"),
                "r_frame_rate": stream.get("r_frame_rate"),
                "avg_frame_rate": stream.get("avg_frame_rate"),
                "rotation": rotation(stream),
                "rotate_tag": stream.get("tags", {}).get("rotate"),
                "display_matrices": [side for side in stream.get("side_data_list", [])
                                     if "rotation" in side or "displaymatrix" in side],
            })
        elif stream.get("codec_type") == "audio":
            audio.append({**common, **{key: stream.get(key) for key in (
                "channels", "channel_layout", "sample_rate",
            )}})
    return {
        "container_duration": info.get("format", {}).get("duration"),
        "container_start_time": info.get("format", {}).get("start_time"),
        "video": videos, "audio": audio,
    }


def validate_output(source_info: dict, result: dict, expected_size: tuple[int, int], job: str) -> None:
    stream = video_stream(result)
    has_audio = any(s["codec_type"] == "audio" for s in source_info["streams"])
    checks = {
        "dimensions": (stream["width"], stream["height"]) == expected_size,
        "rotation": math.isclose(rotation(stream) % 360, 0, abs_tol=0.001),
        "square_pixels": stream.get("sample_aspect_ratio") == "1:1",
        "duration": math.isfinite(duration(result)) and abs(duration(result) - duration(source_info)) <= 0.15,
        "audio_preserved": not has_audio or any(s["codec_type"] == "audio" for s in result["streams"]),
    }
    diagnostics = {
        "job": job, "failed_checks": [name for name, passed in checks.items() if not passed],
        "checks": checks, "expected_dimensions": list(expected_size),
        "duration_delta_seconds": duration(result) - duration(source_info),
        "input": media_summary(source_info), "output": media_summary(result),
    }
    if not all(checks.values()):
        logger.error("Vlog output validation failed: %s", json.dumps(diagnostics))
        raise HTTPException(500, "The rotated video failed validation. Please retake the clip.")
    logger.info("Vlog output validated: %s", json.dumps(diagnostics))


def packet_summary(path: Path) -> dict:
    packets = json.loads(run([
        "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_packets",
        "-show_entries", "packet=pts_time,dts_time,duration_time", "-of", "json", str(path),
    ]).stdout)["packets"]
    return {
        "count": len(packets), "first_decode_packets": packets[:3],
        "last_decode_packets": packets[-3:],
        "longest_duration_packet": max(packets, key=lambda p: float(p.get("duration_time", 0)), default=None),
    }


def validate_source(info: dict) -> tuple[int, int]:
    stream = video_stream(info)
    angle = rotation(stream)
    if not math.isfinite(angle) or not math.isclose(angle / 90, round(angle / 90), abs_tol=0.001):
        raise HTTPException(422, "This recording has an unsupported orientation.")
    width, height = display_dimensions(stream)
    landscape_width, landscape_height = max(width, height), min(width, height)
    if (
        landscape_height <= 0 or landscape_width * 9 != landscape_height * 16
        or width % 2 or height % 2
    ):
        raise HTTPException(422, "This recording has an unsupported aspect ratio. Please use 16:9 video quality.")
    if stream.get("sample_aspect_ratio", "1:1") not in ("1:1", "N/A"):
        raise HTTPException(422, "This recording has an unsupported pixel shape.")
    if width * height > 3840 * 2160:
        raise HTTPException(422, "The recording resolution is too large.")
    length = duration(info)
    if not math.isfinite(length) or not 0 < length <= MAX_DURATION:
        raise HTTPException(422, "Upload a 3-second vlog recording.")
    return landscape_width, landscape_height


def rotate(source: Path, destination: Path) -> None:
    source_info = probe(source)
    job = source.parent.name
    logger.info("Vlog input: %s", json.dumps({"job": job, "input": media_summary(source_info)}))
    try:
        expected_size = validate_source(source_info)
    except HTTPException as error:
        logger.error("Vlog input validation failed: %s", json.dumps({
            "job": job, "reason": error.detail, "input": media_summary(source_info),
        }))
        raise
    # FFmpeg honors the input display matrix (autorotate is enabled by default).
    # Already-landscape recordings need no extra turn; portrait recordings keep
    # the requested 90-degree counterclockwise conversion to full-frame 16:9.
    display_width, display_height = display_dimensions(video_stream(source_info))
    extra_ccw_turn = display_width < display_height
    video_filter = "transpose=cclock,setsar=1" if extra_ccw_turn else "setsar=1"
    logger.info("Vlog orientation plan: %s", json.dumps({
        "job": job, "display_dimensions": [display_width, display_height],
        "extra_counterclockwise_turn": extra_ccw_turn,
        "expected_dimensions": list(expected_size), "video_filter": video_filter,
    }))
    # No scale, crop, pad, or frame-rate conversion is applied. Preserve the
    # demuxer time base so variable-rate iPhone presentation timestamps survive.
    # Encode without B-frames: some iPhone HEVC files pad the final DECODE sample
    # well beyond the movie's edit-list duration. That sample can be an earlier
    # PRESENTATION frame. Reordering it into the final output packet preserves
    # its bogus duration and extends the MP4. Presentation-order output lets the
    # muxer derive sample durations from successive timestamps, retaining every
    # frame without copying that padded decode tail into the new movie. Bound
    # each packet's hold duration to the source movie's presentation endpoint as
    # well, including when its final presentation sample has a padded duration.
    # setts changes duration metadata only: no PTS, DTS, or frame payload changes.
    packet_duration = f"setts=duration=min(DURATION\\,{duration(source_info):.9f}/TB-PTS)"
    run([
        "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-i", str(source), "-map", "0:v:0", "-map", "0:a:0?",
        "-vf", video_filter, "-c:v", "libx264",
        "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-bf:v", "0", "-enc_time_base:v", "demux",
        "-threads", "2", "-fps_mode:v", "passthrough", "-c:a", "aac", "-b:a", "128k",
        "-bsf:v", packet_duration,
        "-map_metadata", "-1", "-metadata:s:v:0", "rotate=0",
        "-movflags", "+faststart", str(destination),
    ])
    result = probe(destination)
    try:
        validate_output(source_info, result, expected_size, job)
    except HTTPException:
        try:
            logger.error("Vlog packet timing: %s", json.dumps({
                "job": job, "input": packet_summary(source), "output": packet_summary(destination),
            }))
        except (subprocess.SubprocessError, ValueError, KeyError, TypeError):
            logger.exception("Unable to inspect packet timing for %s", job)
        raise


@app.get("/health")
def health() -> dict:
    require_tools()
    return {"status": "ok"}


@app.post("/rotate")
def rotate_upload(file: UploadFile) -> FileResponse:
    require_tools()
    folder = Path(tempfile.mkdtemp(prefix="timecapsule-"))
    try:
        source, output = folder / "input", folder / "rotated.mp4"
        total = 0
        with source.open("wb") as target:
            while chunk := file.file.read(1024 * 1024):
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(413, "The recording exceeds the 32 MB limit.")
                target.write(chunk)
        if total == 0:
            raise HTTPException(422, "The recording is empty.")
        rotate(source, output)
        return FileResponse(
            output, media_type="video/mp4", filename="rotated.mp4",
            headers={"Cache-Control": "no-store"},
            background=BackgroundTask(shutil.rmtree, folder, ignore_errors=True),
        )
    except HTTPException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    except subprocess.TimeoutExpired:
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(504, "Video processing timed out. Please try again.")
    except subprocess.CalledProcessError:
        shutil.rmtree(folder, ignore_errors=True)
        logger.exception("FFmpeg/FFprobe could not process the recording")
        raise HTTPException(422, "Unable to process this recording. Please retake the clip.")
    except (ValueError, KeyError, TypeError):
        shutil.rmtree(folder, ignore_errors=True)
        raise HTTPException(422, "The recording has invalid video information.")
    except Exception:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    finally:
        file.file.close()


def validate_shared_video(path: Path) -> None:
    require_tools()
    try:
        info = probe(path)
        validate_source(info)
        stream = video_stream(info)
        if "mp4" not in info["format"].get("format_name", "") or stream.get("codec_name") != "h264" or not math.isclose(rotation(stream) % 360, 0, abs_tol=0.001) or stream["width"] * 9 != stream["height"] * 16:
            raise HTTPException(422, "Prepare a physically horizontal 16:9 MP4 before saving.")
    except (subprocess.CalledProcessError, ValueError, KeyError, TypeError):
        raise HTTPException(422, "This recording is not a valid vlog video.")


app.include_router(create_demo_router(
    Path(os.environ.get("TIMECAPSULE_DATA_DIR", str(Path(__file__).parent / "data"))),
    validate_shared_video,
))
