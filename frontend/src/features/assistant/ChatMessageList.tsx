import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Brain,
  Check,
  Copy,
  ExternalLink,
  FileText,
  GitFork,
  Globe,
  Loader2,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Square,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { toast } from 'sonner';
import { FadeContent } from '@/components/reactbits/FadeContent';
import { TypingDots } from '@/components/reactbits/TypingDots';
import { CodeBlock } from '@/components/shared/code-block';
import { cn } from '@/lib/utils';
import type { ChatMessage } from '@/types';

function getSafeExternalUrl(raw?: string): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function getSafeImageDataUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    ? trimmed
    : null;
}

interface ChatMessageListProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  showCitations?: boolean;
  speakingMessageId?: string | null;
  ttsLoadingId?: string | null;
  onSpeak?: (msgId: string, content: string) => void;
  onRegenerate: () => void;
  onFeedback: (msgId: string, feedback: 'up' | 'down' | null) => void;
  onEditMessage?: (
    msgId: string,
    content: string,
    options?: { regenerate?: boolean },
  ) => Promise<void>;
  onDeleteMessage?: (msgId: string) => Promise<void>;
  onFork: (titleHint: string) => void;
  onSelectSuggestion: (text: string) => void;
  onResolveConfirmation?: (
    msgId: string,
    token: string,
    approved: boolean,
    toolName?: string,
  ) => void;
}

