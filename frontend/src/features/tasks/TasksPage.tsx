import { useMemo, useState } from 'react';
import {
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  Edit3,
  Kanban,
  ListTodo,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { FilterDropdown } from '@/components/shared/filter-dropdown';
import { SearchInput } from '@/components/shared/search-input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { TaskItem, TaskPriority, TaskStatus } from '@/types';

const STATUS_COLUMNS: Array<{ id: TaskStatus; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'completed', label: 'Completed' },
];

export function TasksPage() {
  const tasks = useWorkspaceStore((s) => s.tasks);
  const addTask = useWorkspaceStore((s) => s.addTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const toggleTaskStatus = useWorkspaceStore((s) => s.toggleTaskStatus);
  const deleteTask = useWorkspaceStore((s) => s.deleteTask);

  const [viewMode, setViewMode] = useState<'list' | 'kanban' | 'calendar'>('list');
  const [listFilter, setListFilter] = useState<'all' | 'today' | 'upcoming' | 'completed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<TaskStatus>('today');
  const [dueDate, setDueDate] = useState('2026-11-30');
  const [reminder, setReminder] = useState('16:00');
  const [tagsText, setTagsText] = useState('workspace');

  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false;
      if (viewMode === 'list') {
        if (listFilter === 'today' && t.status !== 'today' && t.status !== 'in_progress') {
          return false;
        }
        if (listFilter === 'upcoming' && t.status !== 'upcoming') return false;
        if (listFilter === 'completed' && t.status !== 'completed') return false;
      }
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [tasks, priorityFilter, viewMode, listFilter, search]);

  function openCreateModal() {
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setPriority('medium');
    setStatus('today');
    setDueDate('2026-11-30');
    setReminder('16:00');
    setTagsText('workspace');
    setModalOpen(true);
  }

  function openEditModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description ?? '');
    setPriority(task.priority);
    setStatus(task.status);
    setDueDate(task.dueDate);
    setReminder(task.reminder ?? '');
    setTagsText(task.tags.join(', '));
    setModalOpen(true);
  }

  async function handleSaveTask() {
    if (!title.trim()) {
      toast.error('Task title is required');
      return;
    }
    const tags = tagsText
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);

    const formattedLabel = dueDate
      ? `${dueDate}${reminder ? `, ${reminder}` : ''}`
      : reminder || 'No due date';

    try {
      if (editingTask) {
        await updateTask(editingTask.id, {
          title: title.trim(),
          description: description.trim() || undefined,
          priority,
          status,
          dueDate,
          dueTimeLabel: formattedLabel,
          reminder: reminder || undefined,
          tags,
        });
        toast.success('Task updated');
      } else {
        await addTask({
          title: title.trim(),
          description: description.trim() || undefined,
          priority,
          status,
          dueDate,
          dueTimeLabel: formattedLabel,
          reminder: reminder || undefined,
          tags,
        });
        toast.success('Task created');
      }
      setModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save task');
    }
  }

  // Generate December 2026 calendar preview cells
  const calendarDays = useMemo(() => {
    const days: Array<{ day: number; iso: string }> = [];
    days.push({ day: 30, iso: '2026-11-30' });
    for (let d = 1; d <= 20; d++) {
      days.push({ day: d, iso: `2026-12-${String(d).padStart(2, '0')}` });
    }
    return days;
  }, []);

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Productivity & Scheduling"
        eyebrowIcon={<CheckSquare className="h-3.5 w-3.5" />}
        title="Task Management"
        description="Track daily focus, upcoming commitments, Kanban stages, and calendar milestones."
        actions={
          <Button size="sm" onClick={openCreateModal}>
            <Plus className="h-4 w-4" />
            <span>New Task</span>
          </Button>
        }
      />

      {/* Toolbar: View Switcher + Search + Priority Filter */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            value={viewMode}
            onValueChange={(v) => setViewMode(v as 'list' | 'kanban' | 'calendar')}
          >
            <TabsList>
              <TabsTrigger value="list">
                <ListTodo className="h-3.5 w-3.5" />
                <span>List</span>
              </TabsTrigger>
              <TabsTrigger value="kanban">
                <Kanban className="h-3.5 w-3.5" />
                <span>Kanban</span>
              </TabsTrigger>
              <TabsTrigger value="calendar">
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>Calendar</span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {viewMode === 'list' && (
            <div className="flex items-center gap-1 rounded-lg border border-border-subtle bg-sidebar p-1">
              {(['all', 'today', 'upcoming', 'completed'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setListFilter(tab)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors',
                    listFilter === tab
                      ? 'bg-primary-muted text-primary'
                      : 'text-secondary-foreground hover:text-foreground'
                  )}
                >
                  {tab}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search tasks or #tags..."
            className="sm:w-64"
          />
          <FilterDropdown
            value={priorityFilter}
            onValueChange={setPriorityFilter}
            options={[
              { value: 'all', label: 'All Priorities' },
              { value: 'high', label: 'High Priority' },
              { value: 'medium', label: 'Medium Priority' },
              { value: 'low', label: 'Low Priority' },
            ]}
          />
        </div>
      </div>

      {/* LIST VIEW */}
      {viewMode === 'list' && (
        <div className="space-y-2">
          {filteredTasks.length === 0 ? (
            <EmptyState
              icon={<CheckSquare className="h-5 w-5" />}
              title="No tasks match this filter"
              description="Create a new task or adjust your status/priority filters."
              action={
                <Button size="sm" onClick={openCreateModal}>
                  Create Task
                </Button>
              }
            />
          ) : (
            filteredTasks.map((task) => {
              const done = task.status === 'completed';
              return (
                <Card
                  key={task.id}
                  className="flex flex-col justify-between gap-3 bg-sidebar p-4 transition-colors hover:bg-surface sm:flex-row sm:items-center"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        toggleTaskStatus(task.id);
                        toast.success(
                          done ? 'Task reopened' : 'Task marked complete'
                        );
                      }}
                      aria-label={`Toggle ${task.title}`}
                      className={cn(
                        'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                        done
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-surface-elevated text-transparent hover:border-primary'
                      )}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    </button>

                    <div className="min-w-0 space-y-1">
                      <p
                        className={cn(
                          'text-sm font-medium',
                          done ? 'line-through text-muted-foreground' : 'text-foreground'
                        )}
                      >
                        {task.title}
                      </p>
                      {task.description && (
                        <p className="text-xs text-secondary-foreground">
                          {task.description}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 font-mono text-[11px] text-muted-foreground">
                        {task.tags.map((tag) => (
                          <span key={tag} className="text-primary">
                            #{tag}
                          </span>
                        ))}
                        {task.reminder && (
                          <span className="inline-flex items-center gap-1 text-secondary-foreground">
                            <Bell className="h-3 w-3 text-primary" />
                            {task.reminder}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    <Badge
                      variant={
                        task.priority === 'high'
                          ? 'destructive'
                          : task.priority === 'medium'
                            ? 'default'
                            : 'secondary'
                      }
                      className="capitalize"
                    >
                      {task.priority}
                    </Badge>
                    <span className="font-mono text-[11px] text-secondary-foreground">
                      {task.dueTimeLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => openEditModal(task)}
                      aria-label={`Edit ${task.title}`}
                      className="rounded p-1.5 text-secondary-foreground hover:bg-surface-hover hover:text-foreground"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(task)}
                      aria-label={`Delete ${task.title}`}
                      className="rounded p-1.5 text-secondary-foreground hover:bg-destructive/15 hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STATUS_COLUMNS.map((col) => {
            const colTasks = filteredTasks.filter((t) => t.status === col.id);
            return (
              <div
                key={col.id}
                className="flex flex-col rounded-xl border border-border-subtle bg-sidebar p-3 space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium uppercase tracking-wider text-secondary-foreground">
                    {col.label}
                  </span>
                  <span className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-[11px] text-primary">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {colTasks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border-subtle py-6 text-center text-xs text-muted-foreground">
                      Empty column
                    </p>
                  ) : (
                    colTasks.map((task) => (
                      <Card key={task.id} className="p-3 space-y-2.5 bg-surface">
                        <div className="flex items-center justify-between gap-2">
                          <Badge
                            variant={
                              task.priority === 'high'
                                ? 'destructive'
                                : task.priority === 'medium'
                                  ? 'default'
                                  : 'secondary'
                            }
                            className="capitalize"
                          >
                            {task.priority}
                          </Badge>
                          <span className="font-mono text-[10px] text-muted-foreground">
                            {task.dueTimeLabel}
                          </span>
                        </div>
                        <p className="text-[13px] font-medium text-foreground">
                          {task.title}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <select
                            aria-label={`Move ${task.title}`}
                            value={task.status}
                            onChange={(e) => {
                              updateTask(task.id, {
                                status: e.target.value as TaskStatus,
                              });
                              toast.success('Updated task stage');
                            }}
                            className="h-7 rounded border border-border-subtle bg-sidebar px-2 text-[11px] text-secondary-foreground focus:border-primary focus:outline-none"
                          >
                            {STATUS_COLUMNS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => openEditModal(task)}
                            className="text-xs text-primary hover:underline"
                          >
                            Edit
                          </button>
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CALENDAR VIEW */}
      {viewMode === 'calendar' && (
        <Card className="bg-sidebar p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-medium text-foreground">
              Nov 30 – Dec 20, 2026 Schedule
            </h2>
            <span className="font-mono text-[11px] text-secondary-foreground">
              Click any task pill to edit
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {calendarDays.map((cell) => {
              const dayTasks = filteredTasks.filter((t) => t.dueDate === cell.iso);
              const isToday = cell.iso === '2026-11-30';
              return (
                <div
                  key={cell.iso}
                  className={cn(
                    'min-h-[110px] rounded-lg border p-2 space-y-1.5',
                    isToday
                      ? 'border-primary bg-primary-muted/25'
                      : 'border-border-subtle bg-surface'
                  )}
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className={isToday ? 'text-primary font-semibold' : 'text-secondary-foreground'}>
                      {cell.iso === '2026-11-30' ? 'Nov 30' : `Dec ${cell.day}`}
                    </span>
                    {isToday && (
                      <span className="rounded-sm bg-primary px-1 text-[9px] font-semibold text-primary-foreground">
                        TODAY
                      </span>
                    )}
                  </div>
                  <div className="space-y-1">
                    {dayTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEditModal(task)}
                        className="block w-full truncate rounded bg-surface-elevated px-1.5 py-1 text-left text-[11px] text-foreground hover:border hover:border-primary/50"
                      >
                        {task.title}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Create / Edit Task Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingTask ? 'Edit Task' : 'Create Task'}</DialogTitle>
            <DialogDescription>
              Tasks are stored in local workspace state until FastAPI persistence is added.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="task-title">Title</Label>
              <Input
                id="task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Implement SQLAlchemy async session dependency"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="task-desc">Notes (optional)</Label>
              <Textarea
                id="task-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Context or acceptance criteria..."
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="task-priority">Priority</Label>
                <select
                  id="task-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="task-status">Stage</Label>
                <select
                  id="task-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                >
                  {STATUS_COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="task-due">Due Date</Label>
                <Input
                  id="task-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="task-reminder">Reminder Time</Label>
                <Input
                  id="task-reminder"
                  type="time"
                  value={reminder}
                  onChange={(e) => setReminder(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="task-tags">Tags (comma separated)</Label>
              <Input
                id="task-tags"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder="research, backend-prep"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveTask}>
              {editingTask ? 'Save Changes' : 'Create Task'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete task?"
        description={`Remove "${deleteTarget?.title}" from your task list?`}
        confirmLabel="Delete Task"
        onConfirm={() => {
          if (deleteTarget) {
            void deleteTask(deleteTarget.id).then(
              () => toast.success('Task deleted'),
              (error) => toast.error(error instanceof Error ? error.message : 'Unable to delete task'),
            );
          }
        }}
      />
    </PageContainer>
  );
}
