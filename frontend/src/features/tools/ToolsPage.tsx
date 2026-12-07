import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  CloudSun,
  Compass,
  Globe,
  MapPin,
  Play,
  Plug,
  RefreshCw,
  Terminal,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { PageContainer } from '@/components/layout/page-container';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { SkeletonCard } from '@/components/ui/loading';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import type { ToolTestExecutionResult } from '@/types';

function defaultTestArgsForTool(toolId: string): string {
  if (toolId === 'get_current_datetime') {
    return JSON.stringify(
      {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        format: '24h',
      },
      null,
      2,
    );
  }
  if (toolId === 'web_search') {
    return JSON.stringify({ query: 'FastAPI Python', max_results: 5 }, null, 2);
  }
  if (toolId === 'get_current_weather') {
    return JSON.stringify({ unit: 'celsius' }, null, 2);
  }
  return '{}';
}

export function ToolsPage() {
  const navigate = useNavigate();
  const workspaceTools = useWorkspaceStore((s) => s.workspaceTools);
  const toolsLoading = useWorkspaceStore((s) => s.toolsLoading);
  const toolsLoaded = useWorkspaceStore((s) => s.toolsLoaded);
  const toolsError = useWorkspaceStore((s) => s.toolsError);
  const clientLocation = useWorkspaceStore((s) => s.clientLocation);
  const browserLocationStatus = useWorkspaceStore((s) => s.browserLocationStatus);
  const browserLocationError = useWorkspaceStore((s) => s.browserLocationError);
  const loadTools = useWorkspaceStore((s) => s.loadTools);
  const toggleTool = useWorkspaceStore((s) => s.toggleTool);
  const updateToolConfig = useWorkspaceStore((s) => s.updateToolConfig);
  const runToolTest = useWorkspaceStore((s) => s.runToolTest);
  const detectBrowserLocation = useWorkspaceStore((s) => s.detectBrowserLocation);

  const [selectedToolId, setSelectedToolId] = useState<string>('');
  const [testArgsJson, setTestArgsJson] = useState<string>('{}');
  const [testingToolId, setTestingToolId] = useState<string | null>(null);
  const [testOutput, setTestOutput] = useState<ToolTestExecutionResult | null>(null);

  useEffect(() => {
    if (!toolsLoaded && !toolsLoading) {
      void loadTools();
    }
  }, [toolsLoaded, toolsLoading, loadTools]);

  useEffect(() => {
    if (!selectedToolId && workspaceTools.length > 0) {
      setSelectedToolId(workspaceTools[0]?.id ?? '');
    }
  }, [selectedToolId, workspaceTools]);

  const selectedTool =
    workspaceTools.find((t) => t.id === selectedToolId) ?? workspaceTools[0] ?? null;

  const enabledCount = workspaceTools.filter((t) => t.enabled).length;
  const resolvedTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  async function handleToggle(toolId: string, enabled: boolean) {
    try {
      const updated = await toggleTool(toolId, enabled);
      toast.success(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'} for AI chat`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update tool');
    }
  }

  async function handleSyncLocation() {
    const loc = await detectBrowserLocation();
    if (loc) {
      toast.success(`Synced GPS coordinates (${loc.latitude}, ${loc.longitude})`);
    } else {
      toast.info('Browser GPS unavailable; IP geolocation fallback remains active.');
    }
  }

  async function handleRunTest() {
    if (!selectedTool) return;
    let parsedArgs: Record<string, unknown> = {};
    const trimmed = testArgsJson.trim();
    if (trimmed) {
      try {
        const candidate = JSON.parse(trimmed) as unknown;
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
          parsedArgs = candidate as Record<string, unknown>;
        } else {
          toast.error('Tool test arguments must be a JSON object');
          return;
        }
      } catch {
        toast.error('Invalid JSON in test arguments');
        return;
      }
    }

    setTestingToolId(selectedTool.id);
    try {
      const result = await runToolTest(selectedTool.id, parsedArgs);
      setTestOutput(result);
      toast.success(`${result.toolName} executed in ${result.durationMs}ms`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Tool execution failed');
    } finally {
      setTestingToolId(null);
    }
  }

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="FUNCTION CALLING & SYSTEM TOOLS"
        title="AI Tools"
        description="Manage live tools exposed to Kairo Assistant, configure runtime permissions, and test execution outputs."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSyncLocation()}
              disabled={browserLocationStatus === 'requesting'}
              className="gap-1.5"
            >
              <MapPin className="h-3.5 w-3.5 text-primary" />
              <span>
                {browserLocationStatus === 'requesting'
                  ? 'Detecting GPS...'
                  : 'Sync Browser Location'}
              </span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/integrations')}
              className="gap-1.5"
            >
              <Plug className="h-3.5 w-3.5 text-primary" />
              <span>Integrations</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadTools()}
              disabled={toolsLoading}
              className="gap-1.5"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', toolsLoading && 'animate-spin')} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {toolsError && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {toolsError}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-4 border-border-subtle bg-surface">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Registered Tools
          </p>
          <p className="mt-1 text-2xl font-semibold text-foreground">
            {workspaceTools.length}
          </p>
          <p className="mt-1 text-xs text-secondary-foreground">
            Workspace function declarations
          </p>
        </Card>

        <Card className="p-4 border-border-subtle bg-surface">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Enabled For Chat
          </p>
          <p className="mt-1 text-2xl font-semibold text-primary">{enabledCount}</p>
          <p className="mt-1 text-xs text-secondary-foreground">
            Toggle anytime here or in Context Inspector
          </p>
        </Card>

        <Card className="p-4 border-border-subtle bg-surface">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Client Context
          </p>
          <p className="mt-1 text-sm font-medium text-foreground truncate">
            {clientLocation?.latitude !== undefined
              ? `${clientLocation.latitude}, ${clientLocation.longitude}`
              : resolvedTimezone}
          </p>
          <p className="mt-1 text-xs text-secondary-foreground truncate">
            {browserLocationStatus === 'granted'
              ? 'Browser GPS + timezone attached'
              : browserLocationError || 'IP lookup + browser timezone active'}
          </p>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-3 lg:col-span-5">
          <h2 className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Available Tools
          </h2>

          {toolsLoading && workspaceTools.length === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((item) => (
                <SkeletonCard key={item} lines={2} />
              ))}
            </div>
          ) : toolsError && workspaceTools.length === 0 ? (
            <Card className="space-y-2 border-destructive/40 bg-destructive/5 p-5 text-xs">
              <p className="font-medium text-destructive">Failed to load workspace tools</p>
              <p className="text-secondary-foreground">{toolsError}</p>
              <Button size="sm" variant="outline" onClick={() => void loadTools()}>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </Card>
          ) : workspaceTools.length === 0 ? (
            <Card className="p-6 text-center text-xs text-muted-foreground border-border-subtle bg-surface">
              No workspace tools registered yet.
            </Card>
          ) : (
            workspaceTools.map((tool) => {
              const isSelected = selectedTool?.id === tool.id;
              return (
                <Card
                  key={tool.id}
                  onClick={() => {
                    setSelectedToolId(tool.id);
                    setTestArgsJson(defaultTestArgsForTool(tool.id));
                    setTestOutput(null);
                  }}
                  className={cn(
                    'cursor-pointer p-4 transition-colors border-border-subtle bg-surface hover:bg-surface-elevated',
                    isSelected && 'border-primary/60 bg-surface-elevated',
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 rounded-md bg-primary/15 p-1.5 text-primary">
                        {tool.id === 'get_current_datetime' ? (
                          <Clock className="h-4 w-4" />
                        ) : tool.id === 'get_current_location' ? (
                          <Compass className="h-4 w-4" />
                        ) : tool.id === 'get_current_weather' ? (
                          <CloudSun className="h-4 w-4" />
                        ) : tool.id === 'web_search' ? (
                          <Globe className="h-4 w-4" />
                        ) : (
                          <Wrench className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium text-foreground">
                            {tool.name}
                          </span>
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            {tool.category}
                          </Badge>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          {tool.id}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Checkbox
                        id={`tools-page-toggle-${tool.id}`}
                        checked={tool.enabled}
                        onCheckedChange={(checked) =>
                          void handleToggle(tool.id, checked === true)
                        }
                        aria-label={`Enable ${tool.name}`}
                      />
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-secondary-foreground">
                    {tool.description}
                  </p>

                  <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5">
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Status:{' '}
                      <span className={tool.enabled ? 'text-primary' : 'text-muted-foreground'}>
                        {tool.enabled ? 'enabled' : 'disabled'}
                      </span>
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Click to inspect & test
                    </span>
                  </div>
                </Card>
              );
            })
          )}
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-7">
          {selectedTool ? (
            <Card className="p-5 border-border-subtle bg-surface space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-primary" />
                    <h3 className="text-base font-semibold text-foreground">
                      {selectedTool.name}
                    </h3>
                    <Badge
                      variant={selectedTool.enabled ? 'default' : 'secondary'}
                      className="font-mono text-[10px]"
                    >
                      {selectedTool.enabled ? 'Enabled in AI Chat' : 'Disabled in AI Chat'}
                    </Badge>
                  </div>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    Tool ID: {selectedTool.id}
                  </p>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs text-foreground">
                  <Checkbox
                    checked={selectedTool.enabled}
                    onCheckedChange={(checked) =>
                      void handleToggle(selectedTool.id, checked === true)
                    }
                    aria-label={`Inspect toggle ${selectedTool.name}`}
                  />
                  <span>Expose to Assistant</span>
                </label>
              </div>

              <div className="space-y-1.5">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Parameter Schema
                </p>
                <pre className="overflow-x-auto rounded-lg border border-border-subtle bg-background p-3 font-mono text-[11px] text-secondary-foreground">
                  {JSON.stringify(selectedTool.parametersSchema, null, 2)}
                </pre>
              </div>

              {selectedTool.id === 'web_search' && (
                <div className="space-y-3 rounded-lg border border-border-subtle bg-surface-elevated p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Google Search Grounding &amp; Fallback
                    </span>
                    <Badge
                      variant={
                        selectedTool.metadata?.google_grounding_available
                          ? 'default'
                          : 'secondary'
                      }
                      className="font-mono text-[10px]"
                    >
                      {selectedTool.metadata?.google_grounding_available
                        ? 'Google Grounding Ready'
                        : 'DuckDuckGo Fallback Primary'}
                    </Badge>
                  </div>

                  {typeof selectedTool.metadata?.status_note === 'string' && (
                    <p className="text-xs text-secondary-foreground">
                      {selectedTool.metadata.status_note}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      Search Mode
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(['automatic', 'always', 'manual'] as const).map((mode) => {
                        const activeMode = String(
                          selectedTool.config?.search_mode ?? 'automatic',
                        );
                        const isActive = activeMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              void updateToolConfig('web_search', { search_mode: mode })
                                .then(() => toast.success(`Web search mode set to ${mode}`))
                                .catch((err) =>
                                  toast.error(
                                    err instanceof Error
                                      ? err.message
                                      : 'Unable to update search mode',
                                  ),
                                )
                            }
                            className={cn(
                              'rounded-md border px-2.5 py-1 font-mono text-[11px] capitalize transition-colors',
                              isActive
                                ? 'border-primary bg-primary/15 text-primary'
                                : 'border-border-subtle bg-surface text-secondary-foreground hover:text-foreground',
                            )}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                    <Checkbox
                      checked={Boolean(selectedTool.config?.fallback_enabled ?? true)}
                      onCheckedChange={(checked) =>
                        void updateToolConfig('web_search', {
                          fallback_enabled: checked === true,
                        })
                          .then(() =>
                            toast.success(
                              `DuckDuckGo fallback ${checked === true ? 'enabled' : 'disabled'}`,
                            ),
                          )
                          .catch((err) =>
                            toast.error(
                              err instanceof Error
                                ? err.message
                                : 'Unable to update fallback setting',
                            ),
                          )
                      }
                      aria-label="Enable DuckDuckGo fallback"
                    />
                    <span>Enable DuckDuckGo fallback on recoverable Google Search errors</span>
                  </label>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="tool-test-args"
                    className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground"
                  >
                    Test Arguments (JSON)
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleRunTest()}
                    loading={testingToolId === selectedTool.id}
                    loadingText="Executing..."
                    className="gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>Run Tool Test</span>
                  </Button>
                </div>
                <textarea
                  id="tool-test-args"
                  rows={3}
                  value={testArgsJson}
                  onChange={(e) => setTestArgsJson(e.target.value)}
                  className="w-full rounded-lg border border-border-subtle bg-background px-3 py-2 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              {testOutput && testOutput.toolId === selectedTool.id && (
                <div className="space-y-2 rounded-lg border border-primary/30 bg-surface-elevated p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                      <CheckCircle2 className="h-4 w-4 text-primary" />
                      <span>Test Execution Output</span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                      <span>args: {testOutput.argumentsSummary}</span>
                      <span>·</span>
                      <span>{testOutput.durationMs}ms</span>
                    </div>
                  </div>
                  {typeof testOutput.result?.error === 'string' && testOutput.result.error && (
                    <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                      {testOutput.result.error}
                    </div>
                  )}
                  <pre className="overflow-x-auto rounded-md bg-background p-3 font-mono text-[11px] text-foreground">
                    {JSON.stringify(testOutput.result, null, 2)}
                  </pre>
                </div>
              )}
            </Card>
          ) : null}
        </div>
      </div>
    </PageContainer>
  );
}
