"""Volcengine PCM transport, adapted from JianxiaoAgent's video call protocol."""
import asyncio
import gzip
import json
import os
import struct
import uuid
from contextlib import asynccontextmanager

from websockets.asyncio.client import connect

HOST = "wss://openspeech.bytedance.com/api/v3/"


def enabled():
    return bool(os.getenv("VOICE_KEY") and os.getenv("VOICE_SPEAKER") and os.getenv("VOICE_ENABLED") == "1")


def headers(kind):
    if not enabled():
        raise RuntimeError("Voice disabled")
    return {
        "X-Api-Resource-Id": os.getenv("VOICE_" + kind, "seed-icl-2.0" if kind == "TTS" else "volc.seedasr.sauc.duration"),
        "X-Api-Connect-Id": str(uuid.uuid4()), "X-Api-Key": os.environ["VOICE_KEY"],
    }


def sized(data):
    return struct.pack(">I", len(data)) + data


def tts_frame(event, session=b"", data=None):
    return (b"\x11\x14\x10\x00" + struct.pack(">I", event) + (sized(session) if session else b"")
            + sized(json.dumps(data or {}, ensure_ascii=False).encode()))


async def receive_tts(ws):
    raw = await asyncio.wait_for(ws.recv(), 12)
    if raw[1] >> 4 == 15:
        raise RuntimeError("Speech provider error")
    event, length = struct.unpack_from(">II", raw, 4)
    if event in (51, 153):
        raise RuntimeError("Speech session rejected")
    return event, raw[12 + length + 4:]


async def synthesize(text):
    sid = uuid.uuid4().hex.encode()
    async with connect(HOST + "tts/bidirection", additional_headers=headers("TTS"), close_timeout=1) as ws:
        await ws.send(tts_frame(1))
        if (await receive_tts(ws))[0] != 50:
            raise RuntimeError("TTS connection failed")
        await ws.send(tts_frame(100, sid, {
            "user": {"uid": "career-interview"}, "event": 100, "namespace": "BidirectionalTTS",
            "req_params": {"speaker": os.environ["VOICE_SPEAKER"],
                           "audio_params": {"format": "pcm", "sample_rate": 24000, "speech_rate": 0}},
        }))
        if (await receive_tts(ws))[0] != 150:
            raise RuntimeError("TTS start failed")
        await ws.send(tts_frame(200, sid, {"req_params": {"text": text}}))
        await ws.send(tts_frame(102, sid))
        while True:
            event, chunk = await receive_tts(ws)
            if event == 352 and chunk:
                yield chunk
            elif event == 152:
                return


def asr_frame(kind, data):
    return bytes([17, kind, 17 if kind == 16 else 1, 0]) + sized(gzip.compress(data))


async def transcripts(ws):
    async for raw in ws:
        if raw[1] >> 4 == 15:
            raise RuntimeError("ASR provider error")
        flags = raw[1] & 15
        offset = (raw[0] & 15) * 4 + (4 if flags & 1 else 0)
        data = raw[offset + 4:]
        if data and raw[2] & 15 == 1:
            data = gzip.decompress(data)
        result = json.loads(data or b"{}").get("result") or {}
        if isinstance(result, list):
            result = result[0] if result else {}
        yield result.get("text", ""), bool(flags & 2)
        if flags & 2:
            return


@asynccontextmanager
async def recognize():
    auth = headers("ASR")
    auth.update({"X-Api-Request-Id": str(uuid.uuid4()), "X-Api-Sequence": "-1"})
    async with connect(HOST + "sauc/bigmodel_async", additional_headers=auth, close_timeout=1) as ws:
        await ws.send(asr_frame(16, json.dumps({
            "user": {"uid": "career-interview"},
            "audio": {"format": "pcm", "codec": "raw", "rate": 16000, "bits": 16, "channel": 1},
            "request": {"model_name": "bigmodel", "enable_nonstream": True, "enable_itn": True,
                        "enable_punc": True, "show_utterances": True, "result_type": "full"},
        }).encode()))
        yield ws
