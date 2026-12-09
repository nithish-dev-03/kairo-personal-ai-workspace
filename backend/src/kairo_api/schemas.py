from __future__ import annotations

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

from kairo_api.models import PlatformRole, WorkspaceRole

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
    model_config = ConfigDict(from_attributes=True, extra="forbid")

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
    """Self-service profile fields only; authorization attributes are strictly forbidden."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    workspace_name: str | None = Field(default=None, min_length=1, max_length=200)
    workspace_slug: str | None = Field(default=None, min_length=1, max_length=100)


class UserResponse(APIModel):
    id: str
    workspace_id: str
    email: str
    name: str
    role: WorkspaceRole = WorkspaceRole.MEMBER
    platform_role: PlatformRole = PlatformRole.USER
    platform_roles: list[str] = Field(default_factory=list)
    workspace_role: WorkspaceRole = WorkspaceRole.MEMBER
    permissions: list[str] = Field(default_factory=list)
    workspace_name: str
    workspace_slug: str
    is_active: bool
    is_verified: bool
    suspended_at: datetime | None = None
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
    version: int = 1
    updated_at: datetime
    messages: list[MessageResponse] = Field(default_factory=list)
    context_status: ConversationContextStatusResponse | None = None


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
    context_status: ConversationContextStatusResponse | None = None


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


# --- Context Management & Conversation Compaction ---


CompactionLifecycleState = Literal[
    "IDLE",
    "ELIGIBLE",
    "RECOMMENDED",
    "PREVIEWING",
    "AWAITING_CONFIRMATION",
    "COMPACTING",
    "COMPLETED",
    "DISMISSED",
    "FAILED",
    "CANCELLED",
]


class ContextManagementSettingsResponse(APIModel):
    manual_min_pct: int = Field(default=5, ge=1, le=30)
    smart_threshold_pct: int = Field(default=85, ge=50, le=95)
    target_usage_pct: int = Field(default=65, ge=30, le=80)
    smart_recommendations_enabled: bool = True
    updated_at: datetime | None = None


class ContextManagementSettingsUpdate(APIModel):
    manual_min_pct: int | None = Field(default=None, ge=1, le=30)
    smart_threshold_pct: int | None = Field(default=None, ge=50, le=95)
    target_usage_pct: int | None = Field(default=None, ge=30, le=80)
    smart_recommendations_enabled: bool | None = None

    @model_validator(mode="after")
    def validate_threshold_vs_target_when_paired(self) -> Self:
        if (
            self.smart_threshold_pct is not None
            and self.target_usage_pct is not None
            and self.target_usage_pct > self.smart_threshold_pct - 10
        ):
            raise ValueError(
                "Target context usage after compaction must be at least 10 percentage points below the smart compaction threshold."
            )
        return self


class ContextTokenBreakdown(APIModel):
    system_tokens: int = 0
    summary_tokens: int = 0
    history_tokens: int = 0
    tools_tokens: int = 0
    rag_tokens: int = 0
    attachment_tokens: int = 0
    total_projected_tokens: int = 0


class ActiveCompactionSummary(APIModel):
    compaction_id: str
    summary_text: str
    is_user_edited: bool = False
    compacted_turn_count: int = 0
    compacted_message_count: int = 0
    retained_message_count: int = 0
    before_tokens: int = 0
    after_tokens: int = 0
    saved_tokens: int = 0
    before_usage_pct: float = 0.0
    after_usage_pct: float = 0.0
    summary_tokens: int = 0
    source_start_message_id: str | None = None
    source_end_message_id: str | None = None
    model_used: str = ""
    compaction_type: str = "MANUAL"
    completed_at: datetime | None = None


class ConversationContextStatusResponse(APIModel):
    conversation_id: str
    conversation_version: int = 1
    provider: str = "gemini"
    model: str = ""
    model_context_capacity: int
    reserved_output_tokens: int
    safety_margin: int
    effective_input_budget: int
    budget_source: Literal[
        "provider_catalog",
        "model_family_estimate",
        "conservative_fallback",
    ]
    estimated_input_tokens: int
    provider_reported_input_tokens: int | None = None
    measurement_type: Literal["estimated", "hybrid_calibrated", "provider_reported"]
    usage_pct: float
    breakdown: ContextTokenBreakdown
    lifecycle_state: CompactionLifecycleState
    decision_reason: str
    decision_explanation: str
    manual_eligible: bool
    manual_ineligible_reason: str | None = None
    smart_recommended: bool
    smart_dismissed: bool = False
    approaching_hard_limit: bool = False
    eligible_turn_count: int = 0
    total_turn_count: int = 0
    settings: ContextManagementSettingsResponse
    active_summary: ActiveCompactionSummary | None = None


class CompactionAffectedMessage(APIModel):
    id: str
    role: Literal["user", "assistant"]
    content_preview: str
    created_at: datetime
    token_estimate: int = 0
    has_attachments: bool = False
    has_tool_calls: bool = False


class CompactionPreviewRequest(APIModel):
    mode: Literal["MANUAL", "SMART_RECOMMENDATION"] = "MANUAL"
    model: str | None = Field(default=None, max_length=120)
    regenerate: bool = False


class CompactionPreviewResponse(APIModel):
    compaction_id: str | None = None
    eligible: bool
    reason_code: str
    reason_message: str
    mode: Literal["MANUAL", "SMART_RECOMMENDATION"]
    status: CompactionLifecycleState
    conversation_id: str
    conversation_version: int
    model_used: str
    budget_source: Literal[
        "provider_catalog",
        "model_family_estimate",
        "conservative_fallback",
    ]
    effective_input_budget: int
    before_tokens: int
    after_tokens: int
    estimated_saved_tokens: int
    before_usage_pct: float
    after_usage_pct: float
    compacted_turn_count: int
    compacted_message_count: int
    retained_turn_count: int
    retained_message_count: int
    proposed_summary: str = ""
    has_existing_user_edited_summary: bool = False
    affected_messages: list[CompactionAffectedMessage] = Field(default_factory=list)
    retained_messages: list[CompactionAffectedMessage] = Field(default_factory=list)
    confirmation_required: bool = True
    hierarchical_used: bool = False


class CompactionConfirmRequest(APIModel):
    compaction_id: str = Field(min_length=1, max_length=64)
    expected_conversation_version: int = Field(ge=1)
    confirm: bool = True
    edited_summary: str | None = Field(default=None, max_length=40_000)


class CompactionHistoryItemResponse(APIModel):
    id: str
    conversation_id: str
    compaction_type: str
    status: str
    summary_text: str
    edited_summary_text: str | None = None
    is_user_edited: bool = False
    is_active: bool = False
    source_start_message_id: str | None = None
    source_end_message_id: str | None = None
    source_message_ids: list[str] = Field(default_factory=list)
    compacted_turn_count: int = 0
    compacted_message_count: int = 0
    retained_message_count: int = 0
    before_tokens: int = 0
    after_tokens: int = 0
    saved_tokens: int = 0
    before_usage_pct: float = 0.0
    after_usage_pct: float = 0.0
    effective_input_budget: int = 0
    model_used: str = ""
    provider_used: str = "gemini"
    target_usage_pct: int = 65
    trigger_threshold_pct: int | None = None
    conversation_version_before: int = 1
    conversation_version_after: int | None = None
    failure_reason_code: str | None = None
    created_at: datetime
    completed_at: datetime | None = None


class CompactionConfirmResponse(APIModel):
    compaction_id: str
    status: CompactionLifecycleState
    conversation_id: str
    conversation_version: int
    context_status: ConversationContextStatusResponse
    history_item: CompactionHistoryItemResponse


class CompactionDismissRequest(APIModel):
    expected_conversation_version: int | None = Field(default=None, ge=1)


class CompactionSummaryUpdateRequest(APIModel):
    summary_text: str = Field(min_length=10, max_length=40_000)
    expected_conversation_version: int | None = Field(default=None, ge=1)


class CompactionCancelRequest(APIModel):
    compaction_id: str = Field(min_length=1, max_length=64)


# --- Hybrid RBAC & Platform Administration ---


class AdminPermissionResponse(APIModel):
    id: str
    name: str
    slug: str
    description: str
    scope: Literal["PLATFORM", "WORKSPACE"]
    is_protected: bool
    created_at: datetime


class AdminRoleResponse(APIModel):
    id: str
    name: str
    slug: str
    description: str
    scope: Literal["PLATFORM", "WORKSPACE"]
    workspace_id: str | None = None
    is_system: bool
    is_active: bool
    created_by: str | None = None
    version: int
    permissions: list[str] = Field(default_factory=list)
    assignment_count: int = 0
    created_at: datetime
    updated_at: datetime


class AdminRoleCreateRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    name: str = Field(min_length=2, max_length=100)
    slug: str | None = Field(default=None, min_length=2, max_length=100, pattern=r"^[a-z0-9_]+$")
    description: str = Field(default="", max_length=500)
    scope: Literal["PLATFORM", "WORKSPACE"] = "PLATFORM"
    workspace_id: str | None = None
    permission_slugs: list[str] = Field(default_factory=list)


class AdminRoleUpdateRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    name: str | None = Field(default=None, min_length=2, max_length=100)
    description: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None
    expected_version: int | None = Field(default=None, ge=1)


class AdminRolePermissionsRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    permission_slugs: list[str]


class AdminUserRoleSummary(APIModel):
    assignment_id: str
    role_id: str
    role_slug: str
    role_name: str
    scope: Literal["PLATFORM", "WORKSPACE"]
    scope_id: str | None = None
    is_system: bool
    assigned_by: str | None = None
    assigned_at: datetime
    expires_at: datetime | None = None


class AdminUserSummaryResponse(APIModel):
    id: str
    email: str
    name: str
    platform_role: PlatformRole
    platform_roles: list[str] = Field(default_factory=list)
    workspace_id: str
    workspace_name: str
    workspace_slug: str
    workspace_role: WorkspaceRole
    is_active: bool
    is_verified: bool
    suspended_at: datetime | None = None
    suspended_reason: str | None = None
    created_at: datetime
    last_login_at: datetime | None = None


class AdminUserDetailResponse(AdminUserSummaryResponse):
    permissions: list[str] = Field(default_factory=list)
    role_assignments: list[AdminUserRoleSummary] = Field(default_factory=list)


class AdminUserUpdateRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    is_verified: bool | None = None
    workspace_name: str | None = Field(default=None, min_length=1, max_length=200)


class AdminUserStatusRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    is_active: bool
    reason: str = Field(min_length=3, max_length=500)


class AdminUserRoleAssignRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    platform_role_slugs: list[str] | None = None
    workspace_role_slug: str | None = None
    workspace_id: str | None = None
    expires_at: datetime | None = None


class AdminAuditLogResponse(APIModel):
    id: str
    actor_user_id: str | None = None
    actor_email: str | None = None
    target_user_id: str | None = None
    target_email: str | None = None
    action: str
    resource_type: str
    resource_id: str | None = None
    old_values: dict[str, Any] | None = None
    new_values: dict[str, Any] | None = None
    scope: str
    scope_id: str | None = None
    request_id: str | None = None
    ip_address: str | None = None
    created_at: datetime


class AdminOverviewRegistrationBucket(APIModel):
    date: str
    count: int


class AdminOverviewRoleBucket(APIModel):
    role: str
    count: int


class AdminOverviewResponse(APIModel):
    total_users: int
    active_users: int
    suspended_users: int
    total_workspaces: int
    total_roles: int
    custom_roles: int
    audit_events_24h: int
    aggregate_conversations: int
    aggregate_tasks: int
    aggregate_memories: int
    aggregate_documents: int
    registrations_by_day: list[AdminOverviewRegistrationBucket]
    platform_role_distribution: list[AdminOverviewRoleBucket]
    custom_role_distribution: list[AdminOverviewRoleBucket]
    recent_audit_logs: list[AdminAuditLogResponse]
    database_ready: bool


class AdminAnalyticsResponse(APIModel):
    total_users: int
    active_users: int
    suspended_users: int
    verified_users: int
    total_workspaces: int
    registrations_by_day: list[AdminOverviewRegistrationBucket]
    platform_role_distribution: list[AdminOverviewRoleBucket]
    audit_actions_distribution: list[AdminOverviewRoleBucket]
    workspace_resource_totals: dict[str, int]


class AdminRevokeSessionsResponse(APIModel):
    user_id: str
    revoked_refresh_tokens: int
    auth_version: int


class AdminPlatformSettingResponse(APIModel):
    allow_public_registration: bool
    require_verified_owner_bootstrap: bool
    audit_retention_days: int
    updated_by: str | None = None
    updated_at: datetime


class AdminPlatformSettingUpdateRequest(APIModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    allow_public_registration: bool | None = None
    require_verified_owner_bootstrap: bool | None = None
    audit_retention_days: int | None = Field(default=None, ge=7, le=3650)
