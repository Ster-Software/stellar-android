// The Android sidebar: Bouwen for the project's Android app (when it has one) and Devices: the emulators
// (~/.android/avd, as in Android Studio) and the phones on USB or Wi-Fi, sections under each other that share the
// height. + in Devices makes an emulator or pairs a phone.
import { useEffect, useState } from 'react';
import { useExtension, useT } from 'stellar';
import { Empty, IconButton, Menu, Section, Sections } from 'stellar/ui';
import { setBridge, useEmulator } from '../shared/api.js';
import { useBuildSection } from './Build.jsx';
import { useEmulatorSection } from './Emulator.jsx';
import { useDevicesSection } from './Devices.jsx';

// The wizard is opened with stellar.openDialog, which asks this file for it by name.
export { NewEmulator } from './NewEmulator.jsx';

export default function AndroidSidebar() {
  const t = useT();
  const extension = useExtension();
  const build = useBuildSection();
  const [bridgeError, setBridgeError] = useState(null);
  useEffect(() => { extension.call('bridge').then(setBridge, (e) => setBridgeError(e.message)); }, [extension]);
  const emulators = useEmulatorSection(useEmulator(), bridgeError);
  const phones = useDevicesSection();
  const add = [emulators.newItem, ...(emulators.newItem ? [{ separator: true }] : []), ...phones.addItems].filter(Boolean);
  return (
    <div className="flex h-full flex-col">
      <Sections id="android">
        {build && <Section key="build" {...build} />}
        <Section key="devices" id="devices" title={t('dev.title')} count={emulators.count + phones.count || undefined} weight={1}
          actions={<Menu items={add} trigger={({ toggle }) => <IconButton size="xs" icon="Plus" title={t('dev.add')} tooltip={false} onClick={toggle} />} />}>
          {emulators.children}
          {phones.children}
          {emulators.empty && phones.empty && <Empty className="min-h-16 text-xs">{t('dev.none')}</Empty>}
        </Section>
      </Sections>
    </div>
  );
}
