import { useRef, type ComponentRef } from 'react';
import { useField } from './keyboard.ts';
import { Icon } from '@getpaseo/plugin/client/ui';
import { View } from 'react-native';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { TextInput } from '@getpaseo/plugin/client/ui';
import { askedRead } from '../../shared/asked.ts';
import { IconButton } from './acts.tsx';
import { type, useScreen, type AskedOf } from './parts.tsx';
import { homeOf, type Place } from './view.ts';

export function useAskedOf({ of, by, find = '', limit }: AskedOf & { limit: number }, enabled = true) {
  const { workspaceId, work } = useScreen();
  const read = useRpc(askedRead);
  return useQuery({
    networkMode: 'always',
    queryKey: ['work-asked', workspaceId, of, by, find, limit, work.at],
    queryFn: () => read({ workspaceId, of: of ?? null, by: by ?? null, find, limit }),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    enabled,
  }).data;
}

// Whose questions the page shows: those of one piece of work, of one team, or all.
export function askedIn(place: Place): AskedOf {
  if (place.kind === 'work') return { of: place.unit.id };
  if (place.kind === 'all') return {};
  const { id, workers } = place.whose;
  const home = homeOf(place);
  const of = home && (home.starter ?? home.by) === id ? home.id : undefined;
  return { of, by: workers && workers.size > 1 ? [...workers] : id };
}

export function Find({ value, onChange, talk }: { talk?: boolean; value: string; onChange: (text: string) => void }) {
  const { colors, phone, say } = useScreen();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const field = useField(input);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: phone ? 46 : 38,
        marginBottom: 6,
        paddingLeft: 12,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface2,
        gap: 8,
      }}
    >
      <Icon name="Search" size={16} color={colors.foregroundMuted} />
      <TextInput
        ref={input}
        {...field}
        testID="work-find"
        accessibilityLabel={say(talk ? 'lineFind' : 'find')}
        placeholder={say(talk ? 'lineFind' : 'find')}
        placeholderTextColor={colors.foregroundMuted}
        value={value}
        onChangeText={onChange}
        style={{ ...type.note, flex: 1, height: '100%', color: colors.foreground }}
      />
      {value !== '' && (
        <IconButton
          act="clear"
          look="small"
          testID="work-find-clear"
          word={say('findClear')}
          short={say('findClear')}
          onPress={() => onChange('')}
          style={{ marginRight: 2 }}
        />
      )}
    </View>
  );
}
