import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { checkProjectFolder, ensureProjectsRoot, joinInside } from '../src/utils/safePath.ts';
import { ALL, login, makeProject, projectDir, start, stop, writePdf, type Client } from './helpers.ts';

let senior: Client, admin: Client, projectId: string;
const root = path.dirname(projectDir);
beforeAll(async () => {
  await start();
  [senior, admin] = [await login('senior', 'ARCHITECT'), await login('admin', 'ADMIN')];
  projectId = await makeProject([[senior, ALL]]);
  fs.mkdirSync(path.join(root, 'P001-secret'));
  fs.writeFileSync(path.join(root, 'P001-secret', 'x.pdf'), '%PDF-1.4');
  fs.symlinkSync(path.join(root, 'P001-secret'), path.join(projectDir, 'shortcut'), 'junction');
  fs.writeFileSync(path.join(projectDir, 'fake.pdf'), 'not a pdf');
  fs.writeFileSync(path.join(projectDir, 'plan.dwg'), 'dwg');
  writePdf('good.pdf');
});
afterAll(stop);

test.each(['..', '..\\P001-secret', '../P001-secret/x.pdf', 'a\\..\\..\\P001-secret', 'C:\\Windows', '\\\\server\\share', '/etc', '\\Windows', 'good.pdf:stream', 'a\0b', 'shortcut', 'shortcut\\x.pdf'])(
  'the path %j outside the project folder is rejected', async (p) => {
    const q = `projectId=${projectId}&path=${encodeURIComponent(p)}`;
    await senior.send('get', `/files?${q}`, undefined, 403);
    await senior.send('get', `/files/preview?${q}`, undefined, 403);
  },
);

test('files inside the folder can be listed and only PDFs can be viewed', async () => {
  const { entries } = await senior.send('get', `/files?projectId=${projectId}`, undefined, 200);
  expect(entries.map((e: any) => e.name)).toEqual(['fake.pdf', 'good.pdf', 'plan.dwg']);
  const view = (p: string) => senior.agent.get(`/api/files/preview?projectId=${projectId}&path=${p}`);
  await view('good.pdf').expect(200).expect('content-type', /pdf/);
  await view('good.pdf').set('Range', 'bytes=0-9').expect(206);
  await view('fake.pdf').expect(400);
  await view('plan.dwg').expect(400);
  await view('missing.pdf').expect(404);
});

describe('project folder rules', () => {
  test('UNC paths inside an allowed root are accepted, everything else is rejected', () => {
    const roots = ['\\\\srv\\projects'];
    expect(checkProjectFolder('\\\\srv\\projects\\P001\\', roots, false)).toBe('\\\\srv\\projects\\P001');
    for (const bad of ['Z:\\P001', '\\\\srv\\projects', '\\\\srv\\projects-old\\P1', '\\\\other\\projects\\P1', '\\\\?\\C:\\x', 'P001']) {
      expect(() => checkProjectFolder(bad, roots, false), bad).toThrow();
    }
    // A root below the share: ".." must not reach a neighbouring folder.
    expect(() => checkProjectFolder('\\\\srv\\share\\projects\\..\\hr', ['\\\\srv\\share\\projects'], false)).toThrow();
  });
  test('UNC project folders are protected against leaving', () => {
    expect(joinInside('\\\\srv\\projects\\P001', 'a\\b.pdf')).toBe('\\\\srv\\projects\\P001\\a\\b.pdf');
    expect(() => joinInside('\\\\srv\\projects\\P001', '..\\P0011\\x')).toThrow();
  });
});

const dirs = (...parts: string[]) => fs.readdirSync(path.join(root, ...parts)).sort();
const auditorium = { category: 'GOVERNMENT', year: 2026, serial: '72', name: 'AUDITORIUM, Lakhanwala', buildingName: 'AUDITORIUM BUILDING', metadata: {} };

