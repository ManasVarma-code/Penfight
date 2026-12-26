import { PENS, RANK_NAMES, TOURNAMENT_LADDER } from './content';
import { characters, penSkins } from './cosmetics';
import { builtInLevels, live, validateConfig, type LiveConfig } from './live';

const ids = PENS.map(p => p.id);
const initialSkins = penSkins.length;
const initialFighters = characters.length;
export const decode = (raw: unknown) => validateConfig(raw, ids);

export function checkRelease(next: LiveConfig, previous: LiveConfig) {
  // A published slot is permanent. Never repurpose a player's level or collectible.
  for (const key of ['leagues', 'fighters', 'skins'] as const) {
    if (previous[key].some((item, i) => next[key][i]?.name !== item.name))
      throw new Error('Keep published ' + key + ' in their original order.');
  }
  const names = [...RANK_NAMES.slice(0, builtInLevels / 4), ...next.leagues.map(l => l.name)];
  const rivals = [...TOURNAMENT_LADDER.slice(0, builtInLevels).map(r => r.name), ...next.leagues.flatMap(l => l.rivals.map(r => r.name))];
  for (const list of [names, rivals, next.skins.map(s => s.name), next.fighters.map(f => f.name)]) {
    if (new Set(list.map(n => n.trim().toLowerCase())).size !== list.length) throw new Error('Use unique names.');
  }
  for (const [i, league] of previous.leagues.entries()) {
    if (league.rivals.some((r,j) => next.leagues[i].rivals[j].name !== r.name))
      throw new Error('Published rival names are permanent.');
  }
}

export function installCatalog(config: LiveConfig) {
  Object.assign(live, config);
  PENS.forEach((pen, i) => { pen.unlockCoins = config.prices[i]; });
  RANK_NAMES.splice(builtInLevels / 4);
  TOURNAMENT_LADDER.splice(builtInLevels);
  for (const league of config.leagues) {
    const rankIndex = RANK_NAMES.push(league.name) - 1;
    league.rivals.forEach(({name, title, penId, deskId}, i) => {
      TOURNAMENT_LADDER.push({ index: TOURNAMENT_LADDER.length, rankIndex, rankName: league.name,
        name, title, penId, deskId, isBoss: i === 3 });
    });
  }
  penSkins.splice(initialSkins);
  config.skins.forEach(({name, colors: [primary, secondary, accent], wins}, i) => {
    penSkins.push({ id: 'live-skin-' + i, name, rarity:'Legendary', palette:{primary, secondary, accent},
      requirement:{ type:'rivals', count:wins } });
  });
  characters.splice(initialFighters);
  config.fighters.forEach(({ name, title, portrait, wins }, i) => {
    characters.push({ id: 'livefighter' + String.fromCharCode(97+i), name, title, portrait, rarity:'Legendary',
      color:'#a5bfff', personality:title, requirement:{type:'rivals', count:wins} });
  });
}
