import { useEffect, useState } from 'react';
import { Check, Copy, FileCode2 } from 'lucide-react';
import { codeToHtml } from 'shiki/bundle/web';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface CodeBlockProps {
  code: string;
  language?: string;
  filename?: string;
  className?: string;
}

/**
 * Syntax-highlighted code block powered by Shiki with a clean fallback while loading.
 */
export function CodeBlock({
  code,
  language = 'typescript',
  filename,
  className,
}: CodeBlockProps) {
  const [highlightedHtml, setHighlightedHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function highlight() {
      try {
        const html = await codeToHtml(code, {
          lang: language || 'text',
          theme: 'vitesse-dark',
        });
        if (!cancelled) {
          setHighlightedHtml(html);
        }
      } catch {
        // Fallback to plain preformatted text if language grammar isn't loaded
        if (!cancelled) {
          setHighlightedHtml(null);
        }
      }
    }

    highlight();
    return () => {
      cancelled = true;
    };
  }, [code, language]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      toast.success('Code copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Unable to copy code');
    }
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border border-border-subtle bg-surface-lowest',
        className
      )}
    >
      <div className="flex h-9 items-center justify-between border-b border-border-subtle bg-surface px-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileCode2 className="h-3.5 w-3.5 text-primary shrink-0" />
          {filename && (
            <span className="truncate font-mono text-xs font-medium text-foreground">
              {filename}
            </span>
          )}
          <span className="rounded-sm bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase text-primary">
            {language}
          </span>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-sm px-2 py-1 text-[11px] font-medium text-secondary-foreground transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-success" />
              <span className="text-success">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>

      {highlightedHtml ? (
        <div
          className="overflow-x-auto p-4 font-mono text-[13px] leading-5 [&>pre]:!bg-transparent [&>pre]:!m-0 [&>pre]:!p-0"
          dangerouslySetInnerHTML={{ __html: highlightedHtml }}
        />
      ) : (
        <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-5 text-foreground">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}
