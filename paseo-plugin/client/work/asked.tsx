import { View } from 'react-native';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { Icon, TextInput } from '@getpaseo/plugin/client/ui';
import { askedRead } from '../../shared/asked.ts';
import { Close, FootBar, PopView } from './frame.tsx';
import { Press, type, useScreen, type AskedOf } from './parts.tsx';
import { AskedRow } from './question.tsx';
import { Empty, More } from './rows.tsx';
import { useKept } from './stack.tsx';
import { homeOf, type Place } from './view.ts';

export function useAskedOf({ of, by, find = '', limit }: AskedOf & { limit: number }, enabled = true) {
  const { workspaceId, work } = useScreen();
  const read = useRpc(askedRead);
  return useQuery({
    queryKey: ['work-asked', workspaceId, of, by, find, limit, work.at],
    queryFn: () => read({ workspaceId, of: of ?? null, by: by ?? null, find, limit }),
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    enabled,
  }).data;
}

// Whose questions the page shows: those of one piece of work, of one agent, or all.
export function askedIn(place: Place): AskedOf {
  const home = homeOf(place);
  if (home) return { of: home.id };
  if (place.kind === 'work') return { of: place.unit.id };
  return place.kind === 'mine' ? { by: place.whose.id } : {};
}

function Find({ value, onChange }: { value: string; onChange: (text: string) => void }) {
  const { colors, say } = useScreen();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: 38,
        marginBottom: 6,
        paddingLeft: 12,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface0,
      }}
    >
      <TextInput
        testID="work-find"
        accessibilityLabel={say('find')}
        placeholder={say('find')}
        placeholderTextColor={colors.foregroundMuted}
        value={value}
        onChangeText={onChange}
        style={{ ...type.note, flex: 1, height: 36, color: colors.foreground }}
      />
      {value !== '' && (
        <Press
          label={say('findClear')}
          onPress={() => onChange('')}
          hover="transparent"
          style={{ width: 38, height: 36, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="X" size={14} color={colors.foregroundMuted} />
        </Press>
      )}
    </View>
  );
}

// Everything he was asked in what the page shows, with the search.
export function AskedListView() {
  const { place, say } = useScreen();
  const [find, setFind] = useKept('find', '');
  const [limit, setLimit] = useKept('limit', 20);
  const among = { ...askedIn(place), find };
  const asked = useAskedOf({ ...among, limit });
  const { all = 0, found = 0, rows = [] } = asked ?? {};
  return (
    <PopView
      title={say('askedCount', { count: all })}
      bits={[find.trim() ? say(found ? 'found' : 'foundNone', { count: found }) : say('newestFirst')]}
      foot={
        <FootBar>
          <Close />
        </FootBar>
      }
    >
      <Find value={find} onChange={setFind} />
      {rows.map(row => (
        <AskedRow key={row.key} question={row} among={among} rows={rows} />
      ))}
      {asked && !rows.length && <Empty text={say(find.trim() ? 'foundNone' : 'askedNone')} />}
      <More left={found - rows.length} step={50} show={count => setLimit(limit + count)} />
    </PopView>
  );
}
