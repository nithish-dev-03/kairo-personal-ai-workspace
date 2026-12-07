import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageContainerProps {
  children: ReactNode;
  className?: string;
}

/**
 * Standard horizontal padding and vertical rhythm for workspace pages.
 */
export function PageContainer({ children, className }: PageContainerProps) {
  return (
    <div
      className={cn(
        'mx-auto w-full min-w-0 max-w-[1440px] space-y-5 sm:space-y-6 px-3.5 py-4 sm:px-5 sm:py-5 md:p-6',
        className,
      )}
    >
      {children}
    </div>
  );
}
