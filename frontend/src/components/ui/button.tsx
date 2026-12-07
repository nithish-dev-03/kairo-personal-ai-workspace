import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { ButtonLoader } from '@/components/ui/loading';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default:
          'kairo-violet-cta text-white transition-all',
        secondary:
          'bg-surface glass-control border border-border text-foreground hover:border-primary/50 hover:bg-surface-hover',
        outline:
          'border border-border bg-surface/35 glass-control text-foreground hover:border-primary/50 hover:bg-surface-hover',
        ghost:
          'bg-transparent text-secondary-foreground hover:bg-surface-hover hover:text-foreground',
        destructive:
          'bg-destructive/15 glass-control border border-destructive/40 text-destructive hover:bg-destructive/25',
        sageMuted:
          'bg-primary-muted glass-control border border-primary/40 text-primary hover:bg-primary/25',
      },
      size: {
        default: 'h-9 px-4 text-[13px] rounded-lg',
        sm: 'h-7 px-2.5 text-xs rounded-sm',
        lg: 'h-[42px] px-5 text-sm rounded-lg',
        icon: 'h-9 w-9 rounded-lg',
        'icon-sm': 'h-7 w-7 rounded-sm',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
  loadingText?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingText,
      disabled,
      children,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading && !asChild ? (
          <ButtonLoader
            label={
              loadingText ?? (typeof children === 'string' ? children : '')
            }
          />
        ) : (
          children
        )}
      </Comp>
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
