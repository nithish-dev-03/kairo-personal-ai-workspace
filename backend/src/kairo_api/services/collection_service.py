import io
import logging
import re
import zipfile
from collections.abc import Sequence
from datetime import UTC, datetime
from xml.etree import ElementTree

from pypdf import PdfReader
from pypdf.errors import PdfReadError
from sqlalchemy import delete, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from kairo_api.ai.embeddings.base import EmbeddingProvider
from kairo_api.errors import AppError
from kairo_api.models import Collection, Document, KnowledgeChunk
from kairo_api.repositories import Repository, VectorRepository
from kairo_api.schemas import (
    ChunkStrategy,
    CollectionCreate,
    DocumentCreate,
    DocumentIngestRequest,
)

logger = logging.getLogger("kairo_api.knowledge")


def sanitize_text(text: str) -> str:
    """Strip NUL bytes and trim whitespace before PostgreSQL storage."""
    return text.replace("\x00", "").strip()


def extract_document_text(filename: str, raw_bytes: bytes) -> tuple[str, str]:
    """Extract clean UTF-8 text and normalized file_type from uploaded file bytes."""
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "txt"
    file_type = ext if ext in {"pdf", "md", "csv", "txt", "docx"} else "txt"

    if file_type == "pdf":
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            if reader.is_encrypted:
                reader.decrypt("")
            pages = [page.extract_text() or "" for page in reader.pages]
            text = sanitize_text("\n\n".join(pages))
        except (PdfReadError, OSError, ValueError, NotImplementedError, KeyError, TypeError) as exc:
            raise AppError(
                code="INVALID_DOCUMENT",
                message="Unable to parse PDF content. Ensure the PDF is not corrupted or password-locked.",
                status_code=400,
            ) from exc
        if not text:
            raise AppError(
                code="EMPTY_DOCUMENT",
                message="No selectable text found in this PDF (it may be scanned/image-only). Try Paste Text or a text-based PDF/MD/TXT file.",
                status_code=400,
            )
    elif file_type == "docx":
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes)) as archive:
                xml_bytes = archive.read("word/document.xml")
            root = ElementTree.fromstring(xml_bytes)
            paragraphs = [
                "".join(elem.itertext())
                for elem in root.iter()
                if elem.tag.endswith("}p")
            ]
            text = sanitize_text("\n".join(p for p in paragraphs if p.strip()))
        except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, OSError) as exc:
            raise AppError(
                code="INVALID_DOCUMENT",
                message="Unable to parse DOCX document content.",
                status_code=400,
            ) from exc
    else:
        try:
            text = sanitize_text(raw_bytes.decode("utf-8"))
        except UnicodeDecodeError:
            text = sanitize_text(raw_bytes.decode("latin-1", errors="replace"))

    if not text:
        raise AppError(
            code="EMPTY_DOCUMENT",
            message="No extractable text was found in this file.",
            status_code=400,
        )
    return text, file_type


def _sliding_windows(text: str, chunk_size: int, overlap: int) -> list[str]:
    if len(text) <= chunk_size:
        return [text]
    chunks: list[str] = []
    start = 0
    step = max(50, chunk_size - overlap)
    while start < len(text):
        piece = text[start : start + chunk_size].strip()
        if piece:
            chunks.append(piece)
        if start + chunk_size >= len(text):
            break
        start += step
    return chunks


def _pack_units(
    units: list[str],
    *,
    chunk_size: int,
    overlap: int,
    separator: str,
) -> list[str]:
    """Pack semantic units up to chunk_size with tail overlap carry-over."""
    chunks: list[str] = []
    current = ""
    for unit in units:
        part = unit.strip()
        if not part:
            continue
        if len(part) > chunk_size:
            if current:
                chunks.append(current)
                current = ""
            chunks.extend(_sliding_windows(part, chunk_size, overlap))
            continue

        candidate = f"{current}{separator}{part}" if current else part
        if len(candidate) <= chunk_size:
            current = candidate
            continue

        chunks.append(current)
        carry = current[-overlap:].strip() if overlap > 0 else ""
        if carry and len(carry) + len(separator) + len(part) <= chunk_size:
            current = f"{carry}{separator}{part}"
        else:
            current = part

    if current:
        chunks.append(current)
    return chunks


def chunk_text(
    text: str,
    *,
    chunk_size: int = 600,
    overlap: int = 80,
    strategy: ChunkStrategy = "sliding",
) -> list[str]:
    """Split document text into chunks using sliding, paragraph, or sentence boundaries."""
    cleaned = text.strip()
    if not cleaned:
        return []
    safe_size = max(150, chunk_size)
    safe_overlap = max(0, min(overlap, safe_size - 1))

    if strategy == "paragraph":
        units = re.split(r"\n\s*\n+", cleaned)
        return _pack_units(
            units,
            chunk_size=safe_size,
            overlap=safe_overlap,
            separator="\n\n",
        )
    if strategy == "sentence":
        units = re.split(r"(?<=[.!?])\s+|\n+", cleaned)
        return _pack_units(
            units,
            chunk_size=safe_size,
            overlap=safe_overlap,
            separator=" ",
        )
    return _sliding_windows(cleaned, safe_size, safe_overlap)


