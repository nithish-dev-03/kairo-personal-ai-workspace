import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from '@/components/shared/code-block';
import { cn } from '@/lib/utils';

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

function splitSoftBreaksInTree(node: MdastNode): void {
  if (!Array.isArray(node.children) || node.children.length === 0) {
    return;
  }

  const nextChildren: MdastNode[] = [];
  for (const child of node.children) {
    if (
      child.type === 'text' &&
      typeof child.value === 'string' &&
      /[\r\n]/.test(child.value)
    ) {
      const segments = child.value.split(/\r?\n|\r/);
      segments.forEach((segment, idx) => {
        if (segment.length > 0) {
          nextChildren.push({ type: 'text', value: segment });
        }
        if (idx < segments.length - 1) {
          nextChildren.push({ type: 'break' });
        }
      });
    } else {
      splitSoftBreaksInTree(child);
      nextChildren.push(child);
    }
  }
  node.children = nextChildren;
}

/**
 * Remark plugin preserving single soft newlines (`\n`) inside paragraphs as
 * hard line breaks (`<br />`), matching standard AI chat expectations.
 */
function remarkSoftLineBreaks() {
  return (tree: MdastNode) => {
    splitSoftBreaksInTree(tree);
  };
}

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/**
 * Shared GFM + soft-newline-preserving Markdown renderer with Kairo CodeBlock support.
 */
export function MarkdownContent({ content, className }: MarkdownContentProps) {
  return (
    <div
      className={cn(
        'prose prose-invert prose-sm max-w-none [overflow-wrap:anywhere] text-foreground prose-headings:text-foreground prose-strong:text-primary prose-code:font-mono prose-code:text-primary prose-p:leading-relaxed prose-li:leading-relaxed',
        className,
      )}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkSoftLineBreaks]}
        components={{
          table({ children, ...props }) {
            return (
              <div className="my-3 w-full overflow-x-auto rounded-lg border border-border-subtle">
                <table className="w-full min-w-[360px]" {...props}>
                  {children}
                </table>
              </div>
            );
          },
          code({ className: codeClassName, children, ...props }) {
            const match = /language-(\w+)/.exec(codeClassName || '');
            const codeText = String(children).replace(/\n$/, '');
            if (match) {
              return (
                <CodeBlock
                  code={codeText}
                  language={match[1]}
                  className="my-3 not-prose"
                />
              );
            }
            return (
              <code
                className="rounded bg-surface-elevated px-1.5 py-0.5 font-mono text-xs text-primary"
                {...props}
              >
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
