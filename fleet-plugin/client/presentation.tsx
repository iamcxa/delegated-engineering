import { Text, View } from 'react-native';
import type { TextStyle, ViewStyle } from 'react-native';
import type { workspaceStates } from '../shared/inventory.ts';

export type Presentation = {
  text: TextStyle;
  small: TextStyle;
  heading: TextStyle;
  group: ViewStyle;
  border: string;
  status: Record<typeof workspaceStates[number], string>;
};

export const stateWords = { waiting: '等你', stuck: '卡住', running: '在動', parked: '停著' };
export const stateMarks = { waiting: '●', stuck: '▲', running: '◌', parked: '○' };
export const noRecord = '沒有紀錄';
export const notRead = '未讀取';

export function readingTime(at: number, now = new Date()) {
  const reading = new Date(at);
  const time = readTime(reading.toISOString());
  if (reading.toDateString() === now.toDateString()) return time;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (reading.toDateString() === yesterday.toDateString()) return '昨天 ' + time;
  return `${reading.getMonth() + 1}/${reading.getDate()} ${time}`;
}

export function readTime(at: string) {
  return new Date(at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function Sparkline({ values, days, ui, height = 24 }: {
  values: number[];
  days: string[];
  ui: Presentation;
  height?: number;
}) {
  const largest = Math.max(...values, 1);
  const color = ui.small.color;
  return <View accessible accessibilityRole="image"
    accessibilityLabel={values.map((value, index) => `${days[index]}：${value}`).join('、')}
    style={{ flexDirection: 'row', gap: 3, height, alignItems: 'flex-end' }}>
    {values.map((value, index) => {
      const today = index === values.length - 1;
      return <View key={days[index]} style={{
        width: 6, height: Math.max(value ? 4 : 2, Math.round(value / largest * height)),
        borderRadius: 2, borderWidth: today ? 1 : 0, borderColor: color,
        backgroundColor: today ? 'transparent' : color, opacity: today ? 1 : 0.55,
      }} />;
    })}
  </View>;
}
