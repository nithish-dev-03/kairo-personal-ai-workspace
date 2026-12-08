import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUp,
  Download,
  Globe,
  Menu,
  Mic,
  MicOff,
  PanelRightOpen,
  Paperclip,
  Sliders,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { InlineLoader, LoadingSpinner } from '@/components/ui/loading';
import { useAudioRecorder } from '@/hooks/useAudioRecorder';
import { cn, formatCompactNumber } from '@/lib/utils';
import { synthesizeVoiceSpeech } from '@/services/voiceApi';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type {
  AIModelId,
  ChatImageAttachment,
  SupportedImageMime,
} from '@/types';
import { ChatMessageList } from './ChatMessageList';
import { CompactionPreviewModal } from './CompactionPreviewModal';
import { ContextInspectorPanel } from './ContextInspectorPanel';
import { ConversationSidebar } from './ConversationSidebar';

const SUPPORTED_IMAGE_TYPES = new Set<SupportedImageMime>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_ATTACHMENTS = 4;
const MAX_IMAGE_BYTES = 6_000_000;

function readImageAsAttachment(file: File): Promise<ChatImageAttachment> {
  return new Promise((resolve, reject) => {
    const mime = file.type.toLowerCase() as SupportedImageMime;
    if (!SUPPORTED_IMAGE_TYPES.has(mime)) {
      reject(new Error(`Unsupported image type: ${file.type || 'unknown'}`));
      return;
    }
    if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
      reject(new Error(`Image "${file.name || 'clipboard'}" must be under 6 MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result.startsWith('data:image/')) {
        reject(new Error('Failed to decode pasted image.'));
        return;
      }
      const ext = mime.split('/')[1] || 'png';
      resolve({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name?.trim() || `pasted-image.${ext}`,
        mimeType: mime,
        dataUrl: result,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export function AssistantPage() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const conversations = useAssistantStore((s) => s.conversations);
  const activeId = useAssistantStore((s) => s.activeConversationId);
  const draftPrompt = useAssistantStore((s) => s.draftPrompt);
  const isStreaming = useAssistantStore((s) => s.isStreaming);
  const setDraftPrompt = useAssistantStore((s) => s.setDraftPrompt);
  const initialize = useAssistantStore((s) => s.initialize);
  const sendMessage = useAssistantStore((s) => s.sendMessage);
  const resolvePendingConfirmation = useAssistantStore((s) => s.resolvePendingConfirmation);
  const regenerateLastResponse = useAssistantStore((s) => s.regenerateLastResponse);
  const setConversationModel = useAssistantStore((s) => s.setConversationModel);
  const setMessageFeedback = useAssistantStore((s) => s.setMessageFeedback);
  const editMessage = useAssistantStore((s) => s.editMessage);
  const deleteMessage = useAssistantStore((s) => s.deleteMessage);
  const createConversation = useAssistantStore((s) => s.createConversation);
  const isLoading = useAssistantStore((s) => s.isLoading);
  const error = useAssistantStore((s) => s.error);
  const contextStatusByConvId = useAssistantStore((s) => s.contextStatusByConvId);
  const sessionSnoozedVersionByConvId = useAssistantStore(
    (s) => s.sessionSnoozedVersionByConvId,
  );
  const openCompactionPreview = useAssistantStore((s) => s.openCompactionPreview);
  const dismissSmartRecommendation = useAssistantStore(
    (s) => s.dismissSmartRecommendation,
  );
  const snoozeSmartRecommendation = useAssistantStore(
    (s) => s.snoozeSmartRecommendation,
  );
  const loadContextSettings = useWorkspaceStore((s) => s.loadContextSettings);
  const contextSettingsLoaded = useWorkspaceStore((s) => s.contextSettingsLoaded);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const citationChipsEnabled = useWorkspaceStore((s) => s.preferences.citationChipsEnabled);
  const assistantModel = useWorkspaceStore((s) => s.getSectionModel('assistant'));
  const transcribeModel = useWorkspaceStore((s) => s.getSectionModel('transcribe'));
  const ttsModel = useWorkspaceStore((s) => s.getSectionModel('tts'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const providerLoaded = useWorkspaceStore((s) => s.providerLoaded);
  const providerLoading = useWorkspaceStore((s) => s.providerLoading);
  const loadProviderSettings = useWorkspaceStore((s) => s.loadProviderSettings);
  const toolsLoaded = useWorkspaceStore((s) => s.toolsLoaded);
  const toolsLoading = useWorkspaceStore((s) => s.toolsLoading);
  const loadTools = useWorkspaceStore((s) => s.loadTools);
  const workspaceTools = useWorkspaceStore((s) => s.workspaceTools);
  const webSearchTool = workspaceTools.find((t) => t.id === 'web_search');
  const webSearchEnabled = webSearchTool?.enabled ?? false;
  const webSearchMode = String(webSearchTool?.config?.search_mode ?? 'automatic');

  useEffect(() => {
    void initialize();
    if (!providerLoaded && !providerLoading) {
      void loadProviderSettings();
    }
    if (!toolsLoaded && !toolsLoading) {
      void loadTools();
    }
    if (!contextSettingsLoaded) {
      void loadContextSettings();
    }
  }, [
    initialize,
    loadProviderSettings,
    providerLoaded,
    providerLoading,
    loadTools,
    toolsLoaded,
    toolsLoading,
    loadContextSettings,
    contextSettingsLoaded,
  ]);

  const [showInspector, setShowInspector] = useState(true);
  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [attachments, setAttachments] = useState<ChatImageAttachment[]>([]);
  const [forceWebSearch, setForceWebSearch] = useState(false);

  // Text-to-speech playback state
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);

  const {
    recording: isRecordingAudio,
    transcribing: isTranscribingAudio,
    toggleRecording: toggleAudioCapture,
  } = useAudioRecorder({
    model: transcribeModel,
    onTranscript: (spoken) => {
      const prev = useAssistantStore.getState().draftPrompt.trimEnd();
      setDraftPrompt(prev ? `${prev} ${spoken}` : spoken);
    },
    onError: (msg) => {
      toast.error(msg);
    },
  });

  function stopTtsPlayback() {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setSpeakingMessageId(null);
    setTtsLoadingId(null);
  }

  useEffect(() => {
    return () => {
      stopTtsPlayback();
    };
  }, []);

  async function handleSpeakMessage(messageId: string, content: string) {
    if (speakingMessageId === messageId) {
      stopTtsPlayback();
      return;
    }
    stopTtsPlayback();

    const controller = new AbortController();
    ttsAbortRef.current = controller;
    setTtsLoadingId(messageId);
    try {
      const state = useWorkspaceStore.getState();
      const activeTtsModel = state.getSectionModel('tts') || ttsModel;
      const blob = await synthesizeVoiceSpeech(content, {
        model: activeTtsModel,
        voice: state.ttsVoice,
        signal: controller.signal,
      });
      const objectUrl = URL.createObjectURL(blob);
      audioUrlRef.current = objectUrl;
      const audio = new Audio(objectUrl);
      audioRef.current = audio;

      audio.onended = () => stopTtsPlayback();
      audio.onerror = () => {
        stopTtsPlayback();
        toast.error('Unable to play synthesized audio.');
      };

      setTtsLoadingId(null);
      setSpeakingMessageId(messageId);
      await audio.play();
    } catch (err) {
      if (controller.signal.aborted) return;
      stopTtsPlayback();
      toast.error(err instanceof Error ? err.message : 'Unable to synthesize speech.');
    }
  }

  const activeConv =
    conversations.find((c) => c.id === activeId) ?? conversations[0];
  const activeContextStatus = activeConv
    ? contextStatusByConvId[activeConv.id]
    : undefined;
  const activeModelMeta = availableModels.find(
    (m) => m.id === (activeConv?.model || assistantModel),
  );
  const parsedModelLimit = (() => {
    if (activeModelMeta?.inputTokenLimit && activeModelMeta.inputTokenLimit > 0) {
      return activeModelMeta.inputTokenLimit;
    }
    const raw = activeModelMeta?.contextWindow || '';
    const kMatch = raw.match(/(\d+(?:\.\d+)?)\s*k/i);
    if (kMatch?.[1]) return Math.round(Number(kMatch[1]) * 1000);
    const mMatch = raw.match(/(\d+(?:\.\d+)?)\s*m/i);
    if (mMatch?.[1]) return Math.round(Number(mMatch[1]) * 1_000_000);
    return 32_768;
  })();

  const effectiveBudgetTokens =
    activeContextStatus?.effectiveInputBudget ?? parsedModelLimit;
  const displayedContextTokens =
    activeContextStatus?.breakdown.totalProjectedTokens ?? activeConv?.tokenCount ?? 0;

  const tokenEstimate = Math.max(
    0,
    Math.round(draftPrompt.trim().length / 4)
  );
  const contextUsedPct = activeContextStatus
    ? activeContextStatus.usagePct
    : activeConv
      ? Math.min(
          100,
          Number(((displayedContextTokens / Math.max(1, effectiveBudgetTokens)) * 100).toFixed(1)),
        )
      : 0;

  const showSmartRecommendation = Boolean(
    activeConv &&
      activeContextStatus?.smartRecommended &&
      sessionSnoozedVersionByConvId[activeConv.id] !==
        activeContextStatus.conversationVersion,
  );

  function handleSend() {
    if (isStreaming) return;
    if (!draftPrompt.trim() && attachments.length === 0) return;
    void sendMessage(draftPrompt, attachments, {
      forceWebSearch: webSearchEnabled && (forceWebSearch || webSearchMode === 'always'),
    });
    setAttachments([]);
    setForceWebSearch(false);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  }

  async function attachImageFiles(files: File[], sourceLabel: 'pasted' | 'attached') {
    const remainingSlots = MAX_IMAGE_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      toast.error(`You can attach up to ${MAX_IMAGE_ATTACHMENTS} images per message.`);
      return;
    }

    const candidates = files.slice(0, remainingSlots);
    const added: ChatImageAttachment[] = [];
    for (const file of candidates) {
      try {
        added.push(await readImageAsAttachment(file));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to process image.');
      }
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added].slice(0, MAX_IMAGE_ATTACHMENTS));
      toast.success(
        sourceLabel === 'pasted'
          ? added.length === 1
            ? 'Pasted image ready to send'
            : `Pasted ${added.length} images`
          : added.length === 1
            ? `Attached ${added[0]!.name}`
            : `Attached ${added.length} images`,
      );
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const clipboard = e.clipboardData;
    if (!clipboard) return;

    const imageFiles: File[] = [];
    if (clipboard.items && clipboard.items.length > 0) {
      for (const item of Array.from(clipboard.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length === 0 && clipboard.files && clipboard.files.length > 0) {
      for (const file of Array.from(clipboard.files)) {
        if (file.type.startsWith('image/')) {
          imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      void attachImageFiles(imageFiles, 'pasted');
    }
  }

  function handleFileAttach(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const selected = Array.from(files);
    const imageFiles = selected.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      toast.error('Please select PNG, JPEG, WEBP, or GIF images (or paste with Ctrl+V).');
    } else {
      void attachImageFiles(imageFiles, 'attached');
    }
    e.target.value = '';
  }

  function handleExportMarkdown() {
    if (!activeConv) return;
    const md = activeConv.messages
      .map((m) => `### ${m.role === 'user' ? 'You' : 'Kairo'} (${m.timestamp})\n\n${m.content}`)
      .join('\n\n---\n\n');
    const blob = new Blob([`# ${activeConv.title}\n\n${md}`], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeConv.title.toLowerCase().replace(/\s+/g, '-')}.md`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Exported conversation as Markdown');
  }

  return (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[420px] flex-col p-2.5 sm:p-3 md:p-5 gap-2.5 sm:gap-3">
      {/* Top Status Metabar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileThreadsOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground lg:hidden"
          >
            <Menu className="h-3.5 w-3.5 text-primary" />
            <span>Threads</span>
          </button>

          <span className="inline-flex items-center gap-1.5 rounded-sm border border-border-subtle bg-surface px-2.5 py-0.5 font-mono text-[11px] text-secondary-foreground">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isStreaming ? 'bg-warning animate-pulse' : 'bg-primary animate-pulse'
              }`}
            />
            <span>{isStreaming ? 'STREAM: GENERATING' : 'STREAM: READY'}</span>
          </span>

          {activeConv && (
            <span className="hidden md:inline font-mono text-[11px] text-muted-foreground truncate max-w-[200px]">
              Session:{' '}
              <span className="text-foreground">{activeConv.sessionId}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap">
            Context:{' '}
            <span className="text-primary">
              {formatCompactNumber(displayedContextTokens)}
            </span>{' '}
            / {formatCompactNumber(effectiveBudgetTokens)}{' '}
            {activeContextStatus?.measurementType === 'provider_reported' ? '' : '(est.)'}
          </span>
          <div className="hidden sm:block h-1.5 w-24 overflow-hidden rounded-full bg-surface-elevated">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(4, contextUsedPct)}%` }}
            />
          </div>
          <button
            type="button"
            onClick={() => setMobileInspectorOpen(true)}
            className="inline-flex xl:hidden min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-secondary-foreground hover:text-foreground"
          >
            <PanelRightOpen className="h-3.5 w-3.5 text-primary" />
            <span>Context</span>
          </button>
          {!showInspector && (
            <button
              type="button"
              onClick={() => setShowInspector(true)}
              className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 text-xs text-secondary-foreground hover:text-foreground"
            >
              <PanelRightOpen className="h-3.5 w-3.5 text-primary" />
              <span>Inspector</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void initialize()}
            className="font-mono text-[11px] underline hover:no-underline"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && (
        <InlineLoader label="Loading conversations..." className="px-1" />
      )}

      {/* Three-Pane Assistant Workspace */}
      <div className="flex flex-1 gap-4 min-h-0 overflow-hidden">
        {/* Pane 1: Conversation History (Desktop) */}
        <ConversationSidebar className="hidden lg:flex w-[260px] shrink-0" />

        {/* Pane 2: Main Chat Interface */}
        <section className="flex flex-1 flex-col min-w-0 overflow-hidden rounded-xl border border-border-subtle bg-sidebar glass-surface">
          {/* Chat Header */}
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border-subtle bg-surface glass-control px-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <h1 className="truncate text-[14px] font-medium text-foreground">
                  {activeConv?.title ?? 'New Conversation'}
                </h1>
                <p className="truncate font-mono text-[11px] text-muted-foreground">
                  Updated {activeConv?.updatedAt ?? 'Now'} · FastAPI Assistant
                </p>
              </div>

              <select
                aria-label="Conversation model"
                value={activeConv?.model || assistantModel}
                onChange={(e) => {
                  const nextModel = e.target.value as AIModelId;
                  if (activeConv) {
                    void setConversationModel(activeConv.id, nextModel);
                  } else {
                    setSectionModel('assistant', nextModel);
                  }
                }}
                className="h-7 max-w-[130px] sm:max-w-[220px] truncate rounded-full border border-border bg-surface-elevated px-2.5 sm:px-3 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                {availableModels.length === 0 && (
                  <option value={activeConv?.model || assistantModel}>
                    {activeConv?.model || assistantModel || 'No live models loaded'}
                  </option>
                )}
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} · {m.contextWindow}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleExportMarkdown}
                title="Export Markdown"
                className="rounded-lg p-2 text-secondary-foreground hover:bg-surface-hover hover:text-foreground transition-colors"
              >
                <Download className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages Stream */}
          <ChatMessageList
            messages={activeConv?.messages ?? []}
            isStreaming={isStreaming}
            showCitations={citationChipsEnabled}
            speakingMessageId={speakingMessageId}
            ttsLoadingId={ttsLoadingId}
            onSpeak={(msgId, content) => void handleSpeakMessage(msgId, content)}
            onRegenerate={regenerateLastResponse}
            onFeedback={(msgId, fb) =>
              activeConv && setMessageFeedback(activeConv.id, msgId, fb)
            }
            onEditMessage={async (msgId, content, options) => {
              if (!activeConv) return;
              if (speakingMessageId === msgId || ttsLoadingId === msgId || options?.regenerate) {
                stopTtsPlayback();
              }
              await editMessage(activeConv.id, msgId, content, options);
            }}
            onDeleteMessage={async (msgId) => {
              if (!activeConv) return;
              if (speakingMessageId === msgId || ttsLoadingId === msgId) {
                stopTtsPlayback();
              }
              await deleteMessage(activeConv.id, msgId);
            }}
            onFork={(hint) => {
              createConversation(hint);
              toast.success('Forked into a new local thread');
            }}
            onSelectSuggestion={(text) => void sendMessage(text)}
            onResolveConfirmation={(msgId, token, approved, toolName) =>
              activeConv &&
              void resolvePendingConfirmation(
                activeConv.id,
                msgId,
                token,
                approved,
                toolName,
              )
            }
          />

          {/* Smart Compaction Recommendation Bar (never compacts automatically) */}
          {showSmartRecommendation && activeConv && activeContextStatus && (
            <div
              role="region"
              aria-label="Smart compaction recommendation"
              className={cn(
                'mx-2.5 mb-2 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs sm:mx-3',
                activeContextStatus.approachingHardLimit
                  ? 'border-destructive/40 bg-destructive/10 text-foreground'
                  : 'border-warning/40 bg-warning/10 text-foreground',
              )}
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="font-medium">
                  {activeContextStatus.approachingHardLimit
                    ? `Approaching model context limit (${contextUsedPct.toFixed(1)}% used)`
                    : `Smart compaction recommended (${contextUsedPct.toFixed(1)}% used)`}
                </p>
                <p className="text-[11px] text-secondary-foreground">
                  Your conversation is using {contextUsedPct.toFixed(1)}% of the available context window. Compact older conversation history to make room for future messages (original messages remain intact).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Button
                  type="button"
                  size="sm"
                  disabled={isStreaming}
                  onClick={() =>
                    void openCompactionPreview(
                      activeConv.id,
                      'SMART_RECOMMENDATION',
                    )
                  }
                >
                  Review &amp; Compact
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => snoozeSmartRecommendation(activeConv.id)}
                >
                  Later
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    void dismissSmartRecommendation(activeConv.id).catch((err) =>
                      toast.error(
                        err instanceof Error
                          ? err.message
                          : 'Unable to dismiss recommendation',
                      ),
                    )
                  }
                >
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {/* Bottom Composer */}
          <footer className="shrink-0 border-t border-border-subtle bg-surface glass-control p-2.5 sm:p-3 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((att, idx) => (
                  <div
                    key={att.id}
                    className="group relative flex items-center gap-2 rounded-lg border border-primary/30 bg-surface-elevated p-1.5 pr-6"
                  >
                    <img
                      src={att.dataUrl}
                      alt={att.name}
                      className="h-12 w-12 rounded-md object-cover border border-border-subtle"
                    />
                    <span className="max-w-[140px] truncate font-mono text-[11px] text-foreground">
                      {att.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${att.name}`}
                      className="absolute right-1.5 top-1.5 rounded bg-background/80 p-0.5 text-secondary-foreground hover:text-foreground"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-border bg-sidebar glass-control p-2.5 transition-colors focus-within:border-primary">
              <textarea
                rows={2}
                value={draftPrompt}
                onChange={(e) => setDraftPrompt(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Ask Kairo anything, press Enter to send, or Ctrl+V to paste an image..."
                className="w-full resize-none bg-transparent px-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />

              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2">
                <div className="flex flex-wrap items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    multiple
                    onChange={handleFileAttach}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image (or paste with Ctrl+V)"
                    aria-label="Attach image"
                    className="rounded-lg p-1.5 text-secondary-foreground hover:bg-surface-hover hover:text-foreground transition-colors"
                  >
                    <Paperclip className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isTranscribingAudio}
                    onClick={() => void toggleAudioCapture()}
                    aria-label={
                      isRecordingAudio
                        ? 'Stop audio recording'
                        : isTranscribingAudio
                          ? 'Transcribing audio'
                          : 'Record audio prompt'
                    }
                    title={
                      isRecordingAudio
                        ? 'Stop and transcribe with Gemini'
                        : `Dictate with ${transcribeModel || 'Transcribe model'}`
                    }
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg p-1.5 transition-colors disabled:opacity-50',
                      isRecordingAudio
                        ? 'bg-destructive/20 text-destructive ring-1 ring-destructive/50 animate-pulse'
                        : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
                    )}
                  >
                    {isTranscribingAudio ? (
                      <LoadingSpinner size="sm" label="Transcribing audio" />
                    ) : isRecordingAudio ? (
                      <MicOff className="h-4 w-4" />
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                    {isRecordingAudio && (
                      <span className="font-mono text-[10px] pr-1">Listening...</span>
                    )}
                    {isTranscribingAudio && (
                      <span className="font-mono text-[10px] pr-1 text-info">Transcribing...</span>
                    )}
                  </button>
                  <span className="mx-1 h-3.5 w-px bg-border" />
                  <button
                    type="button"
                    onClick={() => navigate('/tools')}
                    className="inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] text-secondary-foreground hover:bg-surface-hover hover:text-foreground"
                  >
                    <Sliders className="h-3.5 w-3.5 text-primary" />
                    <span>RAG &amp; Tools</span>
                  </button>
                  {webSearchEnabled && (
                    <button
                      type="button"
                      onClick={() => setForceWebSearch((prev) => !prev)}
                      title={`Web search mode: ${webSearchMode}. Click to force web search for this message.`}
                      aria-pressed={forceWebSearch || webSearchMode === 'always'}
                      className={cn(
                        'inline-flex items-center gap-1 rounded px-2 py-1 font-mono text-[11px] transition-colors',
                        forceWebSearch || webSearchMode === 'always'
                          ? 'bg-info/15 text-info border border-info/30'
                          : 'text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
                      )}
                    >
                      <Globe className="h-3.5 w-3.5" />
                      <span>
                        {webSearchMode === 'always'
                          ? 'Web Search: Always'
                          : forceWebSearch
                            ? 'Search Web: On'
                            : 'Search Web'}
                      </span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground">
                    ~{tokenEstimate} tokens
                  </span>
                  <button
                    type="button"
                    disabled={isStreaming || (!draftPrompt.trim() && attachments.length === 0)}
                    onClick={handleSend}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
                  >
                    <span>Send</span>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </footer>
        </section>

        {/* Pane 3: Context Inspector */}
        {showInspector && (
          <ContextInspectorPanel
            onClose={() => setShowInspector(false)}
            className="hidden xl:flex w-[280px] shrink-0"
          />
        )}
      </div>

      {/* Mobile Threads Drawer */}
      <Dialog open={mobileThreadsOpen} onOpenChange={setMobileThreadsOpen}>
        <DialogContent className="left-0 top-0 h-dvh max-h-dvh w-[86vw] max-w-[300px] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 p-2 pb-[env(safe-area-inset-bottom)] bg-sidebar">
          <DialogTitle className="sr-only">Conversations</DialogTitle>
          <ConversationSidebar
            onSelectCallback={() => setMobileThreadsOpen(false)}
            className="border-0 p-1"
          />
        </DialogContent>
      </Dialog>

      {/* Mobile / Tablet Context Inspector Drawer */}
      <Dialog open={mobileInspectorOpen} onOpenChange={setMobileInspectorOpen}>
        <DialogContent className="left-auto right-0 top-0 h-dvh max-h-dvh w-[88vw] max-w-[320px] translate-x-0 translate-y-0 rounded-none border-y-0 border-r-0 p-2 pb-[env(safe-area-inset-bottom)] bg-sidebar [&>button]:hidden">
          <DialogTitle className="sr-only">Context &amp; Tools Inspector</DialogTitle>
          <ContextInspectorPanel
            onClose={() => setMobileInspectorOpen(false)}
            className="flex h-full w-full border-0"
          />
        </DialogContent>
      </Dialog>

      <CompactionPreviewModal />
    </div>
  );
}
