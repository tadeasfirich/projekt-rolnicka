# Mise ROLNIČKA – vánoční bojovka po škole

Webová aplikace (PWA) pro vánoční QR bojovku 7. ročníku. Šest týmů s tablety obchází šest stanovišť, opravuje chyby v paměti umělé inteligence ROLNIČKA a sbírá dílky zašifrovaného slova. Na konci třída rozluští větu Caesarovou šifrou a najde poklad.

- **Tablet týmu:** <https://tadeasfirich.github.io/projekt-rolnicka/>
- **Centrála učitele (notebook + projektor, mobil):** <https://tadeasfirich.github.io/projekt-rolnicka/centrala.html>
- **Plakáty stanovišť k tisku (6× A4, s QR kódem):** <https://tadeasfirich.github.io/projekt-rolnicka/plakaty.html>
- **Jen QR kódy (A4):** <https://tadeasfirich.github.io/projekt-rolnicka/qr.html>

- **Testovací režim (bez SharePointu):** <https://tadeasfirich.github.io/projekt-rolnicka/?test=1> a <https://tadeasfirich.github.io/projekt-rolnicka/centrala.html?test=1>

Hra běží celá v tabletu (IndexedDB). SharePoint slouží jen jako spojka: přes něj jdou svolání, rozšifrování a záchranné karty z centrály a do něj se ukládají odpovědi. Když SharePoint nebo Wi-Fi vypadne, hraje se dál.

---

## 0. Testovací režim – vyzkoušení bez backendu

Otevřete `…/projekt-rolnicka/?test=1` (na mobilu i na počítači). Nahoře je čárkovaná lišta **Testovací režim** s PINem a tlačítkem **Testovací panel**. Testovací data jsou oddělená od ostré hry a zůstávají jen v tomto prohlížeči; Microsoft ani SharePoint se nevolají.

V testovacím panelu:
- **Náhled úkolů** – libovolné stanoviště, varianta A/B a třída. U úkolu jsou tlačítka **Vyplnit správně / Vyplnit špatně** a správné řešení. Nic se neukládá do hry týmu. Po správné odpovědi uvidíte i „A u nás?“, mini-akce a tlačítko na další stanoviště.
- **Hra tohoto tabletu** – nastavení týmu bez PINu a **Naskenovat** u každého stanoviště (zkusíte i špatné pořadí).
- **Centrála a síť** – otevře centrálu v další kartě (`centrala.html?test=1`, PIN 2412), nebo rovnou **Svolat / Rozšifrovat** z tabletu. Zaškrtávátko **Simulovat výpadek sítě** – pilulka ukáže „Test bez sítě – čeká N“ a po vypnutí se fronta odešle.
- Nápověda se v testu ukáže po 5 s (jde přepnout na 60 s jako ve hře).
- **Vynulovat test** a **Ukončit testovací režim** (`?test=0`).

V testovací centrále je navíc **Příprava → Simulovat postup týmů** – připíše týmům hotová stanoviště, ať jde zkusit přehled, svolání i tabule slov bez šesti tabletů.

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
2. **Účty tabletů musí mít na webu právo „Upravovat“** (přidejte je jako členy). Bez toho tablety nedostanou svolání.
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
| Přehled | centrála → Přehled | Plné kolečko hotovo, čárkované právě tam / na cestě, prázdné čeká. Řádek týmu ukáže jeho volné odpovědi a správné řešení. |
| Zaseknutý tým | centrála → Záchranná karta | Vyberte tým a stanoviště, položte otázku, „Odpověděli správně“. Bez sítě: na tabletu Učitel – správa tabletu – Záchranná karta. |
| Finále | centrála → Finále (na projektor) | 1 Návod s posuvnou abecedou, 2 Slova (z tabletů, nebo „Ukázat všechna slova“), 3 Klíč, 4 Věta → „Restart úspěšný“ a místo pokladu. |
| Nouzové rozšifrování | centrála nahoře | „Rozšifrovat šifru“ → tablety ukážou rozluštěné slovo bez pořadí, projektor zamíchaná slova. Žáci seřadí tablety a napíšou větu. |
| Export pro reflexi | centrála → Přehled | „Exportovat odpovědi (CSV)“ – otevře se v Excelu. |

