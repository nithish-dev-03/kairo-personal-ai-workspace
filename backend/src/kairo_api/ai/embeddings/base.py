import hashlib
from typing import Protocol

from kairo_api.models import DEFAULT_EMBEDDING_DIMENSIONS


class EmbeddingProvider(Protocol):
    model_name: str

    def embed_text(self, text: str) -> list[float]:
        ...

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        ...


class FakeEmbeddingProvider:
    """Deterministic local embedding generator used strictly in tests."""

    def __init__(self, dimensions: int = DEFAULT_EMBEDDING_DIMENSIONS):
        self.dimensions = dimensions
        self.model_name = "fake-embedding-001"

    def embed_text(self, text: str) -> list[float]:
        digest = hashlib.sha256(text.strip().lower().encode("utf-8")).digest()
        vector: list[float] = []
        for idx in range(self.dimensions):
            byte_val = digest[idx % len(digest)]
            vector.append(((byte_val / 255.0) * 2.0) - 1.0)
        return vector

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        return [self.embed_text(item) for item in texts]
