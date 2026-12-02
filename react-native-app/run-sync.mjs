const permanentSegmentErrors = [400, 404, 409, 413, 415];

export async function syncRunQueue(queue, { onlyRunId, uploadRun, uploadSegments, saveQueue, archiveClosedRun }) {
  const pending = onlyRunId ? queue.filter(run => run.clientRunId === onlyRunId) : queue;

  async function replaceRun(clientRunId, replacement) {
    queue = queue.flatMap(item => item.clientRunId !== clientRunId ? [item] : replacement ? [replacement] : []);
    await saveQueue(queue);
  }

  for (const run of pending) {
    const { paceSegments, serverRunId, segmentUploadError, ...summary } = run;
    if (segmentUploadError) continue;
    let runId = serverRunId;
    if (!runId) {
      try {
        const saved = await uploadRun(summary);
        runId = saved.id;
      } catch (error) {
        if (error.status === 409 && error.code === "mission_already_completed") {
          await archiveClosedRun(run);
        } else if (error.status !== 400 || error.code !== "run_too_short") {
          throw error;
        }
        await replaceRun(run.clientRunId, null);
        continue;
      }
      if (paceSegments?.length) {
        await replaceRun(run.clientRunId, { ...run, serverRunId: runId });
      }
    }

    if (paceSegments?.length) {
      try {
        await uploadSegments(runId, { clientRunId: run.clientRunId, segments: paceSegments });
      } catch (error) {
        // Keep the saved summary and allow other queued runs to sync.
        if (permanentSegmentErrors.includes(error.status)) {
          await replaceRun(run.clientRunId, {
            ...run,
            serverRunId: runId,
            segmentUploadError: error.code || "segment_upload_failed",
          });
        }
        continue;
      }
    }
    await replaceRun(run.clientRunId, null);
  }
}
