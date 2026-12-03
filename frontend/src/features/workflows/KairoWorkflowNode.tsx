import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  BookOpen,
  Bot,
  CheckCircle2,
  Database,
  Globe,
  Loader2,
  Send,
  ShieldAlert,
  Wrench,
  Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { WorkflowNodeData, WorkflowNodeKind } from '@/types';

const KIND_ICONS: Record<WorkflowNodeKind, typeof Bot> = {
  trigger: Zap,
  memory: Database,
  knowledge: BookOpen,
  orchestrator: Bot,
  agent: Globe,
  tool: Wrench,
  approval: ShieldAlert,
  output: Send,
};

/**
 * Custom React Flow node matching Stitch's Workflows & Agents card design.
 */
export function KairoWorkflowNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as WorkflowNodeData;
  const Icon =
    nodeData.id === 'node-memory' ? Database : KIND_ICONS[nodeData.kind] ?? Bot;

  const isGatekeeper = nodeData.kind === 'approval';
  const isRunning = nodeData.status === 'running';
  const isWaiting = nodeData.status === 'waiting_approval';
  const isDone = nodeData.status === 'completed';
  const isFailed = nodeData.status === 'error';

  return (
    <div
      className={cn(
        'w-[215px] rounded-xl border bg-surface glass-surface p-3 transition-colors',
        selected
          ? 'border-2 border-primary bg-surface-elevated'
          : isFailed
            ? 'border-destructive/60'
            : isGatekeeper && isWaiting
              ? 'border-warning/60'
              : isRunning
                ? 'border-primary/60'
                : isDone
                  ? 'border-success/40'
                  : 'border-border'
      )}
    >
      {nodeData.kind !== 'trigger' && (
        <Handle
          type="target"
          position={Position.Left}
          className="!h-2.5 !w-2.5 !border-2 !border-primary !bg-background"
        />
      )}

      <div className="mb-2 flex items-center justify-between border-b border-border-subtle pb-1.5">
        <span
          className={cn(
            'font-mono text-[10px] uppercase tracking-wider',
            isGatekeeper && isWaiting
              ? 'text-warning'
              : isRunning || selected
                ? 'text-primary'
                : 'text-muted-foreground'
          )}
        >
          {nodeData.kind}
        </span>

        {nodeData.model ? (
          <span className="rounded-sm bg-primary px-1.5 py-0.5 font-mono text-[9px] font-semibold text-primary-foreground">
            {nodeData.model}
          </span>
        ) : nodeData.runtime ? (
          <span className="font-mono text-[10px] text-secondary-foreground">
            {nodeData.runtime}
          </span>
        ) : (
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              isFailed
                ? 'bg-destructive'
                : isRunning
                  ? 'bg-primary animate-pulse'
                  : isWaiting
                    ? 'bg-warning animate-pulse'
                    : isDone
                      ? 'bg-success'
                      : 'bg-muted-foreground'
            )}
          />
        )}
      </div>

      <div className="flex items-start gap-2.5">
        <div
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated',
            isGatekeeper ? 'text-warning' : 'text-primary'
          )}
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[13px] font-medium text-foreground">
            {nodeData.title}
          </p>
          <p className="truncate font-mono text-[10px] text-secondary-foreground">
            {nodeData.subtitle}
          </p>
        </div>
      </div>

      {nodeData.footerLabel && (
        <div className="mt-2.5 flex items-center justify-between rounded-md border border-border-subtle bg-sidebar px-2 py-1 font-mono text-[10px]">
          <span className="text-muted-foreground">{nodeData.footerLabel}</span>
          <span
            className={cn(
              'inline-flex items-center gap-1 truncate',
              isFailed
                ? 'text-destructive'
                : isDone
                  ? 'text-success'
                  : isRunning
                    ? 'text-primary'
                    : isWaiting
                      ? 'text-warning'
                      : 'text-secondary-foreground'
            )}
          >
            {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
            {isDone && <CheckCircle2 className="h-3 w-3" />}
            {isFailed && <AlertCircle className="h-3 w-3" />}
            <span>{nodeData.footerValue}</span>
          </span>
        </div>
      )}

      {nodeData.kind !== 'output' && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-2.5 !w-2.5 !border-2 !border-primary !bg-background"
        />
      )}
    </div>
  );
}
