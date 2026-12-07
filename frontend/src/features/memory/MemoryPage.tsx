import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Database,
  Edit3,
  HardDrive,
  Layers,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import { ApiError } from '@/services/apiClient';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { CountUp } from '@/components/reactbits/CountUp';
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
import { Progress } from '@/components/ui/progress';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { ConsolidateMemoriesResponse } from '@/services/memoriesApi';
import { useAssistantStore } from '@/store/useAssistantStore';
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

const GRAPH_POSITIONS = [
  'top-[10%] left-[6%] sm:top-[16%] sm:left-[12%]',
  'top-[10%] right-[6%] sm:top-[16%] sm:right-[12%]',
  'bottom-[10%] right-[6%] sm:bottom-[14%] sm:right-[12%]',
  'bottom-[10%] left-[6%] sm:bottom-[14%] sm:left-[12%]',
] as const;

const GRAPH_COORDS = [
  { x2: '22%', y2: '24%', stroke: 'rgba(56, 189, 248, 0.45)', dashed: false },
  { x2: '78%', y2: '24%', stroke: 'rgba(52, 211, 153, 0.45)', dashed: false },
  { x2: '78%', y2: '76%', stroke: '#8B5CF6', dashed: false },
  { x2: '22%', y2: '76%', stroke: 'rgba(255, 255, 255, 0.24)', dashed: true },
] as const;

