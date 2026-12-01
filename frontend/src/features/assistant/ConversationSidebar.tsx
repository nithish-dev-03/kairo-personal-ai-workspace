import { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAssistantStore } from '@/store/useAssistantStore';
import type { Conversation, ConversationGroup } from '@/types';

interface ConversationSidebarProps {
  onSelectCallback?: () => void;
  className?: string;
}

const GROUPS: ConversationGroup[] = ['Today', 'Yesterday', 'Previous 7 days'];

export function ConversationSidebar({
  onSelectCallback,
  className,
}: ConversationSidebarProps) {
  const conversations = useAssistantStore((s) => s.conversations);
  const activeId = useAssistantStore((s) => s.activeConversationId);
  const setActiveConversation = useAssistantStore((s) => s.setActiveConversation);
  const createConversation = useAssistantStore((s) => s.createConversation);
  const renameConversation = useAssistantStore((s) => s.renameConversation);
  const togglePinConversation = useAssistantStore((s) => s.togglePinConversation);
  const deleteConversation = useAssistantStore((s) => s.deleteConversation);

  const [search, setSearch] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (pinnedOnly && !c.pinned) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) || c.preview.toLowerCase().includes(q)
      );
    });
  }, [conversations, pinnedOnly, search]);

  function startEdit(conv: Conversation) {
    setEditingId(conv.id);
    setEditingTitle(conv.title);
  }

  function commitEdit(id: string) {
    renameConversation(id, editingTitle);
    setEditingId(null);
  }

  return (
    <aside
      className={cn(
        'flex h-full flex-col justify-between rounded-xl border border-border-subtle bg-sidebar glass-surface p-2.5',
        className
      )}
    >
      <div className="flex flex-col gap-2.5 min-h-0 flex-1">
        <Button
          onClick={async () => {
            await createConversation();
            onSelectCallback?.();
          }}
          className="w-full justify-center"
        >
          <Plus className="h-4 w-4" />
          <span>New Conversation</span>
        </Button>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search threads..."
              aria-label="Search conversations"
              className="h-8 w-full rounded-lg border border-border-subtle bg-surface pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setPinnedOnly((v) => !v)}
            title={pinnedOnly ? 'Show all threads' : 'Filter pinned threads'}
            aria-pressed={pinnedOnly}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-lg border transition-colors',
              pinnedOnly
                ? 'border-primary/40 bg-primary-muted text-primary'
                : 'border-border-subtle bg-surface text-secondary-foreground hover:text-foreground'
            )}
          >
            <Pin className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-0.5 pt-1">
          {filtered.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              No matching conversations.
            </p>
          ) : (
            GROUPS.map((group) => {
              const items = filtered.filter((c) => c.group === group);
              if (items.length === 0) return null;

              return (
                <div key={group}>
                  <div className="px-2 pb-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    {group}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((conv) => {
                      const active = conv.id === activeId;
                      const isEditing = editingId === conv.id;

                      return (
                        <div
                          key={conv.id}
                          className={cn(
                            'group relative flex items-center justify-between rounded-lg px-2.5 py-2 transition-colors',
                            active
                              ? 'bg-primary-muted text-primary'
                              : 'text-secondary-foreground hover:bg-surface hover:text-foreground'
                          )}
                        >
                          {isEditing ? (
                            <div className="flex flex-1 items-center gap-1">
                              <input
                                autoFocus
                                value={editingTitle}
                                onChange={(e) => setEditingTitle(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitEdit(conv.id);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                                className="h-6 flex-1 rounded bg-background px-1.5 text-xs text-foreground focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => commitEdit(conv.id)}
                                aria-label="Save title"
                                className="p-0.5 text-primary"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                aria-label="Cancel rename"
                                className="p-0.5 text-muted-foreground"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveConversation(conv.id);
                                  onSelectCallback?.();
                                }}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              >
                                <MessageSquare
                                  className={cn(
                                    'h-3.5 w-3.5 shrink-0',
                                    active ? 'text-primary' : 'text-muted-foreground'
                                  )}
                                />
                                <span className="truncate text-[13px] font-medium">
                                  {conv.title}
                                </span>
                              </button>

                              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0 pl-1">
                                <button
                                  type="button"
                                  onClick={() => togglePinConversation(conv.id)}
                                  title={conv.pinned ? 'Unpin' : 'Pin'}
                                  className={cn(
                                    'rounded p-1 hover:bg-surface-hover',
                                    conv.pinned ? 'text-primary' : 'text-muted-foreground'
                                  )}
                                >
                                  <Pin className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEdit(conv)}
                                  title="Rename"
                                  className="rounded p-1 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => deleteConversation(conv.id)}
                                  title="Delete"
                                  className="rounded p-1 text-muted-foreground hover:bg-surface-hover hover:text-destructive"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-border-subtle px-1.5 pt-2 font-mono text-[11px] text-muted-foreground">
        <span>{conversations.length} backend threads</span>
        <span className="text-primary">PostgreSQL</span>
      </div>
    </aside>
  );
}
