'use strict';
const $ = selector => document.querySelector(selector);
const page = $('#page');
let key, state, draft, section = 'Overview', action;
const preview = location.host === '127.0.0.1:3015';
if(preview) el($('header'),'small','LOCAL PREVIEW');

function el(parent, tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}
const row = parent => el(parent,'div',undefined,'row');
function group(parent, name) {
  const box = el(parent,'fieldset');
  el(box,'legend',name);
  return box;
}
function button(parent,name,fn) { const b=el(parent,'button',name); b.onclick=fn; return b; }
function field(parent,obj,k,name,type='text',choices=[]) {
  const label=el(parent,'label',name);
  const input=el(label,type==='select'?'select':'input');
  if(type==='select') for(const [value,caption] of choices) el(input,'option',caption).value=value;
  else input.type=type;
  if(type==='checkbox'){input.checked=obj[k];label.prepend(input);}
  else if(type==='datetime-local' || type==='date'){
    if(obj[k]) input.value=new Date(obj[k]).toISOString().slice(0,type==='date'?10:16);
  }else input.value=obj[k];
  input.oninput=()=>{
    obj[k]=type==='number'?input.valueAsNumber:type==='checkbox'?input.checked:
      type==='datetime-local'||type==='date'?input.valueAsNumber||0:input.value;
    $('#review').textContent='Review changes →';
  };
  return input;
}
function picture(parent,obj,k,wide=false) {
  const img=el(parent,'img');
  img.alt='Artwork preview';
  if(obj[k]) img.src=obj[k]; else img.hidden=true;
  const i=el(el(parent,'label',wide?'Lobby artwork':'Square portrait'),'input');
  i.type='file';i.accept='image/png,image/jpeg,image/webp';
  i.onchange=async()=>{
    if(!i.files[0]) return;
    $('#review').disabled=true;
    try {
      const bitmap=await createImageBitmap(i.files[0]);
      const canvas=document.createElement('canvas');
      canvas.width=wide?768:288;canvas.height=wide?1152:288;
      const scale=Math.max(canvas.width/bitmap.width,canvas.height/bitmap.height);
      const w=bitmap.width*scale,h=bitmap.height*scale;
      canvas.getContext('2d').drawImage(bitmap,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
      bitmap.close();
      const data=canvas.toDataURL('image/webp',.84);
      if(!data.startsWith('data:image/webp;') || data.length >= (wide?320000:82000)) throw Error();
      obj[k]=data;img.src=data;img.hidden=false;
    } catch { alert('Choose a smaller image in a browser with WebP support.'); }
    finally { $('#review').disabled=false; }
  };
  if(wide) button(parent,'Use classroom',()=>{obj[k]='';render()});
}
async function api(route,payload){
  const response=await fetch('/liveops/'+route,{method:payload?'POST':'GET',cache:'no-store',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:payload?JSON.stringify(payload):undefined});
  if(!response.ok) throw Error(response.status===401?'Check your admin key.':response.status===503?'Storage unavailable.':(await response.text()).slice(0,200));
  return response.json();
}
async function load(){
  state=await api('state');draft=structuredClone(state.current.data);
  $('#revision').textContent='Revision '+state.current.revision;
  $('#access').hidden=true;$('main').hidden=false;$('#leave').hidden=false;
  render();
}
$('#access').onsubmit=async event=>{
  event.preventDefault();key=$('#key').value.trim();$('#key').value='';$('#status').textContent='';
  try { await load(); } catch(err){ key='';$('#status').textContent=err.message; }
};
$('#leave').onclick=()=>location.reload();
$('#discard').onclick=()=>{if(confirm('Discard this draft and reload?'))load().catch(err=>alert(err.message))};
const sections={
  Overview(){
    const m=state.metrics;
    el(page,'p','Last refreshed '+new Date().toLocaleTimeString()+'. Changes are private until you publish.');
    if(!m){
      if(preview){
        el(page,'h3','Try a lobby update');
        el(page,'p','Open Events & gifts and enter an announcement. Review and publish it here, then open the guest game. Reload the game or wait in its lobby for up to a minute.');
        const link=el(page,'a','Open guest game ↗');
        link.href='/';link.target='_blank';link.rel='noopener';
      } else el(page,'p','Metrics unavailable.');
      return;
    }
    const stats=row(page);
    el(stats,'div',m.sessions+' online sessions','sample');el(stats,'div',m.queue+' in queue','sample');
    el(page,'h3','Tournament progress');
    const distribution=m.distribution;
    if(!distribution?.length){el(page,'p','No cloud saves available. Guest progress stays on the device.');return}
    const total=distribution.reduce((n,x)=>n+x.players,0);
    const levels=48+state.current.data.leagues.length*4;
    const done=distribution.filter(x=>x.clears>=levels).reduce((a,b)=>a+b.players,0);
    el(page,'p',done+' of '+total+' cloud saves completed the ladder ('+Math.round(done*100/total)+'%). Counts reflect saved progress, not attempts.');
    for(const {clears,players} of distribution){
      el(page,'div',(clears||0)+' cleared · '+players+' players');
      const meter=el(page,'meter');meter.max=total;meter.value=players;
    }
  },
  'Events & gifts'(){
    field(page,draft,'announcement','Lobby announcement (140 characters)');
    const e=draft.event,box=group(page,'Limited-time event');
    el(box,'p','Use UTC. Clear the name to turn the event off. Each start time identifies one gift per save. Moving the start later creates a new gift.');
    field(box,e,'name','Event name');
    const dates=row(box);
    field(dates,e,'starts','Starts UTC','datetime-local');field(dates,e,'ends','Ends UTC','datetime-local');
    const rewards=row(box);
    field(rewards,e,'gift','Gift AP · 0–50,000','number');field(rewards,e,'multiplier','Tournament base AP × 1–3','number');
    field(box,e,'theme','Theme','select',['classic','festival','monsoon','midnight'].map(t=>[t,t]));
    picture(box,e,'background',true);
    const cup=draft.cup,b=group(page,'Weekly tournament');
    el(b,'p','Overrides one Monday–Sunday bracket. The usual weekly limits and existing wins carry over. Clear the name to restore rotation.');
    field(b,cup,'name','Cup name');field(b,cup,'monday','Monday UTC','date');
    for(let i=0;i<3;i++){
      const line=row(b);field(line,cup.levels,i,['Opener level','Semifinal level','Final level'][i],'number');
      field(line,cup.payouts,i,'Win AP','number');
    }
  },
  Tournament(){
    field(page,draft,'aiPercent','AI precision · 70–125%','number');
    el(page,'p','Add four rivals at a time. The fourth is the boss. Published names and level positions are permanent.');
    draft.leagues.forEach((league,i)=>{
      const box=group(page,'Levels '+(49+i*4)+'–'+(52+i*4));
      const locked=i<state.current.data.leagues.length;
      field(box,league,'name','League name').readOnly=locked;
      league.rivals.forEach((r,j)=>{
        const part=group(box,'Level '+(49+i*4+j)+(j===3?' · Boss':''));
        const line=row(part);
        field(line,r,'name','Rival name').readOnly=locked;field(line,r,'title','Title');
        const kit=row(part);
        field(kit,r,'penId','Pen','select',state.pens.map(p=>[p.id,p.name]));
        field(kit,r,'deskId','Default desk','select',[['school_oak','School Oak'],['exam_slate','Exam Slate']]);
        picture(part,r,'portrait');
      });
      if(!locked) button(box,'Remove draft league',()=>{draft.leagues.splice(i,1);render()});
    });
    button(page,'+ Add league',()=>{draft.leagues.push({name:'',rivals:[3,4,3,5].map(i=>({name:'',title:'',penId:state.pens[i].id,deskId:'exam_slate',portrait:''}))});render()});
  },
  Economy(){
    const rates=row(page);
    field(rates,draft,'rewardPercent','Tournament base AP · 50–300%','number');
    field(rates,draft,'upgradePercent','Upgrade costs · 25–400%','number');
    const parts=row(page);
    field(parts,draft,'grip','Grip gain · 1–10%','number');field(parts,draft,'nib','Nib gain · 1–6%','number');
    el(page,'p','Grip and nib gains apply equally to Tournament players and rivals. Ranked physics stay fixed.');
    const box=group(page,'Pen prices in Aura Points');
    state.pens.forEach((pen,i)=>{if(i)field(box,draft.prices,i,pen.name,'number')});
  },
  Collection(){
    for(const kind of ['skins','fighters']){
      const skin=kind==='skins';
      const title=skin?'Pen skin':'Character';
      draft[kind].forEach((item,i)=>{
        const b=group(page,title+' '+(i+1)),line=row(b);
        const locked=i<state.current.data[kind].length;
        field(line,item,'name','Name').readOnly=locked;
        field(line,item,'wins','Rivals defeated','number');
        if(skin){const palette=row(b);['Barrel','Grip','Accent'].forEach((n,j)=>field(palette,item.colors,j,n,'color'))}
        else{field(b,item,'title','Title');picture(b,item,'portrait')}
        if(!locked) button(b,'Remove draft',()=>{draft[kind].splice(i,1);render()});
      });
      button(page,'+ '+title,()=>{draft[kind].push({name:'',wins:1,...(skin?{colors:['#acbfff','#162144','#ffad90']}:{title:'',portrait:''})});render()});
    }
  },
  Controls(){
    field(page,draft,'maintenance','Pause new online matches','checkbox');
    field(page,draft,'ranked','Ranked matchmaking','checkbox');
    field(page,draft,'weekly','Weekly tournament','checkbox');
    field(page,draft,'rankBand','Equal priority within rating gap · 0–300','number');
    el(page,'p','Zero favors the closest available rating. Players outside the band can still match.');
    field(page,draft,'interstitialEvery','Minimum matches between interstitial ads · 3–100','number');
    el(page,'p','Existing cooldown and rewarded-ad protections still apply.');
  },
  History(){
    el(page,'p','Rollback creates a new revision. Published leagues and collectibles remain available. Awarded gifts and player balances are never reversed.');
    for(const r of state.history) button(group(page,'Revision '+r.revision),r.created?new Date(r.created).toLocaleString():'Bundled defaults',()=>review(r.revision));
    if(!state.history.length)el(page,'p','Your first release will appear here.');
  }
};
function render(){
  $('nav').replaceChildren();page.replaceChildren();
  for(const name in sections){
    const b=button($('nav'),name,()=>{section=name;render();window.scrollTo(0,0)});
    b.setAttribute('aria-current',String(section===name));
  }
  el(page,'h1',section);sections[section]();
}
function review(rollback){
  const root=$('#preview');root.replaceChildren();$('#error').textContent='';
  action=rollback===undefined?{base:state.current.revision,data:draft}:{base:state.current.revision,rollback};
  $('#title').textContent=rollback===undefined?'Review release':'Restore revision '+rollback+'?';
  const value=x=>typeof x==='string'&&x.startsWith('data:')?'[artwork]':String(x);
  function diff(a,b,path){
    if(a===b)return;
    if(b && typeof b==='object'){for(const k of Object.keys(b))diff(a?.[k],b[k],path?path+' / '+k:k);return;}
    el(root,'p',path+'   '+(a===undefined?'new':value(a))+' → '+value(b));
  }
  if(rollback===undefined){
    diff(state.current.data,draft,'');
    if(!root.childElementCount){alert('No changes to publish.');return;}
    if(draft.announcement||draft.event.name)el(root,'div',[draft.event.name,draft.announcement,draft.event.gift?'Claim +'+draft.event.gift+' AP':''].filter(Boolean).join(' · '),'sample');
    el(root,'p',Math.ceil(JSON.stringify(draft).length/1000)+' / 1500 KB');
  }
  el(root,'strong',preview ? 'Local preview only. This will not affect players.' : 'This changes the connected game for all compatible players. New content slots are permanent.');
  $('dialog').showModal();
}
$('#review').onclick=()=>review();
$('#back').onclick=()=>$('dialog').close();
$('#publish').onclick=async()=>{
  $('#publish').disabled=true;
  try {
    const result=await api('publish',action);
    $('dialog').close();$('#status').textContent='Published revision '+result.revision+'.';
    await load();
  }catch(err){$('#error').textContent=err.message;if(!$('dialog').open)$('#status').textContent+=' Reload to refresh.'}
  finally{$('#publish').disabled=false}
};
