# Mise ROLNIČKA – vánoční bojovka po škole

Webová aplikace (PWA) pro vánoční QR bojovku 7. ročníku. Šest týmů s tablety obchází šest stanovišť, opravuje chyby v paměti umělé inteligence ROLNIČKA a sbírá dílky zašifrovaného slova. Na konci třída rozluští větu Caesarovou šifrou a najde poklad.

- **Tablet týmu:** <https://tadeasfirich.github.io/projekt-rolnicka/>
- **Centrála učitele (notebook + projektor, mobil):** <https://tadeasfirich.github.io/projekt-rolnicka/centrala.html>
- **Plakáty stanovišť k tisku (6× A4, s QR kódem):** <https://tadeasfirich.github.io/projekt-rolnicka/plakaty.html>
- **Jen QR kódy (A4):** <https://tadeasfirich.github.io/projekt-rolnicka/qr.html>

- **Testovací režim (bez SharePointu):** <https://tadeasfirich.github.io/projekt-rolnicka/?test=1> a <https://tadeasfirich.github.io/projekt-rolnicka/centrala.html?test=1>

Hra běží celá v tabletu (IndexedDB). Stránka se vždy otevírá z paměti tabletu a na síť nečeká; funguje i skener QR. **Po změně souborů zvyšte `VERSION` v `sw.js`**, tablety pak novou verzi převezmou při druhém otevření (texty v `data/*.json` a `js/config.js` i bez zvýšení). **Podmínka: tablet hru aspoň jednou otevřel s internetem.** SharePoint slouží jen jako spojka: přes něj jdou svolání, rozšifrování a záchranné karty z centrály a do něj se ukládají odpovědi. Když SharePoint nebo Wi-Fi vypadne, hraje se dál.

---

## 0. Testovací režim – vyzkoušení bez backendu

Otevřete `…/projekt-rolnicka/?test=1` (na mobilu i na počítači) a zadejte kód testovacího režimu (`TEST_CODE` v `js/config.js`). Kód platí 12 hodin v daném prohlížeči. Bez `?test=1` v adrese běží aplikace vždy ostře, testovací režim si nic nepamatuje. Nahoře je čárkovaná lišta **Testovací režim** s PINem a tlačítkem **Testovací panel**. Testovací data jsou oddělená od ostré hry a zůstávají jen v tomto prohlížeči; Microsoft ani SharePoint se nevolají.

V testovacím panelu:
- **Náhled úkolů** – libovolné stanoviště pro třídu 1 nebo 2 (tlačítko **Otevřít**). U úkolu jsou tlačítka **Vyplnit správně / Vyplnit špatně** a správné řešení; u moučné války se špendlík zapíchne ručně. Nic se neukládá do hry týmu.
- **Hra tohoto tabletu** – nastavení týmu bez PINu a **Naskenovat** u každého stanoviště (zkusíte i špatné pořadí).
- **Centrála a síť** – otevře centrálu v další kartě (`centrala.html?test=1`, PIN 2412), nebo rovnou **Svolat / Rozšifrovat** z tabletu. Zaškrtávátko **Simulovat výpadek sítě** – pilulka ukáže „Test bez sítě – čeká N“ a po vypnutí se fronta odešle.
- Nápověda se v testu ukáže po 5 s (jde přepnout na 60 s jako ve hře).
- **Vynulovat test** a **Ukončit testovací režim** (otevře adresu bez `?test=1`).

V testovací centrále je navíc **Příprava → Simulovat postup týmů** – posune týmy podle uplynulého času (vyrazili, dorazili, hotovo), ať jde zkusit přehled, svolání i tabule slov bez šesti tabletů.

---

## 1. Jednorázové nastavení (dnes večer)

### GitHub Pages
Repozitář → **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** → Save. Po minutě běží aplikace na adrese výše.

