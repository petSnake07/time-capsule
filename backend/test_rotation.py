"""Integration tests using real FFmpeg frames, audio, and iPhone-like metadata."""

from pathlib import Path
from fractions import Fraction
import json
from copy import deepcopy
import shutil
import struct
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from fastapi.testclient import TestClient

from fastapi import FastAPI, HTTPException
from demo import create_demo_router
from main import app, probe, rotation, validate_output, validate_shared_video, video_stream


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Install FFmpeg first")
class RotationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder = tempfile.TemporaryDirectory()
        cls.root = Path(cls.folder.name)
        cls.portrait = cls.root / "portrait.mp4"
        cls.ffmpeg(
            "-f", "lavfi", "-i", "color=gray:s=90x160:r=30:d=3",
            "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
            "-vf", "drawbox=x=0:y=0:w=24:h=24:color=red:t=fill,"
            "drawbox=x=66:y=0:w=24:h=24:color=green:t=fill,"
            "drawbox=x=0:y=136:w=24:h=24:color=blue:t=fill,"
            "drawbox=x=66:y=136:w=24:h=24:color=yellow:t=fill",
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(cls.portrait),
        )

    @classmethod
    def tearDownClass(cls):
        cls.folder.cleanup()

    @staticmethod
    def ffmpeg(*args):
        return subprocess.run([
            "ffmpeg", "-nostdin", "-y", "-v", "error", *args,
        ], check=True, capture_output=True, timeout=30).stdout

    def upload(self, path):
        with TestClient(app) as client, path.open("rb") as source:
            return client.post("/rotate", files={"file": (path.name, source, "video/mp4")})

    def test_rotated_video_can_be_retained_and_streamed_to_another_group_member(self):
        rotated = self.upload(self.portrait)
        self.assertEqual(rotated.status_code, 200)
        with tempfile.TemporaryDirectory() as root:
            demo_app = FastAPI()
            demo_app.include_router(create_demo_router(Path(root), validate_shared_video))
            with TestClient(demo_app) as client:
                a = client.post('/demo/profiles', json={'name': 'A', 'email': 'a@demo.com'}).json()
                b = client.post('/demo/profiles', json={'name': 'B', 'email': 'b@demo.com'}).json()
                client.headers['X-Demo-User'] = a['id']
                group = client.post('/demo/groups', json={'name': 'Video demo'}).json()
                client.post('/demo/groups/join', headers={'X-Demo-User': b['id']}, json={'code': group['code']})
                captured = datetime.now(timezone.utc).replace(microsecond=0)
                form = {'id': 'real-rotation', 'capturedAt': captured.isoformat(), 'hourKey': captured.replace(minute=0, second=0).isoformat(), 'groupIds': json.dumps([group['id']])}
                invalid = client.post('/demo/vlogs', data=form, files={'file': ('portrait.mp4', self.portrait.read_bytes(), 'video/mp4')})
                self.assertEqual(invalid.status_code, 422)
                saved = client.post('/demo/vlogs', data=form, files={'file': ('prepared.mp4', rotated.content, 'video/mp4')})
                self.assertEqual(saved.status_code, 201, saved.text)
                feed = client.get(f'/demo/groups/{group["id"]}/vlogs', headers={'X-Demo-User': b['id']}).json()
                played = client.get(feed['posts'][0]['uri'])
                self.assertEqual(played.status_code, 200)
                self.assertEqual(played.content, rotated.content)
                retained = Path(root) / 'playback.mp4'
                retained.write_bytes(played.content)
                info = probe(retained)
                stream = video_stream(info)
                self.assertEqual((stream['width'], stream['height']), (160, 90))
                self.assertEqual(rotation(stream), 0)
                self.assertTrue(any(stream['codec_type'] == 'audio' for stream in info['streams']))

    @staticmethod
    def frame_times(path):
        frames = json.loads(subprocess.check_output([
            "ffprobe", "-v", "error", "-select_streams", "v:0", "-show_frames",
            "-show_entries", "frame=best_effort_timestamp_time", "-of", "json", str(path),
        ]))["frames"]
        return [float(frame["best_effort_timestamp_time"]) for frame in frames]

    def iphone_tail_duration(self, source=None):
        """Reproduce Apple's long final decode sample with a short movie edit list.

        The last decode sample may differ from the final presentation frame.
        Change only its stts duration; retain the movie/track presentation length.
        All imagery is generated, so no personal iPhone footage is a test asset.
        """
        source = source or self.portrait
        ticks = round(1.5 / Fraction(video_stream(probe(source))["time_base"]))
        changed = False

        def rewrite(data):
            nonlocal changed
            result = bytearray()
            offset = 0
            while offset < len(data):
                size, kind = struct.unpack_from(">I4s", data, offset)
                self.assertGreaterEqual(size, 8)
                payload = data[offset + 8:offset + size]
                if kind in (b"moov", b"trak", b"mdia", b"minf", b"stbl"):
                    payload = rewrite(payload)
                elif kind == b"stts" and not changed:
                    count = struct.unpack_from(">I", payload, 4)[0]
                    entries = [struct.unpack_from(">II", payload, 8 + i * 8) for i in range(count)]
                    samples, delta = entries.pop()
                    if samples > 1:
                        entries.append((samples - 1, delta))
                    entries.append((1, delta + ticks))
                    payload = payload[:4] + struct.pack(">I", len(entries)) + b"".join(
                        struct.pack(">II", *entry) for entry in entries)
                    changed = True
                result.extend(struct.pack(">I4s", len(payload) + 8, kind) + payload)
                offset += size
            return bytes(result)

        data = source.read_bytes()
        # moov is after mdat, so growing the table leaves media chunk offsets valid.
        self.assertLess(data.index(b"mdat"), data.index(b"moov"))
        target = self.root / f"{source.stem}-tail.mp4"
        target.write_bytes(rewrite(data))
        self.assertTrue(changed)
        return target

    def assert_rotated(self, source, name):
        # FileResponse must finish sending before its temporary directory is removed.
        with patch("main.shutil.rmtree", wraps=shutil.rmtree) as cleanup:
            response = self.upload(source)
            self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else "")
            self.assertTrue(cleanup.called)
            self.assertFalse(Path(cleanup.call_args.args[0]).exists())
        output = self.root / name
        output.write_bytes(response.content)
        info = probe(output)
        stream = video_stream(info)
        self.assertEqual((stream["width"], stream["height"]), (160, 90))
        self.assertEqual(stream["sample_aspect_ratio"], "1:1")
        self.assertEqual(rotation(stream) % 360, 0)
        self.assertAlmostEqual(float(stream["duration"]), 3, delta=0.1)
        self.assertEqual(int(stream["nb_frames"]), 90)
        self.assertEqual(len(self.frame_times(output)), 90)
        self.assertTrue(any(s["codec_type"] == "audio" for s in info["streams"]))
        rgb = self.ffmpeg("-i", str(output), "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1")
        # CCW: top-left green, top-right yellow, bottom-left red, bottom-right blue.
        corners = [(8, 8, (0, 128, 0)), (151, 8, (255, 255, 0)),
                   (8, 81, (255, 0, 0)), (151, 81, (0, 0, 255))]
        for x, y, expected in corners:
            offset = (y * 160 + x) * 3
            actual = tuple(rgb[offset:offset + 3])
            self.assertTrue(all(abs(a - b) < 35 for a, b in zip(actual, expected)), (x, y, actual, expected))

    def test_portrait_rotates_ccw_without_cropping(self):
        self.assert_rotated(self.portrait, "result.mp4")

    def test_iphone_long_decode_tail_preserves_duration_and_every_frame(self):
        source = self.iphone_tail_duration()
        self.assertAlmostEqual(float(probe(source)["format"]["duration"]), 3, delta=0.001)
        source_times = self.frame_times(source)
        self.assertEqual(len(source_times), 90)
        self.assert_rotated(source, "tail-result.mp4")
        self.assertEqual(self.frame_times(self.root / "tail-result.mp4"), source_times)

    def test_variable_frame_timestamps_are_preserved(self):
        source = self.root / "variable-rate.mp4"
        self.ffmpeg(
            "-i", str(self.portrait), "-map", "0", "-vf", "settb=1/600,setpts=PTS+mod(N\\,2)*3",
            "-fps_mode:v", "passthrough", "-enc_time_base:v", "1/600", "-c:v", "libx264",
            "-c:a", "copy", str(source),
        )
        response = self.upload(source)
        self.assertEqual(response.status_code, 200)
        output = self.root / "variable-result.mp4"
        output.write_bytes(response.content)
        self.assertEqual(self.frame_times(output), self.frame_times(source))

    def test_each_output_check_still_rejects_invalid_video_and_logs_reason(self):
        self.assert_rotated(self.portrait, "validation-base.mp4")
        source = probe(self.portrait)
        good = probe(self.root / "validation-base.mp4")
        for check in ["dimensions", "rotation", "square_pixels", "duration", "audio_preserved"]:
            with self.subTest(check=check):
                bad = deepcopy(good)
                stream = video_stream(bad)
                if check == "dimensions":
                    stream["width"] = 90
                elif check == "rotation":
                    stream["side_data_list"] = [{"rotation": 90}]
                elif check == "square_pixels":
                    stream["sample_aspect_ratio"] = "2:1"
                elif check == "duration":
                    bad["format"]["duration"] = "4.5"
                else:
                    bad["streams"] = [stream]
                with self.assertLogs("uvicorn.error", level="ERROR") as logs:
                    with self.assertRaises(HTTPException) as error:
                        validate_output(source, bad, (160, 90), "test-job")
                self.assertEqual(error.exception.status_code, 500)
                diagnostic = json.loads(logs.records[0].getMessage().split(": ", 1)[1])
                self.assertEqual(diagnostic["failed_checks"], [check])
                self.assertEqual(diagnostic["expected_dimensions"], [160, 90])
                self.assertIn("audio", diagnostic["input"])
                self.assertIn("duration_delta_seconds", diagnostic)

    def test_iphone_display_matrices(self):
        for angle, transform in [(90, "transpose=clock"), (-90, "transpose=cclock"), (180, "hflip,vflip")]:
            with self.subTest(angle=angle):
                encoded = self.root / f"encoded-{angle}.mp4"
                tagged = self.root / f"tagged-{angle}.mp4"
                self.ffmpeg("-i", str(self.portrait), "-vf", transform, "-c:v", "libx264", "-c:a", "copy", str(encoded))
                self.ffmpeg("-display_rotation:v:0", str(angle), "-i", str(encoded), "-c", "copy", str(tagged))
                self.assertEqual(abs(rotation(video_stream(probe(tagged)))), abs(angle))
                self.assert_rotated(tagged, f"result-{angle}.mp4")

    def test_landscape_and_all_display_matrices_preserve_full_image(self):
        landscape = self.root / "landscape.mp4"
        self.ffmpeg("-i", str(self.portrait), "-vf", "transpose=cclock", "-c:v", "libx264", "-c:a", "copy", str(landscape))
        # Each encoded file must DISPLAY as the same landscape image. The phone
        # may store either frame shape and any of the four rotation instructions.
        for angle, inverse in [(0, "null"), (90, "transpose=clock"), (-90, "transpose=cclock"), (180, "hflip,vflip")]:
            with self.subTest(angle=angle):
                encoded = self.root / f"landscape-encoded-{angle}.mp4"
                tagged = self.root / f"landscape-tagged-{angle}.mp4"
                self.ffmpeg("-i", str(landscape), "-vf", inverse, "-c:v", "libx264", "-c:a", "copy", str(encoded))
                self.ffmpeg("-display_rotation:v:0", str(angle), "-i", str(encoded), "-c", "copy", str(tagged))
                self.assert_rotated(tagged, f"landscape-result-{angle}.mp4")
                self.assertEqual(self.frame_times(self.root / f"landscape-result-{angle}.mp4"), self.frame_times(tagged))

    def test_landscape_long_decode_tail_preserves_duration_and_every_frame(self):
        landscape = self.root / "landscape-timing.mp4"
        self.ffmpeg("-i", str(self.portrait), "-vf", "transpose=cclock", "-c:v", "libx264", "-c:a", "copy", str(landscape))
        source = self.iphone_tail_duration(landscape)
        self.assert_rotated(source, "landscape-tail-result.mp4")
        self.assertEqual(self.frame_times(self.root / "landscape-tail-result.mp4"), self.frame_times(source))

    def test_silent_clip(self):
        source = self.root / "silent.mp4"
        self.ffmpeg("-i", str(self.portrait), "-an", "-c:v", "copy", str(source))
        self.assertEqual(self.upload(source).status_code, 200)

    def test_rejects_wrong_ratio_and_duration(self):
        for name, size, length in [("square", "100x100", "3"), ("long", "90x160", "4")]:
            with self.subTest(name=name):
                source = self.root / f"{name}.mp4"
                self.ffmpeg("-f", "lavfi", "-i", f"color=gray:s={size}:d={length}", "-c:v", "libx264", str(source))
                self.assertEqual(self.upload(source).status_code, 422)

    def test_invalid_empty_oversize_and_health(self):
        with TestClient(app) as client:
            self.assertEqual(client.get("/health").status_code, 200)
            for data in [b"", b"not a video"]:
                self.assertEqual(client.post("/rotate", files={"file": ("bad.mp4", data)}).status_code, 422)
            with patch("main.MAX_UPLOAD_BYTES", 4):
                self.assertEqual(client.post("/rotate", files={"file": ("big.mp4", b"12345")}).status_code, 413)


if __name__ == "__main__":
    unittest.main()
