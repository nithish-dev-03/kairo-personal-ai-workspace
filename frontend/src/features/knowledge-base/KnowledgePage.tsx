import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Layers,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { toast } from 'sonner';
import { ConfirmationDialog } from '@/components/common/confirmation-dialog';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { FilterDropdown } from '@/components/shared/filter-dropdown';
import { SearchInput } from '@/components/shared/search-input';
import { InlineLoader, LoadingOverlay, SkeletonCard } from '@/components/ui/loading';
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
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { BackendKnowledgeSearchResult } from '@/services/knowledgeApi';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { ChunkStrategy, KnowledgeDocument } from '@/types';

const CHUNK_SIZE_PRESETS = [300, 600, 1000, 1500] as const;
const CHUNK_STRATEGIES: { value: ChunkStrategy; label: string }[] = [
  { value: 'sliding', label: 'Sliding' },
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'sentence', label: 'Sentence' },
];

function estimateChunkCount(charCount: number, chunkSize: number, chunkOverlap: number): number {
  if (charCount <= 0) return 0;
  if (charCount <= chunkSize) return 1;
  const safeOverlap = Math.max(0, Math.min(chunkOverlap, chunkSize - 1));
  const step = Math.max(50, chunkSize - safeOverlap);
  return Math.max(1, Math.ceil((charCount - safeOverlap) / step));
}