### Microsoft Entra ID (stejná registrace jako Inventura)
`js/config.js` používá clientId a tenantId aplikace Inventura. V Entra ID → **Registrace aplikací → Inventura → Ověřování → Jednostránková aplikace (SPA)** přidejte dvě adresy přesměrování:

```
https://tadeasfirich.github.io/projekt-rolnicka/
https://tadeasfirich.github.io/projekt-rolnicka/centrala.html
```

Oprávnění: delegované **Sites.ReadWrite.All** (už má Inventura). Jen pro tlačítko „Založit seznamy“ v centrále je potřeba ještě **Sites.Manage.All** – nebo založte seznamy ručně (níže).

### SharePoint
1. Web: v `js/config.js` je `sitePath: '/sites/Rolnicka'`. Založte tým/web „Rolnicka“, nebo přepište `sitePath` na existující web.
2. **Účty tabletů musí mít na webu právo „Upravovat“.** Na každém tabletu jiný školní účet bez správcovských práv (licence se SharePointem, bez vynucené změny hesla). Žáci se nepřihlašují; SharePoint u každého záznamu ukládá, kdo ho vytvořil, takže žákovský účet by tam zapsal jméno žáka. Učitelský účet z `teacherEmails` na tablet nepřihlašujte – tablet by pak nechtěl PIN. Sledování týmů nezávisí na účtech, ale na čísle týmu nastaveném v tabletu.
3. Seznamy: v centrále → **Příprava → Založit seznamy v SharePointu**. Nebo ručně (všechny sloupce „Jeden řádek textu“, pokud není uvedeno jinak):

**Rolnicka_Odpovedi** – `Trida`, `Hra`, `Tym` (číslo), `Stanoviste`, `Varianta`, `Spravne`, `Odpovedi` (více řádků, prostý text), `Dilek`, `Napoveda`, `Pokusy` (číslo), `Cas` (datum a čas)

**Rolnicka_Stav** – `Hra`, `Trida`, `Faze`, `Rozsifrovano`, `Start` (datum a čas), `Potvrzeni` (více řádků), `Poznamka` (více řádků), `SvolaniId`, `Zachrana` (více řádků)

Názvy sloupců pište přesně takto (bez diakritiky), SharePoint z nich dělá interní názvy. `SvolaniId` a `Zachrana` jsou navíc proti zadání: rozliší jednotlivá svolání a přenesou záchranné karty na tablety.

### PIN
`js/config.js` → `pin: '2412'`. Účty v `teacherEmails` (přihlášené v centrále) PIN nezadávají.

---

## 2. Ráno před hodinou

**Tablety (6×):**
1. V Chromu otevřete <https://tadeasfirich.github.io/projekt-rolnicka/>.
2. Dole ťukněte **Učitel – správa tabletu** → PIN → **Přihlásit tablet k SharePointu** → přihlaste školní účet tabletu.
3. Nabídka Chromu (⋮) → **Přidat na plochu / Nainstalovat aplikaci** (nepovinné, ale pak je aplikace přes celou obrazovku).
4. Ťukněte **Nastavit tablet (učitel)** → PIN → třída a číslo týmu → **Uložit a zamknout**.
   Nejdřív ale založte hru v centrále (krok níže), tablet se k ní pak připojí sám.
5. Vpravo nahoře musí svítit pilulka **Uloženo**. „Nepřihlášeno“ nebo „Bez sítě“ = hra pojede, ale svolání udělejte hlasem.

**Centrála (notebook u projektoru):**
1. Otevřete <https://tadeasfirich.github.io/projekt-rolnicka/centrala.html> a přihlaste se svým účtem.
2. **Příprava** → Třída 1 → **Nová hra – Třída 1**. Zkontrolujte větu, klíč a šifru.
3. Až týmy vyrazí: **Spustit odpočet hry** (jen informativní, ve 40. minutě hry centrála připomene „Čas svolat týmy?“).
4. Totéž můžete mít otevřené na mobilu – obě zařízení se synchronizují.

