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
    <div className={cn('mx-auto w-full max-w-[1440px] space-y-6 p-4 md:p-6', className)}>
      {children}
    </div>
  );
}
