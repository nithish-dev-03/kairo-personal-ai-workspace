import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  shortcut?: string;
  className?: string;
}

/**
 * Consistent Kairo search input with optional keyboard shortcut chip and clear button.
 */
export function SearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  shortcut,
  className,
}: SearchInputProps) {
  return (
    <div className={cn('relative flex items-center', className)}>
      <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-9 w-full rounded-lg border border-border bg-sidebar pl-9 pr-14 text-[13px] text-foreground placeholder:text-muted-foreground transition-colors focus:border-primary focus:outline-none"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 rounded p-0.5 text-muted-foreground hover:bg-surface-hover hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : shortcut ? (
        <span className="pointer-events-none absolute right-2.5 rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
          {shortcut}
        </span>
      ) : null}
    </div>
  );
}
