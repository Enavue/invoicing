"""One bounded request per process. Never log documents or accept paths."""
import base64
import io
import json
import re
import sys


def extract(encoded):
    from PIL import Image
    raw = base64.b64decode(encoded, validate=True)
    if not 0 < len(raw) <= 4_000_000:
        raise ValueError()
    text = ""
    if raw.startswith(b"%PDF-"):
        import pypdfium2
        with pypdfium2.PdfDocument(raw) as pdf:
            if len(pdf) != 1:
                return {"error": "Select a single-page PDF."}
            page = pdf[0]
            text = page.get_textpage().get_text_bounded()
            if not text.strip():
                size = max(page.get_size())
                if not 1 < size < 20000:
                    raise ValueError()
                image = page.render(scale=1700 / size).to_pil().copy()
    else:
        image = Image.open(io.BytesIO(raw), formats=["PNG", "JPEG"])
        if image.width * image.height > 12000000:
            raise ValueError()
    mode = "PDF text"
    if not text.strip():
        from rapidocr_onnxruntime import RapidOCR
        import numpy as np
        image.thumbnail((1800, 1800))
        engine = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
        rows, _ = engine(np.asarray(image.convert("RGB"))[:, :, ::-1].copy())
        text = "\n".join(row[1] for row in rows or [])
        mode = "Local OCR"
    if not text.strip() or len(text) > 24000:
        return {"error": "No readable text or too much content. Try a clear, smaller page."}
    return fields(text, mode)


def fields(text, mode):
    # Only suggest an explicit total. Never combine multiple amounts or infer tax.
    totals = re.findall(
        r"(?im)^[ \t]*(?:grand\s+)?total(?:\s+amount)?\s*:?\s*"
        r"([A-Z]{3})?\s*((?:[0-9]{1,12}|[0-9]{1,3}(?:,[0-9]{3}){1,3})"
        r"(?:\.[0-9]{1,2})?)[ \t]*\r?$", text)
    currency, amount = totals[0] if len(totals) == 1 else ("", "")
    ref = re.search(r"(?i)\b(?:INV|QUO)[-][A-Z0-9-]{1,35}\b", text)
    return dict(text=text, mode=mode, amount=amount.replace(",", ""),
                currency=currency.upper(), reference=ref[0] if ref else "")


def insights(rows):
    if len(rows) < 8:
        return {"count": len(rows), "review": []}
    from sklearn.ensemble import IsolationForest
    import math
    features = [[math.log1p(total), remaining / max(total, 1), late]
                for _, total, remaining, late in rows]
    model = IsolationForest(n_estimators=80, random_state=7, n_jobs=1)
    scores = model.fit(features).decision_function(features)
    ranked = sorted(range(len(rows)), key=lambda i: scores[i])
    return {"count": len(rows), "review": [rows[i][0] for i in ranked[:5] if scores[i] < 0]}


def handoff(event):
    import http.client
    # Never follow redirects, use proxy variables or accept a URL from the UI.
    client = http.client.HTTPConnection("127.0.0.1", 15678, timeout=8)
    try:
        client.request("POST", "/webhook/enavue-review", json.dumps(event),
                       {"Content-Type": "application/json"})
        response = client.getresponse()
        if response.status != 200:
            raise ValueError()
        reply = json.loads(response.read(4096))
        if reply.get("eventId") != event["eventId"] or reply.get("state") != "review":
            raise ValueError()
        return {"accepted": True}
    except Exception:
        return {"error": "No confirmation from local n8n. Check its execution history before retrying."}
    finally:
        client.close()


def main():
    try:
        request = json.load(sys.stdin)
        result = {"extract": extract, "insights": insights, "handoff": handoff}[request["action"]](request["data"])
    except ImportError:
        result = {"error": "Install the Enavue Python dependencies and try again."}
    except Exception:
        result = {"error": "Processing failed. Check the input and local Python installation."}
    print(json.dumps(result))


if __name__ == "__main__":
    main()
