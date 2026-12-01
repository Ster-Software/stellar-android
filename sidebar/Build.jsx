// The Bouwen section of the Android sidebar: pick project, module, variant and device, then Run, Build, Test, Bundle,
// Clean or Logcat in a terminal tab. The main code (main.mjs, lib/tasks.mjs) does the work.
import { useCallback, useEffect, useState } from 'react';
import { useExtension, useT } from 'stellar';
import { Button, Icon, IconButton, Select } from 'stellar/ui';

const TASKS = [
  { action: 'build', label: 'Build', icon: 'Hammer', gradle: true },
  { action: 'test', label: 'Test', icon: 'Flask', gradle: true },
  { action: 'bundle', label: 'Bundle', icon: 'Package', gradle: true },
  { action: 'clean', label: 'Clean', icon: 'Broom', gradle: true },
  { action: 'logcat', label: 'Logcat', icon: 'Terminal', device: true },
];
const DEVICE_POLL_MS = 5000;
const pick = (list, chosen, preferred) => (list?.includes(chosen) ? chosen : list?.includes(preferred) ? preferred : list?.[0] || null);

/** One of the main code's answers as { data, error, reload }. */
function useCall(extension, method) {
  const [state, setState] = useState({ data: null, error: '' });
  const reload = useCallback(() => extension.call(method).then((data) => setState({ data, error: '' }), (e) => setState({ data: null, error: e.message })), [extension, method]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

// A div, not a label: the control is a button, which a label would toggle a second time. As in the Xcode sidebar.
const Field = ({ label, children }) => <div className="flex flex-col gap-[3px] text-[11px] text-muted-foreground [&>span]:flex [&>span]:items-center [&>span]:justify-between"><span>{label}</span>{children}</div>;

/** The Bouwen section as props for <Section>; null while the project has no Android app. */
export function useBuildSection() {
  const t = useT();
  const extension = useExtension();
  const projects = useCall(extension, 'projects');
  const devices = useCall(extension, 'devices');
  const [choices, setChoices] = useState({});
  useEffect(() => { extension.call('choices').then(setChoices, () => {}); }, [extension]);
  // The emulator starting or a phone plugged in shows up by itself.
  useEffect(() => {
    const timer = setInterval(devices.reload, DEVICE_POLL_MS);
    return () => clearInterval(timer);
  }, [devices.reload]);
  // A project that can't be read says why, instead of the section silently staying away.
  useEffect(() => { if (projects.error) failed(t('projectsFailed'))({ message: projects.error }); }, [projects.error]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (patch) => { setChoices((c) => ({ ...c, ...patch })); extension.call('choose', patch).catch(() => {}); };
  const failed = (title) => (e) => extension.call('failed', { title, message: e.message }).catch(() => {});

  const list = projects.data || [];
  if (!list.length) return null;
  const project = list.find((p) => p.id === choices.project) || list[0];
  const module = project.modules.find((m) => m.name === choices.module) || project.modules[0];
  const variant = pick(module.variants, choices.variant, 'debug');
  const online = (devices.data || []).filter((d) => d.state === 'device');
  const device = online.find((d) => d.serial === choices.device) || online[0] || null;
  const gradle = project.kind === 'gradle';
  const start = (action) => extension.call('run', { task: { action, project: project.id, module: module.name, variant, device: device?.serial } }).catch(failed(action));

  return {
    id: 'build',
    title: t('build'),
    weight: 2,
    actions: gradle && <IconButton size="sm" icon="ExternalLink" iconSize={12} title={t('openStudio')} tooltip={false} onClick={() => extension.call('open', { project: project.id }).catch(failed(t('openStudio')))} />,
    children: (
      <div className="pt-1">
        <div className="flex shrink-0 items-center gap-2.5 pt-1.5 pb-2.5 [&>div]:min-w-0 [&>div]:flex-1">
          <Icon name="Android" size={18} />
          <div>
            <div className="font-semibold">{project.name}</div>
            <div className="truncate text-xs text-muted-foreground">{module.appId || module.name}{project.expo ? ' · Expo' : ''}</div>
          </div>
        </div>
        <div className="flex flex-col gap-2 pb-3">
          {list.length > 1 && (
            <Field label="Project">
              <Select label="Project" block value={project.id} onChange={(value) => choose({ project: value, module: null })}
                options={list.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
          )}
          {project.modules.length > 1 && (
            <Field label="Module">
              <Select label="Module" block value={module.name} onChange={(value) => choose({ module: value })}
                options={project.modules.map((m) => ({ value: m.name, label: m.name }))} />
            </Field>
          )}
          <Field label={t('variant')}>
            <Select label={t('variant')} block value={variant} onChange={(value) => choose({ variant: value })}
              options={module.variants.map((v) => ({ value: v, label: v }))} />
          </Field>
          <Field label={<>{t('device')} <IconButton size="sm" icon="RotateCw" iconSize={11} title={t('refreshDevices')} tooltip={false} onClick={devices.reload} /></>}>
            {online.length ? (
              <Select label={t('device')} block value={device.serial} onChange={(value) => choose({ device: value })}
                options={[
                  { heading: t('emulators'), options: online.filter((d) => d.kind === 'emulator').map((d) => ({ value: d.serial, label: d.name })) },
                  { heading: t('phones'), options: online.filter((d) => d.kind === 'device').map((d) => ({ value: d.serial, label: d.name })) },
                ].filter((g) => g.options.length)} />
            ) : <div className="text-xs text-muted-foreground">{t('noDevices')}</div>}
          </Field>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="default" icon="Play" disabled={!device} onClick={() => start('run')}>Run</Button>
          {TASKS.filter((task) => (task.gradle ? gradle : true)).map((task) => (
            <Button size="sm" key={task.action} icon={task.icon} disabled={task.device && !device} onClick={() => start(task.action)}>{task.label}</Button>
          ))}
        </div>
      </div>
    ),
  };
}
