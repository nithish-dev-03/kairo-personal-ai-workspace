import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  Bot,
  Brain,
  CheckCheck,
  CheckSquare,
  Cpu,
  Settings,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SkeletonCard } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { NotificationCategory } from '@/types';

const CATEGORY_ICONS: Record<NotificationCategory, typeof Bell> = {
  agent: Bot,
  memory: Brain,
  task: CheckSquare,
  system: Cpu,
};

export function NotificationsPage() {
  const navigate = useNavigate();
  const notifications = useWorkspaceStore((s) => s.notifications);
  const workspaceLoading = useWorkspaceStore((s) => s.workspaceLoading);
  const workspaceBootstrapped = useWorkspaceStore((s) => s.workspaceBootstrapped);
  const markRead = useWorkspaceStore((s) => s.markNotificationRead);
  const markAllRead = useWorkspaceStore((s) => s.markAllNotificationsRead);
  const clearAll = useWorkspaceStore((s) => s.clearNotifications);

  const [category, setCategory] = useState<'all' | NotificationCategory>('all');

  const unreadCount = notifications.filter((n) => !n.read).length;

  const filtered = useMemo(() => {
    if (category === 'all') return notifications;
    return notifications.filter((n) => n.category === category);
  }, [notifications, category]);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Workspace Alerts"
        eyebrowIcon={<Bell className="h-3.5 w-3.5" />}
        title="Notifications"
        description="Track agent approval requests, memory updates, task deadlines, and provider health alerts."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/settings?tab=notifications')}
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Preferences</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={unreadCount === 0}
              onClick={() => {
                void markAllRead().then(
                  () => toast.success('All notifications marked as read'),
                  (error) => toast.error(error instanceof Error ? error.message : 'Action failed'),
                );
              }}
            >
              <CheckCheck className="h-3.5 w-3.5 text-primary" />
              <span>Mark all read</span>
            </Button>
            {notifications.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  void clearAll().then(
                    () => toast.info('Cleared notifications'),
                    (error) => toast.error(error instanceof Error ? error.message : 'Action failed'),
                  );
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear</span>
              </Button>
            )}
          </>
        }
      />

      {/* Category Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'agent', 'memory', 'task', 'system'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition-colors',
              category === cat
                ? 'border-primary/40 bg-primary-muted text-primary'
                : 'border-border-subtle bg-sidebar text-secondary-foreground hover:bg-surface hover:text-foreground'
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      {workspaceLoading && !workspaceBootstrapped ? (
        <div className="space-y-3">
          {[1, 2, 3].map((item) => (
            <SkeletonCard key={item} lines={2} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5 w-5" />}
          title="All caught up"
          description="You have no notifications in this category right now."
          action={
            <Button variant="secondary" size="sm" onClick={() => navigate('/dashboard')}>
              Return to Overview
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const Icon = CATEGORY_ICONS[item.category];
            return (
              <Card
                key={item.id}
                className={cn(
                  'flex flex-col justify-between gap-3 p-4 transition-colors sm:flex-row sm:items-center',
                  item.read
                    ? 'bg-sidebar border-border-subtle'
                    : 'bg-surface border-primary/40'
                )}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={cn(
                      'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                      item.read
                        ? 'border-border-subtle bg-surface text-secondary-foreground'
                        : 'border-primary/40 bg-primary-muted text-primary'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!item.read && (
                        <span className="h-2 w-2 rounded-full bg-primary" />
                      )}
                      <h2 className="text-sm font-medium text-foreground">
                        {item.title}
                      </h2>
                      <Badge variant="secondary" className="capitalize font-mono text-[10px]">
                        {item.category}
                      </Badge>
                    </div>
                    <p className="text-xs text-secondary-foreground">
                      {item.description}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      {item.timestamp}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  {item.actionRoute && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        markRead(item.id);
                        navigate(item.actionRoute!);
                      }}
                    >
                      Open
                    </Button>
                  )}
                  {!item.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        markRead(item.id);
                        toast.success('Marked as read');
                      }}
                    >
                      Mark read
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </PageContainer>
  );
}
