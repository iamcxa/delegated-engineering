import type { ReactNode } from 'react';
import { Text } from 'react-native';
import { openExternalUrl } from '@getpaseo/plugin/client';

// Sentence punctuation belongs to the question. Keep closing brackets that belong to the address itself.
const candidate = /\bhttps?:\/\/(?![/?#])[^\s<>"'`\\，。！？；：、（）【】「」『』“”‘’《》…～|\p{Script=Han}]+/giu;
function addressOf(part: string) {
  let url = part.replace(/[.,!?;:*]+$/, '');
  for (const [left, right] of ['()', '[]', '{}']) {
    if (url.endsWith(right) && url.split(right).length > url.split(left).length) url = url.slice(0, -1);
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return url;
  } catch {
    // A malformed address stays plain text too.
  }
}

// Inline within the original text, so line breaks, repeated addresses and surrounding words stay as written.
export function withAddresses(text: string) {
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(candidate)) {
    const url = addressOf(match[0]);
    if (!url) continue;
    parts.push(
      text.slice(start, match.index),
      <Text
        key={match.index}
        accessibilityRole="link"
        style={{ textDecorationLine: 'underline' }}
        onPress={() => void openExternalUrl(url)}
      >
        {url}
      </Text>,
    );
    start = match.index + url.length;
  }
  return start ? [...parts, text.slice(start)] : text;
}
