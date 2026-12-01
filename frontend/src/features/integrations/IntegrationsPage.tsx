import { useState } from 'react';
import { Plug, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common/empty-state';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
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
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { MCPServer } from '@/types';

export function IntegrationsPage() {
  const provider = useWorkspaceStore((s) => s.provider);
  const documents = useWorkspaceStore((s) => s.documents);
  const memories = useWorkspaceStore((s) => s.memories);

  const [servers, setServers] = useState<MCPServer[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<MCPServer['transport']>('http');
  const [endpoint, setEndpoint] = useState('');
  const [description, setDescription] = useState('');

  const selectedServer = servers.find((s) => s.id === selectedId) ?? servers[0] ?? null;

  function handleAddServer() {
    if (!name.trim() || !endpoint.trim()) {
      toast.error('Server name and endpoint are required');
      return;
    }
    const created: MCPServer = {
      id: `mcp-${Date.now()}`,
      name: name.trim(),
      transport,
      endpoint: endpoint.trim(),
      description: description.trim() || 'Custom MCP tool endpoint',
      status: 'disconnected',
      enabled: false,
      lastSynced: 'Not synced',
      tools: [],
    };
    setServers((prev) => [created, ...prev]);
    setSelectedId(created.id);
    setName('');
    setEndpoint('');
    setDescription('');
    setAddOpen(false);
    toast.success(`Registered ${created.name} locally`);
  }

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Built-in & Custom Connectors"
        eyebrowIcon={<Plug className="h-3.5 w-3.5" />}
        title="Integrations & Tools"
        description="Built-in Gemini, pgvector RAG, and memory retrieval are active via the backend API. External MCP registries can be staged here."
        actions={
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Register Connector</span>
          </Button>
        }
      />

      {/* Built-in active backend integrations */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="bg-sidebar p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">Google Gemini API</span>
            <StatusBadge
              label={provider.status === 'connected' ? 'Connected' : provider.status}
              tone={provider.status === 'connected' ? 'success' : 'warning'}
            />
          </div>
          <p className="text-xs text-secondary-foreground">
            Fernet-encrypted per-user credential with live generateContent model discovery.
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">pgvector Knowledge RAG</span>
            <StatusBadge label="Active" tone="success" />
          </div>
          <p className="text-xs text-secondary-foreground">
            {documents.length} workspace document(s) indexed for grounded assistant citations.
          </p>
        </Card>

        <Card className="bg-sidebar p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">Scoped Memory Store</span>
            <StatusBadge label="Active" tone="success" />
          </div>
          <p className="text-xs text-secondary-foreground">
            {memories.length} semantic &amp; preference memories isolated by user and workspace.
          </p>
        </Card>
      </div>

      {/* Custom Connectors */}
      {servers.length === 0 ? (
        <EmptyState
          icon={<Plug className="h-5 w-5" />}
          title="No external MCP servers connected"
          description="Built-in RAG and Memory tools run directly through FastAPI. External MCP server orchestration is not enabled on this deployment."
          action={
            <Button variant="secondary" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Stage Custom Endpoint</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-2.5">
            {servers.map((srv) => (
              <button
                key={srv.id}
                type="button"
                onClick={() => setSelectedId(srv.id)}
                className={cn(
                  'w-full rounded-xl border p-4 text-left transition-colors space-y-1.5',
                  selectedServer?.id === srv.id
                    ? 'border-primary bg-surface-elevated'
                    : 'border-border-subtle bg-sidebar hover:bg-surface',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground">{srv.name}</span>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {srv.transport}
                  </Badge>
                </div>
                <p className="font-mono text-[11px] text-muted-foreground truncate">
                  {srv.endpoint}
                </p>
              </button>
            ))}
          </div>

          {selectedServer && (
            <Card className="lg:col-span-7 bg-sidebar p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-medium text-foreground">
                  {selectedServer.name}
                </h2>
                <StatusBadge label="Staged (Offline)" tone="neutral" />
              </div>
              <p className="text-xs text-secondary-foreground">
                {selectedServer.description}
              </p>
              <div className="rounded-lg bg-surface p-3 font-mono text-xs text-foreground">
                {selectedServer.transport.toUpperCase()} · {selectedServer.endpoint}
              </div>
            </Card>
          )}
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Stage Custom Connector</DialogTitle>
            <DialogDescription>
              Record a connector endpoint locally for inspection.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label htmlFor="mcp-name">Connector Name</Label>
              <Input
                id="mcp-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Internal Docs MCP"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-transport">Transport</Label>
              <select
                id="mcp-transport"
                value={transport}
                onChange={(e) => setTransport(e.target.value as MCPServer['transport'])}
                className="h-9 w-full rounded-lg border border-border bg-sidebar px-3 text-xs text-foreground"
              >
                <option value="http">HTTP</option>
                <option value="sse">SSE</option>
                <option value="stdio">stdio</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-endpoint">Endpoint</Label>
              <Input
                id="mcp-endpoint"
                value={endpoint}
                onChange={(e) => setEndpoint(e.target.value)}
                placeholder="https://mcp.internal.example/sse"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mcp-desc">Description</Label>
              <Input
                id="mcp-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional notes"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleAddServer}>Stage Endpoint</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}
