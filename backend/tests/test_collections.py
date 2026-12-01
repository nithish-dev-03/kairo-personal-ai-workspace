import io
import zipfile

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_collection_document_chunking_search_and_isolation(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-docs@example.com")
    bob = register_and_login(client, email="bob-docs@example.com")

    col_res = client.post(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Architecture Vault", "description": "System notes"},
    )
    assert col_res.status_code == 201
    collection_id = col_res.json()["id"]

    doc_res = client.post(
        "/api/v1/knowledge/documents",
        headers=auth_headers(alice["access_token"]),
        json={
            "collection_id": collection_id,
            "filename": "rag_design.md",
            "file_type": "md",
            "content": "Kairo uses pgvector cosine similarity to ground assistant responses in workspace documents.",
        },
    )
    assert doc_res.status_code == 201
    doc_body = doc_res.json()
    assert doc_body["status"] == "indexed"
    assert doc_body["progress"] == 100
    assert len(doc_body["chunks"]) >= 1

    # Bob cannot read Alice's document or search her collection
    assert (
        client.get(
            f"/api/v1/knowledge/documents/{doc_body['id']}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )
    assert (
        client.get(
            f"/api/v1/knowledge/search?q=pgvector&collection_id={collection_id}",
            headers=auth_headers(bob["access_token"]),
        ).status_code
        == 403
    )

    search_res = client.get(
        f"/api/v1/knowledge/search?q=pgvector&collection_id={collection_id}",
        headers=auth_headers(alice["access_token"]),
    )
    assert search_res.status_code == 200
    assert len(search_res.json()) == 1
    assert search_res.json()[0]["filename"] == "rag_design.md"


def test_multipart_document_upload_sanitizes_and_extracts_docx(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-upload@example.com")
    col_res = client.post(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Uploads", "description": "Binary & text files"},
    )
    assert col_res.status_code == 201
    collection_id = col_res.json()["id"]

    # Text upload with NUL byte sanitized cleanly
    txt_res = client.post(
        "/api/v1/knowledge/documents/upload",
        headers=auth_headers(alice["access_token"]),
        data={"collection_id": collection_id},
        files={"file": ("notes.txt", b"Hello\x00 pgvector notes", "text/plain")},
    )
    assert txt_res.status_code == 201
    assert txt_res.json()["chunks"][0]["content"] == "Hello pgvector notes"

    # Minimal valid DOCX archive
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr(
            "word/document.xml",
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:p><w:r><w:t>Kairo DOCX RAG content</w:t></w:r></w:p></w:body>"
            "</w:document>",
        )
    docx_res = client.post(
        "/api/v1/knowledge/documents/upload",
        headers=auth_headers(alice["access_token"]),
        data={"collection_id": collection_id},
        files={
            "file": (
                "spec.docx",
                buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert docx_res.status_code == 201
    assert "Kairo DOCX RAG content" in docx_res.json()["chunks"][0]["content"]


def test_pending_upload_and_configurable_chunk_ingestion(client: TestClient) -> None:
    alice = register_and_login(client, email="alice-pending@example.com")
    bob = register_and_login(client, email="bob-pending@example.com")

    col_res = client.post(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Configurable Chunking", "description": "Staged ingestion"},
    )
    assert col_res.status_code == 201
    collection_id = col_res.json()["id"]

    sample_text = "\n\n".join(
        [
            f"Paragraph {idx}: Kairo pgvector semantic chunking test content for vector retrieval accuracy."
            for idx in range(1, 7)
        ]
    )

    upload_res = client.post(
        "/api/v1/knowledge/documents/upload",
        headers=auth_headers(alice["access_token"]),
        data={"collection_id": collection_id, "auto_ingest": "false"},
        files={"file": ("staged_guide.md", sample_text.encode("utf-8"), "text/markdown")},
    )
    assert upload_res.status_code == 201
    pending_doc = upload_res.json()
    assert pending_doc["status"] == "pending"
    assert pending_doc["progress"] == 0
    assert pending_doc["chunks"] == []
    assert pending_doc["char_count"] == len(sample_text)

    # Collection counts document before ingestion, with 0 vectors yet
    cols_res = client.get(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
    )
    assert cols_res.status_code == 200
    col_state = next(c for c in cols_res.json()["items"] if c["id"] == collection_id)
    assert col_state["document_count"] == 1
    assert col_state["total_vectors"] == 0

    # Bob cannot trigger ingestion on Alice's pending document
    assert (
        client.post(
            f"/api/v1/knowledge/documents/{pending_doc['id']}/ingest",
            headers=auth_headers(bob["access_token"]),
            json={"chunk_size": 220, "chunk_overlap": 40, "chunk_strategy": "paragraph"},
        ).status_code
        == 403
    )

    # Invalid overlap >= chunk_size rejected
    assert (
        client.post(
            f"/api/v1/knowledge/documents/{pending_doc['id']}/ingest",
            headers=auth_headers(alice["access_token"]),
            json={"chunk_size": 200, "chunk_overlap": 200, "chunk_strategy": "sliding"},
        ).status_code
        == 422
    )

    # Ingest with custom paragraph strategy & smaller chunk size
    ingest_res = client.post(
        f"/api/v1/knowledge/documents/{pending_doc['id']}/ingest",
        headers=auth_headers(alice["access_token"]),
        json={"chunk_size": 220, "chunk_overlap": 40, "chunk_strategy": "paragraph"},
    )
    assert ingest_res.status_code == 200
    indexed_doc = ingest_res.json()
    assert indexed_doc["status"] == "indexed"
    assert indexed_doc["progress"] == 100
    assert indexed_doc["chunk_size"] == 220
    assert indexed_doc["chunk_overlap"] == 40
    assert indexed_doc["chunk_strategy"] == "paragraph"
    first_chunk_count = len(indexed_doc["chunks"])
    assert first_chunk_count >= 2

    # Re-ingest with large chunk size merges into fewer chunks cleanly without stale vector count
    reingest_res = client.post(
        f"/api/v1/knowledge/documents/{pending_doc['id']}/ingest",
        headers=auth_headers(alice["access_token"]),
        json={"chunk_size": 2000, "chunk_overlap": 0, "chunk_strategy": "sliding"},
    )
    assert reingest_res.status_code == 200
    reindexed_doc = reingest_res.json()
    assert len(reindexed_doc["chunks"]) == 1

    cols_after = client.get(
        "/api/v1/knowledge/collections",
        headers=auth_headers(alice["access_token"]),
    )
    col_after = next(c for c in cols_after.json()["items"] if c["id"] == collection_id)
    assert col_after["total_vectors"] == 1