**Mini-akce:** podle typu chtějí fotku (**Vyfotit** otevře fotoaparát, **Nahrát z galerie** vybere hotovou fotku nebo snímek obrazovky), video, nebo krátký text. Fotky a videa zůstávají **jen v tabletu** (do SharePointu se neposílají), tým je uvidí na konci mise a při „Nová hra“ se z tabletu smažou. Když fotoaparát nejde, je tam odkaz „Pokračovat bez fotky“.

**Když nejde síť nebo SharePoint:** hra jede dál, odpovědi čekají ve frontě. Svolejte hlasem. Rozšifrování: na každém tabletu Učitel – správa tabletu → PIN → **Rozšifrovat tento tablet**. Centrála ukáže slova z `cil.json` i bez dat z tabletů. Tablet zaseknutý ve svolání odemknete tamtéž („Uvolnit tento tablet ze svolání“).

---

## 4. Mezi třídami (reset)

1. Centrála → **Příprava** → Třída 2 → **Nová hra – Třída 2**. Stará hra zůstane v SharePointu (Fáze „konec“), centrála začne od nuly s klíčem 5.
2. Tablety do pár sekund ukážou tlačítko **Nová hra (Třída 2) – přepnout tablet**. Ťukněte, zadejte PIN, číslo týmu je předvyplněné → **Uložit a zamknout**. Postup první třídy se v tabletu uloží do archivu.

---

## 5. Změna cíle na poslední chvíli

Upravte `data/cil.json` přímo na GitHubu (tužka → Commit changes). Za minutu to platí na všech zařízeních po obnovení stránky.

- `sentence` – věta VELKÝMI písmeny bez diakritiky, slova oddělená mezerou. **Počet slov = počet týmů** (6). Aplikace ji sama zašifruje a rozdělí na dílky.
- `shift` – klíč (posun). Musí odpovídat číslu, které tým najde na stanovišti (`keyQuestion` v `stanoviste.json`).
- `placeReveal` – věta, kterou ukáže projektor po úspěšném restartu.
- `teams` (nepovinné) – když má třída méně týmů než slov; centrála pak ukáže „slova bez týmu“.

Úkoly stanovišť jsou v `data/stanoviste.json` (pořadí v souboru = pořadí v kruhu rotace). Mini-akce mají `type`: `foto`, `video`, `text` nebo `akce`. Fotky k úkolu jsou v poli `images` – u stanoviště, nebo u jedné varianty (soubory v `data/img/`); vlastní fotku stačí nahrát do `data/img/` a přepsat `src`. Pole úkolu (`fields`) může mít `"after": 0` – pak se otázka ukáže, až tým správně odpoví na pole číslo 0 (Medvědi B: název zvyku až po zemi; Island B: co chlapík dělá až po jeho jménu).

Fotky (všechny Wikimedia Commons, zmenšené a oříznuté): poleno – Slastic (volné dílo) a ElleAnónime (CC0); caganer – Roeland P. (CC BY-SA 3.0) a Slastic (volné dílo); Medvědi – Slaythehousebootsdownfrog, „People dressed in bear skins, marching (2)“, a Lost.b.f., „The finale of the traditional Bear's Dance – Botoșani 2022“, obě CC BY-SA 4.0.

---

## Soubory

```
index.html, centrala.html, qr.html     stránky
css/styles.css                         design (základ z aplikace Inventura)
js/config.js                           jediné nastavení
js/app.js                              tablet týmu
js/centrala.js, js/views/finale.js     centrála a finále na projektor
js/views/ukol.js                       obrazovka úkolu
js/game.js, js/caesar.js               pravidla hry a šifra (bez rozhraní, testovatelné)
js/store.js                            IndexedDB, fronta, fotky
js/media.js                            focení a nahrávání v mini-akcích
js/testsp.js                           testovací náhrada SharePointu
js/graph.js, js/sync.js                přihlášení, SharePoint, odesílání fronty
js/vendor/qrcode.js                    generátor QR (Kazuhiko Arase, MIT), offline
data/cil.json, data/stanoviste.json    obsah hry
tests/logic.test.mjs                   node tests/logic.test.mjs
sw.js, manifest.webmanifest, icons/    PWA
```

Žádné údaje o žácích se neukládají – jen třída, číslo týmu a odpovědi týmu.
