"""Process one local workspace request. Read credentials from stdin only."""
import base64
from io import BytesIO
import json
import os
import sys

import httpx
from PIL import Image, ImageOps

from import_pdf import import_pdf
from prompts import DRAFT, OCR


def complete(key, prompt, content):
    if not key.strip():
        raise ValueError("Enter an OpenAI API key.")
    response = httpx.post(
        "https://api.openai.com/v1/chat/completions",
        headers={"Authorization": "Bearer " + key},
        json={"model": os.getenv("NYAILIPI_MODEL", "gpt-5.4-mini"), "store": False,
              "messages": [{"role": "system", "content": prompt},
                           {"role": "user", "content": content}]},
        timeout=180, follow_redirects=False, trust_env=False,
    )
    if response.status_code in (401, 403):
        raise ValueError("Check your OpenAI API key and model access.")
    if response.status_code == 429:
        raise ValueError("Check your API quota or retry later.")
    response.raise_for_status()
    choice = response.json()["choices"][0]
    message = choice["message"]
    if choice["finish_reason"] != "stop" or message.get("refusal") or not (message.get("content") or "").strip():
        raise ValueError("No complete answer received. Review the input and retry.")
    return message["content"].strip()


def draft(request, key):
    docs = request["documents"]
    details = request["details"]
    if not details["number"].strip() or not details["date"] or sum(d["kind"] == "IA" for d in docs) != 1:
        raise ValueError("Provide a case number, date and one application.")
    if any(not d["pages"] or any(p["reviewed"] is not True or not p["text"].strip()
                                for p in d["pages"]) for d in docs):
        raise ValueError("Review all pages first.")
    record = {k: request[k] for k in ("details", "instructions", "documents", "revision") if k in request}
    return complete(key, DRAFT, json.dumps(record, ensure_ascii=False))


def transcribe(data, key):
    with Image.open(data) as image:
        image.thumbnail((2600, 2600))
        pixels = ImageOps.exif_transpose(image).convert("RGB")
        out = BytesIO()
        pixels.save(out, "JPEG", quality=95, exif=b"")
    url = "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode("ascii")
    return complete(key, OCR, [{"type": "image_url", "image_url": {"url": url, "detail": "high"}}])


def process(path, stream):
    if path == "/pdf":
        return import_pdf(BytesIO(stream.read()))
    key = stream.readline().decode("ascii").strip()
    if path == "/ocr":
        return {"text": transcribe(BytesIO(stream.read()), key)}
    return {"stage": "", "checkpoint": {"ordersheet": draft(json.load(stream), key)}}


if __name__ == "__main__":
    try:
        result = process(sys.argv[1], sys.stdin.buffer)
    except ValueError as error:
        result = {"error": str(error) if type(error) is ValueError else "Invalid input."}
    except httpx.HTTPError:
        result = {"error": "OpenAI request failed. Check connectivity, model and document size."}
    except Exception:
        result = {"error": "Unable to process this document. Check the file and try again."}
    print(json.dumps(result))
