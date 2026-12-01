// "Nieuwe emulator" (+ in Devices), Android Studio's Create Virtual Device in Stellar's style: one dialog in steps
// (openDialog with layout: 'steps') in Stellar's StepsDialog, with only what is needed.
// 1. Hardware: the categories on the left, a search and the devices with Play Store, size, resolution and density.
// 2. Android version: installed, or with a download icon to fetch, with its API level and kind.
// 3. Name and startup orientation, with what was chosen.
// It closes with { displayName, device, image, orientation, category, download }; the sidebar makes it.
import { useEffect, useState } from 'react';
import { useDialog, useExtension, useT } from 'stellar';
import { DIALOG_BODY, DialogField, Icon, Input, ListRow, ScrollArea, SegmentedControl, StepsDialog } from 'stellar/ui';
import { kindIcon } from '../shared/kinds.js';

const CATEGORIES = ['phone', 'tablet', 'wear', 'desktop', 'tv', 'automotive', 'legacy'];
const HARDWARE_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_2.5rem_3.5rem_6.5rem_4.5rem] items-center gap-2';
const IMAGE_COLUMNS = 'grid grid-cols-[minmax(0,1fr)_3rem_minmax(0,9rem)_1.5rem] items-center gap-2';

/** A choice in a list: a plain ListRow, the picked one highlighted (aria-checked). */
function Choice({ selected, onClick, onDoubleClick, className, children }) {
  return (
    <ListRow role="radio" aria-checked={selected} onClick={onClick} onDoubleClick={onDoubleClick} className={`w-full ${className || ''}`}>
      {children}
    </ListRow>
  );
}

const resolution = (d) => (d.width && d.height ? `${d.width}×${d.height}` : '');
const size = (d) => (d.diagonal ? `${d.diagonal.toLocaleString(undefined, { maximumFractionDigits: 2 })}"` : '');

