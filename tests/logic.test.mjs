// Spuštění: node tests/logic.test.mjs  (z kořene repozitáře)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { encrypt, decrypt, sameSentence } from '../js/caesar.js';
import { buildClass, route, variantOf, splitWord, normalizeStations, fieldsOf, checkAnswers, shuffled, fieldHidden, sampleAnswers } from '../js/game.js';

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
t('Caesar: třída 2', () => {
  const c = buildClass(cil, '2');
  assert.equal(c.cipherWords.join(' '), 'XJWAJW OJ A PJWN Z XHMTIZ');
  assert.equal(c.cipherWords.map((w) => decrypt(w, 5)).join(' '), cil.classes['2'].sentence);
});
t('Caesar: diakritika ve větě', () => {
  assert.equal(encrypt('Třešni', 13), encrypt('TRESNI', 13));
  assert.ok(sameSentence('  server  čeká na nejzazší třešni zahrady ', 'SERVER CEKA NA NEJZAZSI TRESNI ZAHRADY'));
  assert.ok(!sameSentence('SERVER NA CEKA', 'SERVER CEKA NA'));
});
t('Rotace týmu 4 (varianta B)', () => {
  const ids = stations.map((s) => s.id);
  assert.deepEqual(route(4, ids), ['chlapici', 'mouka', 'rejnok', 'poleno', 'krampus', 'medvedi']);
  assert.equal(variantOf(4), 'B');
  assert.deepEqual(route(1, ids), ['poleno', 'krampus', 'medvedi', 'chlapici', 'mouka', 'rejnok']);
  assert.deepEqual(route(6, ids), ['rejnok', 'poleno', 'krampus', 'medvedi', 'chlapici', 'mouka']);
  const firsts = [1, 2, 3, 4, 5, 6].map((x) => route(x, ids)[0]);
  assert.equal(new Set(firsts).size, 6);
});
t('Dílky: rovnoměrně, krátké slovo rozprostřeně', () => {
  assert.deepEqual(splitWord('ARWMNMFV'), ['A', 'R', 'WM', 'N', 'M', 'FV']);
  assert.equal(splitWord('ARWMNMFV').join(''), 'ARWMNMFV');
  assert.deepEqual(splitWord('A'), ['', '', '', '', '', 'A']);
  assert.equal(splitWord('OJ').filter(Boolean).length, 2);
});
t('Varianta B má skutečný obsah (žádné „stejné jako A“)', () => {
  for (const s of stations) for (const v of Object.values(s.variants)) for (const val of Object.values(v)) assert.notEqual(typeof val === 'string' && /stejn/i.test(val), true, s.id);
});
t('Kontrola odpovědí: tvrzení, klíčová slova, klíč', () => {
  const by = Object.fromEntries(stations.map((s) => [s.id, s]));
  let f = fieldsOf(by.poleno, 'A', '1');
  assert.equal(checkAnswers(f, { part: 1, fix: 'krmí ho dekou' }).ok, true);
  assert.deepEqual(checkAnswers(f, { part: 3, fix: 'krmí ho dekou' }).wrong, ['part']);
  assert.deepEqual(checkAnswers(f, { part: 1, fix: 'krmí' }).missing, ['fix']);
  f = fieldsOf(by.medvedi, 'A', '1');
  assert.equal(checkAnswers(f, { f0: 'v Rumunsku', f1: 'zahánějí zlo' }).ok, true);
  assert.deepEqual(checkAnswers(f, { f0: 'Polsko', f1: 'zahánějí zlo' }).wrong, ['f0']);
  // Island A, třída 1: počet chlapíků je zároveň klíčová otázka (jen jedno pole)
  f = fieldsOf(by.chlapici, 'A', '1');
  assert.equal(f.filter((x) => x.kind === 'number').length, 1);
  assert.ok(f.find((x) => x.kind === 'number').isKey);
  assert.equal(checkAnswers(f, { f0: '13', f1: 'shnilou bramboru', f2: 0, f3: 'Mají víc chlapíků.' }).ok, true);
  assert.deepEqual(checkAnswers(f, { f0: '12', f1: 'bramboru', f2: 0, f3: 'Mají víc chlapíků.' }).wrong, ['f0']);
  // Island A, třída 2: stejné číslo, ale není klíčové
  assert.ok(!fieldsOf(by.chlapici, 'A', '2').some((x) => x.isKey));
  // Island B: kdo chodí 22. 12. a co dělá (to se ukáže až po správném jménu)
  f = fieldsOf(by.chlapici, 'B', '1');
  assert.ok(f.some((x) => x.key === 'key'));
  assert.equal(checkAnswers(f, { f0: 'Gáttaþefur', f1: 'čmuchá vůni pečení', f2: 0, f3: 'Mají víc chlapíků.', key: '13' }).ok, true);
  assert.equal(fieldHidden(f[1], f, { f0: 'Stúfur' }), true);
  assert.equal(fieldHidden(f[1], f, { f0: 'Gattathefur' }), false);
  assert.deepEqual(checkAnswers(f, { f0: 'Stúfur', f2: 0, f3: 'Mají víc chlapíků.', key: '13' }).wrong, ['f0']);
  assert.ok(fieldsOf(by.krampus, 'B', '2').some((x) => x.key === 'key'));
  // Medvědi B: název zvyku až po zemi
  f = fieldsOf(by.medvedi, 'B', '1');
  assert.equal(fieldHidden(f[1], f, {}), true);
  assert.equal(checkAnswers(f, { f0: 'Rumunsko', f1: 'Ursul', f2: 'o Vánocích', f3: 'umřou a ožijí' }).ok, true);
  // Moučná válka: varianta A má datum, B ne
  assert.ok(fieldsOf(by.mouka, 'A', '1').some((x) => x.keywords?.includes('28')));
  assert.ok(!fieldsOf(by.mouka, 'B', '1').some((x) => x.keywords?.includes('28')));
  assert.equal(checkAnswers(fieldsOf(by.mouka, 'A', '1'), { f0: 1, f1: '28. prosince', f2: 'Převezmou město.' }).ok, true);
  // každá varianta jde vyplnit vzorovou odpovědí (testovací režim)
  for (const st of stations) for (const v of ['A', 'B']) for (const tr of ['1', '2']) {
    const ff = fieldsOf(st, v, tr);
    assert.equal(checkAnswers(ff, sampleAnswers(ff)).ok, true, `${st.id} ${v} ${tr}`);
    assert.equal(checkAnswers(ff, sampleAnswers(ff, { wrong: true })).ok, false, `${st.id} ${v} ${tr} špatně`);
  }
});
t('Zamíchání slov na projektoru se liší od pořadí a je stálé', () => {
  const w = ['SERVER', 'JE', 'V', 'KERI', 'U', 'SCHODU'];
  const a = shuffled(w, 'hra-1'), b = shuffled(w, 'hra-1');
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, w);
  assert.deepEqual([...a].sort(), [...w].sort());
});
console.log(`\n${n} testů prošlo`);
