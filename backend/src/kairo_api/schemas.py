import base64
import binascii
import re
from datetime import date, datetime
from typing import Any, Literal, Self

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
    model_validator,
)

_IMAGE_DATA_URL_RE = re.compile(
    r"^data:(image/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$"
)
_MAX_IMAGE_BYTES = 6_000_000


class APIModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class Page(APIModel):
    items: list[Any]
    total: int


class ErrorDetail(APIModel):
    code: str
    message: str
    request_id: str


class ErrorEnvelope(APIModel):
    error: ErrorDetail


class HealthResponse(APIModel):
    status: str
    service: str
    version: str
    database: str | None = None


# --- Auth & User ---


class RegisterRequest(APIModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=2, max_length=200)
    workspace_name: str | None = Field(default=None, min_length=2, max_length=200)
    workspace_slug: str | None = Field(default=None, min_length=2, max_length=100)


class LoginRequest(APIModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(APIModel):
    refresh_token: str = Field(min_length=16, max_length=512)


class LogoutRequest(APIModel):
    refresh_token: str | None = Field(default=None, max_length=512)


class ForgotPasswordRequest(APIModel):
    email: EmailStr


class ForgotPasswordResponse(APIModel):
    message: str
    reset_token: str | None = None


class ResetPasswordRequest(APIModel):
    token: str = Field(min_length=16, max_length=512)
    new_password: str = Field(min_length=8, max_length=128)


class UserUpdate(APIModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    role: str | None = Field(default=None, min_length=1, max_length=100)
    workspace_name: str | None = Field(default=None, min_length=1, max_length=200)
    workspace_slug: str | None = Field(default=None, min_length=1, max_length=100)


class UserResponse(APIModel):
    id: str
    workspace_id: str
    email: str
    name: str
    role: str
    workspace_name: str
    workspace_slug: str
    is_active: bool
    is_verified: bool
    created_at: datetime
    last_login_at: datetime | None = None


class AuthResponse(APIModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: UserResponse


# --- Tasks ---


class TaskBase(APIModel):
    title: str = Field(min_length=1, max_length=200)
    description: str | None = None
    status: Literal["today", "upcoming", "in_progress", "completed"] = "today"
    priority: Literal["high", "medium", "low"] = "medium"
    due_date: date | None = None
    due_time_label: str | None = None
    reminder: str | None = None
    tags: list[str] = Field(default_factory=list)


class TaskCreate(TaskBase):
    pass


class TaskUpdate(APIModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    status: Literal["today", "upcoming", "in_progress", "completed"] | None = None
    priority: Literal["high", "medium", "low"] | None = None
    due_date: date | None = None
    due_time_label: str | None = None
    reminder: str | None = None
    tags: list[str] | None = None


class TaskResponse(TaskBase):
    id: str
    created_at: datetime
    updated_at: datetime


# --- Memories ---


class MemoryBase(APIModel):
    category: Literal["semantic", "episodic", "procedural", "preferences", "working"]
    content: str = Field(min_length=1)
    source: str = "manual"
    source_snippet: str | None = None
    confidence: int = Field(default=50, ge=0, le=100)
    importance: int = Field(default=50, ge=0, le=100)
    decay_curve: Literal["persistent", "logarithmic", "exponential"] = "persistent"
    related_entities: list[str] = Field(default_factory=list)


class MemoryCreate(MemoryBase):
    pass


class MemoryUpdate(APIModel):
    category: Literal["semantic", "episodic", "procedural", "preferences", "working"] | None = None
    content: str | None = Field(default=None, min_length=1)
    source: str | None = None
    source_snippet: str | None = None
    confidence: int | None = Field(default=None, ge=0, le=100)
    importance: int | None = Field(default=None, ge=0, le=100)
    decay_curve: Literal["persistent", "logarithmic", "exponential"] | None = None
    related_entities: list[str] | None = None


class MemoryResponse(MemoryBase):
    id: str
    embedding_model: str | None = None
    has_embedding: bool = False
    created_at: datetime
    updated_at: datetime


class MemorySearchResult(APIModel):
    memory: MemoryResponse
    score: float


class MemoryExtractRequest(APIModel):
    text: str | None = Field(default=None, max_length=30_000)
    conversation_id: str | None = None
    model: str = ""
    source: str = Field(default="AI Extraction", min_length=1, max_length=120)


class MemoryExtractResponse(APIModel):
    created: list[MemoryResponse] = Field(default_factory=list)
    skipped_duplicates: int = 0
    model: str = ""


class MemoryReindexResponse(APIModel):
    reindexed: int
    total: int


class MemoryConsolidateRequest(APIModel):
    dry_run: bool = False
    similarity_threshold: float = Field(default=0.78, ge=0.5, le=0.98)
    promote_working: bool = True
    prune_decayed: bool = False
    min_retention_score: float = Field(default=20.0, ge=0.0, le=95.0)
    model: str = ""


class ConsolidationMergePreview(APIModel):
    source_ids: list[str]
    source_contents: list[str]
    merged_content: str
    category: Literal["semantic", "episodic", "procedural", "preferences", "working"]
    decay_curve: Literal["persistent", "logarithmic", "exponential"]
    confidence: int
    importance: int
    related_entities: list[str]
    similarity_score: float


class ConsolidationPromotionPreview(APIModel):
    memory_id: str
    content: str
    from_category: Literal["semantic", "episodic", "procedural", "preferences", "working"]
    to_category: Literal["semantic", "episodic", "procedural", "preferences", "working"]
    to_decay_curve: Literal["persistent", "logarithmic", "exponential"]


class MemoryConsolidateResponse(APIModel):
    dry_run: bool
    merged_groups: list[ConsolidationMergePreview] = Field(default_factory=list)
    promoted: list[ConsolidationPromotionPreview] = Field(default_factory=list)
    pruned_ids: list[str] = Field(default_factory=list)
    created_memories: list[MemoryResponse] = Field(default_factory=list)
    removed_count: int = 0
    total_before: int = 0
    total_after: int = 0
    model: str = ""


# --- Conversations & Chat ---


class ConversationCreate(APIModel):
    title: str = Field(default="New conversation", min_length=1, max_length=200)
    model: str = ""


class ConversationUpdate(APIModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    pinned: bool | None = None
    model: str | None = None


class MessageUpdate(APIModel):
    content: str = Field(min_length=1, max_length=20_000)


class ChatCitation(APIModel):
    id: str
    label: str
    source_type: Literal["document", "memory", "web"]
    location: str | None = None
    confidence: float | None = None
    title: str | None = None
    url: str | None = None
    snippet: str | None = None
    source: str | None = None
    published_at: str | None = None
    citation_type: Literal["document", "memory", "web"] | None = None
    domain: str | None = None
    supported_segments: list[str] = Field(default_factory=list)


class ToolCallBadgeResponse(APIModel):
    id: str
    tool_name: str
    arguments_summary: str = ""
    duration_ms: int = 0


class WorkspaceToolResponse(APIModel):
    id: str
    name: str
    description: str
    category: str
    enabled: bool
    parameters_schema: dict = Field(default_factory=dict)
    config: dict = Field(default_factory=dict)
    metadata: dict = Field(default_factory=dict)


class WorkspaceToolUpdate(APIModel):
    enabled: bool | None = None
    config: dict | None = None


class ToolTestRequest(APIModel):
    args: dict = Field(default_factory=dict)
    client_timezone: str | None = Field(default=None, max_length=100)
    client_location: dict | None = None


class ToolTestResponse(APIModel):
    tool_id: str
    tool_name: str
    arguments_summary: str
    duration_ms: int
    result: dict = Field(default_factory=dict)


class ChatAttachmentPayload(APIModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=200)
    mime_type: Literal["image/png", "image/jpeg", "image/webp", "image/gif"]
    data_url: str = Field(min_length=24, max_length=8_500_000)

    @field_validator("data_url")
    @classmethod
    def validate_data_url(cls, value: str) -> str:
        match = _IMAGE_DATA_URL_RE.match(value.strip())
        if not match:
            raise ValueError("Attachment must be a base64 PNG, JPEG, WEBP, or GIF data URL")
        try:
            decoded = base64.b64decode(match.group(2), validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("Invalid base64 image payload") from exc
        if not decoded or len(decoded) > _MAX_IMAGE_BYTES:
            raise ValueError("Image attachment must be non-empty and under 6 MB")
        return value.strip()


class MessageResponse(APIModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    input_tokens: int = 0
    output_tokens: int = 0
    citations: list[ChatCitation] = Field(default_factory=list)
    tool_calls: list[ToolCallBadgeResponse] = Field(default_factory=list)
    attachments: list[ChatAttachmentPayload] = Field(default_factory=list)
    created_at: datetime


class ConversationResponse(APIModel):
    id: str
    title: str
    preview: str
    model: str
    pinned: bool
    updated_at: datetime
    messages: list[MessageResponse] = Field(default_factory=list)


class PendingConfirmationPayload(APIModel):
    token: str
    integration: str = "github"
    tool_name: str
    display_name: str
    permission: Literal["read", "write", "admin"]
    arguments: dict = Field(default_factory=dict)
    reason: str = ""


class ChatRequest(APIModel):
    conversation_id: str
    message: str = Field(default="", max_length=20_000)
    model: str = ""
    attachments: list[ChatAttachmentPayload] = Field(default_factory=list, max_length=4)
    enabled_tools: list[str] | None = None
    client_timezone: str | None = Field(default=None, max_length=100)
    client_location: dict | None = None
    search_mode: Literal["automatic", "always", "manual"] | None = None
    force_web_search: bool = False
    approved_action_tokens: list[str] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def ensure_message_or_attachment(self) -> Self:
        if not self.message.strip() and not self.attachments:
            raise ValueError("Either message text or at least one image attachment is required")
        return self


class RegenerateRequest(APIModel):
    conversation_id: str
    model: str = ""
    user_message_id: str | None = None
    enabled_tools: list[str] | None = None
    client_timezone: str | None = Field(default=None, max_length=100)
    client_location: dict | None = None
    search_mode: Literal["automatic", "always", "manual"] | None = None
    force_web_search: bool = False
    approved_action_tokens: list[str] = Field(default_factory=list, max_length=8)


class TokenUsage(APIModel):
    input_tokens: int = 0
    output_tokens: int = 0


class ChatResponse(APIModel):
    message_id: str
    role: Literal["assistant"]
    content: str
    model: str
    usage: TokenUsage
    citations: list[ChatCitation] = Field(default_factory=list)
    tool_calls: list[ToolCallBadgeResponse] = Field(default_factory=list)
    pending_confirmations: list[PendingConfirmationPayload] = Field(default_factory=list)


class VoiceTranscribeResponse(APIModel):
    text: str
    model: str


class VoiceTtsRequest(APIModel):
    text: str = Field(min_length=1, max_length=12_000)
    model: str = ""
    voice: str = Field(default="Kore", min_length=1, max_length=120)


class GeminiVoiceResponse(APIModel):
    id: str
    display_name: str
    language_code: str = ""
    accent: str = ""
    gender: str = ""
    pitch: str = ""
    persona: str = ""
    description: str = ""
    voice_type: str = "prebuilt"


class GeminiVoicesResponse(APIModel):
    voices: list[GeminiVoiceResponse]


# --- Knowledge Base ---


class CollectionCreate(APIModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""


class CollectionResponse(APIModel):
    id: str
    name: str
    description: str
    embedding_model: str | None
    document_count: int
    total_vectors: int
    created_at: datetime
    updated_at: datetime


ChunkStrategy = Literal["sliding", "paragraph", "sentence"]
DocumentStatus = Literal["indexed", "processing", "queued", "pending", "error"]


class ChunkConfigMixin(APIModel):
    chunk_size: int = Field(default=600, ge=150, le=4000)
    chunk_overlap: int = Field(default=80, ge=0, le=1000)
    chunk_strategy: ChunkStrategy = "sliding"

    @model_validator(mode="after")
    def validate_chunk_bounds(self) -> Self:
        if self.chunk_overlap >= self.chunk_size:
            raise ValueError("chunk_overlap must be smaller than chunk_size")
        return self


class DocumentCreate(ChunkConfigMixin):
    collection_id: str
    filename: str = Field(min_length=1, max_length=255)
    file_type: Literal["pdf", "md", "csv", "txt", "docx"] = "txt"
    content: str = Field(min_length=1, max_length=500_000)
    auto_ingest: bool = True


class DocumentIngestRequest(ChunkConfigMixin):
    pass


class KnowledgeChunkResponse(APIModel):
    id: str
    chunk_index: int
    content: str
    token_count: int
    page_or_section: str


class DocumentResponse(APIModel):
    id: str
    collection_id: str
    filename: str
    file_type: str
    size_bytes: int
    status: DocumentStatus
    progress: int
    error_message: str | None = None
    preview_excerpt: str = ""
    chunk_size: int = 600
    chunk_overlap: int = 80
    chunk_strategy: ChunkStrategy = "sliding"
    char_count: int = 0
    created_at: datetime
    updated_at: datetime
    chunks: list[KnowledgeChunkResponse] = Field(default_factory=list)


class KnowledgeSearchResult(APIModel):
    chunk_id: str
    document_id: str
    filename: str
    page_or_section: str
    content: str
    score: float


# --- Notifications ---


class NotificationResponse(APIModel):
    id: str
    title: str
    description: str
    category: Literal["agent", "memory", "task", "system"]
    read: bool
    action_route: str | None = None
    created_at: datetime


class NotificationReadResponse(APIModel):
    id: str
    read: bool


# --- Providers ---


class ProviderSettingsUpdate(APIModel):
    api_key: str | None = Field(default=None, min_length=20, max_length=500)
    selected_model: str | None = Field(default=None, max_length=120)


class ProviderSettingsResponse(APIModel):
    provider: str
    configured: bool
    masked_api_key: str | None
    selected_model: str | None
    status: Literal["connected", "disconnected", "error"]
    last_validated_at: datetime | None
    error_message: str | None = None


class ProviderTestResponse(APIModel):
    provider: str
    status: Literal["connected", "error"]
    message: str
    last_validated_at: datetime | None


class GoogleModelResponse(APIModel):
    name: str
    display_name: str
    description: str
    input_token_limit: int | None = None
    output_token_limit: int | None = None
    supported_generation_methods: list[str] = Field(default_factory=list)


class GoogleModelsResponse(APIModel):
    models: list[GoogleModelResponse]


# --- Workflows ---


WorkflowNodeKind = Literal[
    "trigger",
    "memory",
    "knowledge",
    "orchestrator",
    "agent",
    "tool",
    "approval",
    "output",
]


class WorkflowNodePosition(APIModel):
    x: float = 0
    y: float = 0


class WorkflowNodePayload(APIModel):
    id: str = Field(min_length=1, max_length=80)
    kind: WorkflowNodeKind
    title: str = Field(min_length=1, max_length=120)
    subtitle: str = Field(default="", max_length=240)
    position: WorkflowNodePosition = Field(default_factory=WorkflowNodePosition)
    config: dict = Field(default_factory=dict)


class WorkflowEdgePayload(APIModel):
    id: str = Field(min_length=1, max_length=80)
    source: str = Field(min_length=1, max_length=80)
    target: str = Field(min_length=1, max_length=80)
    animated: bool = True


class WorkflowCreate(APIModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=1000)
    model: str = Field(default="", max_length=120)
    nodes: list[WorkflowNodePayload] = Field(default_factory=list, max_length=40)
    edges: list[WorkflowEdgePayload] = Field(default_factory=list, max_length=80)
    enabled: bool = True


class WorkflowUpdate(APIModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=1000)
    model: str | None = Field(default=None, max_length=120)
    nodes: list[WorkflowNodePayload] | None = Field(default=None, max_length=40)
    edges: list[WorkflowEdgePayload] | None = Field(default=None, max_length=80)
    enabled: bool | None = None


class WorkflowResponse(APIModel):
    id: str
    name: str
    description: str
    model: str
    nodes: list[WorkflowNodePayload] = Field(default_factory=list)
    edges: list[WorkflowEdgePayload] = Field(default_factory=list)
    enabled: bool
    last_run_status: str | None = None
    last_run_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class WorkflowRunRequest(APIModel):
    input_text: str = Field(min_length=1, max_length=8000)
    model: str = Field(default="", max_length=120)
    client_timezone: str | None = Field(default=None, max_length=100)
    client_location: str | None = Field(default=None, max_length=200)


class WorkflowApprovalRequest(APIModel):
    approved: bool = True
    note: str = Field(default="", max_length=1000)


class WorkflowRunLogResponse(APIModel):
    id: str
    timestamp: str
    node_code: str
    message: str
    level: Literal["info", "success", "warning", "error"] = "info"


class WorkflowRunResponse(APIModel):
    id: str
    workflow_id: str
    status: Literal["running", "waiting_approval", "completed", "failed", "rejected"]
    input_text: str
    output_text: str = ""
    model: str = ""
    node_states: dict = Field(default_factory=dict)
    logs: list[WorkflowRunLogResponse] = Field(default_factory=list)
    citations: list[ChatCitation] = Field(default_factory=list)
    tool_calls: list[ToolCallBadgeResponse] = Field(default_factory=list)
    pending_node_id: str | None = None
    duration_ms: int = 0
    started_at: datetime
    completed_at: datetime | None = None
