"""Authenticated audio channel. Questions and answers belong to the HTTP interview."""
import asyncio
import logging
import json
import time
from contextlib import suppress

from fastapi import WebSocket, WebSocketDisconnect, HTTPException

from . import speech
from .config import settings
from .db import get_db
from .privacy import remove_contacts

calls: set[int] = set()


def current_prompt(student, interview):
    with get_db() as db:
        row = db.execute("SELECT messages_json FROM interviews WHERE student_id=? AND id=? AND status='active'",
                         (student, interview)).fetchone()
    if not row:
        raise HTTPException(404)
    return remove_contacts(json.loads(row[0])[-1]["content"])


async def audio_socket(socket: WebSocket, interview_id: int, authenticate):
    origin = socket.headers.get("origin", "")
    if origin not in settings.cors_origins or not speech.enabled():
        await socket.close(1008)
        return
    await socket.accept()
    student = None
    try:
        token = await asyncio.wait_for(socket.receive_text(), 6)
        if len(token)>1024:
            raise HTTPException(403)
        user = authenticate("Bearer "+token)
        if user["role"] != "student" or user["id"] in calls or len(calls)>=4:
            raise HTTPException(403)
        current_prompt(user["id"],interview_id)
        student = user["id"]
        calls.add(student)
        await socket.send_json({"event":"ready"})
        await asyncio.wait_for(dialogue(socket,student,interview_id),timeout=1800)
    except (WebSocketDisconnect,RuntimeError,HTTPException,ValueError,asyncio.TimeoutError):
        pass
    except Exception as exc:
        # Never include provider responses, credentials or audio in logs.
        logging.getLogger(__name__).warning("Audio channel closed (%s)", type(exc).__name__)
    finally:
        if student is not None: calls.discard(student)
        with suppress(Exception):
            await socket.close()


async def dialogue(socket,student,interview):
    async def play(seq):
        async for chunk in speech.synthesize(current_prompt(student, interview)):
            await socket.send_bytes(seq.to_bytes(4,"big")+chunk)
        await socket.send_json({"event":"played","seq":seq})

    async def listen(queue):
        async with speech.recognize() as ws:
            async def upload():
                while True:
                    data=await queue.get()
                    await ws.send(speech.asr_frame(32 if data else 34,data))
                    if not data: return
            task=asyncio.create_task(upload())
            try:
                last=""
                async for text,final in speech.transcripts(ws):
                    if text and text!=last:
                        last=text
                        await socket.send_json({"event":"partial","text":text})
                    if final:
                        await socket.send_json({"event":"final","text":last})
                        return
                raise RuntimeError("Lost transcription")
            finally:
                task.cancel()
                await asyncio.gather(task,return_exceptions=True)

    playback=listener=read=None
    queue=None
    start=time.monotonic()
    turns=plays=size=0
    try:
        while True:
            read=asyncio.create_task(socket.receive())
            while True:
                done,_=await asyncio.wait([x for x in (read,playback,listener) if x],return_when=asyncio.FIRST_COMPLETED,timeout=90)
                if not done: return
                if playback in done:
                    playback.result()
                    playback=None
                if listener in done:
                    listener.result()
                    listener=queue=None
                if read in done: break
            msg=read.result()
            if msg["type"]=="websocket.disconnect":return
            if msg.get("bytes"):
                pcm=msg["bytes"]
                size+=len(pcm)
                if not queue or len(pcm)>16384 or len(pcm)%2 or size>32000*(time.monotonic()-start+5):return
                queue.put_nowait(pcm)
                continue
            command=msg.get("text","")
            if command in ("stop","play") and playback:
                playback.cancel()
                await asyncio.gather(playback,return_exceptions=True)
                playback=None
            if command=="play":
                plays+=1
                if plays>60 or plays>10+(time.monotonic()-start)/2: return
                await socket.send_json({"event":"playing","seq":plays})
                playback=asyncio.create_task(play(plays))
            elif command=="begin" and not listener:
                turns+=1
                if turns>80 or turns>10+(time.monotonic()-start)/2:return
                queue=asyncio.Queue(maxsize=64)
                listener=asyncio.create_task(asyncio.wait_for(listen(queue),timeout=125))
            elif command=="end" and queue:
                queue.put_nowait(b'')
            elif command=="abort" and listener:
                listener.cancel()
                await asyncio.gather(listener,return_exceptions=True)
                listener=queue=None
    finally:
        tasks=[x for x in (playback,listener,read) if x]
        for task in tasks: task.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
