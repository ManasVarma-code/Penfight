// Data only. The same decoder runs on the publishing server and on each client.
export interface LiveRival {
  name: string; title: string; penId: string; deskId: string; portrait: string;
}
export interface LiveConfig {
  schema: 1;
  announcement: string;
  maintenance: boolean;
  ranked: boolean;
  weekly: boolean;
  rankBand: number;
  interstitialEvery: number;
  aiPercent: number;
  rewardPercent: number;
  upgradePercent: number;
  grip: number;
  nib: number;
  prices: number[];
  event: { name: string; starts: number; ends: number; gift: number; multiplier: number; theme: string; background: string };
  cup: { name: string; monday: number; levels: number[]; payouts: number[] };
  leagues: { name: string; rivals: LiveRival[] }[];
  skins: { name: string; colors: string[]; wins: number }[];
  fighters: { name: string; title: string; portrait: string; wins: number }[];
}
export const defaults: LiveConfig = {
  schema: 1, announcement: '', maintenance: false, ranked: true, weekly: true,
  rankBand: 0, interstitialEvery: 3, aiPercent: 100, rewardPercent: 100,
  upgradePercent: 100, grip: 7, nib: 4,
  prices: [0, 20000, 40000, 92000, 230000, 621000],
  event: {name:'', starts:0, ends:0, gift:0, multiplier:1, theme:'classic', background:''},
  cup: {name:'', monday:0, levels:[1, 5, 9], payouts:[350, 650, 1500]},
  leagues: [], skins: [], fighters: [],
};
export const live = JSON.parse(JSON.stringify(defaults)) as LiveConfig;
export const builtInLevels = 48;

// Prevent older installations from overwriting cloud data they cannot interpret.
export function usesLiveContent(save: Record<string, unknown>) {
  const cosmetics = save.cosmetics as {owned?:{skin?:unknown;character?:unknown}} | undefined;
  const hasExtra = (ids: unknown, prefix:string) =>
    Array.isArray(ids) && ids.some(id=>typeof id === 'string' && id.startsWith(prefix));
  return Number(save.lastGiftStart) > 0 || Number(save.highestTournamentOpponent) >= builtInLevels ||
    hasExtra(cosmetics?.owned?.skin,'live-skin-') || hasExtra(cosmetics?.owned?.character,'livefighter');
}
export const themes = ['classic','festival','monsoon','midnight'];
export const maxBytes = 1_500_000;
export const dayMs = 86_400_000;
export function activeEvent(now = Date.now()) {
  const e = live.event;
  return e.name && now >= e.starts && now < e.ends ? e : undefined;
}

function expect(ok: unknown, field: string): asserts ok {
  if (!ok) throw new Error('Check ' + field);
}
function number(value: number, min: number, max: number, field: string) {
  expect(Number.isSafeInteger(value) && value >= min && value <= max, field + ' (' + min + '–' + max + ')');
}
function label(value: string, length: number, field: string, optional = false) {
  expect(typeof value === 'string' && (optional || value.trim()) && value.length <= length &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value), field);
}
function art(value: string, optional = false) {
  if (optional && value === '') return;
  expect(typeof value === 'string' && value.length < (optional ? 320000 : 82000) &&
    /^data:image\/webp;base64,UklGR[A-Za-z0-9+/]+={0,2}$/.test(value) &&
    atob(value.split(',')[1].slice(0,24)).slice(8,12) === 'WEBP','WebP image');
}
function fields(obj: object, keys: string[]) {
  expect(obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(k => Object.hasOwn(obj, k)), 'configuration fields');
}
export function validateConfig(data: unknown, penIds: string[]): LiveConfig {
  const c = data as LiveConfig;
  fields(c, Object.keys(defaults));
  expect(c.schema === 1 && JSON.stringify(c).length <= maxBytes, 'format or data size');
  label(c.announcement, 140, 'announcement', true);
  for (const flag of [c.maintenance,c.ranked,c.weekly]) expect(typeof flag === 'boolean', 'switches');
  number(c.rankBand,0,300,'rank pairing band');
  number(c.interstitialEvery,3,100,'ad interval');
  number(c.aiPercent,70,125,'AI accuracy');
  number(c.rewardPercent,50,300,'reward rate');
  number(c.upgradePercent,25,400,'upgrade cost');
  number(c.grip,1,10,'grip');
  number(c.nib,1,6,'nib');
  expect(Array.isArray(c.prices) && c.prices.length === penIds.length && c.prices[0] === 0,'pen prices');
  c.prices.slice(1).forEach(p => number(p,1,5000000,'pen price'));
  const e = c.event;
  fields(e,Object.keys(defaults.event));
  label(e.name,40,'event name',true);
  number(e.starts,0,4102444800000,'start');
  number(e.ends,0,4102444800000,'end');
  expect(!e.name || (e.name.trim() && e.starts > 0 && e.ends > e.starts),'event dates');
  number(e.gift,0,50000,'gift');
  number(e.multiplier,1,3,'event multiplier');
  expect(themes.includes(e.theme),'theme');
  art(e.background,true);
  expect(Array.isArray(c.leagues) && c.leagues.length <= 12,'leagues');
  for (const league of c.leagues) {
    fields(league,['name','rivals']);
    label(league.name,26,'league name');
    expect(Array.isArray(league.rivals) && league.rivals.length === 4,'four rivals per league');
    for (const r of league.rivals) {
      fields(r,['name','title','portrait','penId','deskId']);
      label(r.name,18,'rival name'); label(r.title,28,'rival title'); art(r.portrait);
      expect(penIds.includes(r.penId) && ['school_oak','exam_slate'].includes(r.deskId),'rival gear');
    }
  }
  const total = builtInLevels + c.leagues.length * 4;
  for (const group of [c.skins,c.fighters]) expect(Array.isArray(group) && group.length <= 24,'collection size');
  for (const item of [...c.skins,...c.fighters]) {
    label(item.name,24,'collection name'); number(item.wins,1,total,'unlock level');
    if ('colors' in item) {
      fields(item,['name','wins','colors']);
      expect(Array.isArray(item.colors) && item.colors.length === 3 &&
        item.colors.every(x => typeof x === 'string' && /^#[a-f0-9]{6}$/i.test(x)),'skin palette');
    } else {
      fields(item,['name','wins','title','portrait']);
      label(item.title,28,'fighter title'); art(item.portrait);
    }
  }
  expect(c.skins.every(s => 'colors' in s) && c.fighters.every(f => 'portrait' in f),'collection types');
  const cup = c.cup;
  fields(cup,Object.keys(defaults.cup));
  label(cup.name,36,'cup name',true);
  number(cup.monday,0,4102444800000,'cup start');
  expect(!cup.name || (cup.name.trim() && cup.monday % dayMs === 0 && new Date(cup.monday).getUTCDay() === 1),'Monday UTC for cup');
  expect(Array.isArray(cup.levels) && cup.levels.length === 3 && new Set(cup.levels).size === 3 &&
    Array.isArray(cup.payouts) && cup.payouts.length === 3, 'three different cup rivals and rewards');
  cup.levels.forEach(x => number(x,1,total,'rival level'));
  cup.payouts.forEach(x => number(x,1,20000,'cup payout'));
  return c;
}
