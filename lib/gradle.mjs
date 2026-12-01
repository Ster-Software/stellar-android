// Android projects in a folder: Gradle projects (the root or android/, as in an Expo or React Native app), their app
// modules with applicationId and build variants, and Expo apps without an android/ folder yet. Read from the build
// files, without starting Gradle (that takes far too long for a sidebar).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const read = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

const firstFile = (dir, names) => names.map((n) => path.join(dir, n)).find((f) => existsSync(f)) || null;
const SETTINGS = ['settings.gradle.kts', 'settings.gradle'];
const BUILD = ['build.gradle.kts', 'build.gradle'];

/** Strips // and /* *\/ comments, so a commented-out include or flavor doesn't count. */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'])\/\/.*$/gm, '$1');
}

/** The modules a settings.gradle includes: [':app', ':feature:login']. */
export function parseIncludes(settings) {
  const modules = [];
  for (const m of stripComments(settings).matchAll(/\binclude\s*\(?([^\n)]*)\)?/g)) {
    for (const q of m[1].matchAll(/["']([^"']+)["']/g)) modules.push(q[1].startsWith(':') ? q[1] : `:${q[1]}`);
  }
  return [...new Set(modules)];
}

/** The body of the first `name { … }` block in text (braces balanced), or null. */
export function block(text, name) {
  const start = text.search(new RegExp(`\\b${name}\\s*\\{`));
  if (start < 0) return null;
  const open = text.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  return null;
}

/** The names of the blocks directly inside `body`: `debug {`, `create("staging") {`, `getByName("release") {`. */
export function childNames(body) {
  if (!body) return [];
  const names = [];
  let depth = 0;
  let line = '';
  for (const ch of body) {
    if (ch === '{') {
      if (depth === 0) {
        const m = line.match(/(?:create|getByName|register|maybeCreate)\s*\(\s*["']([\w-]+)["']\s*\)\s*$/) || line.match(/\b([\w-]+)\s*$/);
        if (m) names.push(m[1]);
      }
      depth += 1;
      line = '';
    } else if (ch === '}') {
      depth -= 1;
      line = '';
    } else if (ch === '\n' || ch === ';') {
      line = '';
    } else {
      line += ch;
    }
  }
  return [...new Set(names)];
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** What a module's build file says: whether it is an app, its applicationId and variants. */
export function parseModule(build) {
  const text = stripComments(build || '');
  const isApp = /com\.android\.application|android[.-]application\b|androidApplication/.test(text);
  const appId = text.match(/\bapplicationId\s*=?\s*["']([^"']+)["']/)?.[1] || text.match(/\bnamespace\s*=?\s*["']([^"']+)["']/)?.[1] || null;
  const types = [...new Set(['debug', 'release', ...childNames(block(text, 'buildTypes'))])];
  const flavors = childNames(block(text, 'productFlavors'));
  const variants = flavors.length ? flavors.flatMap((f) => types.map((t) => `${f}${cap(t)}`)) : types;
  return { isApp, appId, variants };
}

/** The applicationId an Expo app gets: expo.android.package of app.json. */
function expoPackage(dir) {
  try {
    return JSON.parse(read(path.join(dir, 'app.json')) || '{}')?.expo?.android?.package || null;
  } catch {
    return null;
  }
}

function isExpo(dir) {
  try {
    const pkg = JSON.parse(read(path.join(dir, 'package.json')) || '{}');
    return Boolean(pkg.dependencies?.expo || pkg.devDependencies?.expo);
  } catch {
    return false;
  }
}

/** A Gradle project in `dir` (relative to root ""), or null. */
function gradleProject(root, dir) {
  const abs = path.join(root, dir);
  const settings = firstFile(abs, SETTINGS);
  if (!settings) return null;
  const includes = parseIncludes(read(settings) || '');
  const modules = (includes.length ? includes : [':app']).map((name) => {
    const build = firstFile(path.join(abs, ...name.split(':').filter(Boolean)), BUILD);
    return { name, ...parseModule(build ? read(build) : '') };
  }).filter((m) => m.isApp);
  return { kind: 'gradle', dir, gradlew: existsSync(path.join(abs, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew')), modules };
}

/**
 * The Android projects of `root`: [{ id, kind: 'gradle' | 'expo', dir, name, modules: [{ name, appId, variants }], expo }].
 * An Expo app with android/ is a Gradle project that also runs through Expo.
 */
export function findProjects(root) {
  const projects = [];
  const expo = isExpo(root);
  for (const dir of ['', 'android']) {
    const project = gradleProject(root, dir);
    if (!project || !project.modules.length) continue;
    const appId = expo ? expoPackage(root) : null;
    projects.push({
      ...project,
      id: dir || '.',
      name: dir ? `${path.basename(root)}/${dir}` : path.basename(root),
      expo,
      modules: project.modules.map((m) => ({ ...m, appId: m.appId || appId })),
    });
  }
  if (expo && !projects.length) {
    projects.push({ kind: 'expo', id: 'expo', dir: '', name: path.basename(root), expo: true, gradlew: false, modules: [{ name: ':app', appId: expoPackage(root), variants: ['debug', 'release'] }] });
  }
  return projects;
}

/** Gradle task names for a module and variant: :app + assemble + FreeDebug. */
export function gradleTask(module, verb, variant) {
  const prefix = module === ':' ? '' : module;
  return `${prefix}:${verb}${cap(variant)}`;
}
