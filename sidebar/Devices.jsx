// The phones in the Devices section of the Android sidebar, as Android Studio's Physical tab: the phones and tablets
// connected by USB or Wi-Fi (wireless debugging), each mirrored with scrcpy when that is installed; right-click
// disconnects one on Wi-Fi. The section's + pairs a new one by code or connects to an address.
import { useEffect, useState } from 'react';
import { useExtension, useT } from 'stellar';
import { ContextMenu, Icon, ListRow } from 'stellar/ui';
import { kindIcon } from '../shared/kinds.js';

const POLL_MS = 5000;
/** A device on Wi-Fi: "192.168.1.5:41234" or an mDNS name ("adb-…._adb-tls-connect._tcp"). */
export const onWifi = (serial) => /:\d+$/.test(serial) || /\._adb-tls-connect\._tcp/.test(serial);

/** The phones' part of the Devices section: { count, addItems (for +), empty, children }. */
export function useDevicesSection() {
  const t = useT();
  const extension = useExtension();
  const [devices, setDevices] = useState(null);
  const [scrcpy, setScrcpy] = useState(false);
  const [menu, setMenu] = useState(null); // { at, device }
  const load = () => extension.call('devices').then((list) => setDevices(list.filter((d) => d.kind === 'device')), () => setDevices([]));
  useEffect(() => {
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [extension]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { extension.call('hasScrcpy').then(setScrcpy, () => {}); }, [extension]);
  const failed = (title) => (e) => extension.call('failed', { title, message: e.message }).catch(() => {});

  const mirror = (d) => extension.call('mirror', { serial: d.serial }).catch(failed(t('mirror')));
  const addItems = [
    { label: t('dev.pair'), icon: 'Key', onClick: () => extension.call('pairWifi').then(load, failed(t('dev.pair'))) },
    { label: t('dev.connect'), icon: 'Link', onClick: () => extension.call('connectWifi').then(load, failed(t('dev.connect'))) },
  ];
  const menuItems = (d) => [
    ...(scrcpy ? [{ label: t('mirror'), icon: 'Smartphone', onClick: () => mirror(d) }] : []),
    ...(onWifi(d.serial) ? [{ label: t('dev.disconnect'), icon: 'X', onClick: () => extension.call('disconnectWifi', { serial: d.serial }).then(load, failed(t('dev.disconnect'))) }] : []),
  ];

  return {
    count: devices?.length || 0,
    addItems,
    empty: devices?.length === 0,
    children: devices && (
      <div>
        {devices.map((d) => (
          <ListRow key={d.serial} onClick={() => (scrcpy ? mirror(d) : undefined)} disabled={d.state !== 'device'}
            onContextMenu={(e) => { e.preventDefault(); if (menuItems(d).length) setMenu({ at: { x: e.clientX, y: e.clientY }, device: d }); }}>
            <Icon name={kindIcon(d.form)} size={14} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-foreground">{d.name}</span>
              <span className="truncate text-xs">{d.state === 'unauthorized' ? t('dev.unauthorized') : onWifi(d.serial) ? 'Wi-Fi' : 'USB'}</span>
            </span>
          </ListRow>
        ))}
        {menu && <ContextMenu at={menu.at} items={menuItems(menu.device)} onClose={() => setMenu(null)} />}
      </div>
    ),
  };
}
