import { Marked } from 'marked'

// CommonMark does not end or begin bold between a mark such as 。 or 「 and a Chinese letter, because Chinese has no spaces there.
const bold = {
 name: 'strong', level: 'inline' as const,
 tokenizer(this: { lexer: { inlineTokens(text: string): any[] } }, src: string) {
  const [raw, text] = /^\*\*(?![\s*])((?:\\.|`[^`]*`|[^\\`*]|\*(?!\*))+)(?<!\s)\*\*(?!\*)/s.exec(src) ?? []
  return raw && text ? { type: 'strong', raw, text, tokens: this.lexer.inlineTokens(text) } : undefined
 },
}
const marked = new Marked({ extensions: [bold] })
export const htmlOf = (markdown: string) => marked.parse(markdown, { async: false })