**Plakáty:** <https://tadeasfirich.github.io/projekt-rolnicka/plakaty.html> → Vytisknout (A4, 100 %, zapnout grafiku pozadí). Každý plakát má text o zvyku, fotky, QR kód a čtyřpísmenný záložní kód. Text plakátu upravíte v `data/stanoviste.json` v poli `poster`.

---

## 3. Během hry

| Co | Kde | Jak |
| --- | --- | --- |
| Svolat všechny | centrála nahoře | „Svolat všechny na základnu“ → potvrdit. Tablety do pár sekund ukážou „Zpět na základnu do IT učebny“ a zamknou se. Vedle tlačítka vidíte, kolik tabletů svolání potvrdilo. „Zrušit svolání“ je vrátí do hry, rozdělaný úkol zůstane. |
| Přehled | centrála → Přehled | Sloupec **Teď**: kde tým je („plní úkol“ na stanovišti, nebo „na cestě“ s cílem) a jak dlouho, čas běží živě. Plné kolečko hotovo a pod ním čas strávený na stanovišti, čárkované právě tam, šipka míří sem, prázdné čeká. Dole průměr na každém stanovišti. Řádek týmu otevře časy (dorazili, cesta, na stanovišti, pokusy, nápověda) a odpovědi. |
| Zaseknutý tým | centrála → Záchranná karta | Vyberte tým a stanoviště, položte otázku, „Odpověděli správně“. Bez sítě: na tabletu Učitel – správa tabletu – Záchranná karta. |
| Finále | centrála → Finále (na projektor) | 1 Návod s posuvnou abecedou, 2 Slova (z tabletů, nebo „Ukázat všechna slova“), 3 Klíč, 4 Věta → „Restart úspěšný“ a místo pokladu. |
| Nouzové rozšifrování | centrála nahoře | „Rozšifrovat šifru“ → tablety ukážou rozluštěné slovo bez pořadí, projektor zamíchaná slova. Žáci seřadí tablety a napíšou větu. |
| Reflexe | centrála → Reflexe (na projektor) | 1 Naše cesta (časy a pokusy celé třídy, bez pořadí týmů), 2 Proč se pletla (šest druhů omylu AI), 3 Kde to bylo uložené (vypínače serverů a „Zavolat server doopravdy“), 4 Co si beru (otázky). |
| Export pro reflexi | centrála → Přehled | „Exportovat odpovědi (CSV)“ – otevře se v Excelu, včetně sloupců Dorazili, Cesta_s a NaStanovisti_s (sekundy). |

**Sledování týmů:** tablet hlásí do SharePointu, kdy tým vyrazil ze základny a kdy otevřel stanoviště (sken QR nebo kód). Jdou do seznamu odpovědí jako řádky `_start` a `_prichod`, nové sloupce nejsou potřeba. Bez sítě se zařadí do fronty s časem tabletu, takže časy sedí i po výpadku.

**Průběh stanoviště:** přiběhnout, přečíst plakát, vyplnit, jít. Každé stanoviště má jednu sadu otázek pro všechny týmy, žádné volné odpovědi ani mini-akce. Po správné odpovědi tablet ukáže dílek kódu, připomene předání tabletu a pošle tým na další místo.

**Když nejde síť nebo SharePoint:** hra jede dál, odpovědi čekají ve frontě. Svolejte hlasem. Rozšifrování: na každém tabletu Učitel – správa tabletu → PIN → **Rozšifrovat tento tablet**. Centrála ukáže slova z `cil.json` i bez dat z tabletů. Tablet zaseknutý ve svolání odemknete tamtéž („Uvolnit tento tablet ze svolání“).

---

## 4. Mezi třídami (reset)

