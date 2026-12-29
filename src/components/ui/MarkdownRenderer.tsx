import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface MarkdownRendererProps {
  content: string;
}

function sanitizeUrl(url: string): string {
  const trimmed = url.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:')
  ) {
    return trimmed;
  }
  return '';
}

/**
 * Renders assistant markdown safely without allowing raw HTML execution
 * or unsafe URL protocols (javascript:, data:, etc.).
 */
export function MarkdownRenderer({ content }: MarkdownRendererProps) {
  return (
    <div className="cg-markdown text-[15px] leading-relaxed text-ink">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={sanitizeUrl}
        skipHtml
        components={{
          a: ({ href, children, ...props }) => {
            if (!href) {
              return <span className="text-ink-muted">{children}</span>;
            }
            return (
              <a
                {...props}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
