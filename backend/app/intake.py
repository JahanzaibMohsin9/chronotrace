import asyncio
from datetime import datetime, timezone
import json
import math
import time

from .extractor import extract_witness_statement
from .geometry import cast_sightline_at_t
from .models import ExtractStatementRequest, Vec3
from .solver import analyze_case


async def events(req: ExtractStatementRequest):
    """Stream actual stage boundaries while the synchronous pipeline runs off the event loop."""
    started = time.perf_counter()
    loop = asyncio.get_running_loop()
    queue = asyncio.Queue()

    def emit(stage, detail, **extra):
        event = dict(
            stage=stage,
            detail=detail,
            at=datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
            ms=round((time.perf_counter() - started) * 1000, 2),
            **extra,
        )
        loop.call_soon_threadsafe(
            queue.put_nowait, json.dumps(event, ensure_ascii=False) + "\n"
        )

    def worker():
        try:
            c = req.case
            emit(
                1,
                "Photo submitted"
                if req.image_base64
                else f"{len(req.statement_text)} characters",
            )
            grounded = False

            def ground():
                nonlocal grounded
                if not grounded:
                    emit(2, f"{len(c.actors)} actors · {len(c.landmarks)} landmarks")
                    grounded = True

            result = extract_witness_statement(req, progress=ground)
            if req.review:
                emit(
                    3,
                    f"{len(result.extracted_claims)} extracted · {result.model_used}",
                    result=result.model_dump(),
                )
                return
            emit(3, f"{len(result.extracted_claims)} extracted · {result.model_used}")
            c = c.model_copy(
                update={
                    "documents": [result.document, *c.documents],
                    "claims": [*result.extracted_claims, *c.claims],
                }
            )

            def solve(stage, proofs):
                preview = (
                    f" · {visibility_sample(c, proofs[0])}/16 clear radial samples"
                    if proofs
                    else ""
                )
                emit(stage, f"{len(proofs)} sightlines{preview}")

            report = analyze_case(c, progress=solve)
            emit(
                5,
                f"{report.total_claims_evaluated} active claims · {report.global_status.split('_')[-1]}",
                result=result.model_dump(),
                report=report.model_dump(),
            )
        except Exception:
            emit(0, "Intake failed. Check the statement and scene data.")
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, None)

    task = asyncio.create_task(asyncio.to_thread(worker))
    while (line := await queue.get()) is not None:
        yield line
    await task


def visibility_sample(c, proof):
    """A coarse horizontal preview only. GPU surface coverage is computed in the studio."""
    clear = 0
    for i in range(16):
        theta = i * math.pi / 8
        a = proof.origin
        b = Vec3(x=a.x + 12 * math.cos(theta), z=a.z + 12 * math.sin(theta), y=a.y)
        ray = cast_sightline_at_t(
            a, b, c.obstacles, c.dynamic_occluders, proof.t_eval_sec
        )
        clear += ray["status"] == "CLEAR"
    return clear