function Hardware({ hardware, category, setCategory, device, setDevice, onNext }) {
  const t = useT();
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const devices = hardware.filter((d) => (needle ? d.name.toLowerCase().includes(needle) : d.category === category));
  return (
    <div className="flex min-h-0 flex-1 gap-3 px-4 pt-2 pb-2">
      <div role="radiogroup" aria-label={t('wizard.kind')} className="flex w-32 flex-none flex-col gap-0.5">
        {CATEGORIES.map((c) => (
          <Choice key={c} selected={!needle && c === category} onClick={() => { setCategory(c); setSearch(''); }}>
            <Icon name={kindIcon(c)} size={14} />
            <span className="truncate">{t(`wizard.category.${c}`)}</span>
          </Choice>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <Input size="lg" value={search} placeholder={t('wizard.search')} onChange={(e) => setSearch(e.target.value)} />
        <div className={`${HARDWARE_COLUMNS} px-2 text-xs text-muted-foreground`}>
          <span>{t('wizard.col.name')}</span><span>Play</span><span>{t('wizard.col.size')}</span>
          <span>{t('wizard.col.resolution')}</span><span>{t('wizard.col.density')}</span>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <div role="radiogroup" aria-label={t('wizard.hardware')} className="flex flex-col gap-0.5">
            {devices.map((d) => (
              <Choice key={d.id} selected={d.id === device?.id} onClick={() => setDevice(d)} onDoubleClick={() => { setDevice(d); onNext(); }}
                className={HARDWARE_COLUMNS}>
                <span className="truncate text-foreground">{d.name}</span>
                <span>{d.playstore ? <Icon name="Play" size={13} /> : null}</span>
                <span className="tabular-nums">{size(d)}</span>
                <span className="tabular-nums">{resolution(d)}</span>
                <span>{d.density}</span>
              </Choice>
            ))}
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

function Versions({ versions, image, setImage, onNext }) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pt-2 pb-2">
      <div className={`${IMAGE_COLUMNS} px-2 text-xs text-muted-foreground`}>
        <span>Android</span><span>API</span><span>{t('wizard.col.type')}</span><span />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div role="radiogroup" aria-label={t('wizard.image')} className="flex flex-col gap-0.5">
          {versions.map((i) => {
            const [android, type] = i.name.split(' · ');
            return (
              <Choice key={i.id} selected={i.id === image?.id} onClick={() => setImage(i)} onDoubleClick={() => { setImage(i); onNext(i); }}
                className={IMAGE_COLUMNS}>
                <span className="truncate text-foreground">{android}</span>
                <span className="tabular-nums">{i.api}</span>
                <span className="truncate">{type}</span>
                <span>{i.download ? <Icon name="Download" size={13} /> : null}</span>
              </Choice>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
}

function Name({ device, image, name, setName, orientation, setOrientation, onFinish }) {
  const t = useT();
  return (
    <div className={`${DIALOG_BODY} flex flex-1 flex-col gap-4`}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 [&_dd]:m-0 [&_dt]:text-muted-foreground">
        <dt>{t('wizard.device')}</dt><dd>{device.name} <span className="text-muted-foreground">{[size(device), resolution(device), device.density].filter(Boolean).join(' · ')}</span></dd>
        <dt>{t('wizard.android')}</dt><dd>{image.name} <span className="text-muted-foreground">API {image.api}{image.download ? ` · ${t('wizard.toDownload')}` : ''}</span></dd>
      </dl>
      <DialogField label={t('wizard.nameLabel')}>
        <Input size="lg" value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) onFinish(); }} />
      </DialogField>
      <DialogField label={t('wizard.orientation')}>
        <SegmentedControl label={t('wizard.orientation')} value={orientation} onChange={setOrientation}
          options={[{ value: 'portrait', label: t('wizard.portrait') }, { value: 'landscape', label: t('wizard.landscape') }]} />
      </DialogField>
    </div>
  );
}

export function NewEmulator() {
  const t = useT();
  const extension = useExtension();
  const { close } = useDialog();
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState('phone');
  const [hardware, setHardware] = useState([]);
  const [device, setDevice] = useState(null);
  const [installed, setInstalled] = useState([]);
  const [downloadable, setDownloadable] = useState([]);
  const [image, setImage] = useState(null);
  const [name, setName] = useState('');
  const [orientation, setOrientation] = useState('portrait');

  const [error, setError] = useState(null);
  useEffect(() => { extension.call('hardware').then(setHardware, (e) => setError(e.message)); }, [extension]);
  // The Android versions for the chosen device's kind: installed ones at once, downloadable ones when sdkmanager answered.
  const kind = device?.category || category;
  // As Android Studio recommends: Google Play images for hardware with the Play Store, else Google APIs.
  const playstore = device ? device.playstore : undefined;
  useEffect(() => {
    setInstalled([]);
    setDownloadable([]);
    setImage(null);
    extension.call('images', { category: kind, playstore }).then(setInstalled, (e) => setError(e.message));
    extension.call('downloadable', { category: kind, playstore }).then(setDownloadable, () => {});
  }, [extension, kind, playstore]);

  const versions = [...installed.map((i) => ({ ...i, download: false })), ...downloadable.map((i) => ({ ...i, download: true }))];
  // To the name step: a free name and the orientation the screen has (a tablet or TV starts in landscape).
  const prepareName = async (chosen = image) => {
    const base = `${device.name} API ${chosen.api}`;
    setName(await extension.call('freeName', { base }).catch(() => base));
    setOrientation(device.width > device.height ? 'landscape' : 'portrait');
  };
  // A double-click on a row goes on, as Next does.
  const toImage = () => setStep(1);
  const toName = async (chosen) => { await prepareName(chosen); setStep(2); };
  const finish = () => close({
    displayName: name.trim(), device: device.id, image: image.id, orientation, category: device.category, download: image.download,
  });

  return (
    <StepsDialog title={t('wizard.title')} step={step} onStep={setStep} error={error}
      finish={{ label: t(image?.download ? 'wizard.downloadMake' : 'wizard.make'), icon: image?.download ? 'Download' : 'Plus', onClick: finish }}>
      <StepsDialog.Step subtitle={t('wizard.hardware')} ready={Boolean(device)}>
        <Hardware hardware={hardware} category={category} setCategory={setCategory} device={device} setDevice={setDevice} onNext={toImage} />
      </StepsDialog.Step>
      <StepsDialog.Step subtitle={t('wizard.image')} ready={Boolean(image)} onNext={() => prepareName()}>
        <Versions versions={versions} image={image} setImage={setImage} onNext={toName} />
      </StepsDialog.Step>
      <StepsDialog.Step subtitle={t('wizard.name')} ready={Boolean(name.trim())}>
        {device && image && (
          <Name device={device} image={image} name={name} setName={setName} orientation={orientation} setOrientation={setOrientation} onFinish={finish} />
        )}
      </StepsDialog.Step>
    </StepsDialog>
  );
}
