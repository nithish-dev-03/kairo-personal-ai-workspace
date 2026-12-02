import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUp,
  Download,
  Loader2,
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
import { useAudioRecorder } from '@/hooks/useAudioRecorder';
import { cn, formatCompactNumber } from '@/lib/utils';
import { synthesizeVoiceSpeech } from '@/services/voiceApi';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { AIModelId } from '@/types';
import { ChatMessageList } from './ChatMessageList';
import { ContextInspectorPanel } from './ContextInspectorPanel';
import { ConversationSidebar } from './ConversationSidebar';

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
  const regenerateLastResponse = useAssistantStore((s) => s.regenerateLastResponse);
  const setConversationModel = useAssistantStore((s) => s.setConversationModel);
  const setMessageFeedback = useAssistantStore((s) => s.setMessageFeedback);
  const editMessage = useAssistantStore((s) => s.editMessage);
  const deleteMessage = useAssistantStore((s) => s.deleteMessage);
  const createConversation = useAssistantStore((s) => s.createConversation);
  const isLoading = useAssistantStore((s) => s.isLoading);
  const error = useAssistantStore((s) => s.error);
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

  useEffect(() => {
    void initialize();
    if (!providerLoaded && !providerLoading) {
      void loadProviderSettings();
    }
    if (!toolsLoaded && !toolsLoading) {
      void loadTools();
    }
  }, [
    initialize,
    loadProviderSettings,
    providerLoaded,
    providerLoading,
    loadTools,
    toolsLoaded,
    toolsLoading,
  ]);

  const [showInspector, setShowInspector] = useState(true);
  const [mobileThreadsOpen, setMobileThreadsOpen] = useState(false);
  const [attachments, setAttachments] = useState<string[]>([]);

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

  const tokenEstimate = Math.max(
    0,
    Math.round(draftPrompt.trim().length / 4)
  );
  const contextUsedPct = activeConv
    ? Math.min(100, Number(((activeConv.tokenCount / 128000) * 100).toFixed(1)))
    : 0;

  function handleSend() {
    if (isStreaming) return;
    if (!draftPrompt.trim() && attachments.length === 0) return;
    void sendMessage(draftPrompt, attachments);
    setAttachments([]);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleFileAttach(e: ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const names = Array.from(files).map((f) => f.name);
    setAttachments((prev) => [...prev, ...names]);
    toast.info(`Attached ${names.length} file(s) for demo context`);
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
    <div className="flex h-[calc(100vh-3.5rem)] flex-col p-3 md:p-5 gap-3">
      {/* Top Status Metabar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileThreadsOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs text-foreground lg:hidden"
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
            <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground">
              Session:{' '}
              <span className="text-foreground">{activeConv.sessionId}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] text-muted-foreground">
            Context:{' '}
            <span className="text-primary">
              {formatCompactNumber(activeConv?.tokenCount ?? 0)}
            </span>{' '}
            / 128k
          </span>
          <div className="hidden sm:block h-1.5 w-24 overflow-hidden rounded-full bg-surface-elevated">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${Math.max(4, contextUsedPct)}%` }}
            />
          </div>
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
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      {isLoading && (
        <div className="text-xs text-muted-foreground">
          Loading conversations from the backend…
        </div>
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
                className="hidden sm:block h-7 rounded-full border border-border bg-surface-elevated px-3 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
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
          />

          {/* Bottom Composer */}
          <footer className="shrink-0 border-t border-border-subtle bg-surface glass-control p-3">
            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {attachments.map((file, idx) => (
                  <span
                    key={`${file}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-sm border border-primary/30 bg-primary-muted/60 px-2 py-0.5 font-mono text-[11px] text-primary"
                  >
                    <span>{file}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${file}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-border bg-sidebar glass-control p-2.5 transition-colors focus-within:border-primary">
              <textarea
                rows={2}
                value={draftPrompt}
                onChange={(e) => setDraftPrompt(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask Kairo anything, press Enter to send (Shift + Enter for new line)..."
                className="w-full resize-none bg-transparent px-1 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />

              <div className="mt-1.5 flex items-center justify-between border-t border-border-subtle pt-2">
                <div className="flex items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    onChange={handleFileAttach}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach file (chat text only for now)"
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
                      <Loader2 className="h-4 w-4 animate-spin text-info" />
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
        <DialogContent className="left-0 top-0 h-screen max-w-[300px] translate-x-0 translate-y-0 rounded-none border-y-0 border-l-0 p-2 bg-sidebar">
          <DialogTitle className="sr-only">Conversations</DialogTitle>
          <ConversationSidebar
            onSelectCallback={() => setMobileThreadsOpen(false)}
            className="border-0 p-1"
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