class CollectionService:
    def __init__(
        self,
        db: Session,
        workspace_id: str,
        user_id: str,
        embedder: EmbeddingProvider | None = None,
    ):
        self.db = db
        self.workspace_id = workspace_id
        self.user_id = user_id
        self.embedder = embedder
        self.repository = Repository(
            db=db,
            model=Collection,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        self.doc_repository = Repository(
            db=db,
            model=Document,
            workspace_id=workspace_id,
            user_id=user_id,
        )
        self.vector_repository = VectorRepository(
            db=db,
            workspace_id=workspace_id,
            user_id=user_id,
        )

    def list(self, offset: int, limit: int):
        return self.repository.list(offset=offset, limit=limit)

    def get_collection(self, collection_id: str) -> Collection:
        return self.repository.get_or_forbid(collection_id, resource_name="Collection")

    def create(self, payload: CollectionCreate) -> Collection:
        collection = Collection(
            **payload.model_dump(),
            embedding_model=self.embedder.model_name if self.embedder else None,
        )
        return self.repository.add(collection)

    def delete_collection(self, collection_id: str) -> None:
        collection = self.get_collection(collection_id)
        self.repository.delete(collection)

    def list_documents(
        self,
        *,
        collection_id: str | None = None,
        offset: int = 0,
        limit: int = 50,
    ) -> tuple[Sequence[Document], int]:
        if collection_id:
            self.get_collection(collection_id)
            stmt = (
                select(Document)
                .where(
                    Document.workspace_id == self.workspace_id,
                    Document.user_id == self.user_id,
                    Document.collection_id == collection_id,
                )
                .order_by(Document.created_at.desc())
                .offset(offset)
                .limit(limit)
            )
            items = self.db.scalars(stmt).all()
            return items, len(items)
        return self.doc_repository.list(offset=offset, limit=limit)

    def get_document(self, document_id: str) -> Document:
        return self.doc_repository.get_or_forbid(document_id, resource_name="Document")

    def get_document_chunks(self, document_id: str) -> Sequence[KnowledgeChunk]:
        self.get_document(document_id)
        return self.db.scalars(
            select(KnowledgeChunk)
            .where(
                KnowledgeChunk.workspace_id == self.workspace_id,
                KnowledgeChunk.user_id == self.user_id,
                KnowledgeChunk.document_id == document_id,
            )
            .order_by(KnowledgeChunk.chunk_index.asc())
        ).all()

    def _run_document_ingestion(
        self,
        *,
        doc: Document,
        collection: Collection,
        source_text: str,
        chunk_size: int,
        chunk_overlap: int,
        chunk_strategy: ChunkStrategy,
    ) -> None:
        """Chunk source_text, embed chunks if configured, and replace prior chunks."""
        segments = chunk_text(
            source_text,
            chunk_size=chunk_size,
            overlap=chunk_overlap,
            strategy=chunk_strategy,
        )

        old_count = len(self.get_document_chunks(doc.id))
        if old_count:
            self.db.execute(
                delete(KnowledgeChunk).where(
                    KnowledgeChunk.workspace_id == self.workspace_id,
                    KnowledgeChunk.user_id == self.user_id,
                    KnowledgeChunk.document_id == doc.id,
                )
            )
            collection.total_vectors = max(0, collection.total_vectors - old_count)

        doc.chunk_size = chunk_size
        doc.chunk_overlap = chunk_overlap
        doc.chunk_strategy = chunk_strategy
        doc.status = "processing"
        doc.progress = 25
        doc.error_message = None

        embeddings: list[list[float] | None] = [None] * len(segments)
        embedding_model: str | None = None

        if self.embedder is not None and segments:
            try:
                vectors = self.embedder.embed_texts(segments)
                embeddings = list(vectors)
                embedding_model = self.embedder.model_name
            except (AppError, OSError, RuntimeError, ValueError):
                logger.warning("Document embedding failed; storing chunks without vectors")
                doc.error_message = "Stored text chunks; vector embedding failed"

        for idx, segment in enumerate(segments, start=1):
            chunk = KnowledgeChunk(
                workspace_id=self.workspace_id,
                user_id=self.user_id,
                collection_id=collection.id,
                document_id=doc.id,
                chunk_index=idx,
                content=segment,
                token_count=max(1, len(segment.split())),
                page_or_section=f"Section {idx}",
                embedding=embeddings[idx - 1] if idx - 1 < len(embeddings) else None,
                embedding_model=embedding_model,
            )
            self.db.add(chunk)

        doc.status = "indexed"
        doc.progress = 100
        doc.updated_at = datetime.now(UTC)

        collection.total_vectors = collection.total_vectors + len(segments)
        if embedding_model:
            collection.embedding_model = embedding_model
        collection.updated_at = datetime.now(UTC)

    def create_document(
        self,
        payload: DocumentCreate,
        *,
        original_size_bytes: int | None = None,
    ) -> Document:
        collection = self.get_collection(payload.collection_id)
        cleaned_content = sanitize_text(payload.content)
        if not cleaned_content:
            raise AppError(
                code="EMPTY_DOCUMENT",
                message="Document content cannot be empty.",
                status_code=400,
            )
        raw_bytes = cleaned_content.encode("utf-8")

        doc = Document(
            workspace_id=self.workspace_id,
            user_id=self.user_id,
            collection_id=collection.id,
            filename=payload.filename,
            file_type=payload.file_type,
            size_bytes=original_size_bytes or len(raw_bytes),
            status="pending",
            progress=0,
            preview_excerpt=cleaned_content[:260],
            source_content=cleaned_content,
            chunk_size=payload.chunk_size,
            chunk_overlap=payload.chunk_overlap,
            chunk_strategy=payload.chunk_strategy,
        )
        self.db.add(doc)
        self.db.flush()

        collection.document_count = collection.document_count + 1
        collection.updated_at = datetime.now(UTC)

        if payload.auto_ingest:
            self._run_document_ingestion(
                doc=doc,
                collection=collection,
                source_text=cleaned_content,
                chunk_size=payload.chunk_size,
                chunk_overlap=payload.chunk_overlap,
                chunk_strategy=payload.chunk_strategy,
            )

        self.db.commit()
        self.db.refresh(doc)
        return doc

    def ingest_document(
        self,
        document_id: str,
        config: DocumentIngestRequest,
    ) -> Document:
        """Chunk and embed an existing pending or indexed document with custom config."""
        doc = self.get_document(document_id)
        collection = self.get_collection(doc.collection_id)
        source_text = sanitize_text(doc.source_content or doc.preview_excerpt or "")
        if not source_text:
            raise AppError(
                code="EMPTY_DOCUMENT",
                message="No stored text is available to ingest for this document. Re-upload the file to index it.",
                status_code=400,
            )

        self._run_document_ingestion(
            doc=doc,
            collection=collection,
            source_text=source_text,
            chunk_size=config.chunk_size,
            chunk_overlap=config.chunk_overlap,
            chunk_strategy=config.chunk_strategy,
        )
        self.db.commit()
        self.db.refresh(doc)
        return doc

    def upload_document_bytes(
        self,
        *,
        collection_id: str,
        filename: str,
        raw_bytes: bytes,
        auto_ingest: bool = True,
        chunk_size: int = 600,
        chunk_overlap: int = 80,
        chunk_strategy: ChunkStrategy = "sliding",
    ) -> Document:
        text, file_type = extract_document_text(filename, raw_bytes)
        payload = DocumentCreate(
            collection_id=collection_id,
            filename=filename,
            file_type=file_type,  # type: ignore[arg-type]
            content=text[:500_000],
            auto_ingest=auto_ingest,
            chunk_size=chunk_size,
            chunk_overlap=chunk_overlap,
            chunk_strategy=chunk_strategy,
        )
        return self.create_document(payload, original_size_bytes=len(raw_bytes))

    def delete_document(self, document_id: str) -> None:
        doc = self.get_document(document_id)
        collection = self.get_collection(doc.collection_id)
        chunks = self.get_document_chunks(doc.id)

        collection.document_count = max(0, collection.document_count - 1)
        collection.total_vectors = max(0, collection.total_vectors - len(chunks))
        collection.updated_at = datetime.now(UTC)

        self.db.delete(doc)
        self.db.commit()

    def search(
        self,
        *,
        query: str,
        collection_id: str | None = None,
        limit: int = 8,
    ) -> list[dict]:
        if collection_id:
            self.get_collection(collection_id)

        if self.embedder is not None and query.strip():
            try:
                q_vec = self.embedder.embed_text(query)
                hits = self.vector_repository.search_chunks(
                    query_embedding=q_vec,
                    collection_id=collection_id,
                    limit=limit,
                    min_score=0.0,
                )
                if hits:
                    return [
                        {
                            "chunk_id": hit.chunk.id,
                            "document_id": hit.chunk.document_id,
                            "filename": hit.filename,
                            "page_or_section": hit.chunk.page_or_section,
                            "content": hit.chunk.content,
                            "score": round(hit.score, 4),
                        }
                        for hit in hits
                    ]
            except (AppError, OSError, RuntimeError, SQLAlchemyError, ValueError):
                logger.warning("Chunk vector search failed; using keyword fallback")

        stmt = (
            select(KnowledgeChunk, Document.filename)
            .join(Document, Document.id == KnowledgeChunk.document_id)
            .where(
                KnowledgeChunk.workspace_id == self.workspace_id,
                KnowledgeChunk.user_id == self.user_id,
            )
        )
        if collection_id:
            stmt = stmt.where(KnowledgeChunk.collection_id == collection_id)
        rows = self.db.execute(stmt).all()
        q = query.strip().lower()
        results = []
        for chunk, filename in rows:
            if not q or q in chunk.content.lower() or q in filename.lower():
                results.append(
                    {
                        "chunk_id": chunk.id,
                        "document_id": chunk.document_id,
                        "filename": filename,
                        "page_or_section": chunk.page_or_section,
                        "content": chunk.content,
                        "score": 0.75 if q else 1.0,
                    }
                )
        return results[:limit]
