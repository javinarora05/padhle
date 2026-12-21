import io

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from app.services.document_processor import is_ocr_available
from app.services.vector_store import get_vector_store
from app.tests.conftest import auth_headers


def _make_sample_pdf_bytes(text: str) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    return doc.tobytes()


def test_notes_pdf_upload_validation_and_deletion(client: TestClient):
    headers = auth_headers(client, "docs@example.com")

    # 1. Valid PDF upload via PyMuPDF
    pdf_bytes = _make_sample_pdf_bytes(
        "Chapter 1: Binary Search Trees\n\n"
        "A binary search tree maintains the invariant that left descendants are smaller "
        "and right descendants are larger than the parent node key. Average search takes O(log n)."
    )
    res_pdf = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("bst_notes.pdf", pdf_bytes, "application/pdf")},
    )
    assert res_pdf.status_code == 202, res_pdf.text
    assert res_pdf.json()["status"] == "pending"
    pdf_doc = client.get(f"/api/documents/{res_pdf.json()['id']}", headers=headers).json()
    assert pdf_doc["status"] == "completed"
    assert pdf_doc["source_type"] == "pdf"
    assert pdf_doc["chunk_count"] >= 1

    # Inspect detail chunks
    detail = client.get(f"/api/documents/{pdf_doc['id']}", headers=headers)
    assert detail.status_code == 200
    assert len(detail.json()["chunks"]) == pdf_doc["chunk_count"]

    # 2. Valid TXT upload
    res_txt = client.post(
        "/api/documents/upload",
        headers=headers,
        files={
            "file": (
                "greedy.txt",
                b"Greedy algorithms choose the locally optimal step at each stage.",
                "text/plain",
            )
        },
    )
    assert res_txt.status_code == 202
    res_txt = client.get(f"/api/documents/{res_txt.json()['id']}", headers=headers)
    assert res_txt.json()["status"] == "completed"
    assert res_txt.json()["source_type"] == "text"

    # 3. Reject spoofed PDF signature
    bad_pdf = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("evil.pdf", b"NOT_A_REAL_PDF_HEADER", "application/pdf")},
    )
    assert bad_pdf.status_code == 400

    # 3. Reject unsupported extension
    bad_ext = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("script.exe", b"MZ...", "application/octet-stream")},
    )
    assert bad_ext.status_code == 400

    # 4. Reject SSRF localhost / private URLs
    ssrf_1 = client.post(
        "/api/documents/url",
        headers=headers,
        json={"url": "http://127.0.0.1:8000/health"},
    )
    assert ssrf_1.status_code == 400

    ssrf_2 = client.post(
        "/api/documents/url",
        headers=headers,
        json={"url": "http://192.168.1.10/admin"},
    )
    assert ssrf_2.status_code == 400

    # 6. Delete first document removes only its vectors; deleting second leaves 0
    user_id = client.get("/api/auth/me", headers=headers).json()["id"]
    assert get_vector_store().count_for_user(user_id) >= 2
    del_res = client.delete(f"/api/documents/{pdf_doc['id']}", headers=headers)
    assert del_res.status_code == 204
    assert get_vector_store().count_for_user(user_id) == res_txt.json()["chunk_count"]

    del_txt = client.delete(f"/api/documents/{res_txt.json()['id']}", headers=headers)
    assert del_txt.status_code == 204
    assert get_vector_store().count_for_user(user_id) == 0


def test_image_ocr_upload_when_tesseract_installed(client: TestClient):
    if not is_ocr_available():
        return
    headers = auth_headers(client, "ocr@example.com")

    img = Image.new("RGB", (800, 220), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 36)
    except OSError:
        font = ImageFont.load_default()
    draw.text((40, 80), "DYNAMIC PROGRAMMING MEMOIZATION", fill=(0, 0, 0), font=font)

    buf = io.BytesIO()
    img.save(buf, format="PNG")

    res = client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("dp_scan.png", buf.getvalue(), "image/png")},
    )
    assert res.status_code == 202, res.text
    doc = client.get(f"/api/documents/{res.json()['id']}", headers=headers).json()
    assert doc["status"] == "completed"
    assert doc["source_type"] == "image"
    assert doc["metadata_json"]["ocr_used"] is True
    detail = client.get(f"/api/documents/{doc['id']}", headers=headers).json()
    assert "DYNAMIC" in detail["raw_text_preview"].upper()