1. Centrála → **Příprava** → Třída 2 → **Nová hra – Třída 2**. Stará hra zůstane v SharePointu (Fáze „konec“), centrála začne od nuly s klíčem 12.
2. Tablety do pár sekund ukážou tlačítko **Nová hra (Třída 2) – přepnout tablet**. Ťukněte, zadejte PIN, číslo týmu je předvyplněné → **Uložit a zamknout**. Postup první třídy se v tabletu uloží do archivu.

---

## 5. Změna cíle na poslední chvíli

Upravte `data/cil.json` přímo na GitHubu (tužka → Commit changes). Za minutu to platí na všech zařízeních po obnovení stránky.

- `sentence` – věta VELKÝMI písmeny bez diakritiky, slova oddělená mezerou. **Počet slov = počet týmů** (6). Aplikace ji sama zašifruje a rozdělí na dílky.
- `shift` – klíč (posun). Musí odpovídat číslu, které tým najde na stanovišti (`keyQuestions` v `stanoviste.json`). Obě třídy ho najdou u skřítků: třída 1 počet skřítků (13), třída 2 den, kdy přichází první skřítek (12).
- `placeReveal` – věta, kterou ukáže projektor po úspěšném restartu.
- `teams` (nepovinné) – když má třída méně týmů než slov; centrála pak ukáže „slova bez týmu“.

Úkoly stanovišť jsou v `data/stanoviste.json` (pořadí v souboru = pořadí v kruhu rotace): Katalánsko, Vánoční kočka, Medvědi, 13 skřítků, moučná válka, rejnok. Typy polí: výběr (`options` + `correct`), klíčová slova (`keywords`), číslo (`number`) a mapa (`map` + `target`). Pole s `"after": 0` se ukáže až po správné odpovědi na pole 0 (mapa až po správném městě). Pole `omyl` je zdůvodnění chyby AI (tablet po splnění, centrála v Reflexi), `stopa` je písemná náhrada pro stanoviště, která potřebují internet: ukáže se s nápovědou, bez sítě hned. Možnosti výběru se zamíchají podle čísla týmu; `correct` je pořadí v JSONu. Text plakátů je v poli `poster`; fotky jsou jen na plakátech.

Fotky na plakátech (všechny Wikimedia Commons, zmenšené a oříznuté): poleno – Slastic (volné dílo); caganer – Roeland P. (CC BY-SA 3.0); kočka – Doc Taxon (CC0) a Christine Rondeau (CC BY 2.0); Medvědi – Slaythehousebootsdownfrog a Lost.b.f. (obě CC BY-SA 4.0); moučná válka – Fotógrafo Ibi (CC BY-SA 4.0). Mapa Španělska: Natural Earth (volné dílo).

---

## Soubory

```
index.html, centrala.html, qr.html     stránky
css/styles.css                         design (základ z aplikace Inventura)
js/config.js                           jediné nastavení
js/app.js                              tablet týmu
js/centrala.js, js/views/finale.js     centrála a finále na projektor
js/views/reflexe.js                    reflexe na projektor
js/views/ukol.js                       obrazovka úkolu
js/game.js, js/caesar.js               pravidla hry a šifra (bez rozhraní, testovatelné)
js/store.js                            IndexedDB a fronta
js/views/mapa.js, js/mapa-spanelsko.js mapa na zapíchnutí špendlíku (bez internetu)
js/testsp.js                           testovací náhrada SharePointu
js/graph.js, js/sync.js                přihlášení, SharePoint, odesílání fronty
js/vendor/qrcode.js                    generátor QR (Kazuhiko Arase, MIT), offline
js/vendor/jsqr.js                      čtečka QR (jsQR, Apache 2.0), offline záloha čtečky v Androidu
css/pismo.css, css/fonts/              písmo Carlito (SIL OFL) přímo v aplikaci
data/cil.json, data/stanoviste.json    obsah hry
tests/logic.test.mjs                   node tests/logic.test.mjs
sw.js, manifest.webmanifest, icons/    PWA
```

Žádné údaje o žácích se neukládají – jen třída, číslo týmu a odpovědi týmu.
