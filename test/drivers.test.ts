import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseCsv } from '../src/drivers/csv.ts';
import { readDriverCsv } from '../src/drivers/livetime.ts';
import { mergeProfiles, parseRoster, recordHeat, setActive, MAX_DRIVERS } from '../src/drivers/roster.ts';
import { cleanEntries } from '../src/server/race.ts';
// @ts-ignore — plain JS module shared with the browser
import { displayName } from '../public/client.js';

const example = await readFile(new URL('./fixtures/drivers-example.csv', import.meta.url), 'utf8');
const csv = (...lines: string[]) => ['RegistrationNumber,FirstName,LastName,NickName,ClassName', ...lines].join('\n');
const load = (text: string, current = [] as any[]) => mergeProfiles(current, readDriverCsv(text).profiles);

test('CSV: quotes, commas and line breaks inside quotes, CRLF and a BOM', () => {
  const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n\r\nlast,"",\r\n');
  assert.deepEqual(rows.map((r) => r.cells), [['a', 'b'], ['x, y', 'say "hi"\nthere'], ['last', '', '']]);
  assert.equal(rows[2].line, 5);
  assert.throws(() => parseCsv('a\n"open'), /never closed/);
  assert.throws(() => parseCsv('a\n1\n2\n3', { maxRows: 2 }), /more than 2 rows/);
  assert.throws(() => parseCsv(',,,', { maxColumns: 2 }), /too many columns/);
});

test('only racing fields are read: no contact or personal details', () => {
  const { profiles, problems } = readDriverCsv(example);
  assert.equal(profiles.length, 6);
  assert.deepEqual(problems, []);
  assert.deepEqual(profiles[0], { reg: 'EX-00001', firstName: 'Ada', lastName: 'Example', nickname: 'ada', className: 'Prototype', color: '#E9335E', color2: null, country: 'Portugal' });
  assert.doesNotMatch(JSON.stringify(load(example).drivers), /@|555|Nowhere|1990|Sampletown/);
});

test('screen names: "First L. (Nickname)", unique, never the registration number', () => {
  const d = load(csv('1,Sam,Carter,sc,A', '2,Sam,Cole,sc,A', '3,Sam,Cole,sc,A', '4,Indy,P,,A', '5,,,Solo,A')).drivers;
  assert.deepEqual(d.map((x) => x.label), ['Sam C. (sc)', 'Sam Cole (sc)', 'Sam Cole (sc) 2', 'Indy P.', 'Solo']);
});

test('the big screen keeps the nickname whole', () => {
  assert.equal(displayName('Sam B. (batpad)'), 'Sam B. (batpad)');
  assert.equal(displayName('Sam C. (the flash) 2'), 'Sam C. (the flash) 2');
  assert.equal(displayName('Mary Ann Smith'), 'Mary Ann S.');
});

test('bad rows are reported by line, never by content; a file without the column is refused', () => {
  const r = readDriverCsv(csv(',Ghost,X,,A', '7,,,,A', `${'9'.repeat(65)},Long,Id,,A`, '8,Ok,Y,,A'));
  assert.equal(r.profiles.length, 1);
  assert.equal(r.problems.length, 3);
  assert.doesNotMatch(r.problems.join(), /Ghost|Long/);
  assert.throws(() => readDriverCsv('Name,Car\na,b'), /no RegistrationNumber/);
  assert.throws(() => readDriverCsv('RegistrationNumber;FirstName\n1;a'), /semicolons/);
});

test('hostile text is inert: control characters, direction overrides, odd colours and ids', () => {
  const text = 'RegistrationNumber,FirstName,PrimaryColor,__proto__\n__proto__,"a‮b\u0007c",red;background:url(x),1\nconstructor,d,#123456,2';
  const { drivers } = load(text);
  assert.deepEqual(drivers.map((d) => [d.reg, d.firstName, d.color]), [['__proto__', 'a b c', null], ['constructor', 'd', '#123456']]);
});

test('importing again adds and updates, keeps turns, never removes', () => {
  const first = load(csv('1,Ana,A,,Stock', '2,Bia,B,,Stock'));
  assert.equal(first.added, 2);
  recordHeat(first.drivers, [{ driverId: '1', className: 'Stock' }], 1000);
  setActive(first.drivers, '2', false);
  const again = load(csv('1,Ana,A,speedy,Stock', '1,Ana,A,speedy,Mod'), first.drivers);
  assert.deepEqual([again.added, again.updated, again.unchanged], [0, 1, 0]);
  assert.equal(again.drivers.length, 2);
  const [ana, bia] = again.drivers;
  assert.equal(ana.label, 'Ana A. (speedy)');
  assert.deepEqual(ana.classes.map((c) => [c.name, c.races]), [['Stock', 1], ['Mod', 0]]);
  assert.equal(bia.active, false);
});

test('a late arrival starts level with their class, and so does a driver who sat out', () => {
  const d = load(csv('1,Ana,A,,Stock', '2,Bia,B,,Stock', '3,Cal,C,,Mod')).drivers;
  setActive(d, '2', false);
  for (let i = 0; i < 3; i++) recordHeat(d, [{ driverId: '1', className: 'Stock' }], i);
  const late = load(csv('4,Dee,D,,Stock', '5,Eli,E,,Mod'), d).drivers;
  assert.equal(late[3].classes[0].turns, 3);
  assert.equal(late[3].classes[0].races, 0);
  assert.equal(late[4].classes[0].turns, 0);     // Mod hasn't raced: not Stock's count
  setActive(late, '2', true);
  assert.equal(late[1].classes[0].turns, 3);
});

test('turns are counted by id only', () => {
  const d = load(csv('1,Ana,A,,Stock')).drivers;
  assert.equal(recordHeat(d, [{}, { driverId: 'nobody' }], 1), 0);
  assert.equal(d[0].classes[0].turns, 0);
});

test('the roster is capped, and a stored file is checked', () => {
  const many = load(csv(...Array.from({ length: MAX_DRIVERS + 2 }, (_, i) => `${i},N${i},L,,A`)));
  assert.equal(many.drivers.length, MAX_DRIVERS);
  assert.match(many.problems.join(), /2 row\(s\) skipped/);
  const back = parseRoster(JSON.stringify({ importedAt: 5, drivers: [{ reg: '1', label: 'A', classes: [{ name: 'x', turns: -4 }], email: 'a@example.com' }, { reg: '2' }] }));
  assert.equal(back.drivers.length, 1);
  assert.equal(back.drivers[0].classes[0].turns, 0);
  assert.equal('email' in back.drivers[0], false);
  assert.throws(() => parseRoster('{}'), /not a roster/);
});

test('heat entries from a client keep only known fields, and a driver only once', () => {
  assert.deepEqual(cleanEntries([{ carId: 1, driver: ' Ana ', driverId: { x: 1 }, email: 'a@example.com' }]), [{ carId: '1', driver: 'Ana' }]);
  assert.throws(() => cleanEntries([{ carId: '1', driver: 'A', driverId: '9' }, { carId: '2', driver: 'A', driverId: '9' }]), /two cars/);
});
