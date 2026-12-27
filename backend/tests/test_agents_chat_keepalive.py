"""The chat stream keeps sending bytes while the agent is quiet.

A proxy closes a response that is silent for too long, so a slow model step
used to reach the browser as a network error in the middle of an answer.
"""

import asyncio
from collections.abc import AsyncIterator

import pytest

from app.agents.api import chat


@pytest.fixture(autouse=True)
def _short_interval(monkeypatch):
    monkeypatch.setattr(chat, "KEEPALIVE_INTERVAL_SECONDS", 0.02)


async def test_a_quiet_stream_gets_keepalives_and_loses_no_frame():
    async def frames() -> AsyncIterator[bytes]:
        yield b"first"
        await asyncio.sleep(0.15)
        yield b"second"

    received = [frame async for frame in chat._with_keepalive(frames())]

    assert received[0] == b"first"
    assert received[-1] == b"second"
    assert len(received) > 3
    assert set(received[1:-1]) == {chat.KEEPALIVE_FRAME}


async def test_a_busy_stream_passes_through_unchanged():
    async def frames() -> AsyncIterator[bytes]:
        for number in range(50):
            yield str(number).encode()

    received = [frame async for frame in chat._with_keepalive(frames())]

    assert received == [str(number).encode() for number in range(50)]


async def test_a_failing_stream_raises_after_its_last_frame():
    async def frames() -> AsyncIterator[bytes]:
        yield b"first"
        raise RuntimeError("boom")

    received = []
    with pytest.raises(RuntimeError, match="boom"):
        async for frame in chat._with_keepalive(frames()):
            received.append(frame)

    assert received == [b"first"]


async def test_closing_early_stops_the_agent_before_returning():
    stopped = False

    async def frames() -> AsyncIterator[bytes]:
        nonlocal stopped
        try:
            yield b"first"
            await asyncio.sleep(60)
        finally:
            await asyncio.sleep(0)
            stopped = True

    stream = chat._with_keepalive(frames())
    assert await anext(stream) == b"first"
    assert await anext(stream) == chat.KEEPALIVE_FRAME
    await stream.aclose()

    assert stopped


def test_the_keepalive_is_an_sse_comment():
    assert chat.KEEPALIVE_FRAME.startswith(b":")
    assert chat.KEEPALIVE_FRAME.endswith(b"\n\n")
