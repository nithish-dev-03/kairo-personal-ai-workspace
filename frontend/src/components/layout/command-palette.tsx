import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Plus, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { PRIMARY_NAV_ITEMS, SECONDARY_NAV_ITEMS } from './nav-items';

/**
 * Global Command Palette (⌘K / Ctrl+K) for instant route navigation and quick actions.
 */
export function CommandPalette() {
  const navigate = useNavigate();
  const open = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const createConversation = useAssistantStore((s) => s.createConversation);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const commands = useMemo(() => {
    const routeCommands = [...PRIMARY_NAV_ITEMS, ...SECONDARY_NAV_ITEMS].map((item) => ({
      id: item.to,
      label: `Go to ${item.label}`,
      hint: item.to,
      icon: item.icon,
      run: () => navigate(item.to),
    }));

    return [
      {
        id: 'new-chat',
        label: 'New AI Assistant Conversation',
        hint: 'Action',
        icon: Plus,
        run: () => {
          createConversation();
          navigate('/assistant');
        },
      },
      ...routeCommands,
    ];
  }, [createConversation, navigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) || cmd.hint.toLowerCase().includes(q)
    );
  }, [commands, query]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <DialogContent className="max-w-xl gap-0 overflow-hidden p-0 [&>button]:hidden">
        <DialogTitle className="sr-only">Command Palette</DialogTitle>
        <div className="flex h-12 items-center border-b border-border px-4">
          <Search className="mr-3 h-4 w-4 text-muted-foreground shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command or jump to a workspace screen..."
            className="h-full w-full bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-[13px] text-muted-foreground">
              No matching commands found.
            </p>
          ) : (
            filtered.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    item.run();
                    setOpen(false);
                    setQuery('');
                  }}
                  className="flex h-9 w-full items-center justify-between rounded-lg px-3 text-[13px] text-secondary-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-primary" />
                    <span>{item.label}</span>
                  </span>
                  <span className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    <span>{item.hint}</span>
                    <ArrowRight className="h-3 w-3" />
                  </span>
                </button>
              );
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
