import { type PluginSurfaceProps, useSettings } from '@getpaseo/plugin/client';
import { SettingsAction, SettingsInput, SettingsSection } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import { DEFAULT_MAP, settings } from '../shared/card.ts';

export function MapSettings(_: PluginSurfaceProps) {
  const state = useSettings(settings);
  const [typed, setTyped] = useState<string | null>(null);
  if (state.status !== 'ready') return <SettingsSection title="Blueprint">{null}</SettingsSection>;
  const value = typed ?? state.values.mapPath;
  return (
    <SettingsSection title="Blueprint">
      <SettingsInput label="地圖檔" hint={`相對於 agent 的 git 根目錄，或絕對路徑。預設 ${DEFAULT_MAP}`} initialValue={state.values.mapPath}
        placeholder={DEFAULT_MAP} onChangeText={setTyped} error={state.saveError} />
      <SettingsAction label="儲存地圖檔位置" actionLabel={state.saving ? '儲存中…' : '儲存'} disabled={state.saving || value === state.values.mapPath}
        onPress={() => { void state.save({ mapPath: value.trim() || DEFAULT_MAP }, state.revision); }} />
    </SettingsSection>
  );
}
