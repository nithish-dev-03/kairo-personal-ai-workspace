import logging

from google import genai
from google.genai import types

from kairo_api.config import get_settings
from kairo_api.errors import AppError
from kairo_api.models import DEFAULT_EMBEDDING_DIMENSIONS

logger = logging.getLogger("kairo_api.ai.embeddings")


class GeminiEmbeddingProvider:
    """Generates normalized vector embeddings via the Google GenAI SDK."""

    def __init__(
        self,
        *,
        api_key: str,
        model_name: str = "gemini-embedding-001",
        dimensions: int = DEFAULT_EMBEDDING_DIMENSIONS,
    ):
        if not api_key:
            raise AppError(
                code="PROVIDER_NOT_CONFIGURED",
                message="Gemini API key is required for embeddings",
                status_code=400,
            )
        self.api_key = api_key
        self.model_name = model_name
        self.dimensions = dimensions

    def _client(self) -> genai.Client:
        settings = get_settings()
        timeout_ms = int(settings.gemini_request_timeout_seconds * 1000)
        return genai.Client(
            api_key=self.api_key,
            http_options=types.HttpOptions(timeout=timeout_ms),
        )

    def embed_text(self, text: str) -> list[float]:
        vectors = self.embed_texts([text])
        return vectors[0]

    def embed_texts(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        try:
            client = self._client()
            vectors: list[list[float]] = []
            batch_size = 50
            for start in range(0, len(texts), batch_size):
                batch = texts[start : start + batch_size]
                result = client.models.embed_content(
                    model=self.model_name,
                    contents=batch,
                    config=types.EmbedContentConfig(
                        output_dimensionality=self.dimensions,
                    ),
                )
                embeddings = result.embeddings or []
                vectors.extend(list(item.values or []) for item in embeddings)
            return vectors
        except Exception as exc:
            logger.warning("Gemini embedding failure", extra={"code": "GEMINI_EMBEDDING_ERROR"})
            raise AppError(
                code="EMBEDDING_FAILED",
                message="Unable to generate embeddings with Gemini",
                status_code=502,
            ) from exc
