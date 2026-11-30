import DOMPurify from 'dompurify';
import { marked } from 'marked';

/** Render user/LLM markdown to HTML, then sanitise with DOMPurify. Always use this. */
export function renderMarkdown(md: string): string {
  const html = marked.parse(md, { async: false, gfm: true, breaks: true }) as string;
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: ['style', 'form', 'input'], FORBID_ATTR: ['style'] });
}
