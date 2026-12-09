import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AssistantPage } from '@/features/assistant/AssistantPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { useAssistantStore } from '@/store/useAssistantStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const MOCK_USER = {
  id: 'user-1',
  workspace_id: 'ws-1',
  email: 'alex@example.com',
  name: 'Alex Mercer',
  role: 'Member' as const,
  workspace_name: "Alex's Workspace",
  workspace_slug: 'alex-space',
  is_active: true,
  is_verified: true,
  created_at: '2026-12-01T00:00:00Z',
  last_login_at: '2026-12-01T00:00:00Z',
};

function makeContextStatus(overrides: Record<string, unknown> = {}) {
  return {
    conversation_id: 'conv-ctx-1',
    conversation_version: 2,
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    model_context_capacity: 100_000,
    reserved_output_tokens: 8_192,
    safety_margin: 4_590,
    effective_input_budget: 87_218,
    budget_source: 'provider_catalog',
    estimated_input_tokens: 75_000,
    provider_reported_input_tokens: 75_200,
    measurement_type: 'hybrid_calibrated',
    usage_pct: 86.0,
    breakdown: {
      system_tokens: 300,
      summary_tokens: 0,
      history_tokens: 74_500,
      tools_tokens: 200,
      rag_tokens: 0,
      attachment_tokens: 0,
      total_projected_tokens: 75_000,
    },
    lifecycle_state: 'RECOMMENDED',
    decision_reason: 'COMPACTION_RECOMMENDED',
    decision_explanation: 'Your conversation reached 86.0% usage.',
    manual_eligible: true,
    manual_ineligible_reason: null,
    smart_recommended: true,
    smart_dismissed: false,
    approaching_hard_limit: false,
    eligible_turn_count: 3,
    total_turn_count: 4,
    settings: {
      manual_min_pct: 5,
      smart_threshold_pct: 85,
      target_usage_pct: 65,
      smart_recommendations_enabled: true,
    },
    active_summary: null,
    ...overrides,
  };
}

