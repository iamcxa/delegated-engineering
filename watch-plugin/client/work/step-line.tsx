import type { ReactNode } from 'react';
import { Platform, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { faded, useScreen, Words } from './parts.tsx';
import type { Step } from '../../shared/work.ts';

export type Links = { above?: boolean; below?: boolean };

function Strand({ top, bottom, dashed }: { top: number; bottom?: number; dashed: boolean }) {
  const { colors } = useScreen();
  const color = faded(colors.foregroundMuted, '73');
  const web = Platform.OS === 'web';
  const length = bottom === undefined ? { bottom: 0 } : { height: bottom - top };
  return (
    <View
      aria-hidden
      style={{
        position: 'absolute',
        left: 7.25,
        top,
        ...length,
        width: 1.5,
        overflow: 'hidden',
        backgroundColor: dashed ? undefined : color,
        ...(web &&
          dashed && { backgroundImage: `repeating-linear-gradient(180deg, ${color} 0 3px, transparent 3px 7px)` }),
      }}
    >
      {!web && dashed && (
        <View
          style={{
            width: 12,
            marginVertical: -2,
            flex: 1,
            borderWidth: 1.5,
            borderColor: color,
            borderStyle: 'dashed',
          }}
        />
      )}
    </View>
  );
}

export function Looked() {
  const { colors, say } = useScreen();
  return (
    <View testID="work-last-look" style={{ paddingTop: 2, paddingBottom: 6, paddingLeft: 60 }}>
      <Strand top={0} dashed={false} />
      <View
        style={{
          position: 'absolute',
          left: 0,
          top: 10,
          width: 52,
          height: 2,
          borderRadius: 2,
          backgroundColor: colors.foreground,
        }}
      />
      <Words as="small">{say('lastLook')}</Words>
    </View>
  );
}

function Mark({ state }: { state: Step['state'] }) {
  const { colors } = useScreen();
  if (state === 'done') return <Icon name="Check" size={16} color={colors.statusSuccess} />;
  if (state === 'skipped') return <Icon name="CircleSlash" size={16} color={colors.foregroundMuted} />;
  const size = state === 'working' ? 14 : 9;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 1.5,
        borderColor: colors.foregroundMuted,
      }}
    />
  );
}

export function StepLine({
  links,
  state,
  sign,
  card,
  fold,
  children,
}: {
  links: Links;
  state: Step['state'];
  sign?: ReactNode;
  card?: boolean;
  fold?: boolean;
  children: ReactNode;
}) {
  const { phone } = useScreen();
  const top = card ? 8 : fold && phone ? 12 : 4;
  return (
    <View style={{ paddingLeft: 24, paddingBottom: card ? 8 : 4 }}>
      {links.above !== undefined && <Strand top={0} bottom={top} dashed={links.above} />}
      <View
        aria-hidden
        style={{
          position: 'absolute',
          left: 0,
          top: top + 2,
          width: 16,
          height: 16,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {sign || <Mark state={state} />}
      </View>
      {links.below !== undefined && <Strand top={top + 20} dashed={links.below} />}
      {children}
    </View>
  );
}
