import { randomBytes } from 'node:crypto';
import type { CompetitiveProfile } from './competition';
import { regions, type SocialView } from './rankedGame/social';

export type Social = {code:string; links:string[]; region:string};
export function code(bytes=6) { return randomBytes(bytes).toString('hex').toUpperCase(); }
export class LobbyError extends Error {}
export function updateSocial(me:CompetitiveProfile, action:string, value:string, peer?:CompetitiveProfile) {
  const mine=me.social ??= {code:code(),links:[],region:''} as Social;
  if(action==='region') {
    if(value!=='' && !regions.includes(value)) throw new LobbyError('Choose a state or territory.');
    mine.region=value;
  } else if(action==='add' || action==='remove'){
    if(!peer?.social || peer.id===me.id) throw new LobbyError('Check the player code and try again.');
    const other=peer.social;
    if(action==='add'){
      if(mine.links.length>=100) throw new LobbyError('Remove a request or friend first.');
      if(!mine.links.includes(other.code)) mine.links.push(other.code);
    } else {
      mine.links=mine.links.filter(c=>c!==other.code);
      other.links=other.links.filter(c=>c!==mine.code);
    }
  }
}
export function contacts(me:CompetitiveProfile, peers:CompetitiveProfile[]):SocialView {
  const {code,region,links}=me.social!;
  const view:SocialView={code,region,invites:[],incoming:[],friends:[],sent:[]};
  for(const p of peers){
    if(!p.social || p.id===me.id) continue;
    const sent=links.includes(p.social.code);
    const received=p.social.links.includes(code);
    if(!sent && !received) continue;
    view[sent ? received?'friends':'sent':'incoming'].push({name:p.displayName,code:p.social.code});
  }
  return view;
}
