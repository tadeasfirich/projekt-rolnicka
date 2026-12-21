// Spuštění: node tests/logic.test.mjs  (z kořene repozitáře)
import { readFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { encrypt, decrypt, sameSentence } from '../js/caesar.js';
import { buildClass, route, variantOf, splitWord, normalizeStations, fieldsOf, checkAnswers, shuffled, fieldHidden, sampleAnswers, parseNumber } from '../js/game.js';

const cil = JSON.parse(readFileSync(new URL('../data/cil.json', import.meta.url)));
const stations = normalizeStations(JSON.parse(readFileSync(new URL('../data/stanoviste.json', import.meta.url))));
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok  ', name); };

t('Caesar: příklad VWDUW → START', () => {
  assert.equal(decrypt('VWDUW', 3), 'START');
  assert.equal(encrypt('START', 3), 'VWDUW');
});
t('Caesar: třída 1', () => {
  const c = buildClass(cil, '1');
  assert.equal(c.cipherWords.join(' '), 'FREIRE PRXN AN ARWMNMFV GERFAV MNUENQL');
  assert.equal(c.cipherWords.map((w) => decrypt(w, 13)).join(' '), cil.classes['1'].sentence);
});
t('Caesar: třída 2 (klíč 12 – první skřítek přichází 12. prosince)', () => {
  const c = buildClass(cil, '2');
  assert.equal(c.shift, 12);
  assert.equal(c.cipherWords.join(' '), 'EQDHQD VQ H WQDU G EOTAPG');
  assert.equal(c.cipherWords.map((w) => decrypt(w, 12)).join(' '), cil.classes['2'].sentence);
});
t('Caesar: diakritika ve větě', () => {
  assert.equal(encrypt('Třešni', 13), encrypt('TRESNI', 13));
  assert.ok(sameSentence('  server  čeká na nejzazší třešni zahrady ', 'SERVER CEKA NA NEJZAZSI TRESNI ZAHRADY'));
  assert.ok(!sameSentence('SERVER NA CEKA', 'SERVER CEKA NA'));
});
t('Rotace týmu 4', () => {
  const ids = stations.map((s) => s.id);
  assert.deepEqual(ids, ['poleno', 'kocka', 'medvedi', 'chlapici', 'mouka', 'rejnok']);
  assert.deepEqual(route(4, ids), ['chlapici', 'mouka', 'rejnok', 'poleno', 'kocka', 'medvedi']);
  assert.deepEqual(route(1, ids), ['poleno', 'kocka', 'medvedi', 'chlapici', 'mouka', 'rejnok']);
  const firsts = [1, 2, 3, 4, 5, 6].map((x) => route(x, ids)[0]);
  assert.equal(new Set(firsts).size, 6);
});
t('Dílky: rovnoměrně, krátké slovo rozprostřeně', () => {
  assert.deepEqual(splitWord('ARWMNMFV'), ['A', 'R', 'WM', 'N', 'M', 'FV']);
  assert.equal(splitWord('ARWMNMFV').join(''), 'ARWMNMFV');
  assert.deepEqual(splitWord('A'), ['', '', '', '', '', 'A']);
  assert.equal(splitWord('OJ').filter(Boolean).length, 2);
});
t('Jedna sada otázek, žádné volné odpovědi', () => {
  for (const st of stations) for (const tr of ['1', '2']) {
    const fa = fieldsOf(st, 'A', tr), fb = fieldsOf(st, 'B', tr);
    assert.deepEqual(fa, fb, st.id);
    assert.ok(!fa.some((f) => f.kind === 'free'), `${st.id} má volnou odpověď`);
  }
});
t('Kontrola odpovědí na stanovištích', () => {
  const by = Object.fromEntries(stations.map((s) => [s.id, s]));
  // Katalánsko: tvrzení + otázka na caganera (výběr)
  let f = fieldsOf(by.poleno, 'A', '1');
  assert.deepEqual(f.map((x) => x.kind), ['parts', 'choice']);
  assert.equal(checkAnswers(f, { part: 1, f0: 0 }).ok, true);
  assert.deepEqual(checkAnswers(f, { part: 3, f0: 0 }).wrong, ['part']);
  assert.deepEqual(checkAnswers(f, { part: 1, f0: 1 }).wrong, ['f0']);
  assert.deepEqual(checkAnswers(f, { part: 1 }).missing, ['f0']);
  // Rejnok: tvrzení + slepá mapa Evropy (Island)
  f = fieldsOf(by.rejnok, 'A', '1');
  assert.deepEqual(f.map((x) => x.kind), ['parts', 'map']);
  assert.equal(f[1].map, 'evropa');
  assert.equal(checkAnswers(f, { part: 3, f0: { nearest: 'Island', x: 1, y: 1 } }).ok, true);
  assert.deepEqual(checkAnswers(f, { part: 3, f0: { nearest: 'jinde', x: 1, y: 1 } }).wrong, ['f0']);
  assert.deepEqual(checkAnswers(f, { part: 1, f0: { nearest: 'Island', x: 1, y: 1 } }).wrong, ['part']);
  f = fieldsOf(by.medvedi, 'A', '1');
  assert.equal(f.length, 1);
  assert.equal(checkAnswers(f, { f0: 'v Rumunsku' }).ok, true);
  assert.deepEqual(checkAnswers(f, { f0: 'Polsko' }).wrong, ['f0']);
  // Island: kdo chodí 22. 12. – stačí i jen „Čichač“
  f = fieldsOf(by.chlapici, 'A', '1');
  for (const name of ['Gáttaþefur', 'Čichač u dveří', 'čichač', 'Door Sniffer']) assert.equal(checkAnswers(f, { f0: name, f1: 0, key: '13' }).ok, true, name);
  for (const name of ['Stúfur', 'Prásk dveřmi', 'Hurðaskellir', 'Door Slammer']) assert.deepEqual(checkAnswers(f, { f0: name, f1: 0, key: '13' }).wrong, ['f0'], name);
  for (const n13 of ['13', ' 13. ', '13 skřítků', 'třináct']) assert.equal(checkAnswers(f, { f0: 'čichač', f1: 0, key: n13 }).ok, true, n13);
  assert.equal(f.find((x) => x.key === 'key').correct, 13);
  assert.equal(fieldsOf(by.chlapici, 'A', '2').find((x) => x.key === 'key').correct, 12);
  // kočka: dvě výběrové otázky
  f = fieldsOf(by.kocka, 'A', '1');
  assert.equal(checkAnswers(f, { f0: 0, f1: 0 }).ok, true);
  assert.ok(!f.some((x) => x.key === 'key'));
  // moučná válka: mapa až po správném městě, špendlík u Ibi
  f = fieldsOf(by.mouka, 'A', '1');
  assert.equal(fieldHidden(f[1], f, { f0: 0 }), true);
  assert.equal(fieldHidden(f[1], f, { f0: 1 }), false);
  assert.equal(checkAnswers(f, { f0: 1, f1: { nearest: 'Ibi', x: 1, y: 1 } }).ok, true);
  assert.deepEqual(checkAnswers(f, { f0: 1, f1: { nearest: 'Alicante', x: 1, y: 1 } }).wrong, ['f1']);
  assert.deepEqual(checkAnswers(f, { f0: 1 }).missing, ['f1']);
  for (const st of stations) for (const tr of ['1', '2']) {
    const ff = fieldsOf(st, 'A', tr);
    assert.equal(checkAnswers(ff, sampleAnswers(ff)).ok, true, `${st.id} ${tr}`);
    assert.equal(checkAnswers(ff, sampleAnswers(ff, { wrong: true })).ok, false, `${st.id} ${tr} špatně`);
  }
});
t('Číslo i se slovem nebo datem', () => {
  for (const x of ['12', '12.', '12. prosince', '12. 12.', 'dvanáctého', 'dvanáct']) assert.equal(parseNumber(x), 12, x);
  assert.ok(Number.isNaN(parseNumber('nevím')));
  assert.equal(parseNumber('tři'), 3);
});
t('Každé stanoviště má omyl k reflexi; stanoviště s internetem mají písemnou stopu', () => {
  for (const st of stations) for (const k of ['typ', 'hlaska', 'tvrdila', 'pravda']) assert.ok(st.omyl?.[k], `${st.id} omyl.${k}`);
  for (const id of ['medvedi', 'mouka']) assert.ok(stations.find((s) => s.id === id).stopa, id);
});
t('Service worker ukládá jen soubory, které existují', () => {
  const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const files = [...src.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const f of files) assert.ok(existsSync(new URL('../' + f, import.meta.url)), f);
});
t('Zamíchání slov na projektoru se liší od pořadí a je stálé', () => {
  const w = ['SERVER', 'JE', 'V', 'KERI', 'U', 'SCHODU'];
  const a = shuffled(w, 'hra-1'), b = shuffled(w, 'hra-1');
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, w);
  assert.deepEqual([...a].sort(), [...w].sort());
});
console.log(`\n${n} testů prošlo`);
