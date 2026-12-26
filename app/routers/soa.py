import uuid
import logging
from typing import Dict, Any
from fastapi import APIRouter, HTTPException, BackgroundTasks, status
from app.schemas.email import (
    SendSOARequest,
    BatchSOARequest,
    SOASendResult,
    BatchSOAResponse,
)
from app.services.soa_workflow import soa_workflow
from app.services.scheduler_service import invalidate_audit_cache

logger = logging.getLogger("api.soa")
router = APIRouter(prefix="/soa", tags=["SOA Emailing Operations"])

# In-memory job tracker for asynchronous background batch operations
batch_jobs: Dict[str, Dict[str, Any]] = {}


@router.post("/send/{partner_id}", response_model=SOASendResult, summary="Send SOA Email to Customer")
async def send_customer_soa(
    partner_id: int,
    request: SendSOARequest = SendSOARequest(),
):
    """
    Send Statement of Account email (with attached PDF) to a specific customer.
    Supports dry-run, overriding recipient email, cc, and adding custom notes.
    """
    try:
        result = await soa_workflow.process_single_customer_soa(partner_id, request)
        if result.status == "sent":
            invalidate_audit_cache()
        if result.status == "failed":
            raise HTTPException(status_code=500, detail=result.message)
        return result
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error sending SOA to partner {partner_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/send-batch", response_model=BatchSOAResponse, summary="Send Batch SOA Emails (Synchronous)")
async def send_batch_soa(
    request: BatchSOARequest = BatchSOARequest(),
):
    """
    Send Statements of Account to multiple customers sequentially.
    Optionally filter by minimum balance, overdue only, or specific list of partner IDs.
    """
    try:
        response = await soa_workflow.process_batch_soa(request)
        if not request.dry_run:
            invalidate_audit_cache()
        return response
    except Exception as e:
        logger.error(f"Error in batch SOA processing: {e}")
        raise HTTPException(status_code=500, detail=str(e))


async def _run_background_batch(job_id: str, request: BatchSOARequest):
    try:
        batch_jobs[job_id]["status"] = "in_progress"
        response = await soa_workflow.process_batch_soa(request)
        if not request.dry_run:
            invalidate_audit_cache()
        batch_jobs[job_id]["status"] = "completed"
        batch_jobs[job_id]["result"] = response.model_dump()
    except Exception as e:
        logger.error(f"Background job {job_id} failed: {e}")
        batch_jobs[job_id]["status"] = "failed"
        batch_jobs[job_id]["error"] = str(e)


@router.post(
    "/send-batch/background",
    status_code=status.HTTP_202_ACCEPTED,
    summary="Trigger Batch SOA Emails (Async Background Task)",
)
async def send_batch_soa_background(
    background_tasks: BackgroundTasks,
    request: BatchSOARequest = BatchSOARequest(),
):
    """
    Launch batch SOA email dispatching in the background.
    Returns immediately with a job ID that can be polled for progress.
    """
    job_id = str(uuid.uuid4())
    batch_jobs[job_id] = {
        "job_id": job_id,
        "status": "queued",
        "dry_run": request.dry_run,
        "result": None,
        "error": None,
    }

    background_tasks.add_task(_run_background_batch, job_id, request)

    return {
        "job_id": job_id,
        "status": "queued",
        "check_status_url": f"/api/v1/soa/batch-jobs/{job_id}",
    }


@router.get("/batch-jobs/{job_id}", summary="Check Background Batch Job Status")
def get_batch_job_status(job_id: str):
    """
    Poll status and results of a background batch SOA sending job.
    """
    if job_id not in batch_jobs:
        raise HTTPException(status_code=404, detail="Batch job not found.")
    return batch_jobs[job_id]
