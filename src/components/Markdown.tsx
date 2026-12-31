import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const isOnline = (src: unknown) => typeof src === 'string' && /^(https?:)?\/\//.test(src);

/** Raw HTML in the text is shown as text, never run. */
export default function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-brain">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer noopener" />,
          // The box of a task list item, which is only there to look at.
          input: ({ node: _node, ...props }) => <input {...props} aria-label={props.checked ? 'Done' : 'Not done'} />,
          // Nothing is loaded from the internet, so an online picture becomes a link to it.
          img: ({ src, alt }) =>
            isOnline(src) ? (
              <a href={src as string} target="_blank" rel="noreferrer noopener">
                {alt || 'Picture'}
              </a>
            ) : (
              <span className="text-muted">{alt || String(src ?? 'Picture')}</span>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