test('a new project gets the DPR and GFC folders of the studio', async () => {
  fs.mkdirSync(path.join(root, 'government projects', '2026', '71 Old project'), { recursive: true });
  fs.writeFileSync(path.join(root, 'government projects', '2026', '71 Old project', 'keep.dwg'), 'original');
  const options = await admin.send('get', '/projects/new-options?category=GOVERNMENT&year=2026', undefined, 200);
  expect(options.serial).toBe('72');

  const project = await admin.send('post', '/projects', auditorium, 201);
  const own = ['government projects', '2026', '72 AUDITORIUM, Lakhanwala'];
  expect(project.code).toBe('G72_2026');
  expect(project.folderPath).toBe(path.join(root, ...own));
  expect(dirs(...own)).toEqual(['01 DPR', '02 GFC']);
  expect(dirs(...own, '01 DPR')).toEqual(['01 LOGS', '02 DOCUMENTS', '03 PRESENTATION', '04 ESTIMATE', '05 SITE PLAN AND MISCELLANOUS', '06 AUDITORIUM BUILDING', '07 ISSUED DRAWINGS']);
  expect(dirs(...own, '02 GFC')).toEqual(['01 LOGS', '02 DOCUMENTS', '03 QUANTITY ANALYSIS', '04 SITE PLAN AND MISCELLANOUS', '05 AUDITORIUM BUILDING', '06 ISSUED DRAWINGS', '07 3D WORK', '08 PRESENTATION']);
  expect(fs.readFileSync(path.join(root, 'government projects', '2026', '71 Old project', 'keep.dwg'), 'utf8')).toBe('original');

  // The kind and the year folder are made when they do not exist yet, and numbers start at 01 in each.
  expect((await senior.send('get', '/projects/new-options?category=RESIDENTIAL&year=2027', undefined, 200)).serial).toBe('01');
  await senior.send('post', '/projects', { ...auditorium, category: 'RESIDENTIAL', year: 2027, serial: '01', name: 'Villa' }, 201);
  expect(dirs('residential projects', '2027')).toEqual(['01 Villa']);
});

test('a new project never touches an existing folder and leaves nothing behind when it fails', async () => {
  const year = ['government projects', '2026'];
  const before = dirs(...year);
  await admin.send('post', '/projects', auditorium, 409); // same folder
  await admin.send('post', '/projects', { ...auditorium, name: 'Other' }, 409); // same number
  await admin.send('post', '/projects', { ...auditorium, serial: '0' }, 400);
  for (const name of ['..', '..\\..\\out', 'a/b', 'C:x', 'bad?', 'dot.']) {
    await admin.send('post', '/projects', { ...auditorium, serial: '81', name }, 400);
    await admin.send('post', '/projects', { ...auditorium, serial: '81', buildingName: name }, 400);
  }
  expect(dirs(...year)).toEqual(before);
  const same = { ...auditorium, serial: '90', name: 'Race' };
  const both = await Promise.all([admin.send('post', '/projects', same), senior.send('post', '/projects', same)]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(dirs(...year, '90 Race')).toEqual(['01 DPR', '02 GFC']);
});

test('an existing folder can be linked, and the folder settings are checked', async () => {
  fs.mkdirSync(path.join(root, 'P050', 'CAD'), { recursive: true });
  const data = { code: 'P050', name: 'Linked', metadata: {}, folderPath: path.join(root, 'P050') };
  await senior.send('post', '/projects/link', data, 201);
  expect(dirs('P050')).toEqual(['CAD']);
  await senior.send('post', '/projects/link', data, 409);
  await senior.send('post', '/projects/link', { ...data, code: 'P051', folderPath: 'C:\\Windows' }, 400);
  const settings = await admin.send('get', '/settings', undefined, 200);
  await admin.send('put', '/settings', { ...settings, folderTemplate: ['..\\bad'] }, 400);
  await admin.send('put', '/settings', { ...settings, categoryFolders: { ...settings.categoryFolders, GOVERNMENT: '..' } }, 400);
  await (await login('junior', 'DRAFTSMAN')).send('post', '/projects', auditorium, 403);
});

test('the location of new projects can be changed in the settings', async () => {
  const settings = await admin.send('get', '/settings', undefined, 200);
  const office = path.join(root, '..', 'office');
  for (const bad of ['projects', 'C:', '\\\\server', path.join(root, 'does-not-exist')]) await admin.send('put', '/settings', { ...settings, projectsRoot: bad }, 400);
  await senior.send('put', '/settings', { ...settings, projectsRoot: root }, 403);
  fs.mkdirSync(office);
  await admin.send('put', '/settings', { ...settings, projectsRoot: office }, 200);
  const project = await admin.send('post', '/projects', { ...auditorium, serial: '95', name: 'Office' }, 201);
  expect(project.folderPath).toBe(path.join(office, 'government projects', '2026', '95 Office'));
  await admin.send('get', `/files?projectId=${projectId}`, undefined, 200); // older projects keep working
});

test('a projects folder that cannot be opened is explained, and never made on Windows', async () => {
  const missing = path.join(root, 'no-such-root');
  await expect(ensureProjectsRoot(root, true)).resolves.toBeUndefined();
  await expect(ensureProjectsRoot('\\\\Server007\\d\\projects', true, true)).rejects.toMatchObject({ status: 503, message: expect.stringContaining('Linux web server') });
  await expect(ensureProjectsRoot('C:\\dev\\files', true, true)).rejects.toMatchObject({ status: 503, message: expect.stringContaining('Linux web server') });
  await expect(ensureProjectsRoot(missing, true, false)).rejects.toMatchObject({ status: 503, message: expect.stringContaining('FILE_ROOTS') });
  expect(fs.existsSync(missing)).toBe(false);
});
