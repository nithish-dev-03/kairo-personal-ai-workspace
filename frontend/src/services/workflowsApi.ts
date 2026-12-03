import type { WorkflowNodeKind } from '@/types';
import { apiRequest } from './apiClient';
import type { BackendCitation, BackendToolCall } from './chatApi';

export interface BackendWorkflowNode {
  id: string;
  kind: WorkflowNodeKind;
  title: string;
  subtitle: string;
  position: { x: number; y: number };
  config: Record<string, unknown>;
}

export interface BackendWorkflowEdge {
  id: string;
  source: string;
  target: string;
  animated: boolean;
}

export interface BackendWorkflow {
  id: string;
  name: string;
  description: string;
  model: string;
  nodes: BackendWorkflowNode[];
  edges: BackendWorkflowEdge[];
  enabled: boolean;
  last_run_status: string | null;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BackendWorkflowNodeState {
  kind: WorkflowNodeKind;
  status: 'idle' | 'running' | 'completed' | 'waiting_approval' | 'error';
  output?: string;
  duration_ms?: number;
}

export interface BackendWorkflowRunLog {
  id: string;
  timestamp: string;
  node_code: string;
  message: string;
  level: 'info' | 'success' | 'warning' | 'error';
}

export interface BackendWorkflowRun {
  id: string;
  workflow_id: string;
  status: 'running' | 'waiting_approval' | 'completed' | 'failed' | 'rejected';
  input_text: string;
  output_text: string;
  model: string;
  node_states: Record<string, BackendWorkflowNodeState>;
  logs: BackendWorkflowRunLog[];
  citations: BackendCitation[];
  tool_calls: BackendToolCall[];
  pending_node_id: string | null;
  duration_ms: number;
  started_at: string;
  completed_at: string | null;
}

export interface WorkflowCreatePayload {
  name: string;
  description?: string;
  model?: string;
  nodes: BackendWorkflowNode[];
  edges: BackendWorkflowEdge[];
  enabled?: boolean;
}

export interface WorkflowUpdatePayload {
  name?: string;
  description?: string;
  model?: string;
  nodes?: BackendWorkflowNode[];
  edges?: BackendWorkflowEdge[];
  enabled?: boolean;
}

export async function fetchWorkflows(): Promise<BackendWorkflow[]> {
  const page = await apiRequest<{ items: BackendWorkflow[]; total: number }>('/workflows');
  return page.items;
}

export async function createWorkflow(payload: WorkflowCreatePayload): Promise<BackendWorkflow> {
  return apiRequest<BackendWorkflow>('/workflows', {
    method: 'POST',
    body: payload,
  });
}

export async function updateWorkflow(
  workflowId: string,
  payload: WorkflowUpdatePayload,
): Promise<BackendWorkflow> {
  return apiRequest<BackendWorkflow>(`/workflows/${encodeURIComponent(workflowId)}`, {
    method: 'PATCH',
    body: payload,
  });
}

export async function deleteWorkflow(workflowId: string): Promise<void> {
  await apiRequest<void>(`/workflows/${encodeURIComponent(workflowId)}`, {
    method: 'DELETE',
  });
}

export async function fetchWorkflowRuns(
  workflowId: string,
  limit = 15,
): Promise<BackendWorkflowRun[]> {
  return apiRequest<BackendWorkflowRun[]>(
    `/workflows/${encodeURIComponent(workflowId)}/runs?limit=${limit}`,
  );
}

export async function runWorkflow(
  workflowId: string,
  payload: {
    input_text: string;
    model?: string;
    client_timezone?: string;
    client_location?: string;
  },
): Promise<BackendWorkflowRun> {
  return apiRequest<BackendWorkflowRun>(`/workflows/${encodeURIComponent(workflowId)}/run`, {
    method: 'POST',
    body: payload,
  });
}

export async function approveWorkflowRun(
  workflowId: string,
  runId: string,
  payload: { approved: boolean; note?: string },
): Promise<BackendWorkflowRun> {
  return apiRequest<BackendWorkflowRun>(
    `/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/approve`,
    {
      method: 'POST',
      body: payload,
    },
  );
}