function formatVectorBytes(embeddedCount: number): string {
  const bytes = embeddedCount * 768 * 4;
  if (bytes === 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function MemoryPage() {
  const memories = useWorkspaceStore((s) => s.memories);
  const memoriesLoading = useWorkspaceStore((s) => s.memoriesLoading);
  const memoriesLoaded = useWorkspaceStore((s) => s.memoriesLoaded);
  const memoriesError = useWorkspaceStore((s) => s.memoriesError);
  const loadMemories = useWorkspaceStore((s) => s.loadMemories);
  const searchMemories = useWorkspaceStore((s) => s.searchMemories);
  const getRelatedMemories = useWorkspaceStore((s) => s.getRelatedMemories);
  const extractMemories = useWorkspaceStore((s) => s.extractMemories);
  const reindexMemories = useWorkspaceStore((s) => s.reindexMemories);
  const consolidateMemories = useWorkspaceStore((s) => s.consolidateMemories);
  const addMemory = useWorkspaceStore((s) => s.addMemory);
  const updateMemory = useWorkspaceStore((s) => s.updateMemory);
  const deleteMemory = useWorkspaceStore((s) => s.deleteMemory);
  const provider = useWorkspaceStore((s) => s.provider);
  const assistantModel = useWorkspaceStore((s) => s.getSectionModel('assistant'));

  const conversations = useAssistantStore((s) => s.conversations);
  const initializeConversations = useAssistantStore((s) => s.initialize);

  useEffect(() => {
    if (!memoriesLoaded && !memoriesLoading) {
      void loadMemories();
    }
  }, [loadMemories, memoriesLoaded, memoriesLoading]);

  const [category, setCategory] = useState<'all' | MemoryCategory>('all');
  const [sortBy, setSortBy] = useState<'recent' | 'importance' | 'confidence'>('recent');
  const [search, setSearch] = useState('');
  const [semanticMode, setSemanticMode] = useState(true);
  const [semanticHits, setSemanticHits] = useState<Array<{
    memory: MemoryRecord;
    score: number;
  }> | null>(null);
  const [searchingVectors, setSearchingVectors] = useState(false);

  const [selectedId, setSelectedId] = useState<string>('');
  const [relatedNodes, setRelatedNodes] = useState<
    Array<{ memory: MemoryRecord; score: number }>
  >([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [reindexing, setReindexing] = useState(false);

  // Create / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [savingMemory, setSavingMemory] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MemoryRecord | null>(null);
  const [formContent, setFormContent] = useState('');
  const [formCategory, setFormCategory] = useState<MemoryCategory>('preferences');
  const [formConfidence, setFormConfidence] = useState(95);
  const [formImportance, setFormImportance] = useState(85);
  const [formDecay, setFormDecay] = useState<DecayCurve>('logarithmic');
  const [formSource, setFormSource] = useState('Manual Entry');
  const [formEntitiesText, setFormEntitiesText] = useState('');

  // AI Extract Modal State
  const [extractOpen, setExtractOpen] = useState(false);
  const [extractTab, setExtractTab] = useState<'text' | 'conversation'>('text');
  const [extractText, setExtractText] = useState('');
  const [extractConvId, setExtractConvId] = useState('');
  const [extracting, setExtracting] = useState(false);

  // Memory Consolidation Modal State
  const [consolidateOpen, setConsolidateOpen] = useState(false);
  const [similarityThreshold, setSimilarityThreshold] = useState(78);
  const [promoteWorking, setPromoteWorking] = useState(true);
  const [pruneDecayed, setPruneDecayed] = useState(false);
  const [consolidating, setConsolidating] = useState(false);
  const [consolidationPlan, setConsolidationPlan] =
    useState<ConsolidateMemoriesResponse | null>(null);

  // Inspector local slider value so dragging doesn't spam PATCH requests
  const [draftImportance, setDraftImportance] = useState<number | null>(null);

  // Delete Confirmation State
  const [deleteTarget, setDeleteTarget] = useState<MemoryRecord | null>(null);

  // Run backend pgvector semantic search when Semantic mode is active and query is typed
  useEffect(() => {
    const q = search.trim();
    if (!semanticMode || !q) {
      setSemanticHits(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearchingVectors(true);
      void searchMemories(q)
        .then((hits) => {
          if (!cancelled) {
            setSemanticHits(hits);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setSemanticHits(null);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSearchingVectors(false);
          }
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, semanticMode, searchMemories]);

  const memoriesById = useMemo(
    () => new Map(memories.map((m) => [m.id, m])),
    [memories],
  );

  const semanticScoreById = useMemo(() => {
    const map = new Map<string, number>();
    for (const hit of semanticHits ?? []) {
      map.set(hit.memory.id, hit.score);
    }
    return map;
  }, [semanticHits]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let base: MemoryRecord[];

    if (semanticMode && q && semanticHits !== null) {
      base = semanticHits
        .filter((hit) => !memoriesLoaded || memoriesById.has(hit.memory.id))
        .map((hit) => memoriesById.get(hit.memory.id) ?? hit.memory)
        .filter((m) => category === 'all' || m.category === category);
      if (sortBy === 'importance') {
        return [...base].sort((a, b) => b.importance - a.importance);
      }
      if (sortBy === 'confidence') {
        return [...base].sort((a, b) => b.confidence - a.confidence);
      }
      return base;
    }

    base = memories.filter((m) => {
      if (category !== 'all' && m.category !== category) return false;
      if (!q) return true;
      return (
        m.content.toLowerCase().includes(q) ||
        m.source.toLowerCase().includes(q) ||
        m.relatedEntities.some((e) => e.toLowerCase().includes(q))
      );
    });

    if (sortBy === 'importance') {
      return [...base].sort((a, b) => b.importance - a.importance);
    }
    if (sortBy === 'confidence') {
      return [...base].sort((a, b) => b.confidence - a.confidence);
    }
    return base;
  }, [memories, memoriesById, memoriesLoaded, category, search, semanticMode, semanticHits, sortBy]);

  const selectedMemory =
    memories.find((m) => m.id === selectedId) ?? filtered[0] ?? null;
  const selectedMemoryId = selectedMemory?.id ?? '';

  // Reset draft slider whenever selection changes
  useEffect(() => {
    setDraftImportance(null);
  }, [selectedMemoryId]);

  // Fetch real related memories from backend pgvector endpoint
  useEffect(() => {
    if (!selectedMemoryId || memories.length <= 1) {
      setRelatedNodes([]);
      return;
    }

    let cancelled = false;
    setRelatedLoading(true);
    void getRelatedMemories(selectedMemoryId)
      .then((hits) => {
        if (!cancelled) {
          setRelatedNodes(hits.slice(0, 4));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRelatedNodes([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRelatedLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMemoryId, memories.length, getRelatedMemories]);

  const stats = useMemo(() => {
    const total = memories.length;
    const embedded = memories.filter((m) => m.dimensions > 0).length;
    const avgConfidence =
      total > 0 ? memories.reduce((sum, m) => sum + m.confidence, 0) / total : 0;
    const entitySet = new Set<string>();
    const categorySet = new Set<MemoryCategory>();
    for (const m of memories) {
      categorySet.add(m.category);
      for (const e of m.relatedEntities) {
        if (e.trim()) entitySet.add(e.trim().toLowerCase());
      }
    }
    return {
      total,
      embedded,
      embeddedPct: total > 0 ? Math.round((embedded / total) * 100) : 0,
      avgConfidence,
      entityCount: entitySet.size,
      activeCategories: categorySet.size,
      storageLabel: formatVectorBytes(embedded),
    };
  }, [memories]);

  const graphSatellites = useMemo(() => {
    if (!selectedMemory) return [];
    const nodes: Array<{
      key: string;
      label: string;
      sublabel?: string;
      kind: 'memory' | 'entity';
      targetMemoryId?: string;
      entityQuery?: string;
    }> = [];

    const liveRelated = memoriesLoaded
      ? relatedNodes.filter((rel) => memoriesById.has(rel.memory.id))
      : relatedNodes;

    for (const rel of liveRelated.slice(0, 2)) {
      const target = memoriesById.get(rel.memory.id) ?? rel.memory;
      nodes.push({
        key: `rel-${target.id}`,
        label: target.content.slice(0, 24) + (target.content.length > 24 ? '…' : ''),
        sublabel: `${Math.round(rel.score * 100)}%`,
        kind: 'memory',
        targetMemoryId: target.id,
      });
    }

    for (const ent of selectedMemory.relatedEntities) {
      if (nodes.length >= 4) break;
      nodes.push({
        key: `ent-${ent}`,
        label: ent,
        sublabel: 'entity',
        kind: 'entity',
        entityQuery: ent,
      });
    }

    for (const rel of liveRelated.slice(2)) {
      if (nodes.length >= 4) break;
      const target = memoriesById.get(rel.memory.id) ?? rel.memory;
      nodes.push({
        key: `rel2-${target.id}`,
        label: target.content.slice(0, 24) + (target.content.length > 24 ? '…' : ''),
        sublabel: `${Math.round(rel.score * 100)}%`,
        kind: 'memory',
        targetMemoryId: target.id,
      });
    }

    return nodes.slice(0, 4);
  }, [selectedMemory, relatedNodes, memoriesById, memoriesLoaded]);

  function openCreateModal() {
    setEditingRecord(null);
    setFormContent('');
    setFormCategory('preferences');
    setFormConfidence(95);
    setFormImportance(85);
    setFormDecay('logarithmic');
    setFormSource('Manual Entry');
    setFormEntitiesText('');
    setModalOpen(true);
  }

  function openEditModal(record: MemoryRecord) {
    setEditingRecord(record);
    setFormContent(record.content);
    setFormCategory(record.category);
    setFormConfidence(record.confidence);
    setFormImportance(record.importance);
    setFormDecay(record.decayCurve);
    setFormSource(record.source || 'Manual Entry');
    setFormEntitiesText(record.relatedEntities.join(', '));
    setModalOpen(true);
  }

  function openExtractModal() {
    setExtractTab(conversations.length > 0 ? 'conversation' : 'text');
    setExtractText('');
    setExtractConvId((prev) => prev || conversations[0]?.id || '');
    setExtractOpen(true);
    if (conversations.length === 0) {
      void initializeConversations();
    }
  }

  async function handleSaveMemory() {
    if (savingMemory) return;
    const cleanContent = formContent.trim();
    if (!cleanContent) {
      toast.error('Memory content cannot be empty');
      return;
    }
    const parsedEntities = formEntitiesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setSavingMemory(true);
    try {
      if (editingRecord) {
        await updateMemory(editingRecord.id, {
          content: cleanContent,
          category: formCategory,
          confidence: formConfidence,
          importance: formImportance,
          decayCurve: formDecay,
          source: formSource.trim() || 'Manual Entry',
          relatedEntities: parsedEntities,
        });
        toast.success('Memory updated');
      } else {
        const created = await addMemory({
          content: cleanContent,
          category: formCategory,
          confidence: formConfidence,
          importance: formImportance,
          decayCurve: formDecay,
          source: formSource.trim() || 'Manual Entry',
          relatedEntities: parsedEntities,
        });
        setSelectedId(created.id);
        toast.success('Memory persisted with pgvector index');
      }
      setModalOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to save memory');
    } finally {
      setSavingMemory(false);
    }
  }

  async function handleExtractMemories() {
    if (extracting) return;
    if (extractTab === 'text' && !extractText.trim()) {
      toast.error('Paste notes or a conversation excerpt to extract memories');
      return;
    }
    if (extractTab === 'conversation' && !extractConvId) {
      toast.error('Select a conversation first');
      return;
    }

    setExtracting(true);
    try {
      const result = await extractMemories(
        extractTab === 'conversation'
          ? { conversationId: extractConvId }
          : { text: extractText.trim(), source: 'AI Notes Extraction' },
      );

      if (result.created.length > 0) {
        setSelectedId(result.created[0]!.id);
        toast.success(
          `Extracted ${result.created.length} memory record(s)` +
            (result.skippedDuplicates > 0
              ? ` (${result.skippedDuplicates} duplicate(s) skipped)`
              : ''),
        );
      } else if (result.skippedDuplicates > 0) {
        toast.info(
          `All ${result.skippedDuplicates} extracted facts already exist in memory`,
        );
      } else {
        toast.info('No durable long-term memories found in this input');
      }
      setExtractOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'AI memory extraction failed',
      );
    } finally {
      setExtracting(false);
    }
  }

  async function handleRunConsolidation(dryRun: boolean) {
    if (consolidating) return;
    setConsolidating(true);
    try {
      const result = await consolidateMemories({
        dryRun,
        similarityThreshold: similarityThreshold / 100,
        promoteWorking,
        pruneDecayed,
      });
      setConsolidationPlan(result);

      if (!dryRun) {
        if (result.created_memories[0]) {
          setSelectedId(result.created_memories[0].id);
        }
        const actionsCount =
          result.merged_groups.length + result.promoted.length + result.pruned_ids.length;
        if (actionsCount === 0) {
          toast.info('Your memory graph is already consolidated');
        } else {
          toast.success(
            `Consolidated ${result.merged_groups.length} cluster(s), promoted ${result.promoted.length}, pruned ${result.pruned_ids.length}`,
          );
        }
        setConsolidateOpen(false);
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Unable to run memory consolidation',
      );
    } finally {
      setConsolidating(false);
    }
  }

  async function handleConfirmDeleteMemory(targetId: string) {
    const pruneUiState = () => {
      setSemanticHits((prev) =>
        prev ? prev.filter((hit) => hit.memory.id !== targetId) : prev,
      );
      setRelatedNodes((prev) =>
        prev.filter((node) => node.memory.id !== targetId),
      );
      setSelectedId((prev) => (prev === targetId ? '' : prev));
    };

    try {
      await deleteMemory(targetId);
      pruneUiState();
      toast.success('Memory deleted');
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        pruneUiState();
      }
      toast.error(error instanceof Error ? error.message : 'Unable to delete memory');
    }
  }

  async function handleSyncVectors() {
    if (reindexing) return;
    setReindexing(true);
    try {
      const hasMissing = memories.some((m) => m.dimensions === 0 || m.relatedEntities.length === 0);
      if (hasMissing) {
        const result = await reindexMemories(false);
        toast.success(
          `Vector sync complete (${result.reindexed} of ${result.total} updated)`,
        );
      } else {
        await loadMemories();
        toast.success('Refreshed memories from workspace');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to sync vector index');
    } finally {
      setReindexing(false);
    }
  }

  function getWeightLabel(val: number) {
    if (val >= 85) return 'Permanent Anchor';
    if (val >= 60) return 'Semantic Cluster';
    if (val >= 35) return 'Episodic Trace';
    return 'Transient Context';
  }

  const displayedImportance =
    draftImportance ?? selectedMemory?.importance ?? 50;

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Subconscious Kernel · AI Memory"
        eyebrowIcon={<Brain className="h-3.5 w-3.5" />}
        title="Long-term Memory Engine"
        description="Manage structured user memories synced with pgvector embeddings and the Gemini AI service."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleSyncVectors()}
              disabled={reindexing}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', reindexing && 'animate-spin')} />
              <span>{reindexing ? 'Syncing...' : 'Sync Vectors'}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={openExtractModal}>
              <Wand2 className="h-3.5 w-3.5 text-primary" />
              <span>Extract with AI</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={memories.length === 0}
              onClick={() => {
                setConsolidationPlan(null);
                setConsolidateOpen(true);
              }}
            >
              <Layers className="h-3.5 w-3.5 text-info" />
              <span>Consolidate</span>
            </Button>
            <Button size="sm" onClick={openCreateModal}>
              <Plus className="h-4 w-4" />
              <span>Add Memory</span>
            </Button>
          </div>
        }
      />

      {memoriesError && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 bg-destructive/10 p-3 text-xs">
          <div className="flex items-center gap-2 text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{memoriesError}</span>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void loadMemories()}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </Button>
        </Card>
      )}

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
              to={stats.total}
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-primary">
              {stats.embedded} vectorized
            </span>
          </div>
          <Progress value={stats.embeddedPct} />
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
              to={stats.avgConfidence}
              decimals={1}
              suffix="%"
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-secondary-foreground">
              across {stats.total} nodes
            </span>
          </div>
          <Progress value={stats.avgConfidence} />
        </Card>

        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              Graph Entities
            </span>
            <Network className="h-4 w-4 text-secondary-foreground" />
          </div>
          <div className="flex items-baseline gap-2">
            <CountUp
              to={stats.entityCount}
              className="text-2xl font-semibold text-foreground"
            />
            <span className="font-mono text-[11px] text-primary">
              extracted concepts
            </span>
          </div>
          <p className="font-mono text-[11px] text-muted-foreground">
            Active categories: {stats.activeCategories} / 5
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              pgvector Payload
            </span>
            <HardDrive className="h-4 w-4 text-secondary-foreground" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-foreground">
              {stats.storageLabel}
            </span>
            <span className="font-mono text-[11px] text-secondary-foreground">
              768d float32
            </span>
          </div>
          <Progress value={stats.embeddedPct} />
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
                  : 'border-border-subtle bg-sidebar text-secondary-foreground hover:bg-surface hover:text-foreground',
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
              placeholder={
                semanticMode
                  ? 'Semantic vector search across memories...'
                  : 'Filter by keyword, topic, or entity...'
              }
              className="flex-1"
            />
            <button
              type="button"
              onClick={() => setSemanticMode((prev) => !prev)}
              aria-pressed={semanticMode}
              title="Toggle pgvector semantic similarity search"
              className={cn(
                'inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors shrink-0',
                semanticMode
                  ? 'border-primary/40 bg-primary-muted text-primary'
                  : 'border-border bg-sidebar text-secondary-foreground hover:text-foreground',
              )}
            >
              {searchingVectors ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>Vector Search</span>
            </button>
            <FilterDropdown
              value={sortBy}
              onValueChange={(v) => setSortBy(v as 'recent' | 'importance' | 'confidence')}
              options={[
                { value: 'recent', label: 'Sort: Latest' },
                { value: 'importance', label: 'Sort: Importance' },
                { value: 'confidence', label: 'Sort: Confidence' },
              ]}
            />
          </div>

          {memoriesLoading && memories.length === 0 ? (
            <div className="space-y-2.5" aria-busy="true" aria-label="Loading workspace memories">
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
              <SkeletonCard lines={3} />
            </div>
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Brain className="h-5 w-5" />}
              title="No matching memories"
              description="Add a structured memory manually or extract facts directly from your AI chats."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="secondary" onClick={openExtractModal}>
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Extract with AI</span>
                  </Button>
                  <Button size="sm" onClick={openCreateModal}>
                    Add Memory
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="space-y-2.5">
              {filtered.map((mem) => {
                const isSelected = selectedMemory?.id === mem.id;
                const matchScore = semanticScoreById.get(mem.id);
                return (
                  <article
                    key={mem.id}
                    onClick={() => setSelectedId(mem.id)}
                    className={cn(
                      'group cursor-pointer rounded-xl border p-4 transition-colors space-y-3',
                      isSelected
                        ? 'border-primary bg-surface-elevated'
                        : 'border-border-subtle bg-sidebar hover:bg-surface',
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
                        {typeof matchScore === 'number' && search.trim() && semanticMode && (
                          <span className="rounded-sm border border-primary/30 bg-primary-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                            {Math.round(matchScore * 100)}% vector match
                          </span>
                        )}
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

                    <p className="text-[15px] leading-relaxed text-foreground [overflow-wrap:anywhere]">
                      {mem.content}
                    </p>

                    {mem.relatedEntities.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {mem.relatedEntities.map((entity) => (
                          <button
                            key={entity}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSearch(entity);
                            }}
                            className="rounded-sm border border-border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground hover:border-primary/40 hover:text-primary"
                          >
                            #{entity}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px] text-secondary-foreground">
                      <span>Source: {mem.source}</span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-sm px-1.5 py-0.5 border',
                            mem.dimensions > 0
                              ? 'border-border-subtle bg-surface text-muted-foreground'
                              : 'border-warning/40 bg-warning/10 text-warning',
                          )}
                        >
                          {mem.dimensions > 0 ? `dim: ${mem.dimensions}` : 'unembedded'}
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
                {relatedLoading ? 'Linking…' : selectedMemory?.vectorId ?? 'None'}
              </Badge>
            </div>

            <div className="relative flex h-60 w-full items-center justify-center overflow-hidden rounded-lg border border-border-subtle bg-surface-lowest">
              <div className="kairo-dot-grid absolute inset-0 opacity-60 pointer-events-none" />
              <svg className="absolute inset-0 h-full w-full pointer-events-none">
                {graphSatellites.map((sat, idx) => {
                  const coord = GRAPH_COORDS[idx]!;
                  return (
                    <line
                      key={sat.key}
                      x1="50%"
                      y1="50%"
                      x2={coord.x2}
                      y2={coord.y2}
                      stroke={coord.stroke}
                      strokeDasharray={coord.dashed ? '3 3' : undefined}
                      strokeWidth="1.5"
                    />
                  );
                })}
              </svg>

              <div className="relative z-10 flex flex-col items-center px-3 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-muted border border-primary/50">
                  <span className="h-3.5 w-3.5 rounded-full bg-primary animate-pulse" />
                </div>
                <span className="mt-1.5 max-w-[160px] truncate rounded-sm border border-border bg-surface-elevated px-2 py-0.5 font-mono text-[11px] text-primary">
                  {selectedMemory
                    ? (selectedMemory.relatedEntities[0] ?? selectedMemory.category)
                    : 'No Memory Selected'}
                </span>
              </div>

              {graphSatellites.map((node, idx) => (
                <button
                  key={node.key}
                  type="button"
                  onClick={() => {
                    if (node.kind === 'memory' && node.targetMemoryId) {
                      setSelectedId(node.targetMemoryId);
                    } else if (node.entityQuery) {
                      setSearch(node.entityQuery);
                    }
                  }}
                  className={cn(
                    'absolute z-10 flex max-w-[96px] sm:max-w-[140px] flex-col items-center group',
                    GRAPH_POSITIONS[idx],
                  )}
                >
                  <span className="h-3 w-3 rounded-full border border-border bg-surface group-hover:border-primary group-hover:bg-primary transition-colors" />
                  <span className="mt-1 max-w-full truncate rounded-sm bg-sidebar/90 px-1.5 py-0.5 font-mono text-[10px] text-secondary-foreground group-hover:text-foreground">
                    {node.label}
                  </span>
                  {node.sublabel && (
                    <span className="font-mono text-[9px] text-muted-foreground">
                      {node.sublabel}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {selectedMemory && graphSatellites.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Add related entities or more memories to visualize live semantic links.
              </p>
            )}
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
                <div className="rounded-lg border border-border-subtle bg-surface-lowest p-3 font-mono text-xs leading-relaxed text-secondary-foreground [overflow-wrap:anywhere]">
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
                    {(displayedImportance / 100).toFixed(2)} (
                    {getWeightLabel(displayedImportance)})
                  </span>
                </div>
                <Slider
                  value={[displayedImportance]}
                  max={100}
                  step={1}
                  onValueChange={([val]) => setDraftImportance(val ?? 50)}
                  onValueCommit={([val]) => {
                    if (val === undefined) return;
                    void updateMemory(selectedMemory.id, { importance: val }).then(
                      () => {
                        setDraftImportance(null);
                        toast.success('Updated memory importance');
                      },
                      (error) => {
                        setDraftImportance(null);
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : 'Unable to update importance',
                        );
                      },
                    );
                  }}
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
                  onChange={(e) => {
                    const nextDecay = e.target.value as DecayCurve;
                    void updateMemory(selectedMemory.id, {
                      decayCurve: nextDecay,
                    }).then(
                      () => toast.success('Updated decay curve'),
                      (error) =>
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : 'Unable to update decay curve',
                        ),
                    );
                  }}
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
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSaveMemory();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>
                {editingRecord ? 'Edit Memory Record' : 'Add Structured Memory'}
              </DialogTitle>
              <DialogDescription>
                Store a preference, semantic fact, or procedural rule embedded with pgvector for AI recall.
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="mem-source">Source</Label>
                  <Input
                    id="mem-source"
                    value={formSource}
                    onChange={(e) => setFormSource(e.target.value)}
                    placeholder="Manual Entry"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="mem-entities">Related Entities (comma separated)</Label>
                  <Input
                    id="mem-entities"
                    value={formEntitiesText}
                    onChange={(e) => setFormEntitiesText(e.target.value)}
                    placeholder="FastAPI, Python, Backend"
                  />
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
                    min={10}
                    max={100}
                    onValueChange={([v]) => setFormConfidence(v ?? 95)}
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
                    onValueChange={([v]) => setFormImportance(v ?? 85)}
                  />
                </div>
              </div>
            </div>

            <DialogFooter className="flex-wrap gap-2">
              {editingRecord && (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={savingMemory}
                  onClick={() => {
                    const target = editingRecord;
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
              <Button type="submit" disabled={savingMemory}>
                {savingMemory
                  ? 'Saving...'
                  : editingRecord
                    ? 'Save Changes'
                    : 'Commit Memory'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AI Memory Extraction Modal */}
      <Dialog open={extractOpen} onOpenChange={setExtractOpen}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleExtractMemories();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>Extract Memories with AI</DialogTitle>
              <DialogDescription>
                Let {assistantModel || provider.selectedModel || 'Gemini AI'} distill structured facts, preferences, and entities into pgvector.
              </DialogDescription>
            </DialogHeader>

            <div className="flex gap-1.5 rounded-lg border border-border-subtle bg-sidebar p-1">
              <button
                type="button"
                onClick={() => setExtractTab('conversation')}
                className={cn(
                  'flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  extractTab === 'conversation'
                    ? 'bg-primary-muted text-primary'
                    : 'text-secondary-foreground hover:text-foreground',
                )}
              >
                From AI Conversation
              </button>
              <button
                type="button"
                onClick={() => setExtractTab('text')}
                className={cn(
                  'flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  extractTab === 'text'
                    ? 'bg-primary-muted text-primary'
                    : 'text-secondary-foreground hover:text-foreground',
                )}
              >
                From Notes / Bio
              </button>
            </div>

            {extractTab === 'conversation' ? (
              <div className="space-y-1.5">
                <Label htmlFor="extract-conv">Workspace Conversation</Label>
                {conversations.length === 0 ? (
                  <p className="rounded-lg border border-border-subtle bg-surface p-3 text-xs text-muted-foreground">
                    No conversations found yet. Switch to &quot;From Notes / Bio&quot; or start an AI chat first.
                  </p>
                ) : (
                  <select
                    id="extract-conv"
                    value={extractConvId}
                    onChange={(e) => setExtractConvId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-[13px] text-foreground focus:border-primary focus:outline-none"
                  >
                    {conversations.map((conv) => (
                      <option key={conv.id} value={conv.id}>
                        {conv.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="extract-text">Notes, Profile, or Transcript</Label>
                <Textarea
                  id="extract-text"
                  rows={4}
                  value={extractText}
                  onChange={(e) => setExtractText(e.target.value)}
                  placeholder="Paste meeting notes, personal background, or preferences (e.g., I'm a backend engineer working with FastAPI and PostgreSQL)..."
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setExtractOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={extracting}>
                {extracting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Extracting...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Run AI Extraction</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Memory Consolidation Modal */}
      <Dialog open={consolidateOpen} onOpenChange={setConsolidateOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>AI Memory Consolidation</DialogTitle>
            <DialogDescription>
              Cluster overlapping memories with {assistantModel || provider.selectedModel || 'Gemini AI'}, promote durable working traces, and optionally prune decayed entries.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            <div className="space-y-2 rounded-lg border border-border-subtle bg-surface p-3">
              <div className="flex items-center justify-between text-xs">
                <Label>Semantic Merge Threshold</Label>
                <span className="font-mono text-primary">{similarityThreshold}%</span>
              </div>
              <Slider
                value={[similarityThreshold]}
                min={60}
                max={95}
                step={1}
                onValueChange={([v]) => setSimilarityThreshold(v ?? 78)}
              />
              <p className="text-[11px] text-muted-foreground">
                Lower thresholds merge loosely related memories; higher values merge near-duplicates only.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-3">
                <div className="pr-2">
                  <p className="text-xs font-medium text-foreground">
                    Promote Working &amp; Episodic
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Elevate high-importance traces (&ge;75%) to semantic memory
                  </p>
                </div>
                <Switch
                  aria-label="Promote working memories"
                  checked={promoteWorking}
                  onCheckedChange={setPromoteWorking}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-surface p-3">
                <div className="pr-2">
                  <p className="text-xs font-medium text-foreground">
                    Prune Decayed Traces
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Remove low-retention decaying records (&lt;20% weight)
                  </p>
                </div>
                <Switch
                  aria-label="Prune decayed traces"
                  checked={pruneDecayed}
                  onCheckedChange={setPruneDecayed}
                />
              </div>
            </div>

            {consolidationPlan && (
              <div className="space-y-3 rounded-xl border border-primary/30 bg-surface-lowest p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Consolidation Plan Preview
                  </span>
                  <span className="font-mono text-[11px] text-primary">
                    {consolidationPlan.total_before} → {consolidationPlan.total_after} records
                  </span>
                </div>

                {consolidationPlan.merged_groups.length === 0 &&
                consolidationPlan.promoted.length === 0 &&
                consolidationPlan.pruned_ids.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No overlapping clusters, promotions, or decayed items found under the current settings.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {consolidationPlan.merged_groups.map((grp, idx) => (
                      <div
                        key={`merge-${idx}`}
                        className="rounded-lg border border-border-subtle bg-surface p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <Badge variant="default" className="capitalize">
                            Merge {grp.source_ids.length} → {grp.category}
                          </Badge>
                          <span className="font-mono text-primary">
                            {Math.round(grp.similarity_score * 100)}% overlap
                          </span>
                        </div>
                        <ul className="space-y-1 text-[11px] text-muted-foreground list-disc pl-4">
                          {grp.source_contents.map((src, sIdx) => (
                            <li key={sIdx}>{src}</li>
                          ))}
                        </ul>
                        <div className="rounded-md border border-primary/25 bg-primary-muted/25 p-2 text-xs text-foreground">
                          <span className="font-mono text-[10px] uppercase text-primary block mb-0.5">
                            Synthesized Canonical Memory
                          </span>
                          {grp.merged_content}
                        </div>
                      </div>
                    ))}

                    {consolidationPlan.promoted.map((item) => (
                      <div
                        key={item.memory_id}
                        className="rounded-lg border border-border-subtle bg-surface p-2.5 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] uppercase text-info">
                            Promote: {item.from_category} → {item.to_category} ({item.to_decay_curve})
                          </span>
                        </div>
                        <p className="text-foreground">{item.content}</p>
                      </div>
                    ))}

                    {consolidationPlan.pruned_ids.length > 0 && (
                      <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                        {consolidationPlan.pruned_ids.length} decayed low-retention record(s) marked for pruning.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <DialogFooter className="flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConsolidateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={consolidating}
              onClick={() => void handleRunConsolidation(true)}
            >
              {consolidating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>Preview Plan</span>
            </Button>
            <Button
              type="button"
              disabled={consolidating}
              onClick={() => void handleRunConsolidation(false)}
            >
              <Layers className="h-3.5 w-3.5" />
              <span>Apply Consolidation</span>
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
            void handleConfirmDeleteMemory(deleteTarget.id);
          }
        }}
      />
    </PageContainer>
  );
}