describe('Context Management & Compaction Frontend Flows', () => {
  beforeEach(() => {
    useAuthStore.setState({
      status: 'authenticated',
      accessToken: 'jwt-1',
      refreshToken: 'ref-1',
      user: MOCK_USER,
    });
    useWorkspaceStore.getState().resetWorkspace();
    useWorkspaceStore.setState({
      workspaceBootstrapped: true,
      provider: {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Live Gemini API',
        status: 'connected',
        maskedKey: 'AIza...7890',
        selectedModel: 'gemini-2.5-flash',
        lastValidatedAt: '2026-12-08T08:00:00Z',
      },
      availableModels: [
        {
          id: 'gemini-2.5-flash',
          name: 'Gemini 2.5 Flash',
          contextWindow: '100k context',
          latencyTier: 'Fast',
          description: 'Fast model',
          inputTokenLimit: 100_000,
          outputTokenLimit: 8_192,
        },
      ],
      providerLoaded: true,
      memories: [],
      documents: [],
      workspaceTools: [],
      toolsLoaded: true,
    });
    useAssistantStore.getState().resetAssistant();
    vi.restoreAllMocks();
  });

  it('validates and persists Context Management settings in Settings -> AI Preferences', async () => {
    const user = userEvent.setup();
    let patchBody: Record<string, unknown> | null = null;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/settings/providers/gemini') && method === 'GET') {
        return new Response(
          JSON.stringify({
            provider: 'gemini',
            configured: true,
            masked_api_key: 'AIza...7890',
            selected_model: 'gemini-2.5-flash',
            status: 'connected',
            last_validated_at: '2026-12-08T08:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/settings/providers/gemini/models')) {
        return new Response(JSON.stringify({ models: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/settings/context') && method === 'GET') {
        return new Response(
          JSON.stringify({
            manual_min_pct: 5,
            smart_threshold_pct: 85,
            target_usage_pct: 65,
            smart_recommendations_enabled: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/settings/context') && method === 'PATCH') {
        patchBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            manual_min_pct: patchBody.manual_min_pct ?? 5,
            smart_threshold_pct: patchBody.smart_threshold_pct ?? 85,
            target_usage_pct: patchBody.target_usage_pct ?? 65,
            smart_recommendations_enabled:
              patchBody.smart_recommendations_enabled ?? true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <MemoryRouter initialEntries={['/settings?tab=context-management']}>
            <Routes>
              <Route path="/settings" element={<SettingsPage />} />
            </Routes>
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Context Management')).toBeInTheDocument();

    const thresholdInput = screen.getByLabelText(/Smart Compaction Threshold/i);
    const targetInput = screen.getByLabelText(/Target Context Usage/i);
    const saveBtn = screen.getByRole('button', { name: /Save Context Settings/i });

    // Violate >= 10 percentage point rule without silently mutating user values
    await user.clear(thresholdInput);
    await user.type(thresholdInput, '70');
    await user.clear(targetInput);
    await user.type(targetInput, '65');

    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 10 percentage points below/i);
    expect(saveBtn).toBeDisabled();

    // Fix target to valid value & save
    await user.clear(targetInput);
    await user.type(targetInput, '55');
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() => {
      expect(patchBody).toEqual({
        manual_min_pct: 5,
        smart_threshold_pct: 70,
        target_usage_pct: 55,
        smart_recommendations_enabled: true,
      });
    });
  });

  it('shows smart recommendation, supports dismiss, manual preview/edit/confirm, and updates Context Inspector', async () => {
    const user = userEvent.setup();
    let activeStatus = makeContextStatus();
    let historyItems: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/conversations?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'conv-ctx-1',
                title: 'Deep Architecture Thread',
                preview: 'Latest turn...',
                model: 'gemini-2.5-flash',
                pinned: false,
                version: 2,
                updated_at: '2026-12-08T10:00:00Z',
                messages: [],
              },
            ],
            total: 1,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-ctx-1') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'conv-ctx-1',
            title: 'Deep Architecture Thread',
            preview: 'Latest turn',
            model: 'gemini-2.5-flash',
            pinned: false,
            version: activeStatus.conversation_version,
            updated_at: '2026-12-08T10:00:00Z',
            messages: [
              {
                id: 'm1',
                role: 'user',
                content: 'Earlier architectural decision message stays preserved.',
                input_tokens: 100,
                output_tokens: 0,
                citations: [],
                created_at: '2026-12-08T09:50:00Z',
              },
              {
                id: 'm2',
                role: 'assistant',
                content: 'Acknowledged earlier architecture decision.',
                input_tokens: 120,
                output_tokens: 40,
                citations: [],
                created_at: '2026-12-08T09:51:00Z',
              },
            ],
            context_status: activeStatus,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-ctx-1/compactions') && method === 'GET' || url.includes('/compactions?offset=')) {
        return new Response(
          JSON.stringify({ items: historyItems, total: historyItems.length }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-ctx-1/compactions/dismiss') && method === 'POST') {
        activeStatus = makeContextStatus({
          smart_recommended: false,
          smart_dismissed: true,
          lifecycle_state: 'DISMISSED',
        });
        return new Response(JSON.stringify(activeStatus), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (url.endsWith('/conversations/conv-ctx-1/compactions/preview') && method === 'POST') {
        return new Response(
          JSON.stringify({
            compaction_id: 'cmp-preview-1',
            eligible: true,
            reason_code: 'COMPACTION_AVAILABLE',
            reason_message: 'Ready to compact 1 older turn.',
            mode: 'MANUAL',
            status: 'AWAITING_CONFIRMATION',
            conversation_id: 'conv-ctx-1',
            conversation_version: activeStatus.conversation_version,
            model_used: 'gemini-2.5-flash',
            budget_source: 'provider_catalog',
            effective_input_budget: 87_218,
            before_tokens: 75_000,
            after_tokens: 42_000,
            estimated_saved_tokens: 33_000,
            before_usage_pct: 86.0,
            after_usage_pct: 48.2,
            compacted_turn_count: 1,
            compacted_message_count: 2,
            retained_turn_count: 1,
            retained_message_count: 2,
            proposed_summary: '## Objectives\n- Initial architecture decisions preserved.',
            has_existing_user_edited_summary: false,
            affected_messages: [
              {
                id: 'm1',
                role: 'user',
                content_preview: 'Earlier architectural decision message...',
                created_at: '2026-12-08T09:50:00Z',
                token_estimate: 100,
                has_attachments: false,
                has_tool_calls: false,
              },
            ],
            retained_messages: [],
            confirmation_required: true,
            hierarchical_used: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/conversations/conv-ctx-1/compactions/confirm') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { edited_summary?: string };
        const finalSum =
          body.edited_summary || '## Objectives\n- Initial architecture decisions preserved.';
        const historyItem = {
          id: 'cmp-preview-1',
          conversation_id: 'conv-ctx-1',
          compaction_type: 'MANUAL',
          status: 'COMPLETED',
          summary_text: finalSum,
          edited_summary_text: body.edited_summary ?? null,
          is_user_edited: Boolean(body.edited_summary),
          is_active: true,
          source_start_message_id: 'm1',
          source_end_message_id: 'm2',
          source_message_ids: ['m1', 'm2'],
          compacted_turn_count: 1,
          compacted_message_count: 2,
          retained_message_count: 2,
          before_tokens: 75_000,
          after_tokens: 42_000,
          saved_tokens: 33_000,
          before_usage_pct: 86.0,
          after_usage_pct: 48.2,
          effective_input_budget: 87_218,
          model_used: 'gemini-2.5-flash',
          provider_used: 'gemini',
          target_usage_pct: 65,
          trigger_threshold_pct: null,
          conversation_version_before: 2,
          conversation_version_after: 3,
          failure_reason_code: null,
          created_at: '2026-12-08T10:02:00Z',
          completed_at: '2026-12-08T10:02:01Z',
        };
        historyItems = [historyItem];
        activeStatus = makeContextStatus({
          conversation_version: 3,
          estimated_input_tokens: 42_000,
          provider_reported_input_tokens: null,
          measurement_type: 'estimated',
          usage_pct: 48.2,
          smart_recommended: false,
          smart_dismissed: false,
          lifecycle_state: 'COMPLETED',
          active_summary: {
            compaction_id: 'cmp-preview-1',
            summary_text: finalSum,
            is_user_edited: Boolean(body.edited_summary),
            compacted_turn_count: 1,
            compacted_message_count: 2,
            retained_message_count: 2,
            before_tokens: 75_000,
            after_tokens: 42_000,
            saved_tokens: 33_000,
            before_usage_pct: 86.0,
            after_usage_pct: 48.2,
            summary_tokens: 45,
            model_used: 'gemini-2.5-flash',
            compaction_type: 'MANUAL',
            completed_at: '2026-12-08T10:02:01Z',
          },
        });
        return new Response(
          JSON.stringify({
            compaction_id: 'cmp-preview-1',
            status: 'COMPLETED',
            conversation_id: 'conv-ctx-1',
            conversation_version: 3,
            context_status: activeStatus,
            history_item: historyItem,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/settings/context')) {
        return new Response(
          JSON.stringify({
            manual_min_pct: 5,
            smart_threshold_pct: 85,
            target_usage_pct: 65,
            smart_recommendations_enabled: true,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      if (url.endsWith('/tools')) {
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }

      return new Response('{}', { status: 404 });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <MemoryRouter>
            <AssistantPage />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    // Smart recommendation banner appears cleanly with Review & Compact + Dismiss
    expect(
      await screen.findByText(/Smart compaction recommended/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Dismiss$/i }));
    await waitFor(() => {
      expect(screen.queryByText(/Smart compaction recommended/i)).not.toBeInTheDocument();
    });

    // Manual "Compact now" stays independent and works inside Context Inspector
    const compactBtn = screen.getByRole('button', { name: /Compact now/i });
    expect(compactBtn).toBeEnabled();
    await user.click(compactBtn);

    const summaryEditor = await screen.findByLabelText(/Conversation summary/i);
    await user.clear(summaryEditor);
    await user.type(summaryEditor, '## Objectives\n- Custom verified summary text.');

    await user.click(screen.getByRole('button', { name: /Confirm compaction/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Updated Context Inspector reflects active summary & original messages remain in chat!
    expect(screen.getByText(/Custom verified summary text\./i)).toBeInTheDocument();
    expect(
      screen.getByText('Earlier architectural decision message stays preserved.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/48\.2% used/i)).toBeInTheDocument();
  });
});
