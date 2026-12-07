import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileNavigation } from '@/components/layout/mobile-navigation';
import { MarkdownContent } from '@/components/shared/markdown-content';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  ButtonLoader,
  FullScreenLoader,
  InlineLoader,
  LoadingOverlay,
  LoadingSpinner,
  PageLoader,
  SectionLoader,
  Skeleton,
  SkeletonAvatar,
  SkeletonCard,
  SkeletonChart,
  SkeletonTable,
  SkeletonText,
} from '@/components/ui/loading';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

describe('Unified Loading System', () => {
  it('renders accessible LoadingSpinner, InlineLoader, and ButtonLoader using theme tokens', () => {
    render(
      <div>
        <LoadingSpinner size="lg" label="Syncing vectors" />
        <InlineLoader label="Saving workspace preferences" />
        <ButtonLoader label="Deploying..." />
      </div>,
    );

    expect(screen.getByRole('status', { name: 'Syncing vectors' })).toBeInTheDocument();
    expect(screen.getByText('Saving workspace preferences')).toBeInTheDocument();
    expect(screen.getByText('Deploying...')).toBeInTheDocument();
  });

  it('supports Button loading state and disables duplicate submission', () => {
    const onClick = vi.fn();
    render(
      <Button loading loadingText="Submitting..." onClick={onClick}>
        Submit
      </Button>,
    );

    const btn = screen.getByRole('button', { name: 'Submitting...' });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders all skeleton primitives cleanly', () => {
    const { container } = render(
      <div>
        <Skeleton className="h-4 w-20" />
        <SkeletonText lines={4} />
        <SkeletonAvatar />
        <SkeletonCard lines={3} />
        <SkeletonTable rows={3} columns={4} />
        <SkeletonChart />
      </div>,
    );

    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
  });

  it('renders LoadingOverlay only when visible and FullScreenLoader with branding status', () => {
    const { rerender } = render(
      <div className="relative">
        <LoadingOverlay visible={false} label="Reindexing..." />
      </div>,
    );
    expect(screen.queryByText('Reindexing...')).not.toBeInTheDocument();

    rerender(
      <div className="relative">
        <LoadingOverlay visible label="Reindexing..." />
        <FullScreenLoader label="Restoring Kairo" sublabel="Syncing preferences" />
      </div>,
    );
    expect(screen.getByText('Reindexing...')).toBeInTheDocument();
    expect(screen.getByText('Restoring Kairo')).toBeInTheDocument();
    expect(screen.getByText('Syncing preferences')).toBeInTheDocument();
  });

  it.each([
    'dashboard',
    'assistant',
    'list',
    'cards',
    'workflows',
    'analytics',
    'settings',
    'detail',
  ] as const)('renders PageLoader variant "%s" with accessible busy state', (variant) => {
    render(<PageLoader variant={variant} label={`Loading ${variant}`} />);
    const loader = screen.getByRole('status', { name: `Loading ${variant}` });
    expect(loader).toHaveAttribute('aria-busy', 'true');
  });

  it('handles SectionLoader loading, error retry, empty state, and content transitions', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <SectionLoader
        loading
        isEmpty
        skeleton={<div data-testid="custom-skeleton" />}
      >
        <div>Loaded Content</div>
      </SectionLoader>,
    );
    expect(screen.getByTestId('custom-skeleton')).toBeInTheDocument();

    rerender(
      <SectionLoader
        loading={false}
        error="Request timed out"
        onRetry={onRetry}
        isEmpty
      >
        <div>Loaded Content</div>
      </SectionLoader>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Request timed out');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(
      <SectionLoader
        loading={false}
        isEmpty
        emptyState={<div>Nothing here yet</div>}
      >
        <div>Loaded Content</div>
      </SectionLoader>,
    );
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument();

    rerender(
      <SectionLoader loading={false} isEmpty={false}>
        <div>Loaded Content</div>
      </SectionLoader>,
    );
    expect(screen.getByText('Loaded Content')).toBeInTheDocument();
  });
});

describe('Responsive Layout Primitives', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({ mobileNavOpen: false });
  });

  it('wraps Markdown tables in a horizontally scrollable container and preserves newlines', () => {
    const { container } = render(
      <MarkdownContent
        content={
          'Line one\nLine two\n\n| Col A | Col B | Col C |\n| --- | --- | --- |\n| 1 | 2 | 3 |'
        }
      />,
    );

    const table = container.querySelector('table');
    expect(table).toBeTruthy();
    expect(table?.parentElement?.className).toContain('overflow-x-auto');
    expect(container.querySelectorAll('br').length).toBeGreaterThanOrEqual(1);
  });

  it('constrains DialogContent to dynamic viewport height with internal vertical scroll', () => {
    render(
      <Dialog open onOpenChange={() => undefined}>
        <DialogContent>
          <DialogTitle>Responsive Modal</DialogTitle>
          <div>Body content</div>
        </DialogContent>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(dialog.className).toContain('overflow-y-auto');
  });

  it('renders MobileNavigation drawer with 44px touch targets and closes after route selection', () => {
    useWorkspaceStore.setState({ mobileNavOpen: true });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <MobileNavigation />
      </MemoryRouter>,
    );

    const tasksLink = screen.getByRole('link', { name: 'Tasks' });
    expect(tasksLink.className).toContain('min-h-[44px]');
    fireEvent.click(tasksLink);
    expect(useWorkspaceStore.getState().mobileNavOpen).toBe(false);
  });
});
