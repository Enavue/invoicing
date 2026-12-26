# Optional automation

The desktop invokes a bundled Python script using the per-user Python 3.11 interpreter. From the repository root install the pinned dependencies and run the worker tests.

```powershell
$python = "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
& $python -m pip install -r apps/assistant/requirements.txt
& $python -m unittest discover -s apps/assistant -v
```

Review extracted amounts and currencies against the original document. Anomaly scores are prompts for human review. A flagged invoice is not proof of an error.

## Local payment review

The [n8n workflow](../infrastructure/enavue-review.json) is inactive on import. Inspect the nodes before enabling it on a trusted local instance. The worker posts payment review data to `http://127.0.0.1:15678/webhook/enavue-review`. Keep this listener local and review execution log retention before testing.

Set `ENAVUE_N8N_TEST=1` only when intentionally running the integration test with a local workflow. It sends a synthetic event. If confirmation fails, check execution history before retrying to avoid duplicate reviews.
