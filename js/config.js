// Nastavení aplikace „Mise ROLNIČKA“. Tohle je jediný soubor s kódem, který se upravuje.
// Obsah hry (věty, klíče, místo pokladu, stanoviště) je v data/cil.json a data/stanoviste.json.

export const CONFIG = {
  appName: 'Mise ROLNIČKA',
  schoolName: 'ZŠ Karla Hašlera Libčice',

  // Veřejná adresa aplikace (do QR kódů). Prázdné = vezme se adresa, ze které je stránka otevřená.
  appUrl: 'https://tadeasfirich.github.io/projekt-rolnicka/',

  // Microsoft 365 (Entra ID). Stejná registrace jako Inventura – jen v ní přidej adresy přesměrování
  // (postup v README.md). clientId: 'DOPLNIT' = hra běží jen v tabletech, bez SharePointu.
  msal: {
    clientId: 'd4b0e9c0-e0c7-4f3e-bd19-bcd657f49bc3',
    tenantId: '250cc053-db88-43ef-9b49-f32166589a36',
  },

  // SharePoint web se seznamy Rolnicka_Odpovedi a Rolnicka_Stav.
  // Účty tabletů na něm musí mít právo „Upravovat“.
  sharepoint: {
    hostname: 'zslibcice.sharepoint.com',
    sitePath: '/sites/Rolnicka',
    // nebo rovnou ID webu (když je vyplněné, má přednost před hostname + sitePath)
    siteId: '',
    lists: { odpovedi: 'Rolnicka_Odpovedi', stav: 'Rolnicka_Stav' },
  },

  // PIN pro učitelské funkce na tabletu i v centrále (funguje i bez sítě).
  pin: '2412',
  // Tyto účty PIN nezadávají (když jsou přihlášené).
  teacherEmails: ['firich@skola.libcice.cz'],

  recallText: 'Zpět na základnu do IT učebny',
  showOrderAfterReveal: false,

  teamCount: 6,          // výchozí počet týmů (u třídy jde přepsat v cil.json polem "teams")
  hintSeconds: 60,       // odpočet před nápovědou
  pollSeconds: 3,        // jak často se tablety ptají na svolání a rozšifrování
  gameMinutes: 43,       // informativní odpočet v centrále
  recallAlertMinute: 40, // kdy centrála upozorní „Čas svolat týmy?“

  scopes: ['User.Read', 'Sites.ReadWrite.All'],
  manageScopes: ['Sites.Manage.All'], // jen pro založení seznamů z centrály
  cdn: { msal: 'https://cdn.jsdelivr.net/npm/@azure/msal-browser@4/+esm' },
};

export function msalConfigured() {
  const id = CONFIG.msal.clientId;
  return !!id && id !== 'DOPLNIT' && !new URLSearchParams(location.search).has('lokalne');
}

// Adresa složky aplikace, např. https://tadeasfirich.github.io/projekt-rolnicka/
export function appBase() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}
export function publicUrl() {
  const u = CONFIG.appUrl || appBase();
  return u.endsWith('/') ? u : u + '/';
}
