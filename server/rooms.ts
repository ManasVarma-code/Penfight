import {code,LobbyError} from './social';
import type {SocialView,RoomView} from './rankedGame/social';

interface Member {id:string; name:string}
interface Tie {
  a:Member; b:Member; winner?:Member; live:boolean; deadline:number; first?:Member;
}
interface Room {
  code:string; size:number; invite?:string; players:Member[]; expires:number;
  rounds:Tie[][]; champion?:Member; dismissed:Set<string>; withdrawn:Set<string>;
}
const rooms=new Map<string,Room>();
const bye:Member={id:'',name:'Bye'};
const byPlayer=(id:string)=>[...rooms.values()].find(r=>!r.dismissed.has(id)&&r.players.some(p=>p.id===id));
const current=(r:Room,id:string)=>r.rounds.at(-1)?.find(t=>!t.winner&&(t.a.id===id||t.b.id===id));
function advance(r:Room){
  const last=r.rounds.at(-1);
  if(last?.some(t=>!t.winner)) return;
  const entrants=last?last.map(t=>t.winner!):r.players;
  if(entrants.length===1){
    if(!entrants[0].id || r.withdrawn.has(entrants[0].id)){rooms.delete(r.code);return;}
    r.champion=entrants[0];
    r.expires=Date.now()+600_000;
    return;
  }
  const round:Tie[]=[];
  for(let i=0;i<entrants.length;i+=2){
    const a=entrants[i],b=entrants[i+1];
    const absentA=!a.id||r.withdrawn.has(a.id), absentB=!b.id||r.withdrawn.has(b.id);
    const winner=absentA&&absentB?bye:absentA?b:absentB?a:undefined;
    round.push({a,b,live:false,deadline:Date.now()+180_000,winner});
  }
  r.rounds.push(round);
  if(round.every(t=>t.winner)) advance(r);
}
export function cleanupRooms(now:number){
  for(const r of rooms.values()){
    if(r.expires<now) {rooms.delete(r.code);continue;}
    const round=r.rounds.at(-1);
    if(!round || r.champion)continue;
    for(const t of round){
      if(!t.winner&&!t.live&&t.deadline<now){
        // A missed pairing cannot cancel the rest of the tournament.
        t.winner=t.first??bye;
        advance(r);
      }
    }
  }
}
export function roomAction(view:SocialView,name:string,action:string,value:string) {
  const id=view.code;
  cleanupRooms(Date.now());
  let r=byPlayer(id);
  if(action==='create'||action==='invite'||action==='join'){
    if(r)throw new LobbyError('Leave your current room first.');
    if(action==='join'){
      r=rooms.get(value);
      const host=r?.players[0].id;
      if(!r || r.rounds.length || (r.invite&&(r.invite!==id||!view.friends.some(f=>f.code===host))))throw new LobbyError('Room unavailable. Check the code or ask for a new one.');
      r.players.push({id,name});
      if(r.players.length===r.size){
        r.expires=Date.now()+3600000;
        advance(r);
      }
    } else {
      const size=action==='invite'?2:Number(value);
      if(![2,4,8].includes(size)) throw new LobbyError('Choose 2, 4 or 8 players.');
      if(action==='invite' && !view.friends.some(p=>p.code===value)) throw new LobbyError('Only friends can be invited.');
      if(rooms.size>=500) throw new LobbyError('Rooms are busy. Try again later.');
      let key=code(4);
      while(rooms.has(key))key=code(4);
      r={code:key,size,players:[{id,name}],rounds:[],expires:Date.now()+600000,
        invite:action==='invite'?value:undefined,dismissed:new Set(),withdrawn:new Set()};
      rooms.set(key,r);
    }
  }
  if(action==='leave'&&r){
    if(!r.rounds.length){
      if(r.players[0].id===id)rooms.delete(r.code);
      else r.players=r.players.filter(p=>p.id!==id);
    } else {
      const t=current(r,id);
      if(t?.live || t?.first?.id===id)throw new LobbyError('Leave the active match first.');
      r.dismissed.add(id);
      if(!r.champion){
        r.withdrawn.add(id);
        if(t){t.winner=t.a.id===id?t.b:t.a;advance(r);}
      }
    }
    r=undefined;
  }
  if(action==='decline'){
    const invite=rooms.get(value);
    if(invite?.invite===id&&!invite.rounds.length)rooms.delete(value);
  }
  for(const item of rooms.values()){
    if(item.invite===id&&!item.rounds.length && view.friends.some(p=>p.code===item.players[0].id))
      view.invites.push({name:item.players[0].name,code:item.code});
  }
  if(r){
    const t=current(r,id);
    const lost=r.rounds.some(round=>round.some(m=>m.winner&&m.winner.id!==id&&(m.a.id===id||m.b.id===id)));
    view.room={invited:r.invite ? view.friends.find(f=>f.code===r.invite)?.name : undefined,code:r.code,size:r.size,players:r.players.map(p=>p.name),host:r.players[0].id===id,
      rounds:r.rounds.map(round=>round.map(m=>({a:m.a.name,b:m.b.name,winner:m.winner===bye?"No player":m.winner?.name,live:m.live}))),
      champion:r.champion?.name,waiting:!r.rounds.length,done:!!r.champion||lost,
      deadline:t?.deadline??(!r.rounds.length?r.expires:undefined),
      ready:t&&!t.live?(t.a.id===id?t.b:t.a).name:undefined} satisfies RoomView;
  }
  return view;
}
export function seat(key:string,id:string){
  const room=rooms.get(key);
  const tie=room&&current(room,id);
  if(!room||!tie||tie.live||tie.deadline<Date.now()||tie.first?.id===id)return;
  const player=tie.a.id===id?tie.a:tie.b;
  const opponent=tie.first;
  if(opponent)tie.live=true;
  else tie.first=player;
  return {
    opponent:opponent?.id,
    waiting(){return rooms.has(room.code)&&!tie.winner&&tie.first===player;},
    cancel(){if(!tie.live&&tie.first===player)tie.first=undefined;},
    finish(firstWon:boolean){
      if(tie.winner||!opponent)return;
      tie.winner=firstWon?opponent:player;
      advance(room);
    }
  };
}
