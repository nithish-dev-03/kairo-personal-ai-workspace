import { useMemo, useState } from 'react';
import {
  Brain,
  Database,
  Edit3,
  HardDrive,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { CountUp } from '@/components/reactbits/CountUp';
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
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { DecayCurve, MemoryCategory, MemoryRecord } from '@/types';

const CATEGORY_TABS: Array<{ id: 'all' | MemoryCategory; label: string }> = [
  { id: 'all', label: 'All Memories' },
  { id: 'semantic', label: 'Semantic' },
  { id: 'episodic', label: 'Episodic' },
  { id: 'procedural', label: 'Procedural' },
  { id: 'preferences', label: 'User Preferences' },
  { id: 'working', label: 'Working Memory' },
];

export function MemoryPage() {
  const memories = useWorkspaceStore((s) => s.memories);
  const loadMemories = useWorkspaceStore((s) => s.loadMemories);
  const addMemory = useWorkspaceStore((s) => s.addMemory);
  const updateMemory = useWorkspaceStore((s) => s.updateMemory);
  const deleteMemory = useWorkspaceStore((s) => s.deleteMemory);

  const [category, setCategory] = useState<'all' | MemoryCategory>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(memories[0]?.id ?? '');
  const [reembedding, setReembedding] = useState(false);

  // Create / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MemoryRecord | null>(null);
  const [formContent, setFormContent] = useState('');
  const [formCategory, setFormCategory] = useState<MemoryCategory>('preferences');
  const [formConfidence, setFormConfidence] = useState(95);
  const [formImportance, setFormImportance] = useState(85);
  const [formDecay, setFormDecay] = useState<DecayCurve>('logarithmic');

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<MemoryRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memories.filter((m) => {
      if (category !== 'all' && m.category !== category) return false;
      if (!q) return true;
      return (
        m.content.toLowerCase().includes(q) ||
        m.source.toLowerCase().includes(q) ||
        m.relatedEntities.some((e) => e.toLowerCase().includes(q))
      );
    });
  }, [memories, category, search]);

  const selectedMemory =
    memories.find((m) => m.id === selectedId) ?? filtered[0] ?? null;

  const avgConfidence = useMemo(() => {
    if (memories.length === 0) return 0;
    return (
      memories.reduce((sum, m) => sum + m.confidence, 0) / memories.length
    );
  }, [memories]);

  function openCreateModal() {
    setEditingRecord(null);
    setFormContent('');
    setFormCategory('preferences');
    setFormConfidence(95);
    setFormImportance(85);
    setFormDecay('logarithmic');
    setModalOpen(true);
  }

  function openEditModal(record: MemoryRecord) {
    setEditingRecord(record);
    setFormContent(record.content);
    setFormCategory(record.category);
    setFormConfidence(record.confidence);
    setFormImportance(record.importance);
    setFormDecay(record.decayCurve);
    setModalOpen(true);
  }

  async function handleSaveMemory() {
    if (!formContent.trim()) {
      toast.error('Memory content cannot be empty');
      return;
    }
    try {
      if (editingRecord) {
        await updateMemory(editingRecord.id, {
          content: formContent.trim(),
          category: formCategory,
          confidence: formConfidence,
          importance: formImportance,
          decayCurve: formDecay,
        });
        toast.success('Memory updated');
      } else {
        const created = await addMemory({
          content: formContent.trim(),
          category: formCategory,
          confidence: formConfidence,
          importance: formImportance,
          decayCurve: formDecay,
        });
        setSelectedId(created.id);
        toast.success('Memory persisted with vector index');
      }
      setModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save memory');
    }
  }

  async function handleRefreshMemories() {
    setReembedding(true);
    try {
      await loadMemories();
      toast.success('Refreshed memories from workspace');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to refresh memories');
    } finally {
      setReembedding(false);
    }
  }

  function getWeightLabel(val: number) {
    if (val >= 85) return 'Permanent Anchor';
    if (val >= 60) return 'Semantic Cluster';
    if (val >= 35) return 'Episodic Trace';
    return 'Transient Context';
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Subconscious Kernel v2.4"
        eyebrowIcon={<Brain className="h-3.5 w-3.5" />}
        title="Long-term Memory Engine"
        description="Manage semantic, episodic, procedural, preference, and working memories across your workspace."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRefreshMemories}
              disabled={reembedding}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', reembedding && 'animate-spin')} />
              <span>{reembedding ? 'Refreshing...' : 'Refresh Index'}</span>
            </Button>
            <Button size="sm" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              <span>Add Memory</span>
            </Button>
          </>
        }
      />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Total Memories
            </span>
            <Database className="h-4 w-4 text-secondary-foreground" />
          </div>
          <div className="flex items-baseline gap-2">
            <CountUp
              to={memories.length}
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-primary">local records</span>
          </div>
          <Progress value={Math.min(100, memories.length * 12)} />
        </Card>

        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Avg Confidence
            </span>
            <ShieldCheck className="h-4 w-4 text-primary" />
          </div>
          <div className="flex items-baseline gap-2">
            <CountUp
              to={avgConfidence}
              decimals={1}
              suffix="%"
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-secondary-foreground">
              threshold &gt; 0.85
            </span>
          </div>
          <Progress value={avgConfidence} />
        </Card>

        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Semantic Links
            </span>
            <Network className="h-4 w-4 text-secondary-foreground" />
          </div>
          <div className="flex items-baseline gap-2">
            <CountUp
              to={memories.length * 3}
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-primary">3.0 / node</span>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            Active clusters: 5 categories
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Vector Storage
            </span>
            <HardDrive className="h-4 w-4 text-secondary-foreground" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-foreground">
              {(memories.length * 0.42).toFixed(1)}
            </span>
            <span className="font-mono text-xs text-secondary-foreground">/ 100 MB</span>
          </div>
          <Progress value={memories.length * 2.5} />
        </Card>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {CATEGORY_TABS.map((tab) => {
          const count =
            tab.id === 'all'
              ? memories.length
              : memories.filter((m) => m.category === tab.id).length;
          const active = category === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={cn(
                'inline-flex items-center gap-2 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                active
                  ? 'border-primary/40 bg-primary-muted text-primary'
                  : 'border-border-subtle bg-sidebar text-secondary-foreground hover:bg-surface hover:text-foreground'
              )}
            >
              <span>{tab.label}</span>
              <span className="rounded-sm bg-background/70 px-1.5 py-0.5 font-mono text-[10px]">
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Split View: Memory List (7 cols) + Relationship Graph & Inspector (5 cols) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Filter by keyword, topic, or entity..."
              className="flex-1"
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Brain className="h-5 w-5" />}
              title="No matching memories"
              description="Adjust your search filter or add a new structured memory to the workspace."
              action={
                <Button size="sm" onClick={openCreateModal}>
                  Add Memory
                </Button>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {filtered.map((mem) => {
                const isSelected = selectedMemory?.id === mem.id;
                return (
                  <article
                    key={mem.id}
                    onClick={() => setSelectedId(mem.id)}
                    className={cn(
                      'group cursor-pointer rounded-xl border p-4 transition-colors space-y-3',
                      isSelected
                        ? 'border-primary bg-surface-elevated'
                        : 'border-border-subtle bg-sidebar hover:bg-surface'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={mem.category === 'preferences' ? 'default' : 'secondary'}
                          className="capitalize"
                        >
                          {mem.category}
                        </Badge>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-primary">
                          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                          {mem.confidence}% confident
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          · {mem.updatedAt}
                        </span>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(mem);
                          }}
                          title="Edit memory"
                          aria-label="Edit memory"
                          className="rounded p-1.5 text-secondary-foreground hover:bg-surface-hover hover:text-foreground transition-colors"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(mem);
                          }}
                          title="Delete memory"
                          aria-label="Delete memory"
                          className="rounded p-1.5 text-secondary-foreground hover:bg-destructive/15 hover:text-destructive transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[15px] leading-relaxed text-foreground">
                      {mem.content}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px] text-secondary-foreground">
                      <span>Source: {mem.source}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-sm bg-surface px-1.5 py-0.5 text-muted-foreground border border-border-subtle">
                          dim: {mem.dimensions}
                        </span>
                        <span className="rounded-sm bg-surface px-1.5 py-0.5 text-muted-foreground border border-border-subtle">
                          {mem.vectorId}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Synapse Explorer & Memory Inspector */}
        <div className="xl:col-span-5 space-y-4">
          <Card className="bg-sidebar p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-primary" />
                <h2 className="text-[14px] font-medium text-foreground">
                  Synapse Relationship Explorer
                </h2>
              </div>
              <Badge variant="default" className="font-mono text-[10px]">
                {selectedMemory?.vectorId ?? 'None'}
              </Badge>
            </div>

            <div className="relative flex h-60 w-full items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-lowest">
              <div className="kairo-dot-grid absolute inset-0 opacity-60 pointer-events-none" />
              <svg className="absolute inset-0 h-full w-full pointer-events-none">
                <line x1="50%" y1="50%" x2="22%" y2="26%" stroke="rgba(255, 255, 255, 0.18)" strokeDasharray="3 3" strokeWidth="1.5" />
                <line x1="50%" y1="50%" x2="78%" y2="28%" stroke="rgba(56, 189, 248, 0.45)" strokeWidth="1.5" />
                <line x1="50%" y1="50%" x2="76%" y2="74%" stroke="rgba(52, 211, 153, 0.45)" strokeWidth="1.5" />
                <line x1="50%" y1="50%" x2="24%" y2="76%" stroke="#8B5CF6" strokeWidth="1.5" />
              </svg>

              <div className="relative z-10 flex flex-col items-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-muted border border-primary/50">
                  <span className="h-3.5 w-3.5 rounded-full bg-primary animate-pulse" />
                </div>
                <span className="mt-1.5 rounded-sm border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-primary">
                  {selectedMemory?.relatedEntities[0] ?? 'Kairo Graph'}
                </span>
              </div>

              {[
                { label: 'Gemini 2.5', pos: 'top-[18%] left-[14%]' },
                { label: 'pgvector', pos: 'top-[20%] right-[12%]' },
                { label: 'TypeScript', pos: 'bottom-[16%] right-[12%]' },
                { label: 'User Root', pos: 'bottom-[16%] left-[14%]' },
              ].map((node) => (
                <button
                  key={node.label}
                  type="button"
                  onClick={() => setSearch(node.label === 'User Root' ? '' : node.label)}
                  className={cn(
                    'absolute z-10 flex flex-col items-center group',
                    node.pos
                  )}
                >
                  <span className="h-3 w-3 rounded-full border border-border bg-surface group-hover:border-primary group-hover:bg-primary transition-colors" />
                  <span className="mt-1 rounded-sm bg-sidebar/90 px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground group-hover:text-foreground">
                    {node.label}
                  </span>
                </button>
              ))}
            </div>
          </Card>

          {selectedMemory && (
            <Card className="bg-sidebar p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-medium text-foreground">
                  Memory Inspector
                </h2>
                <span className="rounded-sm bg-surface px-2 py-0.5 font-mono text-[11px] text-secondary-foreground border border-border-subtle">
                  {selectedMemory.vectorId}
                </span>
              </div>

              <div className="space-y-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Source Context Snippet
                </span>
                <div className="rounded-lg border border-border-subtle bg-surface-lowest p-3 font-mono text-xs leading-relaxed text-secondary-foreground">
                  {selectedMemory.sourceSnippet}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Embedding Vector Snapshot
                  </span>
                  <span className="font-mono text-[11px] text-primary">
                    float32[{selectedMemory.dimensions}]
                  </span>
                </div>
                <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface-lowest p-2.5 font-mono text-[11px] text-muted-foreground">
                  {selectedMemory.embeddingPreview}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">
                    Importance / Synaptic Weight
                  </span>
                  <span className="font-mono text-[11px] text-primary">
                    {(selectedMemory.importance / 100).toFixed(2)} (
                    {getWeightLabel(selectedMemory.importance)})
                  </span>
                </div>
                <Slider
                  value={[selectedMemory.importance]}
                  max={100}
                  step={1}
                  onValueChange={([val]) =>
                    updateMemory(selectedMemory.id, { importance: val })
                  }
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-3">
                <div>
                  <p className="text-xs font-medium text-foreground">
                    Retention Decay Curve
                  </p>
                  <p className="text-[11px] text-secondary-foreground">
                    Controls long-term half-life weighting
                  </p>
                </div>
                <select
                  aria-label="Decay curve"
                  value={selectedMemory.decayCurve}
                  onChange={(e) =>
                    updateMemory(selectedMemory.id, {
                      decayCurve: e.target.value as DecayCurve,
                    })
                  }
                  className="h-8 rounded-md border border-border bg-sidebar px-2 text-xs text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="persistent">Persistent</option>
                  <option value="logarithmic">Logarithmic</option>
                  <option value="exponential">Exponential</option>
                </select>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Create / Edit Memory Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingRecord ? 'Edit Memory Record' : 'Add Structured Memory'}
            </DialogTitle>
            <DialogDescription>
              Store a preference, semantic fact, or procedural rule in local workspace state.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="mem-content">Memory Content</Label>
              <Textarea
                id="mem-content"
                rows={3}
                value={formContent}
                onChange={(e) => setFormContent(e.target.value)}
                placeholder="e.g., Always explain FastAPI dependency injection step-by-step."
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="mem-category">Category</Label>
                <select
                  id="mem-category"
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as MemoryCategory)}
                  className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="preferences">User Preferences</option>
                  <option value="semantic">Semantic Memory</option>
                  <option value="episodic">Episodic Memory</option>
                  <option value="procedural">Procedural Memory</option>
                  <option value="working">Working Memory</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mem-decay">Decay Curve</Label>
                <select
                  id="mem-decay"
                  value={formDecay}
                  onChange={(e) => setFormDecay(e.target.value as DecayCurve)}
                  className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="persistent">Persistent (Zero Decay)</option>
                  <option value="logarithmic">Logarithmic</option>
                  <option value="exponential">Exponential</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <Label>Confidence</Label>
                  <span className="font-mono text-primary">{formConfidence}%</span>
                </div>
                <Slider
                  value={[formConfidence]}
                  min={50}
                  max={100}
                  onValueChange={([v]) => setFormConfidence(v)}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <Label>Importance</Label>
                  <span className="font-mono text-primary">{formImportance}%</span>
                </div>
                <Slider
                  value={[formImportance]}
                  min={10}
                  max={100}
                  onValueChange={([v]) => setFormImportance(v)}
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSaveMemory}>
              {editingRecord ? 'Save Changes' : 'Commit Memory'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete memory record?"
        description={`This permanently removes "${deleteTarget?.content.slice(0, 64)}..." from your workspace.`}
        confirmLabel="Delete Memory"
        onConfirm={() => {
          if (deleteTarget) {
            void deleteMemory(deleteTarget.id).then(
              () => toast.success('Memory deleted'),
              (error) => toast.error(error instanceof Error ? error.message : 'Unable to delete memory'),
            );
          }
        }}
      />
    </PageContainer>
  );
}