export function KnowledgePage() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const collections = useWorkspaceStore((s) => s.collections);
  const documents = useWorkspaceStore((s) => s.documents);
  const knowledgeLoading = useWorkspaceStore((s) => s.knowledgeLoading);
  const knowledgeError = useWorkspaceStore((s) => s.knowledgeError);
  const loadKnowledge = useWorkspaceStore((s) => s.loadKnowledge);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const knowledgeModel = useWorkspaceStore((s) => s.getSectionModel('knowledge'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const addCollection = useWorkspaceStore((s) => s.addCollection);
  const removeCollection = useWorkspaceStore((s) => s.removeCollection);
  const uploadDocument = useWorkspaceStore((s) => s.uploadDocument);
  const uploadDocumentFile = useWorkspaceStore((s) => s.uploadDocumentFile);
  const ingestDocument = useWorkspaceStore((s) => s.ingestDocument);
  const removeDocument = useWorkspaceStore((s) => s.removeDocument);
  const searchKnowledgeBase = useWorkspaceStore((s) => s.searchKnowledgeBase);

  const [selectedCollectionId, setSelectedCollectionId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Per-document chunking configuration in inspector
  const [chunkSize, setChunkSize] = useState<number>(600);
  const [chunkOverlap, setChunkOverlap] = useState<number>(80);
  const [chunkStrategy, setChunkStrategy] = useState<ChunkStrategy>('sliding');

  // Create collection modal
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [newColDesc, setNewColDesc] = useState('');

  // Paste text document modal
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [textFilename, setTextFilename] = useState('');
  const [textContent, setTextContent] = useState('');

  // Semantic RAG search
  const [ragQuery, setRagQuery] = useState('');
  const [ragSearching, setRagSearching] = useState(false);
  const [ragResults, setRagResults] = useState<BackendKnowledgeSearchResult[] | null>(null);

  // Delete document confirmation
  const [deleteTarget, setDeleteTarget] = useState<KnowledgeDocument | null>(null);

  const filteredDocs = documents.filter((doc) => {
    if (selectedCollectionId !== 'all' && doc.collectionId !== selectedCollectionId) {
      return false;
    }
    if (statusFilter !== 'all' && doc.status !== statusFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      doc.filename.toLowerCase().includes(q) ||
      doc.previewExcerpt.toLowerCase().includes(q)
    );
  });

  const selectedDoc =
    documents.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? null;

  useEffect(() => {
    if (!selectedDoc) return;
    setChunkSize(selectedDoc.chunkSize || 600);
    setChunkOverlap(selectedDoc.chunkOverlap ?? 80);
    setChunkStrategy(selectedDoc.chunkStrategy || 'sliding');
  }, [selectedDoc]);

  function handleChunkSizeChange(nextRaw: number) {
    const clampedSize = Math.max(150, Math.min(4000, Number.isFinite(nextRaw) ? nextRaw : 600));
    setChunkSize(clampedSize);
    setChunkOverlap((prev) => Math.min(prev, Math.min(1000, Math.max(0, clampedSize - 50))));
  }

  function handleChunkOverlapChange(nextRaw: number) {
    const maxOverlap = Math.min(1000, Math.max(0, chunkSize - 1));
    const clampedOverlap = Math.max(0, Math.min(maxOverlap, Number.isFinite(nextRaw) ? nextRaw : 0));
    setChunkOverlap(clampedOverlap);
  }

  async function handleFileUpload(files: FileList | null) {
    if (!files || files.length === 0) return;

    setActionError(null);
    setUploading(true);
    try {
      let targetCollectionId =
        selectedCollectionId === 'all' ? collections[0]?.id : selectedCollectionId;

      if (!targetCollectionId) {
        const defaultCol = await addCollection(
          'General Knowledge',
          'Default workspace RAG collection',
        );
        targetCollectionId = defaultCol.id;
        setSelectedCollectionId(defaultCol.id);
      }

      for (const file of Array.from(files)) {
        const created = await uploadDocumentFile(targetCollectionId, file, {
          autoIngest: false,
        });
        setStatusFilter('all');
        setSelectedDocId(created.id);
        toast.success(`${file.name} uploaded (Pending) — configure chunk size to start ingestion`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to upload document';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateTextDocument() {
    if (!textFilename.trim() || !textContent.trim()) {
      toast.error('Filename and content are required');
      return;
    }
    setActionError(null);
    setUploading(true);
    try {
      let targetCollectionId =
        selectedCollectionId === 'all' ? collections[0]?.id : selectedCollectionId;

      if (!targetCollectionId) {
        const defaultCol = await addCollection(
          'General Knowledge',
          'Default workspace RAG collection',
        );
        targetCollectionId = defaultCol.id;
        setSelectedCollectionId(defaultCol.id);
      }

      const name = textFilename.trim();
      const ext = name.split('.').pop()?.toLowerCase();
      const fileType: KnowledgeDocument['fileType'] =
        ext === 'md' || ext === 'csv' ? ext : 'txt';

      const created = await uploadDocument({
        collectionId: targetCollectionId,
        filename: name,
        fileType,
        content: textContent.trim().slice(0, 450_000),
        autoIngest: false,
      });
      setStatusFilter('all');
      setSelectedDocId(created.id);
      setTextFilename('');
      setTextContent('');
      setTextModalOpen(false);
      toast.success(`${created.filename} saved as Pending — configure chunk size to start ingestion`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to save document';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setUploading(false);
    }
  }

  async function handleIngestSelectedDocument() {
    if (!selectedDoc) return;
    setActionError(null);
    setIngesting(true);
    try {
      const updated = await ingestDocument(selectedDoc.id, {
        chunkSize,
        chunkOverlap,
        chunkStrategy,
      });
      setStatusFilter('all');
      setSelectedDocId(updated.id);
      toast.success(
        `${updated.filename} chunked & indexed (${updated.vectorCount} chunks · ${chunkSize} chars)`,
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to ingest document';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setIngesting(false);
    }
  }

  async function handleRagSearch() {
    const clean = ragQuery.trim();
    if (!clean) {
      setRagResults(null);
      return;
    }
    setActionError(null);
    setRagSearching(true);
    try {
      const hits = await searchKnowledgeBase(
        clean,
        selectedCollectionId === 'all' ? undefined : selectedCollectionId,
      );
      setRagResults(hits);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'RAG search failed';
      setActionError(msg);
      toast.error(msg);
    } finally {
      setRagSearching(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    void handleFileUpload(e.dataTransfer.files);
  }

  async function handleCreateCollection() {
    if (!newColName.trim()) {
      toast.error('Collection name is required');
      return;
    }
    try {
      const col = await addCollection(
        newColName.trim(),
        newColDesc.trim() || 'Custom knowledge collection.',
      );
      setSelectedCollectionId(col.id);
      setNewColName('');
      setNewColDesc('');
      setCollectionModalOpen(false);
      toast.success(`Created collection "${col.name}"`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to create collection');
    }
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Knowledge Base & RAG"
        eyebrowIcon={<BookOpen className="h-3.5 w-3.5" />}
        title="Collections & Vector Documents"
        description="Upload reference documents, inspect semantic chunks, and index them with pgvector for Gemini RAG."
        actions={
          <>
            {availableModels.length > 0 && (
              <select
                aria-label="Knowledge RAG model"
                value={knowledgeModel}
                onChange={(e) => setSectionModel('knowledge', e.target.value)}
                className="h-8 rounded-lg border border-border bg-surface px-2.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={knowledgeLoading}
              onClick={() => void loadKnowledge()}
              title="Refresh collections and documents"
            >
              <RefreshCw className={cn('h-4 w-4', knowledgeLoading && 'animate-spin')} />
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCollectionModalOpen(true)}>
              <FolderPlus className="h-4 w-4 text-primary" />
              <span>New Collection</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setTextModalOpen(true)}>
              <FilePlus2 className="h-4 w-4 text-primary" />
              <span>Paste Text</span>
            </Button>
            <Button
              size="sm"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="h-4 w-4" />
              <span>{uploading ? 'Uploading...' : 'Upload File'}</span>
            </Button>
          </>
        }
      />

      {/* Error / Warning Feedback */}
      {(actionError || knowledgeError) && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{actionError ?? knowledgeError}</span>
          </div>
          {actionError && (
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="font-mono text-[11px] underline"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Collections Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {collections.map((col) => {
          const active = selectedCollectionId === col.id;
          return (
            <button
              key={col.id}
              type="button"
              onClick={() =>
                setSelectedCollectionId((prev) => (prev === col.id ? 'all' : col.id))
              }
              className={cn(
                'rounded-xl border p-4 text-left glass-surface transition-colors space-y-2',
                active
                  ? 'border-primary bg-surface-elevated'
                  : 'border-border-subtle bg-sidebar hover:bg-surface'
              )}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate text-[14px] font-medium text-foreground">
                    {col.name}
                  </span>
                </div>
                <Badge variant={active ? 'default' : 'secondary'} className="font-mono text-[10px]">
                  {col.documentCount} docs
                </Badge>
              </div>
              <p className="line-clamp-2 text-xs text-secondary-foreground">
                {col.description}
              </p>
              <div className="flex items-center justify-between pt-1 font-mono text-[11px] text-muted-foreground">
                <span>{col.totalVectors} vectors</span>
                <span className="flex items-center gap-2">
                  <span>{col.embeddingModel}</span>
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Delete ${col.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeCollection(col.id).then(
                        () => {
                          if (selectedCollectionId === col.id) {
                            setSelectedCollectionId('all');
                          }
                          toast.success(`Deleted collection "${col.name}"`);
                        },
                        (err) =>
                          toast.error(err instanceof Error ? err.message : 'Delete failed'),
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.stopPropagation();
                        e.preventDefault();
                        void removeCollection(col.id);
                      }
                    }}
                    className="rounded p-0.5 hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" />
                  </span>
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Live Semantic RAG Search */}
      <Card className="bg-sidebar p-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  void handleRagSearch();
                }
              }}
              placeholder="Query RAG knowledge chunks with pgvector similarity..."
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={() => void handleRagSearch()}
              disabled={ragSearching || !ragQuery.trim()}
            >
              {ragSearching ? 'Searching...' : 'Search RAG'}
            </Button>
            {ragResults !== null && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setRagQuery('');
                  setRagResults(null);
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>

        {ragResults !== null && (
          <div className="space-y-2 pt-1">
            {ragResults.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No matching chunks found for &ldquo;{ragQuery}&rdquo;.
              </p>
            ) : (
              ragResults.map((hit) => (
                <div
                  key={hit.chunk_id}
                  onClick={() => setSelectedDocId(hit.document_id)}
                  className="cursor-pointer rounded-lg border border-border-subtle bg-surface p-3 space-y-1 hover:border-primary/50 transition-colors"
                >
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-primary">
                      {hit.filename} · {hit.page_or_section}
                    </span>
                    <span className="text-muted-foreground">
                      score {(hit.score * 100).toFixed(0)}%
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-foreground line-clamp-3">
                    {hit.content}
                  </p>
                </div>
              ))
            )}
          </div>
        )}
      </Card>

      {/* Drag-and-Drop File Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center glass-surface transition-colors',
          isDragging
            ? 'border-primary bg-primary-muted/30'
            : 'border-border bg-sidebar hover:border-primary/50'
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.md,.txt,.csv,.docx"
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            void handleFileUpload(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <UploadCloud className="mb-2 h-6 w-6 text-primary" />
        <p className="text-sm font-medium text-foreground">
          Drop PDF, DOCX, Markdown, CSV, or TXT files here to stage for RAG
        </p>
        <p className="mt-1 text-xs text-secondary-foreground">
          Files are extracted into the Pending stage first so you can configure chunk size and strategy before indexing.
        </p>
        {uploading ? (
          <InlineLoader label="Uploading & extracting document..." className="mt-3" />
        ) : (
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => fileInputRef.current?.click()}
          >
            Browse Local Files
          </Button>
        )}
      </div>

      {/* Document List + Chunk Inspector */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        <div className="xl:col-span-7 space-y-3 min-w-0">
          <div className="flex flex-col gap-2 sm:flex-row">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search documents or content..."
              className="flex-1"
            />
            <FilterDropdown
              value={statusFilter}
              onValueChange={setStatusFilter}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'pending', label: 'Pending' },
                { value: 'indexed', label: 'Indexed' },
                { value: 'processing', label: 'Processing' },
              ]}
            />
          </div>

          {knowledgeLoading && documents.length === 0 ? (
            <div className="space-y-2" aria-busy="true" aria-label="Loading workspace documents">
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
              <SkeletonCard lines={2} />
            </div>
          ) : filteredDocs.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No documents found"
              description="Upload a document or clear your collection/status filters."
            />
          ) : (
            <div className="space-y-2">
              {filteredDocs.map((doc) => {
                const isSelected = selectedDoc?.id === doc.id;
                return (
                  <div
                    key={doc.id}
                    onClick={() => setSelectedDocId(doc.id)}
                    className={cn(
                      'cursor-pointer rounded-xl border p-3.5 glass-surface transition-colors space-y-2',
                      isSelected
                        ? 'border-primary bg-surface-elevated'
                        : 'border-border-subtle bg-sidebar hover:bg-surface'
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {doc.fileType === 'csv' ? (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-secondary-foreground" />
                        ) : (
                          <FileText className="h-4 w-4 shrink-0 text-primary" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[13px] font-medium text-foreground">
                            {doc.filename}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            {doc.fileType.toUpperCase()} · {doc.sizeLabel} · {doc.uploadedAt}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <StatusBadge
                          label={
                            doc.status === 'indexed'
                              ? 'Indexed'
                              : doc.status === 'error'
                                ? 'Error'
                                : doc.status === 'pending' || doc.status === 'queued'
                                  ? 'Pending'
                                  : 'Processing'
                          }
                          tone={
                            doc.status === 'indexed'
                              ? 'success'
                              : doc.status === 'error'
                                ? 'destructive'
                                : 'warning'
                          }
                          pulse={doc.status === 'processing'}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteTarget(doc);
                          }}
                          aria-label={`Delete ${doc.filename}`}
                          className="rounded p-1.5 text-secondary-foreground hover:bg-destructive/15 hover:text-destructive transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {(doc.status === 'pending' || doc.status === 'queued') && (
                      <p className="font-mono text-[11px] text-warning">
                        Pending ingestion · Click to configure chunk size &amp; index
                      </p>
                    )}

                    {doc.status === 'processing' && (
                      <div className="space-y-1">
                        <div className="flex justify-between font-mono text-[10px] text-secondary-foreground">
                          <span>Chunking &amp; embedding...</span>
                          <span>{doc.progress}%</span>
                        </div>
                        <Progress value={doc.progress} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Document & Chunk Preview Panel */}
        <div className="xl:col-span-5 min-w-0">
          {selectedDoc ? (
            <Card className="relative bg-sidebar p-4 space-y-4">
              <LoadingOverlay
                visible={ingesting}
                label="Chunking & indexing vectors..."
              />
              <div className="flex items-start justify-between gap-2 border-b border-border-subtle pb-3">
                <div className="min-w-0">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-primary">
                    Document Preview
                  </span>
                  <h2 className="truncate font-mono text-sm font-medium text-foreground mt-0.5">
                    {selectedDoc.filename}
                  </h2>
                </div>
                <Badge variant="elevated" className="font-mono text-[10px] shrink-0">
                  {selectedDoc.vectorCount} vectors
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 font-mono text-[11px]">
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-muted-foreground block">Type</span>
                  <span className="text-foreground uppercase">{selectedDoc.fileType}</span>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-muted-foreground block">Size</span>
                  <span className="text-foreground">{selectedDoc.sizeLabel}</span>
                </div>
                <div className="rounded-lg bg-surface p-2.5">
                  <span className="text-muted-foreground block">Chunks</span>
                  <span className="text-primary">{selectedDoc.chunks.length} shown</span>
                </div>
              </div>

              {/* Chunking & Ingestion Configuration */}
              <div className="rounded-lg border border-border-subtle bg-surface p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                    <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-foreground">
                      Chunking Configuration
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    ~{estimateChunkCount(selectedDoc.charCount, chunkSize, chunkOverlap)} chunks
                    {selectedDoc.charCount > 0 ? ` · ${selectedDoc.charCount.toLocaleString()} chars` : ''}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="chunk-size-input" className="text-xs text-secondary-foreground">
                      Chunk Size (chars)
                    </Label>
                    <div className="flex items-center gap-1">
                      {CHUNK_SIZE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleChunkSizeChange(preset)}
                          className={cn(
                            'rounded px-1.5 py-0.5 font-mono text-[10px] border transition-colors',
                            chunkSize === preset
                              ? 'border-primary bg-primary-muted text-primary'
                              : 'border-border-subtle bg-sidebar text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      aria-label="Chunk size slider"
                      type="range"
                      min={150}
                      max={4000}
                      step={50}
                      value={chunkSize}
                      onChange={(e) => handleChunkSizeChange(Number(e.target.value))}
                      className="flex-1 accent-primary"
                    />
                    <Input
                      id="chunk-size-input"
                      aria-label="Chunk size"
                      type="number"
                      min={150}
                      max={4000}
                      step={50}
                      value={chunkSize}
                      onChange={(e) => handleChunkSizeChange(Number(e.target.value))}
                      className="h-8 w-20 font-mono text-xs text-right"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="chunk-overlap-input" className="text-xs text-secondary-foreground">
                    Chunk Overlap (chars)
                  </Label>
                  <div className="flex items-center gap-3">
                    <input
                      aria-label="Chunk overlap slider"
                      type="range"
                      min={0}
                      max={Math.min(1000, Math.max(0, chunkSize - 50))}
                      step={10}
                      value={chunkOverlap}
                      onChange={(e) => handleChunkOverlapChange(Number(e.target.value))}
                      className="flex-1 accent-primary"
                    />
                    <Input
                      id="chunk-overlap-input"
                      aria-label="Chunk overlap"
                      type="number"
                      min={0}
                      max={Math.min(1000, Math.max(0, chunkSize - 1))}
                      step={10}
                      value={chunkOverlap}
                      onChange={(e) => handleChunkOverlapChange(Number(e.target.value))}
                      className="h-8 w-20 font-mono text-xs text-right"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs text-secondary-foreground block">
                    Splitting Strategy
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {CHUNK_STRATEGIES.map((strategy) => (
                      <button
                        key={strategy.value}
                        type="button"
                        onClick={() => setChunkStrategy(strategy.value)}
                        className={cn(
                          'rounded-md border px-2 py-1.5 font-mono text-[11px] transition-colors',
                          chunkStrategy === strategy.value
                            ? 'border-primary bg-primary-muted text-primary'
                            : 'border-border-subtle bg-sidebar text-secondary-foreground hover:text-foreground',
                        )}
                      >
                        {strategy.label}
                      </button>
                    ))}
                  </div>
                </div>

                <Button
                  size="sm"
                  className="w-full"
                  disabled={ingesting}
                  onClick={() => void handleIngestSelectedDocument()}
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>
                    {ingesting
                      ? 'Chunking & Embedding...'
                      : selectedDoc.status === 'indexed'
                        ? 'Re-chunk & Re-index'
                        : 'Start Ingestion'}
                  </span>
                </Button>
              </div>

              <div className="space-y-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Extracted Excerpt
                </span>
                <p className="rounded-lg border border-border-subtle bg-surface-lowest p-3 text-xs leading-relaxed text-secondary-foreground">
                  {selectedDoc.previewExcerpt}
                </p>
              </div>

              <div className="space-y-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Vector Chunk Preview
                </span>
                {selectedDoc.chunks.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border-subtle bg-surface-lowest p-3 text-xs text-muted-foreground">
                    No vector chunks yet. Configure chunk size above and click Start Ingestion.
                  </p>
                ) : (
                  selectedDoc.chunks.map((chunk) => (
                    <div
                      key={chunk.id}
                      className="rounded-lg border border-border-subtle bg-surface p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-primary">Chunk #{chunk.index}</span>
                        <span className="text-muted-foreground">
                          {chunk.pageOrSection} · {chunk.tokenCount} tok
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-foreground">
                        {chunk.content}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          ) : (
            <EmptyState
              icon={<BookOpen className="h-5 w-5" />}
              title="Select a document"
              description="Choose a document from the list to inspect its metadata and vector chunks."
            />
          )}
        </div>
      </div>

      {/* Create Collection Modal */}
      <Dialog open={collectionModalOpen} onOpenChange={setCollectionModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Knowledge Collection</DialogTitle>
            <DialogDescription>
              Group related documents for targeted RAG retrieval.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="col-name">Collection Name</Label>
              <Input
                id="col-name"
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                placeholder="e.g., Backend Architecture Notes"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="col-desc">Description</Label>
              <Textarea
                id="col-desc"
                rows={2}
                value={newColDesc}
                onChange={(e) => setNewColDesc(e.target.value)}
                placeholder="What documents belong in this collection?"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setCollectionModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateCollection}>Create Collection</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Paste Text Document Modal */}
      <Dialog open={textModalOpen} onOpenChange={setTextModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Stage Text or Markdown Note</DialogTitle>
            <DialogDescription>
              Save reference text into Pending status so you can configure chunk size before indexing into pgvector.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="doc-name">Filename</Label>
              <Input
                id="doc-name"
                value={textFilename}
                onChange={(e) => setTextFilename(e.target.value)}
                placeholder="e.g., api-architecture.md"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="doc-content">Content</Label>
              <Textarea
                id="doc-content"
                rows={7}
                value={textContent}
                onChange={(e) => setTextContent(e.target.value)}
                placeholder="Paste reference documentation, notes, or specs..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setTextModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleCreateTextDocument()} disabled={uploading}>
              {uploading ? 'Saving...' : 'Save as Pending'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete document?"
        description={`Remove "${deleteTarget?.filename}" and its ${deleteTarget?.vectorCount ?? 0} vector chunks from this collection?`}
        confirmLabel="Delete Document"
        onConfirm={() => {
          if (deleteTarget) {
            void removeDocument(deleteTarget.id).then(
              () => toast.success(`Deleted ${deleteTarget.filename}`),
              (error) =>
                toast.error(error instanceof Error ? error.message : 'Unable to delete document'),
            );
          }
        }}
      />
    </PageContainer>
  );
}
