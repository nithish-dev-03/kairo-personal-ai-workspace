import { useMemo } from 'react';
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { GitBranch, MessageSquare } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/common/page-header';
import { StatusBadge } from '@/components/common/status-badge';
import { PageContainer } from '@/components/layout/page-container';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { KairoWorkflowNode } from './KairoWorkflowNode';

const nodeTypes: NodeTypes = {
  kairoNode: KairoWorkflowNode,
};

export function WorkflowsPage() {
  const navigate = useNavigate();
  const provider = useWorkspaceStore((s) => s.provider);
  const availableModels = useWorkspaceStore((s) => s.availableModels);
  const workflowModel = useWorkspaceStore((s) => s.getSectionModel('workflows'));
  const setSectionModel = useWorkspaceStore((s) => s.setSectionModel);
  const memories = useWorkspaceStore((s) => s.memories);
  const documents = useWorkspaceStore((s) => s.documents);

  const nodes = useMemo<Node[]>(
    () => [
      {
        id: 'n1',
        type: 'kairoNode',
        position: { x: 40, y: 120 },
        data: {
          kind: 'trigger',
          title: 'Authenticated Chat Turn',
          subtitle: 'POST /api/v1/chat/stream',
          status: 'completed',
          footerLabel: 'Auth',
          footerValue: 'Bearer JWT',
        },
      },
      {
        id: 'n2',
        type: 'kairoNode',
        position: { x: 310, y: 40 },
        data: {
          kind: 'tool',
          title: 'pgvector Memory Search',
          subtitle: 'Top scoped user memories',
          status: 'completed',
          footerLabel: 'Records',
          footerValue: `${memories.length} memories`,
        },
      },
      {
        id: 'n3',
        type: 'kairoNode',
        position: { x: 310, y: 200 },
        data: {
          kind: 'tool',
          title: 'Knowledge Chunk RAG',
          subtitle: 'Cosine similarity retrieval',
          status: 'completed',
          footerLabel: 'Indexed',
          footerValue: `${documents.length} docs`,
        },
      },
      {
        id: 'n4',
        type: 'kairoNode',
        position: { x: 600, y: 120 },
        data: {
          kind: 'agent',
          title: 'Google Gemini Stream',
          subtitle: workflowModel || 'Configure model in Settings',
          status: provider.status === 'connected' ? 'completed' : 'error',
          model: workflowModel || undefined,
          footerLabel: 'Provider',
          footerValue: provider.status,
        },
      },
    ],
    [documents.length, memories.length, provider.status, workflowModel],
  );

  const edges = useMemo<Edge[]>(
    () => [
      { id: 'e1-2', source: 'n1', target: 'n2', animated: true, style: { stroke: '#38BDF8' } },
      { id: 'e1-3', source: 'n1', target: 'n3', animated: true, style: { stroke: '#8B5CF6' } },
      { id: 'e2-4', source: 'n2', target: 'n4', animated: true, style: { stroke: '#34D399' } },
      { id: 'e3-4', source: 'n3', target: 'n4', animated: true, style: { stroke: '#38BDF8' } },
    ],
    [],
  );

  return (
    <PageContainer>
      <PageHeader
        eyebrow="Live Execution Architecture"
        eyebrowIcon={<GitBranch className="h-3.5 w-3.5" />}
        title="AI Retrieval Pipeline"
        description="Inspect the active FastAPI + pgvector + Google Gemini execution flow powering your workspace."
        actions={
          <>
            {availableModels.length > 0 && (
              <select
                aria-label="Workflow model"
                value={workflowModel}
                onChange={(e) => setSectionModel('workflows', e.target.value)}
                className="h-8 rounded-lg border border-border bg-surface px-2.5 font-mono text-[11px] text-foreground focus:border-primary focus:outline-none"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <StatusBadge
              label={provider.status === 'connected' ? 'Pipeline Ready' : 'Provider Needed'}
              tone={provider.status === 'connected' ? 'success' : 'warning'}
            />
            <Button size="sm" onClick={() => navigate('/assistant')}>
              <MessageSquare className="h-4 w-4" />
              <span>Run in Assistant</span>
            </Button>
          </>
        }
      />

      <Card className="bg-sidebar p-3 h-[520px] overflow-hidden">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          proOptions={{ hideAttribution: true }}
        >
          <Background color="rgba(255, 255, 255, 0.08)" gap={20} />
          <Controls />
          <MiniMap nodeColor="#38BDF8" maskColor="rgba(8, 9, 15, 0.72)" />
        </ReactFlow>
      </Card>
    </PageContainer>
  );
}
