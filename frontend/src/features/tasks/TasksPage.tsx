import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Kanban,
  ListTodo,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { FilterDropdown } from '@/components/shared/filter-dropdown';
import { SearchInput } from '@/components/shared/search-input';
import { SkeletonCard } from '@/components/ui/loading';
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

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

function formatLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayIso(): string {
  return formatLocalIsoDate(new Date());
}

function formatDueDisplay(dueDate: string, reminder?: string, fallback?: string): string {
  if (!dueDate) return fallback || reminder || 'No due date';
  const [y, m, d] = dueDate.split('-').map(Number);
  if (!y || !m || !d) return fallback || dueDate;
  const parsed = new Date(y, m - 1, d);
  const currentYear = new Date().getFullYear();
  const datePart = parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(y !== currentYear ? { year: 'numeric' } : {}),
  });
  return reminder ? `${datePart}, ${reminder}` : datePart;
}

interface CalendarCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(monthCursor: Date): CalendarCell[] {
  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const cellDate = new Date(year, month, 1 - startOffset + i);
    cells.push({
      iso: formatLocalIsoDate(cellDate),
      day: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === month && cellDate.getFullYear() === year,
    });
  }
  return cells;
}

export function TasksPage() {
  const tasks = useWorkspaceStore((s) => s.tasks);
  const tasksLoading = useWorkspaceStore((s) => s.tasksLoading);
  const tasksLoaded = useWorkspaceStore((s) => s.tasksLoaded);
  const tasksError = useWorkspaceStore((s) => s.tasksError);
  const loadTasks = useWorkspaceStore((s) => s.loadTasks);
  const addTask = useWorkspaceStore((s) => s.addTask);
  const updateTask = useWorkspaceStore((s) => s.updateTask);
  const toggleTaskStatus = useWorkspaceStore((s) => s.toggleTaskStatus);
  const deleteTask = useWorkspaceStore((s) => s.deleteTask);

  const todayIso = getTodayIso();

  useEffect(() => {
    if (!tasksLoaded && !tasksLoading) {
      void loadTasks();
    }
  }, [loadTasks, tasksLoaded, tasksLoading]);

  const [viewMode, setViewMode] = useState<'list' | 'kanban' | 'calendar'>('list');
  const [listFilter, setListFilter] = useState<'all' | 'today' | 'upcoming' | 'completed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'default' | 'priority' | 'due_date'>('default');
  const [search, setSearch] = useState('');

  // Dynamic calendar navigation starting at current local month
  const [calendarCursor, setCalendarCursor] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Kanban drag-and-drop state
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropColumn, setDropColumn] = useState<TaskStatus | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [savingTask, setSavingTask] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<TaskStatus>('today');
  const [dueDate, setDueDate] = useState(todayIso);
  const [reminder, setReminder] = useState('');
  const [tagsText, setTagsText] = useState('workspace');

  const [deleteTarget, setDeleteTarget] = useState<TaskItem | null>(null);
  const [confirmClearCompleted, setConfirmClearCompleted] = useState(false);

  const taskStats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const active = tasks.filter(
      (t) => t.status === 'today' || t.status === 'in_progress',
    ).length;
    const dueOrOverdue = tasks.filter(
      (t) => t.status !== 'completed' && Boolean(t.dueDate) && t.dueDate <= todayIso,
    ).length;
    const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, completed, active, dueOrOverdue, completionPct };
  }, [tasks, todayIso]);

  const listFilterCounts = useMemo(
    () => ({
      all: tasks.length,
      today: tasks.filter((t) => t.status === 'today' || t.status === 'in_progress').length,
      upcoming: tasks.filter((t) => t.status === 'upcoming').length,
      completed: tasks.filter((t) => t.status === 'completed').length,
    }),
    [tasks],
  );

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = tasks.filter((t) => {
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
        (t.description?.toLowerCase().includes(q) ?? false) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'priority') {
      return [...matched].sort(
        (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
      );
    }
    if (sortBy === 'due_date') {
      return [...matched].sort((a, b) => {
        if (!a.dueDate && !b.dueDate) return 0;
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return a.dueDate.localeCompare(b.dueDate);
      });
    }
    return matched;
  }, [tasks, priorityFilter, viewMode, listFilter, search, sortBy]);

  const unscheduledTasks = useMemo(
    () => filteredTasks.filter((t) => !t.dueDate),
    [filteredTasks],
  );

  const calendarDays = useMemo(() => buildMonthGrid(calendarCursor), [calendarCursor]);
  const calendarMonthLabel = useMemo(
    () =>
      calendarCursor.toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
    [calendarCursor],
  );

  function openCreateModal(presetDate?: string) {
    const targetDate = presetDate ?? todayIso;
    setEditingTask(null);
    setTitle('');
    setDescription('');
    setPriority('medium');
    setStatus(targetDate > todayIso ? 'upcoming' : 'today');
    setDueDate(targetDate);
    setReminder('');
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
    if (savingTask) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      toast.error('Task title is required');
      return;
    }
    const tags = tagsText
      .split(',')
      .map((s) => s.trim().replace(/^#/, ''))
      .filter(Boolean);

    const formattedLabel = formatDueDisplay(dueDate, reminder);

    setSavingTask(true);
    try {
      if (editingTask) {
        await updateTask(editingTask.id, {
          title: cleanTitle,
          description: description.trim() || null,
          priority,
          status,
          dueDate,
          dueTimeLabel: formattedLabel,
          reminder: reminder || null,
          tags,
        });
        toast.success('Task updated');
      } else {
        await addTask({
          title: cleanTitle,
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
    } finally {
      setSavingTask(false);
    }
  }

  async function handleToggleTask(task: TaskItem) {
    const wasDone = task.status === 'completed';
    try {
      await toggleTaskStatus(task.id);
      toast.success(wasDone ? 'Task reopened' : 'Task marked complete');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update task');
    }
  }

  async function handleMoveTaskStage(taskId: string, nextStatus: TaskStatus) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || task.status === nextStatus) return;
    try {
      await updateTask(taskId, { status: nextStatus });
      toast.success('Updated task stage');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to move task');
    }
  }

  async function handleClearCompleted() {
    const completedTasks = tasks.filter((t) => t.status === 'completed');
    if (completedTasks.length === 0) return;
    try {
      await Promise.all(completedTasks.map((t) => deleteTask(t.id)));
      toast.success(`Cleared ${completedTasks.length} completed task(s)`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to clear completed tasks',
      );
    }
  }

  function clearAllFilters() {
    setListFilter('all');
    setPriorityFilter('all');
    setSortBy('default');
    setSearch('');
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Productivity & Scheduling"
        eyebrowIcon={<CheckSquare className="h-3.5 w-3.5" />}
        title="Task Management"
        description="Track daily focus, upcoming commitments, Kanban stages, and calendar milestones."
        actions={
          <div className="flex items-center gap-2">
            {taskStats.completed > 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmClearCompleted(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Clear Completed</span>
              </Button>
            )}
            <Button size="sm" onClick={() => openCreateModal()}>
              <Plus className="h-4 w-4" />
              <span>New Task</span>
            </Button>
          </div>
        }
      />

      {/* Error banner */}
      {tasksError && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/10 p-3 text-xs">
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{tasksError}</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void loadTasks()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </Card>
      )}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="bg-sidebar p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Total Tasks
          </p>
          <p className="mt-1 text-xl font-semibold text-foreground">{taskStats.total}</p>
        </Card>
        <Card className="bg-sidebar p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Active Focus
          </p>
          <p className="mt-1 text-xl font-semibold text-primary">{taskStats.active}</p>
        </Card>
        <Card className="bg-sidebar p-3.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Due Today / Overdue
          </p>
          <p
            className={cn(
              'mt-1 text-xl font-semibold',
              taskStats.dueOrOverdue > 0 ? 'text-warning' : 'text-foreground',
            )}
          >
            {taskStats.dueOrOverdue}
          </p>
        </Card>
        <Card className="bg-sidebar p-3.5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Completed
            </p>
            <span className="font-mono text-[11px] text-primary">
              {taskStats.completionPct}%
            </span>
          </div>
          <p className="mt-1 text-xl font-semibold text-foreground">
            {taskStats.completed}
          </p>
        </Card>
      </div>

      {/* Toolbar: View Switcher + Search + Filters */}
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
                      : 'text-secondary-foreground hover:text-foreground',
                  )}
                >
                  {tab} ({listFilterCounts[tab]})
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
            className="sm:w-56"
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
          {viewMode !== 'calendar' && (
            <FilterDropdown
              value={sortBy}
              onValueChange={(v) => setSortBy(v as 'default' | 'priority' | 'due_date')}
              options={[
                { value: 'default', label: 'Sort: Latest' },
                { value: 'priority', label: 'Sort: Priority' },
                { value: 'due_date', label: 'Sort: Due Date' },
              ]}
            />
          )}
        </div>
      </div>

      {/* Loading skeleton state */}
      {tasksLoading && tasks.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="Loading workspace tasks">
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </div>
      ) : (
        <>
          {/* LIST VIEW */}
          {viewMode === 'list' && (
            <div className="space-y-2">
              {filteredTasks.length === 0 ? (
                <EmptyState
                  icon={<CheckSquare className="h-5 w-5" />}
                  title={
                    tasks.length === 0
                      ? 'No tasks created yet'
                      : 'No tasks match this filter'
                  }
                  description={
                    tasks.length === 0
                      ? 'Add your first task to start tracking priorities, reminders, and calendar dates.'
                      : 'Try clearing your search or status filters to see all workspace tasks.'
                  }
                  action={
                    tasks.length > 0 ? (
                      <Button size="sm" variant="secondary" onClick={clearAllFilters}>
                        Clear Filters
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => openCreateModal()}>
                        Create Task
                      </Button>
                    )
                  }
                />
              ) : (
                filteredTasks.map((task) => {
                  const done = task.status === 'completed';
                  const overdue = !done && Boolean(task.dueDate) && task.dueDate < todayIso;
                  return (
                    <Card
                      key={task.id}
                      className="flex flex-col justify-between gap-3 bg-sidebar p-4 transition-colors hover:bg-surface sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => void handleToggleTask(task)}
                          aria-label={`Toggle ${task.title}`}
                          className={cn(
                            'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                            done
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-surface-elevated text-transparent hover:border-primary',
                          )}
                        >
                          <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                        </button>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p
                              className={cn(
                                'text-sm font-medium',
                                done
                                  ? 'line-through text-muted-foreground'
                                  : 'text-foreground',
                              )}
                            >
                              {task.title}
                            </p>
                            {overdue && (
                              <Badge variant="destructive" className="text-[10px]">
                                Overdue
                              </Badge>
                            )}
                          </div>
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

                      <div className="flex flex-wrap items-center gap-2 self-end sm:self-center shrink-0">
                        <select
                          aria-label={`Stage for ${task.title}`}
                          value={task.status}
                          onChange={(e) =>
                            void handleMoveTaskStage(
                              task.id,
                              e.target.value as TaskStatus,
                            )
                          }
                          className="h-7 rounded border border-border-subtle bg-surface px-2 text-[11px] text-secondary-foreground focus:border-primary focus:outline-none"
                        >
                          {STATUS_COLUMNS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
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
                          {formatDueDisplay(task.dueDate, task.reminder, task.dueTimeLabel)}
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
                const isDropActive = dropColumn === col.id && draggedTaskId !== null;
                return (
                  <div
                    key={col.id}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropColumn(col.id);
                    }}
                    onDragLeave={() => {
                      setDropColumn((prev) => (prev === col.id ? null : prev));
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const droppedId = e.dataTransfer.getData('text/plain') || draggedTaskId;
                      setDropColumn(null);
                      setDraggedTaskId(null);
                      if (droppedId) {
                        void handleMoveTaskStage(droppedId, col.id);
                      }
                    }}
                    className={cn(
                      'flex flex-col rounded-xl border bg-sidebar p-3 space-y-3 transition-colors',
                      isDropActive
                        ? 'border-primary bg-primary-muted/20 ring-1 ring-primary/40'
                        : 'border-border-subtle',
                    )}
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
                          Drop task here or empty
                        </p>
                      ) : (
                        colTasks.map((task) => {
                          const done = task.status === 'completed';
                          return (
                            <Card
                              key={task.id}
                              draggable
                              onDragStart={(e) => {
                                setDraggedTaskId(task.id);
                                e.dataTransfer.setData('text/plain', task.id);
                              }}
                              onDragEnd={() => {
                                setDraggedTaskId(null);
                                setDropColumn(null);
                              }}
                              className="cursor-grab active:cursor-grabbing p-3 space-y-2.5 bg-surface"
                            >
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
                                  {formatDueDisplay(
                                    task.dueDate,
                                    task.reminder,
                                    task.dueTimeLabel,
                                  )}
                                </span>
                              </div>
                              <div className="flex items-start gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleTask(task)}
                                  aria-label={`Toggle ${task.title}`}
                                  className={cn(
                                    'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border transition-colors',
                                    done
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-surface-elevated text-transparent hover:border-primary',
                                  )}
                                >
                                  <Check className="h-3 w-3 stroke-[2.5]" />
                                </button>
                                <div className="min-w-0 space-y-1">
                                  <p
                                    className={cn(
                                      'text-[13px] font-medium [overflow-wrap:anywhere]',
                                      done
                                        ? 'line-through text-muted-foreground'
                                        : 'text-foreground',
                                    )}
                                  >
                                    {task.title}
                                  </p>
                                  {task.description && (
                                    <p className="text-[11px] text-secondary-foreground line-clamp-2">
                                      {task.description}
                                    </p>
                                  )}
                                  {task.tags.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 font-mono text-[10px] text-primary">
                                      {task.tags.map((tag) => (
                                        <span key={tag}>#{tag}</span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <select
                                  aria-label={`Move ${task.title}`}
                                  value={task.status}
                                  onChange={(e) =>
                                    void handleMoveTaskStage(
                                      task.id,
                                      e.target.value as TaskStatus,
                                    )
                                  }
                                  className="h-7 rounded border border-border-subtle bg-sidebar px-2 text-[11px] text-secondary-foreground focus:border-primary focus:outline-none"
                                >
                                  {STATUS_COLUMNS.map((opt) => (
                                    <option key={opt.id} value={opt.id}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(task)}
                                    aria-label={`Edit ${task.title}`}
                                    className="text-xs text-primary hover:underline"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(task)}
                                    aria-label={`Delete ${task.title}`}
                                    className="rounded p-1 text-secondary-foreground hover:text-destructive"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </Card>
                          );
                        })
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-[15px] font-medium text-foreground">
                    {calendarMonthLabel}
                  </h2>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label="Previous month"
                      onClick={() =>
                        setCalendarCursor(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1),
                        )
                      }
                      className="h-7 w-7 p-0"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const now = new Date();
                        setCalendarCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                      }}
                      className="h-7 px-2 text-[11px]"
                    >
                      Today
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label="Next month"
                      onClick={() =>
                        setCalendarCursor(
                          (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1),
                        )
                      }
                      className="h-7 w-7 p-0"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <span className="font-mono text-[11px] text-secondary-foreground">
                  Click + to schedule a day or click any pill to edit
                </span>
              </div>

              <div className="hidden lg:grid lg:grid-cols-7 gap-2 px-1">
                {WEEKDAY_LABELS.map((dayName) => (
                  <div
                    key={dayName}
                    className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
                  >
                    {dayName}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {calendarDays.map((cell) => {
                  const dayTasks = filteredTasks.filter((t) => t.dueDate === cell.iso);
                  const isToday = cell.iso === todayIso;
                  return (
                    <div
                      key={cell.iso}
                      className={cn(
                        'group min-h-[112px] rounded-lg border p-2 space-y-1.5 transition-colors',
                        isToday
                          ? 'border-primary bg-primary-muted/25'
                          : cell.inCurrentMonth
                            ? 'border-border-subtle bg-surface'
                            : 'border-border-subtle/50 bg-surface-lowest opacity-65',
                      )}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span
                          className={
                            isToday
                              ? 'text-primary font-semibold'
                              : 'text-secondary-foreground'
                          }
                        >
                          {cell.day}
                        </span>
                        <div className="flex items-center gap-1">
                          {isToday && (
                            <span className="rounded-sm bg-primary px-1 text-[9px] font-semibold text-primary-foreground">
                              TODAY
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => openCreateModal(cell.iso)}
                            aria-label={`Add task for ${cell.iso}`}
                            title={`Schedule task for ${cell.iso}`}
                            className="rounded p-0.5 text-muted-foreground opacity-70 transition-opacity hover:bg-surface-hover hover:text-primary group-hover:opacity-100"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        {dayTasks.map((task) => {
                          const done = task.status === 'completed';
                          return (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => openEditModal(task)}
                              className={cn(
                                'flex w-full items-center gap-1.5 truncate rounded border border-transparent bg-surface-elevated px-1.5 py-1 text-left text-[11px] hover:border-primary/50',
                                done
                                  ? 'line-through text-muted-foreground opacity-70'
                                  : 'text-foreground',
                              )}
                            >
                              <span
                                className={cn(
                                  'h-1.5 w-1.5 shrink-0 rounded-full',
                                  task.priority === 'high'
                                    ? 'bg-destructive'
                                    : task.priority === 'medium'
                                      ? 'bg-primary'
                                      : 'bg-secondary-foreground',
                                )}
                              />
                              <span className="truncate">{task.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {unscheduledTasks.length > 0 && (
                <div className="border-t border-border-subtle pt-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-secondary-foreground">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    <span>Unscheduled Tasks ({unscheduledTasks.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {unscheduledTasks.map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        onClick={() => openEditModal(task)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-xs text-foreground hover:border-primary/50"
                      >
                        <span className="truncate max-w-[200px]">{task.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      {/* Create / Edit Task Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveTask();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{editingTask ? 'Edit Task' : 'Create Task'}</DialogTitle>
              <DialogDescription>
                Create or update a task synced with your Kairo workspace.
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

            <DialogFooter className="flex-wrap gap-2">
              {editingTask && (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={savingTask}
                  onClick={() => {
                    const target = editingTask;
                    setModalOpen(false);
                    setDeleteTarget(target);
                  }}
                  className="mr-auto"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </Button>
              )}
              <Button
                type="button"
                variant="secondary"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingTask}>
                {savingTask
                  ? 'Saving...'
                  : editingTask
                    ? 'Save Changes'
                    : 'Create Task'}
              </Button>
            </DialogFooter>
          </form>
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
              (error) =>
                toast.error(
                  error instanceof Error ? error.message : 'Unable to delete task',
                ),
            );
          }
        }}
      />

      <ConfirmationDialog
        open={confirmClearCompleted}
        onOpenChange={setConfirmClearCompleted}
        title="Clear completed tasks?"
        description={`Permanently delete ${taskStats.completed} completed task(s)?`}
        confirmLabel="Clear Completed"
        onConfirm={() => {
          void handleClearCompleted();
        }}
      />
    </PageContainer>
  );
}