export function ChatMessageList({
  messages,
  isStreaming,
  showCitations = true,
  speakingMessageId = null,
  ttsLoadingId = null,
  onSpeak,
  onRegenerate,
  onFeedback,
  onEditMessage,
  onDeleteMessage,
  onFork,
  onSelectSuggestion,
  onResolveConfirmation,
}: ChatMessageListProps) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEditId, setSavingEditId] = useState<string | null>(null);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    if (editingMsgId && !messages.some((m) => m.id === editingMsgId)) {
      setEditingMsgId(null);
      setEditDraft('');
    }
  }, [editingMsgId, messages]);

  useEffect(() => {
    if (isStreaming && savingEditId !== null && editingMsgId === savingEditId) {
      setEditingMsgId(null);
      setEditDraft('');
      setSavingEditId(null);
    }
  }, [isStreaming, savingEditId, editingMsgId]);

  function startEditing(msg: ChatMessage) {
    if (isStreaming || savingEditId || deletingMsgId) return;
    setEditingMsgId(msg.id);
    setEditDraft(msg.content);
  }

  function cancelEditing() {
    setEditingMsgId(null);
    setEditDraft('');
  }

  async function submitEdit(msg: ChatMessage, regenerate = false) {
    if (!onEditMessage) return;
    const clean = editDraft.trim();
    if (!clean) {
      toast.error('Message cannot be empty');
      return;
    }
    setSavingEditId(msg.id);
    try {
      await onEditMessage(msg.id, clean, { regenerate });
      setEditingMsgId(null);
      setEditDraft('');
      toast.success(
        regenerate ? 'Prompt updated and response regenerated' : 'Message updated',
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update message');
    } finally {
      setSavingEditId(null);
    }
  }

  async function handleDelete(msgId: string) {
    if (!onDeleteMessage || isStreaming || deletingMsgId) return;
    setDeletingMsgId(msgId);
    try {
      await onDeleteMessage(msgId);
      if (editingMsgId === msgId) {
        cancelEditing();
      }
      toast.success('Message deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to delete message');
    } finally {
      setDeletingMsgId(null);
    }
  }

  async function handleCopyMessage(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success('Response copied');
    } catch {
      toast.error('Clipboard unavailable');
    }
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface text-primary">
          <Brain className="h-5 w-5" />
        </div>
        <h2 className="text-lg font-medium text-foreground">
          Start a new Kairo session
        </h2>
        <p className="mt-1 max-w-md text-[13px] text-secondary-foreground">
          Try asking about your tasks, recalled memories, or FastAPI backend architecture.
          Responses are generated by the FastAPI chat service.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {[
            'Show my high-priority tasks',
            'Recall my engineering preferences',
            'Show a FastAPI + TypeScript client snippet',
          ].map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => onSelectSuggestion(suggestion)}
              className="rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs text-secondary-foreground transition-colors hover:border-primary/40 hover:bg-surface-hover hover:text-primary"
            >
              {suggestion}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-6 space-y-8">
      {messages.map((msg, index) => {
        const isLastAssistant =
          msg.role === 'assistant' && index === messages.length - 1;

        if (msg.role === 'user') {
          const isEditingUser = editingMsgId === msg.id;

          return (
            <FadeContent key={msg.id} yOffset={4}>
              <div className="group ml-auto flex max-w-2xl flex-col items-end">
                <div className="mb-1 flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                  <span>You</span>
                  <span>·</span>
                  <span>{msg.timestamp}</span>
                  {!isEditingUser && (onEditMessage || onDeleteMessage) && (
                    <div className="ml-1 flex items-center gap-0.5 opacity-75 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      {onEditMessage && (
                        <button
                          type="button"
                          disabled={isStreaming || savingEditId !== null}
                          onClick={() => startEditing(msg)}
                          aria-label="Edit message"
                          title="Edit message"
                          className="rounded p-1 text-secondary-foreground hover:bg-surface hover:text-foreground disabled:opacity-40 transition-colors"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      {onDeleteMessage && (
                        <button
                          type="button"
                          disabled={isStreaming || deletingMsgId === msg.id}
                          onClick={() => void handleDelete(msg.id)}
                          aria-label="Delete message"
                          title="Delete message"
                          className="rounded p-1 text-secondary-foreground hover:bg-surface hover:text-destructive disabled:opacity-40 transition-colors"
                        >
                          {deletingMsgId === msg.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {isEditingUser ? (
                  <div className="w-full min-w-[280px] rounded-2xl rounded-tr-sm border border-primary/40 bg-surface-elevated glass-control p-3 space-y-2.5">
                    <textarea
                      aria-label="Edit message text"
                      rows={3}
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          cancelEditing();
                        } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void submitEdit(msg, true);
                        }
                      }}
                      className="w-full resize-y rounded-lg border border-border-subtle bg-sidebar px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingEditId === msg.id}
                        onClick={cancelEditing}
                        className="inline-flex items-center gap-1 rounded-lg border border-border-subtle px-2.5 py-1 text-xs text-secondary-foreground hover:bg-surface hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingEditId === msg.id || !editDraft.trim()}
                        onClick={() => void submitEdit(msg, false)}
                        className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingEditId === msg.id || !editDraft.trim()}
                        onClick={() => void submitEdit(msg, true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                      >
                        {savingEditId === msg.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>Save &amp; Resend</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl rounded-tr-sm border border-border bg-surface-elevated glass-control px-4 py-3 text-sm leading-relaxed text-foreground space-y-2.5">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.attachments.map((att) => {
                          const safeSrc = getSafeImageDataUrl(att.dataUrl);
                          if (!safeSrc) return null;
                          return (
                            <img
                              key={att.id}
                              src={safeSrc}
                              alt={att.name}
                              className="max-h-48 max-w-[240px] rounded-lg border border-border-subtle object-cover"
                            />
                          );
                        })}
                      </div>
                    )}
                    {msg.content && (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    )}
                  </div>
                )}
              </div>
            </FadeContent>
          );
        }

        const workspaceCitations = (msg.citations ?? []).filter(
          (cit) => cit.type === 'memory' || cit.type === 'document',
        );
        const webCitations = (msg.citations ?? []).filter((cit) => cit.type === 'web');
        const usedWebSearch =
          webCitations.length > 0 ||
          (msg.toolCalls ?? []).some(
            (tc) => tc.toolName === 'web_search' || tc.toolName === 'google_search',
          );

        return (
          <FadeContent key={msg.id} yOffset={4}>
            <div className="mr-auto flex max-w-4xl gap-3">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface text-primary">
                <Brain className="h-4 w-4" />
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                {/* Header & Tool Execution Badges */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-medium text-primary">
                      Kairo Assistant
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      · {msg.timestamp}
                    </span>
                    {msg.model && (
                      <span className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground border border-border-subtle">
                        {msg.model}
                      </span>
                    )}
                  </div>

                  {msg.toolCalls?.map((tool) => (
                    <div
                      key={tool.id}
                      className="inline-flex flex-wrap items-center gap-2 rounded-sm border border-border-subtle bg-surface px-2.5 py-1 font-mono text-[11px] text-secondary-foreground"
                    >
                      <Terminal className="h-3.5 w-3.5 text-primary shrink-0" />
                      <span>
                        Executed tool:{' '}
                        <span className="text-primary">
                          {tool.toolName}({tool.argumentsSummary})
                        </span>
                      </span>
                      <span className="text-muted-foreground">· {tool.durationMs}ms</span>
                    </div>
                  ))}
                </div>

                {/* Markdown Streamed Body */}
                {msg.content ? (
                  <div className="prose prose-invert prose-sm max-w-none text-foreground prose-headings:text-foreground prose-strong:text-primary prose-code:font-mono prose-code:text-primary prose-p:leading-relaxed prose-li:leading-relaxed">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        code({ className, children, ...props }) {
                          const match = /language-(\w+)/.exec(className || '');
                          const codeText = String(children).replace(/\n$/, '');
                          if (match) {
                            return (
                              <CodeBlock
                                code={codeText}
                                language={match[1]}
                                className="my-3 not-prose"
                              />
                            );
                          }
                          return (
                            <code
                              className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-xs text-primary"
                              {...props}
                            >
                              {children}
                            </code>
                          );
                        },
                      }}
                    >
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="py-2">
                    <TypingDots />
                  </div>
                )}

                {/* Web Search Grounding Indicator & External Citations */}
                {showCitations && usedWebSearch && (
                  <div className="space-y-2 pt-1">
                    <div className="inline-flex items-center gap-1.5 rounded-sm border border-info/30 bg-info/10 px-2.5 py-0.5 font-mono text-[11px] text-info">
                      <Globe className="h-3 w-3 shrink-0" />
                      <span>Searched the web</span>
                      {webCitations.length > 0 && (
                        <span className="text-muted-foreground">
                          · {webCitations.length}{' '}
                          {webCitations.length === 1 ? 'source' : 'sources'}
                        </span>
                      )}
                    </div>

                    {webCitations.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {webCitations.map((cit) => {
                          const safeHref = getSafeExternalUrl(cit.url);
                          const displayTitle = cit.title || cit.label;
                          const displayDomain = cit.domain || cit.location;
                          if (!safeHref) {
                            return (
                              <span
                                key={cit.id}
                                title={cit.snippet || displayTitle}
                                className="inline-flex items-center gap-1.5 rounded-sm border border-border-subtle bg-surface px-2 py-0.5 font-mono text-[11px] text-secondary-foreground"
                              >
                                <Globe className="h-3 w-3 text-info shrink-0" />
                                <span className="truncate max-w-[180px]">{displayTitle}</span>
                                {displayDomain && (
                                  <span className="text-[10px] text-muted-foreground">
                                    ({displayDomain})
                                  </span>
                                )}
                              </span>
                            );
                          }
                          return (
                            <a
                              key={cit.id}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={cit.snippet || safeHref}
                              className="inline-flex items-center gap-1.5 rounded-sm border border-info/30 bg-surface px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-info hover:bg-surface-elevated transition-colors"
                            >
                              <Globe className="h-3 w-3 text-info shrink-0" />
                              <span className="truncate max-w-[200px]">{displayTitle}</span>
                              {displayDomain && (
                                <span className="text-[10px] text-muted-foreground">
                                  · {displayDomain}
                                </span>
                              )}
                              <ExternalLink className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                            </a>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Relevant Context Citations (Memories & Documents) */}
                {showCitations && workspaceCitations.length > 0 && msg.content && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      Relevant Context:
                    </span>
                    {workspaceCitations.map((cit) => (
                      <span
                        key={cit.id}
                        title={
                          typeof cit.confidence === 'number' && cit.confidence > 0
                            ? `${cit.label} (${Math.round(cit.confidence * 100)}% relevance)`
                            : cit.label
                        }
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px]',
                          cit.type === 'memory'
                            ? 'border-primary/30 bg-primary-muted/60 text-primary'
                            : 'border-border-subtle bg-surface text-secondary-foreground'
                        )}
                      >
                        {cit.type === 'memory' ? (
                          <Bookmark className="h-3 w-3 text-primary" />
                        ) : (
                          <FileText className="h-3 w-3 text-primary" />
                        )}
                        <span>{cit.label}</span>
                        {typeof cit.confidence === 'number' && cit.confidence > 0 && (
                          <span className="text-[10px] text-muted-foreground">
                            {Math.round(cit.confidence * 100)}%
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {/* Response Action Bar */}
                {msg.pendingConfirmations && msg.pendingConfirmations.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {msg.pendingConfirmations.map((conf) => (
                      <div
                        key={conf.token}
                        className="rounded-xl border border-warning/40 bg-warning/10 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-warning">
                            <ShieldAlert className="h-4 w-4 shrink-0" />
                            <span>
                              Confirm GitHub Action: {conf.tool_name} ({conf.permission})
                            </span>
                          </div>
                          {conf.resolved && (
                            <span className="font-mono text-[10px] uppercase text-secondary-foreground">
                              {conf.resolved}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-secondary-foreground">{conf.reason}</p>
                        {Object.keys(conf.arguments ?? {}).length > 0 && (
                          <pre className="max-h-24 overflow-auto rounded-md bg-sidebar p-2 font-mono text-[10px] text-foreground">
                            {JSON.stringify(conf.arguments, null, 2)}
                          </pre>
                        )}
                        {!conf.resolved && onResolveConfirmation && (
                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={isStreaming}
                              onClick={() =>
                                onResolveConfirmation(
                                  msg.id,
                                  conf.token,
                                  true,
                                  conf.tool_name,
                                )
                              }
                              className="rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                            >
                              Approve &amp; Execute
                            </button>
                            <button
                              type="button"
                              disabled={isStreaming}
                              onClick={() =>
                                onResolveConfirmation(
                                  msg.id,
                                  conf.token,
                                  false,
                                  conf.tool_name,
                                )
                              }
                              className="rounded-md border border-border bg-surface px-3 py-1 text-xs text-secondary-foreground hover:text-foreground disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {msg.content && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    <button
                      type="button"
                      onClick={() => handleCopyMessage(msg.content)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-secondary-foreground hover:bg-surface hover:text-foreground transition-colors"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </button>
                    {isLastAssistant && (
                      <button
                        type="button"
                        disabled={isStreaming}
                        onClick={onRegenerate}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-secondary-foreground hover:bg-surface hover:text-foreground disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Regenerate</span>
                      </button>
                    )}
                    <div className="mx-1 h-3.5 w-px bg-border" />
                    <button
                      type="button"
                      aria-label="Helpful response"
                      onClick={() =>
                        onFeedback(msg.id, msg.feedback === 'up' ? null : 'up')
                      }
                      className={cn(
                        'rounded p-1 transition-colors hover:bg-surface',
                        msg.feedback === 'up'
                          ? 'text-primary'
                          : 'text-secondary-foreground hover:text-primary'
                      )}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Poor response"
                      onClick={() =>
                        onFeedback(msg.id, msg.feedback === 'down' ? null : 'down')
                      }
                      className={cn(
                        'rounded p-1 transition-colors hover:bg-surface',
                        msg.feedback === 'down'
                          ? 'text-destructive'
                          : 'text-secondary-foreground hover:text-destructive'
                      )}
                    >
                      <ThumbsDown className="h-3.5 w-3.5" />
                    </button>
                    {onSpeak && (
                      <button
                        type="button"
                        disabled={isStreaming || (ttsLoadingId !== null && ttsLoadingId !== msg.id)}
                        aria-label={
                          speakingMessageId === msg.id
                            ? 'Stop speaking response'
                            : 'Read response aloud'
                        }
                        title={
                          speakingMessageId === msg.id
                            ? 'Stop audio playback'
                            : 'Listen with TTS'
                        }
                        onClick={() => onSpeak(msg.id, msg.content)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors hover:bg-surface disabled:opacity-50',
                          speakingMessageId === msg.id
                            ? 'text-info'
                            : 'text-secondary-foreground hover:text-foreground'
                        )}
                      >
                        {ttsLoadingId === msg.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-info" />
                        ) : speakingMessageId === msg.id ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {ttsLoadingId === msg.id
                            ? 'Loading'
                            : speakingMessageId === msg.id
                              ? 'Stop'
                              : 'Speak'}
                        </span>
                      </button>
                    )}
                    {onDeleteMessage && (
                      <button
                        type="button"
                        disabled={isStreaming || deletingMsgId === msg.id}
                        onClick={() => void handleDelete(msg.id)}
                        aria-label="Delete message"
                        title="Delete message"
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-secondary-foreground hover:bg-surface hover:text-destructive disabled:opacity-50 transition-colors"
                      >
                        {deletingMsgId === msg.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        <span>Delete</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onFork(`Fork: ${msg.content.slice(0, 28)}`)}
                      className="ml-auto inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-secondary-foreground hover:bg-surface hover:text-foreground transition-colors"
                    >
                      <GitFork className="h-3.5 w-3.5" />
                      <span>Fork thread</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </FadeContent>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
