(() => {
'use strict';
const T=Tournament, R=MatchdayRecords, $=selector=>document.querySelector(selector);
const app=$('#app'), dialog=$('#dialog'), topbar=$('#top');
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,one,many)=>n+' '+(n===1?one:many);
const people=n=>fmt(n,'jogador','jogadores');
const games=n=>fmt(n,'jogo','jogos');
const KEY='matchday.fc27.v1';
const query=new URLSearchParams(location.search);
const directLink=query.has('torneio');
if(location.hash.includes('access_token='))history.replaceState(null,'',location.pathname+location.search);
const hosted=location.protocol==='https:' || (location.protocol==='http:' && !['localhost','127.0.0.1'].includes(location.hostname));
let spectator=query.has('torneio'), lobby=hosted&&!spectator;
const historyActions=['records','reload-records','career','edition'];
const guestActions=['account','logout','online','rules','close','summary','live','games','standings','bracket','setup','refresh',...historyActions];
let connection='connecting',loaded=false;
let editorRole=null, watching='',unsubscribe=null;
const flights=new Map(), baseline=new Map(), deferred=new Map();
let tournaments=[], current=0, saved=true, corrupted=false, timer;
try {
  const data=spectator?null:JSON.parse(localStorage.getItem(KEY));
  if(data) {
    if(!Array.isArray(data.list) || !data.list.every(T.valid) || !Number.isInteger(data.active) || !data.list[data.active]) throw Error('Dados inválidos');
    tournaments=data.list;
    for(const savedTournament of tournaments)if(savedTournament.config.finalLegs===undefined){
      if(!savedTournament.stages.length && !savedTournament.config.cut)savedTournament.config.cut=4;
      savedTournament.config.finalLegs=1;
    }
    current=data.active;
  }
} catch(err) {saved=false; corrupted=err.name!=='SecurityError';}
let t=tournaments[current] || (tournaments[0]=T.blank());
let tab=t.stages.length?'summary':'setup', stage=Math.max(0,t.stages.length-1), playerFilter=-1, pending=false;
let slotPage=0, scratch='', viewed=false;
const pageSize=12;
const route=MatchdayNavigation.create(()=>{if(!spectator || loaded)render();});
const retryTimers=new Map(), retryCounts=new Map();
let clockTimer;
const shouldPublish=item=>hosted && editorRole==='owner' && !spectator && item.stages.length &&
  !item.share && !item.privateCopy && !item.title.startsWith('Cópia local · ');
function queuePublication(item,streams=[]) {
  item.share={id:crypto.randomUUID(),streams,creating:true,pending:true};
  item.revision=0;
}
function persist(change=true) {
  if(lobby || (spectator && editorRole!=='owner'))return;
  if(change && t.record && !R.matches(t,t.record))delete t.record;
  if(change) t.updated=Math.max(t.updated+1,Date.now());
  if(change && !t.stages.length)t.draft=true;
  tournaments[current]=t;
  if(change && shouldPublish(t))queuePublication(t);
  if(change && t.share){
    if(!t.share.pending && !spectator)t.share.base=baseline.get(t.share.id);
    t.share.pending=true;
  }
  store();
  if(change && t.share)pushLive(t);
}
function store() {
  if(spectator)return;
  try {
    if(!corrupted) {localStorage.setItem(KEY,JSON.stringify({active:current,list:tournaments}));saved=true;}
  } catch { saved=false; }
}
// Quando outra aba cria, apaga ou abre um torneio, manter o histórico
// coerente. As atualizações do marcador continuam a usar a revisão online.
window.addEventListener('storage',event=>{
  if(event.key!==KEY || !event.newValue || spectator || lobby || corrupted || t.share?.pending)return;
  try{
    const data=JSON.parse(event.newValue);
    const next=data.list[data.active];
    if(!next || !Number.isInteger(data.active) || !Array.isArray(data.list))return;
    if(current===data.active && tournaments.length===data.list.length && next.share?.id===t.share?.id &&
       (t.share || (next.updated===t.updated && next.title===t.title &&
        data.list.every((item,i)=>item.record?.at===tournaments[i].record?.at))))return;
    if(!data.list.every(T.valid))return;
    if(dialog.open || scratch || document.activeElement?.matches('input,textarea,select'))return;
    tournaments=data.list;current=data.active;t=next;
    resetFilters();stage=Math.max(0,t.stages.length-1);
    if(!t.stages.length && tab!=='records')tab='setup';
    if(tab==='records')archive.active=false;
    render();watch();
  }catch{}
});
function toast(message) {
  const node=$('#toast');
  node.textContent=message;
  node.classList.add('on');
  clearTimeout(timer);
  timer=setTimeout(()=>node.classList.remove('on'),3200);
}
function button(action,text,cls='btn',symbol='',extra='') {
  return `<button type="button" class="${cls}" data-action="${action}" ${extra}>${symbol?icon(symbol,18):''}${text}</button>`;
}
const mini=(action,label,symbol,cls='')=>button(action,'','mini '+cls,symbol,`aria-label="${esc(label)}" title="${esc(label)}"`);
function select(label,name,value,options) {
  return `<div class="select"><select name="${name}" aria-label="${esc(label)}">${options.map(([k,v])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select>${icon('down',16)}</div>`;
}
function modal(title,body,submit,handler,opts={}) {
  dialog.className=opts.wide?'wide':'';
  dialog.innerHTML=`<form id="modal-form">
    <div class="modal-head"><h2 id="dialog-title">${esc(title)}</h2>${mini('close','Fechar','close')}</div>
    <div class="modal-body">${body}<p class="error" id="error" role="alert"></p></div>
    ${submit?`<div class="modal-foot">${opts.left||button('close','Cancelar','btn quiet')}<button type="submit" class="btn ${opts.danger?'danger':'primary'}">${opts.symbol?icon(opts.symbol,18):''}${esc(submit)}</button></div>`:''}
  </form>`;
  $('#modal-form').onsubmit=e=>{e.preventDefault();if(handler) handler(new FormData(e.target));};
  if(!dialog.open) dialog.showModal();
  dialog.scrollTop=0;
  (dialog.querySelector('[autofocus]')||dialog.querySelector('button'))?.focus();
}
const error=text=>{$('#error').textContent=text;$('#error').scrollIntoView({block:'nearest'});};
function confirmBox(title,message,label,onSubmit,danger=false) {
  modal(title,`<p>${esc(message)}</p>`,label,()=>{dialog.close();onSubmit();},{danger});
}
dialog.addEventListener('click',e=>{if(e.target===dialog) {
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) dialog.close();
}});
function update(message='',focus=false) {
  dialog.close();
  persist();render();
  if(message)toast(message);
  if(focus)$('#name')?.focus();
}
function navigate(next,scroll=true,upcoming=false) {
  if(lobby && !['summary','live','standings','games','bracket','records'].includes(next))next='summary';
  tab=next;
  dialog.close();
  if(next==='games') {stage=Math.max(0,t.stages.length-1);resetFilters();pending=upcoming;}
  render();
  if(scroll) window.scrollTo(0,0);
}
function resetFilters() {playerFilter=-1;pending=false;slotPage=0;viewed=false;}
function switchTo(i) {
  current=i;t=tournaments[i];scratch='';
  persist(false);navigate(t.stages.length?'summary':'setup');watch();
}
function status(x) {
  const s=x.stages.length-1;
  return s<0?'Inscrições abertas':T.champion(x)!==null && T.complete(x,s)?'Torneio concluído':phaseTitle(x,s);
}
function header() {
  const count=t.players.length, active=!!t.stages.length;
  const savedLabel=!saved?'Sem cópia local':!t.share?(hosted && !active?'Inscrições':'Guardado localmente'):
    t.share.pending?'A aguardar confirmação':connection==='offline'?'Sem ligação':'Guardado online';
  const shareButton=active?button('share','<span>'+syncLabel()+'</span>','btn share'+(t.share?' enabled':''),t.share?'live':'share','aria-label="Partilhar torneio"'):'';
  topbar.innerHTML=`<div class="wrap bar">
    <button type="button" class="brand" data-action="setup" aria-label="Matchday, torneio"><img src="mark.svg" alt="">MATCHDAY</button>
    ${lobby || spectator?`<div class="tools">${spectator?`<div class="watch-status">${watchStatus()}</div>`:''}
      ${button('online','<span>Torneios</span>','text-link public-nav','folder','aria-label="Torneios"')}
      ${button('account',editorRole?'Conta':'Organizador','btn folder','person')}</div>`:`<div class="tools"><span class="saving ${saved?'':'warning'}">${icon(saved?'save':'info',18)}<span>${savedLabel}</span></span>
    ${!active && Live.configured?button('online','<span>Torneios públicos</span>','text-link public-nav','live','aria-label="Torneios públicos"'):''}${shareButton}${button('library','Os meus torneios','btn folder','folder')}</div>`}
  </div>`;
  const nav=[['setup','trophy','Torneio'],['summary','grid','Resumo'],['live','live','Live'],['games','calendar','Jogos'],['standings','table','Classificação'],['bracket','tree','Eliminatórias'],['records','medal','Histórico']];
  function navItem([id,symbol,title]){
    const current=tab===id?'aria-current="page"':'';
    if(id!=='live')return button(id,title,'nav-item',symbol,current);
    const total=t.stages.at(-1)?.filter(m=>m.live).length||0;
    const badge=total?`<sup class="live-badge" aria-hidden="true">${total}</sup>`:'';
    const description=total?games(total)+' em direto':'Sem jogos em direto';
    return button(id,`<span class="live-icon">${icon(symbol,18)}${badge}</span>${title}`,
      'nav-item','',`${current} aria-description="${description}" title="${description}"`);
  }
  return `${saved?'':`<div class="alert">O navegador não conseguiu guardar. <button data-action="export">Exportar cópia</button> antes de fechar.</div>`}
    <section class="hero ${active && tab!=='setup'?'small':''}"><div class="wrap">
      ${tab==='records'?archive.hero():`<div class="hero-content">
        <div class="eyebrow"><i></i>${lobby?'Torneio de futebol virtual':esc(status(t))}</div>
        <div class="title-line"><h1 class="${t.title.length>22?'long':''}">${esc(t.title)}</h1>${spectator || lobby?'':mini('rename','Alterar nome do torneio','edit')}</div>
        <div class="metadata">
          <span>${icon('users',18)}${lobby?'Inscrições em breve':people(count)}</span>
          <span>${icon('game',19)}${fmt(t.config.consoles,'consola','consolas')} PS5</span>
          <span>${icon('repeat',17)}Liga a ${t.config.legs===1?'uma volta':'duas voltas'}</span>
        </div>
      </div>`}
    </div></section>
    <nav aria-label="Torneio"><div class="wrap navigation">
      ${(lobby?nav.slice(1):nav).map(navItem).join('')}
      ${button('rules','<span>Regras</span>','rules','book','aria-label="Regras"')}
    </div></nav>`;
}
function render() {
  const tableOffset=tab==='standings'||tab==='records' ? $('.table-scroll')?.scrollLeft : 0;
  const restored=route.read(t,tab,lobby);
  if(restored)({tab,stage,playerFilter,pending,slotPage,viewed}=restored);
  document.title=(tab==='records'?'Histórico':t.title)+' · Matchday';
  const overview=()=>LiveView({t,T,button,icon,esc,h2,avatar,phaseBanner,matchCard,matchDone,canEdit:canScore(t.stages.length-1),tab,liveGames:T.liveGames(t)});
  if(tab==='records'){
    if(!archive.active)enterArchive();
    app.innerHTML=header()+`<div class="wrap content">${archive.page()}</div>`;
  }else{
    archive.active=false;
    clearTimeout(recordTimer);
    if(lobby)renderLobby();
    else app.innerHTML=header()+`<div class="wrap content">${({setup,summary:overview,live:overview,games:schedule,standings,bracket})[tab]()}</div>`;
  }
  route.sync({tab,stage,playerFilter,pending,slotPage,viewed},lobby);
  if(tableOffset && $('.table-scroll'))$('.table-scroll').scrollLeft=tableOffset;
  const nav=$('.navigation'),active=$('.nav-item[aria-current]');
  if(active && nav.scrollWidth>nav.clientWidth)nav.scrollLeft=active.offsetLeft-nav.offsetLeft-50;
  tickClocks();
}
// Atualizar apenas o relógio. Um tick não grava dados nem substitui os campos de texto.
function tickClocks() {
  clearTimeout(clockTimer);
  if(document.hidden)return;
  let running=false;
  const now=Date.now();
  for(const box of app.querySelectorAll('[data-clock]')) {
    const key=box.dataset.clock;
    const [s,i]=key.split(':').map(Number);
    const c=t.stages[s]?.[i]?.clock;
    if(!c)continue;
    const v=Liga.clock.read(c,now);
    const digits=box.querySelector('.clock-digits');
    if(digits.textContent!==v.digits)digits.textContent=v.digits;
    const phase=box.querySelector('.clock-phase');
    if(phase.textContent!==v.label){
      phase.textContent=v.label;
      const primary=box.querySelector('[data-clock-primary]');
      if(primary)primary.innerHTML=clockButton(key,v,button);
    }
    box.querySelector('.clock-extra').hidden=!v.extra;
    running ||= v.running;
  }
  if(running)clockTimer=setTimeout(tickClocks,100);
}
document.addEventListener('visibilitychange',tickClocks);
window.addEventListener('pageshow',tickClocks);
function avatar(id) {return personAvatar(t.players[id],id);}
function personAvatar(name,id) {
  const words=name.trim().split(/\s+/);
  const initials=Array.from(words[0])[0]+(words.length>1?Array.from(words.at(-1))[0]:'');
  return `<span class="avatar av${id%6}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}
const h2=(symbol,text,count)=>`<h2>${icon(symbol,23)}${text}${count===undefined?'':`<span class="count">${count}</span>`}</h2>`;
// A lista é privada e independente do plantel de cada edição.
let directory;
function directoryBadge(){
  if(!directory)return '';
  const {count,pending,failed,unsaved}=directory.status();
  const warning=failed?'Sem ligação':unsaved?'Sem cópia local':pending?'A guardar…':'';
  return warning?`<small class="warning">${warning}</small>`:`<span class="count">${count}</span>`;
}
function startDirectory(){
  if(spectator || lobby || (hosted && editorRole!=='owner'))return;
  directory=MatchdayPlayers.create({online:hosted,cloud:Live,
    storage:{getItem:k=>localStorage.getItem(k),setItem:(k,v)=>localStorage.setItem(k,v)},
    onChange:()=>{const label=$('#saved-player-count');if(label)label.innerHTML=directoryBadge();}
  });
  const known=tournaments.filter(item=>!hosted || !item.privateCopy).flatMap(item=>item.players);
  directory.refresh(known);
}
window.addEventListener('online',()=>directory?.flush());
async function reusePlayers(){
  if(!directory || t.stages.length || spectator || lobby || (hosted && editorRole!=='owner'))return;
  const item=t;
  modal('Reutilizar lista de jogadores','<p role="status">A consultar os nomes guardados…</p>');
  const loading=$('#modal-form');
  let remote=[],stale=false;
  if(hosted){
    try{remote=await Live.playerLists();}catch{stale=true;}
  }
  const groups=MatchdayPlayers.groups(item,tournaments,remote);
  await directory.refresh([...remote.flatMap(row=>Array.isArray(row.players)?row.players:[]),
    ...tournaments.filter(x=>!hosted || !x.privateCopy).flatMap(x=>x.players)]);
  if(!dialog.open || loading!==$('#modal-form') || item!==t || t.stages.length)return;
  const list=directory.names();
  const warning=stale || directory.status().failed?
    '<p class="warning picker-warning">Sem ligação à lista online. A mostrar os nomes guardados neste dispositivo.</p>':'';
  if(!list.length){
    modal('Reutilizar lista de jogadores',`${warning}<div class="empty saved-empty">${icon('users',38)}
      <h3>A lista ainda está vazia</h3><p>Os jogadores que inscreveres ficam guardados para os próximos torneios.</p></div>
      ${button('batch','Adicionar vários jogadores','btn primary big','batch')}
      ${button('close','Voltar às inscrições','btn quiet big')}`);
    return;
  }
  const existing=new Set(item.players.map(T.key));
  const selectable=list.filter(name=>!existing.has(T.key(name)));
  const capacity=T.limits.players-item.players.length;
  const all=selectable.length<=capacity;
  const sources=groups.filter(group=>list.some(name=>group.keys.has(T.key(name))));
  const source=sources.length?select('Escolher lista de jogadores','player-source',-1,
    [[-1,'Todos os jogadores guardados'],...sources.map((group,i)=>[i,group.title+' · '+group.players.length])]):'';
  modal('Reutilizar lista de jogadores',`<div class="saved-picker">${warning}
    ${source}
    ${list.length>8?'<input type="search" aria-label="Procurar jogador" id="player-search" placeholder="Procurar jogador" autocomplete="off">':''}
    <div class="line saved-tools"><label class="checkbox"><input id="players-all" type="checkbox" ${all?'checked':''}>Selecionar todos</label>
      <small role="status" id="players-selected"></small></div>
    <div class="saved-list">${list.map((name,i)=>{
      const enrolled=existing.has(T.key(name));
      return `<div class="saved-row" data-index="${i}">
        <label><input type="checkbox" name="player${i}" ${enrolled?'checked disabled':all?'checked':''}>
          ${personAvatar(name,i)}<b>${esc(name)}</b>${enrolled?'<small>Inscrito</small>':''}</label>
        ${mini('hide-saved:'+i,'Ocultar '+name+' da lista guardada','close','red-hover')}</div>`;
    }).join('')}<p id="players-none" hidden>Sem jogadores para esta pesquisa.</p></div>
    <p class="hint">Podes retirar alguém deste torneio sem perder o nome guardado. Os novos inscritos entram sem equipa.</p>
    </div>`,'Adicionar selecionados',data=>{
      if(item!==t || t.stages.length)return error('O torneio mudou. Volta a abrir a lista.');
      const names=list.filter((name,i)=>!existing.has(T.key(name)) && data.has('player'+i));
      if(!names.length)return error('Seleciona pelo menos um jogador que ainda não esteja inscrito.');
      const message=addNames(names,true);
      if(message)error(message);
      else toast(fmt(names.length,'jogador adicionado.','jogadores adicionados.'));
    },{symbol:'add'});
  const form=$('#modal-form'), pick=$('#players-all'), search=$('#player-search');
  const sourceSelect=form.querySelector('[name=player-source]');
  const rows=Array.from(form.querySelectorAll('.saved-row'));
  const inputs=rows.map(row=>row.querySelector('input'));
  const submit=form.querySelector('[type=submit]');
  function sync(){
    let chosen=0,visible=0,checked=0;
    inputs.forEach((input,i)=>{
      if(input.disabled)return;
      if(input.checked)chosen++;
      if(!rows[i].hidden){visible++;if(input.checked)checked++;}
    });
    pick.checked=visible>0 && checked===visible;
    pick.indeterminate=checked>0 && checked<visible;
    pick.disabled=visible===0;
    const label=$('#players-selected');
    label.textContent=capacity===0?'Limite de 64 jogadores':!selectable.length?'Todos inscritos':
      chosen>capacity?'Só há '+capacity+' vagas':fmt(chosen,'selecionado','selecionados');
    label.classList.toggle('warning',chosen>capacity);
    submit.disabled=!chosen || chosen>capacity;
    $('#players-none').hidden=rows.some(row=>!row.hidden);
  }
  const fold=name=>T.key(name).normalize('NFD').replace(/\p{M}/gu,'');
  function filter(reset){
    const source=sourceSelect?sources[+sourceSelect.value]:null;
    const term=fold(search?.value||'');
    const canAll=list.filter(name=>!existing.has(T.key(name)) && (!source || source.keys.has(T.key(name)))).length<=capacity;
    rows.forEach((row,i)=>{
      const include=!source || source.keys.has(T.key(list[i]));
      row.hidden=!include || !fold(list[i]).includes(term);
      if(reset && !inputs[i].disabled)inputs[i].checked=include && canAll;
    });
    sync();
  }
  if(sourceSelect)sourceSelect.onchange=()=>{if(search)search.value='';filter(true);};
  if(search)search.oninput=()=>filter(false);
  pick.onchange=()=>{
    inputs.forEach((input,i)=>{if(!input.disabled && !rows[i].hidden)input.checked=pick.checked;});
    sync();
  };
  rows.forEach((row,i)=>{
    inputs[i].onchange=sync;
    row.querySelector('button').onclick=()=>{
      confirmBox('Ocultar jogador?',`${list[i]} deixa de aparecer na lista guardada. As inscrições e os resultados mantêm-se. Para voltar a guardar o nome, inscreve-o novamente.`,'Ocultar',()=>{
        directory.hide(list[i]);
        reusePlayers();
      });
    };
  });
  if(rows.length)sync();
}


function roster(draft) {
  const n=t.players.length,min=minimumPlayers();
  return `<section class="panel roster">
    <div class="panel-title">${h2('users','Jogadores',n)}${draft?button('batch','Adicionar vários','text-link','batch'):button('standings','Classificação','text-link','table')}</div>
    ${draft?`<form id="register" autocomplete="off"><label class="input">${icon('person',19)}
      <input id="name" name="name" value="${esc(scratch)}" aria-label="Nome do jogador" placeholder="Nome do jogador" maxlength="${T.limits.name}" required></label>
      <button class="btn primary" type="submit">${icon('add',19)}Adicionar</button></form>
      ${directory?button('reuse-players','Reutilizar lista de jogadores<span id="saved-player-count">'+directoryBadge()+'</span>','btn reuse-players','users'):''}`:''}
    ${!n?`<div class="empty"><img src="lineup.svg" alt="" width="240" height="122"><h3>Quem vai jogar?</h3><p>Adiciona pelo menos ${people(min)} para começar.</p></div>`:
    `<ol class="roster-list">${t.players.map((p,id)=>`<li>${avatar(id)}<div class="name">${esc(p)}${!draft?`<small>${esc(t.clubs[id]||'Equipa por jogo')}</small>`:t.config.mode==='manual'?`<input class="team-name" data-default-club="${id}" placeholder="Equipa (opcional)" maxlength="40" aria-label="Equipa de ${esc(p)}" value="${esc(t.playerTeams?.[id]||'')}" ${clubSearchAttrs}>`:''}</div>
      ${spectator?'':mini('edit:'+id,'Editar '+p,'edit') }${draft?mini('remove:'+id,'Remover '+p,'close','red-hover'):''}</li>`).join('')}</ol>
    ${draft?`<p class="hint">${n<min?(min-n===1?'Falta ':'Faltam ')+people(min-n)+' para começar.':leagueSummary()}</p>`:''}`}
  </section>`;
}
function leagueSummary(){
  const n=t.players.length, per=(n-1)*t.config.legs, total=per*n/2;
  return `<span>${games(per)} por jogador</span> · <span>${games(total)} na liga</span> · <span>${fmt(Math.ceil(total/Math.min(t.config.consoles,Math.floor(n/2))),'turno','turnos')}</span>`;
}
function minimumPlayers(){return Math.max(2,t.config.cut);}
// Os torneios que já tinham uma final mantêm o calendário original.
function plansThirdPlace() {
  const q=T.cut(t);
  return q>=4 && (t.stages.length<=Math.log2(q) || t.config.thirdPlace===true);
}
const legOptions=[[1,'Jogo único'],[2,'Ida e volta']];
const cutOptions=[[0,'Automático'],[2,'2 primeiros'],[4,'4 primeiros'],[8,'8 primeiros'],[16,'16 primeiros']];
function formatDescription(){
  const q=T.cut(t);
  if(!q)return 'O número de apurados depende dos inscritos.';
  const first={2:'a final',4:'as meias-finais',8:'os quartos de final',16:'os oitavos de final'}[q];
  return `Os ${q} primeiros passam para ${first}.${q>2?' Eliminatórias '+(t.config.ko===2?'a duas mãos.':'a jogo único.'):''} Final ${t.config.finalLegs===2?'a duas mãos':'a jogo único'}.${plansThirdPlace()?' Os vencidos das meias-finais disputam o 3.º lugar num jogo único'+(t.config.consoles===2?', em simultâneo com a final.':'.'):''}`;
}
function setup() {
  const n=t.players.length,c=t.config,draft=!t.stages.length;
  const row=(symbol,label,name,opts,read)=>`<div class="setting"><span>${icon(symbol,18)}${label}</span>
    ${draft?select(label,name,c[name],opts):`<strong>${esc(read || opts.find(([k])=>k===c[name])[1])}</strong>`}</div>`;
  const mode=c.mode==='manual'?'Escolha manual':c.mode==='fixed'?'Sorteio por jogador':'Sorteio por jogo';
  return `<div class="setup">${roster(draft)}
  <section class="panel config">
    <div class="panel-title">${h2('tune','Formato do torneio')}${draft?button('defaults','Repor padrão','text-link'):''}</div>
    <div class="settings">
      ${row('game','Consolas','consoles',[[1,'1 consola'],[2,'2 consolas']])}
      ${row('repeat','Fase de liga','legs',legOptions)}
      ${row('medal','Apuramento','cut',cutOptions,people(T.cut(t)))}
      ${T.cut(t)===2?'':row('tree','Eliminatórias','ko',legOptions)}
      ${row('trophy','Final','finalLegs',legOptions,c.finalLegs===2?'Ida e volta':'Jogo único')}
      <div class="setting"><span>${icon('shirt',18)}Equipas</span>${draft?button('clubs',mode+icon('down',16),'edit-clubs'):`<strong>${mode}</strong>`}</div>
    </div>
    ${draft?`<p class="hint format-note">${formatDescription()}</p>`+button('draw','Sortear e iniciar torneio','btn primary big','shuffle',n<minimumPlayers()?'aria-disabled="true"':''):
      `<p class="hint">${leagueSummary()}</p>${button('games','Ver jogos','btn primary big','calendar')}
       ${!spectator && !t.share && !t.stages[0].some(m=>m.score||m.live)?button('unlock','Voltar às inscrições','text-link center'):''}`}
    ${!spectator?`<div class="tournament-actions">
      ${button('new','Novo torneio','btn quiet','add')}
      ${button('library','Meus torneios','btn quiet','folder')}
      ${draft?'':button('restart','Reiniciar com estes jogadores','text-link','repeat')}
      ${n||tournaments.length>1?button('delete:'+current,'Apagar torneio','text-link danger-link','trash'):''}
    </div>`:''}
  </section></div>`;
}
function addNames(names,reused=false) {
  if(!names.length || names.some(n=>!n))return 'Escreve um nome.';
  if(names.some(n=>n.length>T.limits.name))return 'Usa até 32 caracteres por nome.';
  if(names.length+t.players.length>T.limits.players)return 'Podes inscrever até 64 jogadores.';
  if(!T.unique([...t.players,...names]))return 'Há nomes repetidos. Usa um nome diferente por jogador.';
  if(!t.playerTeams?.length)t.playerTeams=t.players.map(()=>'');
  t.playerTeams.push(...names.map(()=>''));
  t.players.push(...names);
  if(!reused){directory?.remember(names);scratch='';}
  update('',!reused);
  $('.roster-list').scrollTop=$('.roster-list').scrollHeight;
  return '';
}
function editName(id) {
  const edit=id!==undefined, name=edit?t.players[id]:t.title;
  modal(edit?'Editar jogador':'Nome do torneio',`<label class="stack">Nome<input autofocus name="newName" autocomplete="off" required maxlength="${edit?T.limits.name:T.limits.title}" value="${esc(name)}"></label>`,'Guardar',data=>{
    const next=data.get('newName').trim();
    if(!next)return error('Escreve um nome.');
    if(edit && t.players.some((p,i)=>i!==id && T.key(p)===T.key(next)))return error('Já existe um jogador com esse nome.');
    if(edit && t.record && next!==t.players[id]){
      const item=t;
      return confirmBox('Alterar jogador?','O torneio sai do histórico até voltares a apurar os dados com o nome corrigido.','Alterar',()=>{
        if(item!==t)return toast('O torneio mudou. Volta a tentar.');
        t.players[id]=next;directory?.remember([next]);update();
      });
    }
    if(edit){t.players[id]=next;directory?.remember([next]);}else t.title=next;
    update();
  });
  dialog.querySelector('input').select();
}
function batch() {
  modal('Adicionar vários jogadores',`<label class="stack">Um nome por linha ou separado por vírgulas<textarea name="names" autofocus required rows="7" placeholder="Diogo&#10;André&#10;Pedro&#10;Miguel">${esc(scratch)}</textarea></label>
  <p class="hint">${t.players.length} de 64 jogadores inscritos</p>`,'Adicionar jogadores',data=>{
    const message=addNames(data.get('names').split(/[\n,;]+/).map(n=>n.trim()).filter(Boolean));
    if(message)error(message);
  },{symbol:'add'});
}
function clubSettings() {
  const base=T.pool(t);
  modal('Escolha de equipas',`<label class="stack">Atribuição
     ${select('Atribuição','mode',t.config.mode,[['manual','Preencher à mão em cada jogo'],['fixed','Uma equipa por jogador'],['random','Novas equipas a cada jogo']])}</label>
     <p id="club-help" class="hint"></p>
     <div id="pool"><div class="line club-head"><strong>Equipas no sorteio</strong><span class="count" id="team-count"></span></div>
     <div class="line slim"><button type="button" class="text-link" id="default-clubs">Sugestões</button><button type="button" class="text-link" id="all-clubs">Todas</button><button type="button" class="text-link" id="clear-clubs">Limpar</button></div>
     <textarea name="teams" rows="8" spellcheck="false" aria-label="Equipas no sorteio">${esc(base.join('\n'))}</textarea>
     <p class="hint">Podes trocar, adicionar ou remover clubes. Escreve um por linha, tal como aparecem na tua PS5.</p></div>`,'Guardar',data=>{
     const list=readClubs(), mode=data.get('mode');
     if(mode==='manual'){t.config.mode=mode;update();return;}
     if(list.length<2 || list.length>T.limits.clubs)return error('Escolhe entre 2 e 128 equipas.');
     if(!T.unique(list) || list.some(s=>s.length>T.limits.team))return error('Usa nomes diferentes, com até 40 caracteres.');
     t.config.mode=mode;
     t.config.clubs=auto?null:list;
     update();
  });
  const area=dialog.querySelector('textarea'),mode=dialog.querySelector('select');
  let auto=!t.config.clubs;
  function readClubs(){return area.value.split(/[\n,;]+/).map(c=>c.trim()).filter(Boolean);}
  function sync(){
    $('#pool').hidden=mode.value==='manual';
    if($('#pool').hidden){$('#club-help').textContent='Escolhe uma sugestão, escreve outra equipa ou deixa em branco. Podes mudar de clube em cada jogo.';return;}
    $('#team-count').textContent=readClubs().length;
    $('#club-help').textContent=mode.value==='fixed'?'Cada jogador recebe um clube diferente e mantém-no até ao fim.':'Antes de cada jogo, os dois adversários recebem clubes diferentes.';
  }
  area.oninput=()=>{auto=false;sync();};
  mode.onchange=sync;
  $('#all-clubs').onclick=()=>{area.value=T.catalog.join('\n');auto=false;sync();};
  $('#clear-clubs').onclick=()=>{area.value='';auto=false;sync();area.focus();};
  $('#default-clubs').onclick=()=>{area.value=T.catalog.slice(0,Math.max(16,t.players.length)).join('\n');auto=true;sync();};
  sync();
}
function draw() {
  if(t.players.length<minimumPlayers()){toast('Adiciona pelo menos '+people(minimumPlayers())+' ou altera o apuramento.');$('#name').focus();return;}
  if(scratch.trim()) {toast('Adiciona ou apaga o nome no campo de inscrição.');$('#name').focus();return;}
  if(t.config.mode==='fixed' && T.pool(t).length<t.players.length){
    clubSettings();error('Faltam equipas. Inclui pelo menos uma por jogador.');return;
  }
  const proposal=T.draw(t);
  const q=T.cut(proposal);
  if(q>=4)proposal.config.thirdPlace=true;
  else delete proposal.config.thirdPlace;
  modal('Sorteio do torneio',`<p>${hosted?'Ao iniciar, os nomes, equipas e resultados ficam públicos e atualizam-se em direto.':'Confirma a distribuição antes de começar.'}</p>
    <div class="draw-list">${proposal.order.map((id,i)=>`<div class="line"><span class="seed">${i+1}</span>${avatar(id)}<b>${esc(t.players[id])}</b>${proposal.config.mode==='manual'?`<input aria-label="Equipa de ${esc(t.players[id])}" class="draw-team" data-default-club="${id}" maxlength="40" placeholder="Equipa" value="${esc(proposal.clubs[id]||'')}" ${clubSearchAttrs}>`:`<span>${esc(proposal.clubs[id]||'Por jogo')}</span>`}</div>`).join('')}</div>
    <div class="summary"><b>${games(proposal.stages[0].length)} na liga · ${people(q)} na fase final</b>
    <p>${formatDescription()} A ordem do sorteio serve de último desempate.</p></div>`,
    hosted?'Iniciar e publicar':'Iniciar torneio',()=>{
      if(proposal.config.mode==='manual'){
        proposal.clubs=t.players.map((_,i)=>t.playerTeams?.[i]||'');
        for(const m of proposal.stages[0])m.teams=[proposal.clubs[m.home],proposal.clubs[m.away]];
      }
      t=proposal;delete t.privateCopy;delete t.draft;persist();navigate('live');watch();
      toast(hosted?'Sorteio confirmado. A publicar o torneio…':'Sorteio confirmado. Bom torneio!');
    },
    {left:button('draw','Voltar a sortear','btn quiet','shuffle'),symbol:'play'});
}

function placeholder(symbol,title,text) {
  return `<section class="panel placeholder">${icon(symbol,42)}<h2>${title}</h2><p>${text}</p>${button('setup','Preparar torneio','btn primary')}</section>`;
}
function phaseBanner() {
  const s=t.stages.length-1, champ=T.champion(t);
  if(champ!==null){
    const complete=T.complete(t,s);
    const final=Liga.outcome(t.stages[s],0), runner=champ===final.a?final.b:final.a;
    const third=T.hasThirdPlace(t,s)?Liga.outcome(t.stages[s],1).winner:null;
    return `<section class="panel banner winner">${icon('trophy',40)}<div><small>Campeão do torneio</small><h2>${esc(t.players[champ])}</h2>
      <p>2.º · ${esc(t.players[runner])}${third!==null?' &nbsp; 3.º · '+esc(t.players[third]):''}</p>
      ${!complete?'<p>Falta terminar o jogo pelo 3.º lugar.</p>':''}</div>
      <div class="winner-actions">
        ${complete && !t.record && canCertify() && (!hosted || t.share)?button('certify','Apurar dados do torneio','btn primary','medal'):''}
        ${complete?button('records',t.record?'Ver no histórico':'Histórico','btn',t.record?'check':'medal'):button('live','Ver 3.º lugar','btn','live')}
        ${!spectator && complete?button('new','Novo torneio','btn quiet','add'):''}</div></section>`;
  }
  if(!T.complete(t,s))return '';
  const next=T.stageTitle(t,s+1)==='Final' && plansThirdPlace()?'final e 3.º lugar':T.stageTitle(t,s+1).toLowerCase();
  return `<section class="panel banner">${icon('check',25)}<div><b>${T.stageTitle(t,s)} · Concluída</b><p>Todos os resultados foram registados.</p></div>
  ${spectator?'':button('advance','Iniciar '+next,'btn primary','play')}</section>`;
}
function advance(){
  const s=t.stages.length, original=t;
  if(!T.complete(t,s-1) || T.champion(t)!==null)return;
  const third=plansThirdPlace() && T.stageTitle(t,s)==='Final';
  const next={...t,config:{...t.config,...(third?{thirdPlace:true}:{})},stages:t.stages.slice()};
  const fixtures=T.fixtures(next,s),twoLegs=fixtures.some(m=>m.round===2);
  const message=third?(t.config.consoles===2?'A final e o jogo pelo 3.º lugar começam juntos, um em cada campo.':'O jogo pelo 3.º lugar segue-se ao primeiro jogo da final.'):
    fixtures.length===1?'Final a jogo único.':twoLegs?'Na segunda mão, os jogadores trocam de lado.':'Cada eliminatória terá um jogo.';
  modal(phaseTitle(next,s),`<p>${message}</p>
    <div class="draw-list">${fixtures.map(m=>`<div class="pair">
      <div>${sideLabel(0)}<b>${esc(t.players[m.home])}</b></div>
      <span>${third?(m.tie===1?'3.º lugar':'Final'+(twoLegs?' · '+m.round+'.ª mão':'')):(twoLegs?(m.round===1?'Ida':'Volta'):'VS')}${third?'<small>Campo '+m.console+'</small>':''}</span>
      <div>${sideLabel(1)}<b>${esc(t.players[m.away])}</b></div></div>`).join('')}</div>`,
    'Confirmar jogos',()=>{
      if(t!==original || !T.advance(next))return error('Os jogos mudaram. Volta a abrir esta fase.');
      t=next;persist();navigate('live');
    },{symbol:'check'});
}
function matchDone(s,m,item=t) {
  if(!m.score)return false;
  if(!s || (m.round===1 && item.stages[s].some(x=>x.tie===m.tie && x.round===2)))return true;
  return Liga.outcome(item.stages[s],m.tie).complete;
}

function matchSide(m,i,editable=false) {
  const id=i===0?m.home:m.away;
  return `<div class="side">${sideLabel(i)}${avatar(id)}<b>${esc(t.players[id])}</b>${editable && t.config.mode==='manual'?`<input class="team-name" name="team${i}" aria-label="Equipa de ${esc(t.players[id])}" maxlength="40" placeholder="Equipa" value="${esc(m.teams?.[i]??t.clubs[id])}" ${clubSearchAttrs}>`:`<small>${esc(m.teams?.[i]??t.clubs[id])}</small>`}</div>`;
}
function matchCard(s,index) {
  const m=t.stages[s][index],done=matchDone(s,m), available=T.canPlay(t,s,m);
  const label=done?'Editar resultado':!available?'Aguarda a 1.ª mão':m.score?'Registar penáltis':m.live?'Atualizar marcador':'Registar resultado';
  const stream=(t.streams||t.share?.streams)?.[(m.field||m.console)-1];
  const outcome=s?Liga.outcome(t.stages[s],m.tie):null;
  let detail='';
  if(m.pens) detail=`Penáltis ${m.pens.join(' – ')}`;
  else if(m.round===2 && outcome && available) detail=m.score?`Total ${outcome.goalsA} – ${outcome.goalsB}`:`1.ª mão · ${outcome.goalsA} – ${outcome.goalsB}`;
  return `<article class="match panel ${m.live?'live':''} ${done?'done':''}">
    <div class="line match-top">
      <div class="match-meta"><span class="ps ps${m.field||m.console}">${icon('game',17)}${fieldLabel(m.field||m.console)}</span>
        <small>${fixtureLabel(t,s,m)}</small></div>
      ${done?'<span class="finished-label">Terminado</span>':m.live?'<span class="live-label">Em direto</span>':
        `<span class="waiting-label">${m.score?'Aguarda penáltis':'Por jogar'}</span>`}</div>
    ${matchClock(m,s+':'+index)}
    <div class="versus">${matchSide(m,0)}
      <div class="score">${(m.score||m.live)?.join(' – ')||'VS'}${detail?`<small>${detail}</small>`:''}</div>${matchSide(m,1)}</div>
    ${m.live && stream && Sharing.validStream(stream)?`<a class="stream" href="${esc(stream)}" rel="noopener noreferrer" target="_blank">${icon('play',15)} Ver transmissão</a>`:''}
    ${!canScore(s)?'':button('score:'+s+':'+index,label,'btn '+(done?'quiet':'action'),done?'edit':available?'add':'time',available?'':'disabled')}
    </article>`;
}
function schedule() {
  if(!t.stages.length)return placeholder('calendar','Calendário de jogos','Quando confirmares o sorteio, os jogos aparecem aqui, organizados por turno e consola.');
  const matches=t.stages[stage], done=matches.filter(m=>matchDone(stage,m)).length;
  const slots=new Map();
  let first=0;
  matches.forEach((m,i)=>{
    if(pending && (m.score || m.live))return;
    if(playerFilter!==-1 && playerFilter!==m.home && playerFilter!==m.away)return;
    if(!slots.has(m.slot))slots.set(m.slot,[]);
    slots.get(m.slot).push(i);
    if(!first && !matchDone(stage,m))first=m.slot;
  });
  const list=[...slots],lastPage=Math.max(0,Math.ceil(list.length/pageSize)-1);
  const firstIndex=Math.max(0,list.findIndex(([slot])=>slot===first));
  if(!viewed)slotPage=Math.floor(firstIndex/pageSize);
  slotPage=Math.min(slotPage,lastPage);
  const pages=lastPage?`<div class="pages">${button('prev','Anterior','btn quiet','',slotPage?'':'disabled')}
    ${select('Página de turnos','page',slotPage,Array.from({length:lastPage+1},(_,i)=>[i,`Turnos ${list[i*pageSize][0]} – ${list[Math.min(list.length,(i+1)*pageSize)-1][0]}`]))}
    ${button('next','Seguinte','btn quiet','',slotPage===lastPage?'disabled':'')}</div>`:'';
  return `${phaseBanner()}
    <section class="panel controls">
      <div class="line progress-heading">${h2('calendar','Jogos')}<b>${done} / ${matches.length}</b></div>
      <progress max="${matches.length}" value="${done}" aria-label="Jogos concluídos"></progress>
      <div class="filters">
        ${select('Fase','stage',stage,t.stages.map((_,i)=>[i,phaseTitle(t,i)]))}
        ${select('Filtrar por jogador','filter',playerFilter,[[-1,'Todos os jogadores'],...t.players.map((p,i)=>[i,p])])}
        <label class="checkbox"><input type="checkbox" name="pending" ${pending?'checked':''}>Só por jogar</label>
        ${first?button('jump','Próximo turno','text-link','time'):''}
      </div>
    </section>
    ${pages}
    ${list.length?list.slice(slotPage*pageSize,(slotPage+1)*pageSize).map(([slot,ids])=>`<section class="slot" id="slot-${slot}">
      <h3>Turno ${slot}${ids.some(i=>matches[i].live)?'<span class="live-label">Em direto</span>':slot===first?'<span class="pill">Próximo</span>':''}</h3>
      <div class="grid-matches">${ids.map(i=>matchCard(stage,i)).join('')}</div></section>`).join(''):
      `<section class="placeholder"><h3>Sem jogos para este filtro</h3>${button('reset','Limpar filtros','btn quiet')}</section>`}
    ${pages}`;
}
function standings() {
  if(!t.stages.length)return placeholder('table','Classificação da liga','Assim que o torneio começar, cada resultado atualiza os pontos e os lugares de apuramento.');
  const rows=T.standings(t),q=T.cut(t),done=T.complete(t,0);
  const inPlay=t.stages[0].filter(m=>m.live && !m.score).length;
  return `${phaseBanner()}<section class="panel rankings">
    <div class="panel-title">${h2('table','Classificação')}${inPlay?`<span class="live-label">${games(inPlay)} em direto</span>`:'<span class="hint">Fase de liga</span>'}</div>
    ${inPlay?'<p class="hint provisional">Classificação provisória. Os totais já incluem os pontos dos jogos em direto.</p>':''}
    <div class="table-scroll"><table>
      <thead><tr><th>#</th><th>Jogador</th><th>J</th><th>V</th><th>E</th><th>D</th><th>GM</th><th>GS</th><th>DG</th><th>Pts</th></tr></thead>
      <tbody>${rows.map((r,i)=>`<tr class="${i<q?'qualifies':''} ${i+1===q?'cutoff':''}">
        <td>${i+1}</td><td><button class="player-link" data-action="player:${r.id}">${avatar(r.id)}<span>${esc(t.players[r.id])}<small>${esc(t.clubs[r.id]||'')}</small>${livePoints(r)}</span></button></td>
        <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td><td>${r.gf}</td><td>${r.ga}</td>
        <td>${r.gd>0?'+':''}${r.gd}</td><td><b>${r.pts}</b></td></tr>`).join('')}</tbody></table></div>
    <div class="legend"><b><i></i>${done?'Apurados':'Zona de apuramento'} · ${people(q)}</b>
      <p>J · Jogos &nbsp; V · Vitórias &nbsp; E · Empates &nbsp; D · Derrotas &nbsp; GM · Golos marcados &nbsp; GS · Golos sofridos &nbsp; DG · Diferença de golos</p>
      <p>Desempate por diferença de golos, golos marcados, vitórias e ordem do sorteio.</p>
    </div></section>`;
}
function bracket() {
  if(!t.stages.length)return placeholder('tree','Eliminatórias','Primeiro jogam todos contra todos. No fim da liga, os melhores classificados disputam as eliminatórias.');
  const q=T.cut(t), seeds=Liga.bracket(Array.from({length:q},(_,i)=>i+1)), rows=T.standings(t);
  const projected=T.complete(t,0);
  const columns=[];
  for(let s=1,size=q;s<=Math.log2(q);s++,size/=2) {
    const matches=t.stages[s];
    const ties=[],decisive=size===2 && plansThirdPlace();
    for(let i=0;i<(decisive?2:size/2);i++) {
      const bronze=decisive && i===1;
      const out=matches?Liga.outcome(matches,i):null;
      const live=matches?.find(m=>m.tie===i && m.live);
      if(live){
        const side=live.home===out.a?0:1;
        out.goalsA+=live.live[side];out.goalsB+=live.live[1-side];
      }
      const name=j=>{
        const seed=seeds[2*i+j];
        if(s===1)return projected?esc(t.players[rows[seed-1].id]):seed+'.º classificado';
        const prev=t.stages[s-1], tie=prev?Liga.outcome(prev,bronze?j:i*2+j):null;
        if(!tie?.complete)return bronze?'Vencido da meia-final '+(j+1):'A definir';
        const id=bronze?(tie.winner===tie.a?tie.b:tie.a):tie.winner;
        return esc(t.players[id]);
      };
      const score=(goals,id)=>out && (live || matches.some(m=>m.tie===i && m.score))
        ?`<b>${goals}${out.needsPens && out.complete && out.winner===id?' *':''}</b>`:'';
      ties.push(`${bronze?'<h3 class="bronze-heading">3.º lugar</h3>':''}<div class="tie${bronze?' bronze':''}">
        <div class="duel">
          <div class="${out && out.winner===out.a?'won':''}">${name(0)}${score(out?.goalsA,out?.a)}</div>
          <div class="${out && out.winner===out.b?'won':''}">${name(1)}${score(out?.goalsB,out?.b)}</div>
          ${matches?`<footer>${matches.map((m,k)=>m.tie!==i?'':button('score:'+s+':'+k,
            (m.round===2?'Volta':matches.some(x=>x.tie===i && x.round===2)?'Ida':'Jogo')+' · '+(m.live?'Em direto':m.score?m.score.join('–'):spectator?'Por jogar':'Registar'),m.live?'text-link duel-live':'text-link','',canScore(s) && T.canPlay(t,s,m)?'':'disabled')).join('')}</footer>`:''}
        </div></div>`);
    }
    columns.push(`<section><h3>${T.stages[size]}</h3><div class="round">${ties.join('')}</div></section>`);
  }
  return `${phaseBanner()}<section class="panel bracket"><div class="panel-title">${h2('tree','Eliminatórias') }
    ${button('games','Ver jogos','text-link','calendar')}</div>
    <p class="hint">${!projected?'O quadro fica definido quando todos terminarem a liga.':'O total de golos decide cada duelo. O asterisco indica uma vitória nos penáltis.'}</p>
    <div class="bracket-scroll"><div class="tree">${columns.join('')}</div></div></section>`;
}
function scoreModal(s,index) {
  const matches=t.stages[s],m=matches[index];
  if(!canScore(s) || !T.canPlay(t,s,m))return;
  const deciding=s>0 && !matches.some(x=>x.tie===m.tie && x.round>m.round);
  const first=m.round===2 && s?matches.find(x=>x.tie===m.tie && x.round===1):null;
  function inputs(key,values) {
    return `<div class="scores">${[0,1].map(i=>`<div>
      <button type="button" class="adjust" data-field="${key+i}" data-inc="-1" aria-label="Diminuir">${icon('remove',16)}</button>
      <input name="${key+i}" aria-label="${key==='g'?'Golos':'Penáltis'} de ${esc(t.players[i?m.away:m.home])}" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" value="${values?.[i]??''}" placeholder="0" autocomplete="off" ${key==='g'?(i?'required':'required autofocus'):''}>
      <button type="button" class="adjust" data-field="${key+i}" data-inc="1" aria-label="Aumentar">${icon('add',16)}</button>
    </div>`).join('')}</div>`;
  }
  modal(m.score?'Editar resultado':'Registar resultado',`<p class="context">${T.hasThirdPlace(t,s)?'':T.stageTitle(t,s)+' · '}${fixtureLabel(t,s,m)}<br>${fieldLabel(m.field||m.console)}</p>
    <div class="versus">${matchSide(m,0,true)}<div class="score">VS</div>${matchSide(m,1,true)}</div>
    ${inputs('g',m.score||m.live)}
    ${!m.score?`<div class="live-controls">${button('partial:'+s+':'+index,m.live?'Guardar marcador parcial':'Guardar como parcial','text-link','live')}
       ${m.live?button('stoplive:'+s+':'+index,'Limpar parcial','text-link','close'):''}</div>`:''}
    ${first?`<p class="context">1.ª mão nesta ordem · ${first.score[1]} – ${first.score[0]}<br><b id="aggregate"></b></p>`:''}
    ${deciding?`<p class="hint center">Inclui os golos do prolongamento no resultado.</p>
      <div id="pens" hidden><h3>Desempate por penáltis</h3>${inputs('p',m.pens)}</div>`:''}
    ${m.score?button('clear:'+s+':'+index,'Apagar resultado','text-link danger-link','trash'):''}`,
    m.live?'Terminar jogo':'Guardar resultado',data=>{
      const score=[+data.get('g0'),+data.get('g1')];
      const pens=deciding && !$('#pens').hidden?[+data.get('p0'),+data.get('p1')]:null;
      if(pens && pens[0]===pens[1])return error('O desempate tem de ter um vencedor.');
      const teams=t.config.mode==='manual'?[data.get('team0').trim(),data.get('team1').trim()]:null;
      if(teams && !teams.every(T.validTeam))return error('Verifica os nomes das equipas.');
      setScore(s,index,score,pens,teams);
    },{symbol:'check'});
  const form=$('#modal-form');form.dataset.scoreGame=s+':'+index;
  function sync() {
    if(!deciding)return;
    const a=form.elements.g0.value,b=form.elements.g1.value,ready=a!=='' && b!=='';
    const ga=Number(a)+(first?first.score[1]:0),gb=Number(b)+(first?first.score[0]:0);
    if(first)$('#aggregate').textContent=ready?'Total · '+ga+' – '+gb:'';
    const tie=ready && ga===gb;
    $('#pens').hidden=!tie;
    for(const field of [form.elements.p0,form.elements.p1]){field.disabled=!tie;field.required=tie;}
  }
  form.oninput=sync;
  form.querySelectorAll('.adjust').forEach(btn=>btn.onclick=()=>{
    const input=form.elements[btn.dataset.field];
    input.value=Math.min(99,Math.max(0,(Number(input.value)||0)+Number(btn.dataset.inc)));
    sync();
  });
  form.querySelectorAll('input').forEach(input=>input.onfocus=()=>input.select());
  form.elements.g0.select();sync();
}
function setScore(s,index,score,pens,teams=null) {
  const before=t, next=T.withScore(t,s,index,score,pens);
  if(teams)next.stages[s][index].teams=teams;
  const match=t.stages[s][index];
  const other=t.stages[s].findIndex(m=>m.tie===match.tie && m.round===2);
  const lostStage=next.stages.length<t.stages.length;
  const lostLeg=!!(s && match.round===1 && other!==-1 && (t.stages[s][other].score||t.stages[s][other].live) && !score);
  const save=()=>{
    if(before!==t){toast('Os resultados mudaram. Confirma novamente a alteração.');return;}
    const newChampion=T.champion(next)!==null && T.champion(t)===null;
    t=next;stage=Math.min(stage,t.stages.length-1);
    const finished=T.complete(t,s);
    update(score?'Resultado guardado.':'Resultado apagado.');
    if(newChampion || (finished && t.stages.length===s+1))window.scrollTo(0,0);
    else if(s && !finished && other>=0 && t.stages[s][other].score && !matchDone(s,t.stages[s][other]))scoreModal(s,other);
  };
  const withdraw=t.record && !R.matches(next,t.record);
  if(!score || lostStage || withdraw) {
    const warning=[lostLeg?'O resultado da segunda mão também será apagado.':'',lostStage?'Esta alteração apaga as fases seguintes e os respetivos resultados.':'',withdraw?'O torneio sai do histórico até voltares a apurar os dados.':'','Queres continuar?'].filter(Boolean).join(' ');
    confirmBox(!score?'Apagar resultado?':'Alterar apuramento?',warning,!score?'Apagar':'Confirmar',save,true);
  }else save();
}

// Um apuramento pertence à mesma revisão que os resultados que o justificam.
// O painel global lê apenas esses resumos e não muda o torneio em curso.
const onlineArchive=hosted || directLink;
const canCertify=()=>!lobby && (onlineArchive?editorRole==='owner':!spectator);
const archive=RecordsView({icon,button,select,esc,fmt,h2,modal,online:onlineArchive,canCertify});
let recordTimer, readVersion=0, preparing=false, certifying=false;
function enterArchive() {
  archive.active=true;
  if(onlineArchive)refreshArchive();
  else archive.load(tournaments.map((item,id)=>({id,title:item.title,record:item.record})));
}
async function refreshArchive() {
  if(tab!=='records' || !onlineArchive)return;
  const version=++readVersion;
  clearTimeout(recordTimer);
  try {
    const rows=await Live.records();
    if(version!==readVersion || tab!=='records')return;
    if(archive.load(rows))render();
  }catch{
    if(version!==readVersion || tab!=='records')return;
    archive.failed=true;
    render();
  }finally{
    if(version===readVersion && tab==='records' && !document.hidden)
      recordTimer=setTimeout(refreshArchive,30000);
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTimeout(recordTimer);
  else refreshArchive();
});
window.addEventListener('online',refreshArchive);

function prepareRecords(all) {
  if(!canCertify() || preparing || certifying)return;
  preparing=true;
  const currentItem=t;
  modal('Apurar dados','<p role="status">A verificar os jogos terminados…</p>');
  const form=$('#modal-form');
  const cancelled=()=>!dialog.open || form!==$('#modal-form') || !canCertify();
  runOnline(async()=>{
    const batch=[];
    let pending=0;
    function consider(item,id,doc) {
      if(item.record)return;
      const record=R.build(item);
      if(!record)return;
      if(item.share?.pending || flights.has(id) || findItem(id)?.share?.pending){pending++;return;}
      batch.push({id,title:item.title,item,record,doc,updated:item.updated});
    }
    if(!all){
      if(currentItem!==t || (onlineArchive && !t.share))return dialog.close();
      consider(t,onlineArchive?t.share.id:current,t.share?Sharing.snapshot(t):null);
    }else if(onlineArchive){
      for(const row of await Live.records()){
        if(cancelled())return;
        if(!Sharing.validId(row.id) || R.valid(row.record))continue;
        const doc=await Live.read(row.id);
        if(!doc)continue;
        consider(Sharing.restore(doc),row.id,doc);
      }
    }else{
      tournaments.forEach((item,i)=>consider(item,i,item.share?Sharing.snapshot(item):null));
    }
    if(cancelled())return;
    if(!batch.length){
      modal('Apurar dados',`<p>${pending?'Ainda há resultados por sincronizar. Aguarda pela gravação e tenta novamente.':'Não há torneios terminados por apurar.'}</p>
        <p class="hint">É preciso terminar a final e, quando houver, o jogo pelo 3.º lugar, incluindo os penáltis.</p>
        ${button('close','Fechar','btn big')}`);
      return;
    }
    batch.sort((a,b)=>b.record.finishedAt-a.record.finishedAt);
    modal(all?'Apurar torneios terminados':'Apurar dados do torneio',archive.review(batch,pending),
      onlineArchive?'Publicar no histórico':'Guardar no histórico',()=>{
        const selected=batch.filter((_,i)=>$('#modal-form').querySelector('[data-edition="'+i+'"]')?.checked!==false);
        if(!selected.length)return error('Seleciona pelo menos um torneio.');
        if(!certifying)runOnline(()=>saveRecords(selected));
      },{symbol:'medal'});
  }).finally(()=>{preparing=false;});
}
async function saveRecords(batch) {
  if(!canCertify() || certifying)return;
  certifying=true;
  const failures=[];
  try{
    if(batch.some(row=>row.doc) && await Live.role()!=='owner')return error('Entra com a conta do organizador.');
    for(const row of batch){
      const {id,doc,item,title,updated}=row, record={...row.record,at:Date.now()};
      try{
        if(!canCertify())throw Error('Sessão terminada.');
        if(doc){
          const key=onlineArchive?id:item.share?.id;
          const local=findItem(key);
          if(!key || local?.share?.pending || flights.has(key))throw Error('Há resultados por sincronizar.');
          const expected=doc.revision||0;
          // Não atualizar "updated". Apurar uma edição antiga não a torna a página inicial.
          const next={...doc,record,revision:expected+1};
          await Live.save(key,next,expected);
          if(findItem(key))receive(key,next);
        }else{
          if(onlineArchive || tournaments[id]!==item || item.updated!==updated || item.record ||
             item.share || corrupted || !R.matches(item,record))throw Error('Revê os resultados antes de apurar.');
          item.record=record;
          store();
          if(!saved){delete item.record;throw Error('Não foi possível guardar neste navegador.');}
        }
      }catch(err){
        failures.push(title+' — '+(err.conflict?'Os resultados mudaram. Volta a apurar.':err.message));
      }
    }
    const count=batch.length-failures.length;
    archive.active=false;
    if(failures.length){
      render();
      modal('Verificar apuramentos',`<p>${count} de ${batch.length} confirmados. Volta a verificar os restantes.</p>
        ${failures.map(msg=>`<p class="hint">${esc(msg)}</p>`).join('')}${button('close','Fechar','btn big')}`);
    }else{
      navigate('records');
      toast(fmt(count,'torneio apurado.','torneios apurados.'));
    }
  }finally{certifying=false;}
}


function library() {
  const finished=item=>fmt(item.stages.reduce((n,stage,s)=>n+stage.filter(m=>matchDone(s,m,item)).length,0),'jogo concluído','jogos concluídos');
  modal('Os meus torneios',`<div class="line library-actions">${button('new','Novo torneio','btn primary','add') }${button('import','Importar','btn','upload')}</div>
    <div class="line history-title"><h3>Torneios guardados</h3>${button('records','Histórico','text-link','medal')}</div>
    <div class="library-list">${tournaments.map((item,i)=>`<div class="library-item ${i===current?'chosen':''}">
      <button data-action="open:${i}" type="button"><b>${esc(item.title)}</b>
      <small>${i===current?'Aberto · ':''}${status(item)} · ${people(item.players.length)}</small>
      <small>${item.share?(item.share.pending?'Por enviar':'Online'):item.stages.length?'Cópia local':'Rascunho'}${item.stages.length?' · '+finished(item):''}</small>
      <small>${new Date(item.updated).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'})}</small></button>
      ${mini('export:'+i,'Exportar '+item.title,'export') }
      ${mini('delete:'+i,'Apagar '+item.title,'trash','red-hover')}
    </div>`).join('')}<div id="history-remote"></div></div>
    ${Live.configured?`<div class="line cloud-library">${button('online','Torneios públicos','text-link','live')}${button('account','Conta','text-link','person')}</div>`:''}
    <p class="hint">${hosted?'Os torneios iniciados ficam disponíveis online. Em Torneios públicos podes abrir os de outros dispositivos.':'Os torneios ficam guardados neste navegador.'} Exporta uma cópia de segurança dos resultados.</p>
    ${button('export','Exportar torneio atual','btn big','export') }`);
  const remote=$('#history-remote');
  if(hosted && editorRole==='owner' && remote)Live.list().then(rows=>{
    if(remote!==$('#history-remote'))return;
    remote.innerHTML=rows.filter(row=>Sharing.validId(row.id)&&!findItem(row.id)).map(row=>
      `<div class="library-item"><button data-action="remote:${row.id}" type="button"><b>${esc(row.title)}</b>
      <small>Online · ${new Date(+row.updated).toLocaleString('pt-PT',{dateStyle:'short',timeStyle:'short'})}</small></button></div>`).join('');
  }).catch(()=>{remote.textContent='Sem ligação ao histórico online.';});
}
function openRemote(id){
  if(!Sharing.validId(id)||editorRole!=='owner')return;
  runOnline(async()=>{
    const doc=await Live.read(id);
    if(!doc)return error('Este torneio já não está disponível.');
    const item=Sharing.restore(doc);
    item.share={id,streams:item.streams,pending:false};delete item.streams;
    const existing=findItem(id);
    if(existing)return switchTo(tournaments.indexOf(existing));
    tournaments.push(item);switchTo(tournaments.length-1);
  });
}
function newTournament(restart=false) {
  const root=t.title.replace(/ · \d+$/,'').slice(0,T.limits.title-7);
  let nameSuggestion=root, suffix=2;
  while(tournaments.some(x=>x.title===nameSuggestion))nameSuggestion=root+' · '+suffix++;
  modal(restart?'Reiniciar torneio':'Novo torneio',`<label class="stack">Nome<input autofocus name="title" value="${esc(nameSuggestion)}" maxlength="${T.limits.title}" required></label>
     ${t.players.length?`<label class="checkbox"><input name="repeat" type="checkbox" ${restart?'checked':''}>Reutilizar jogadores e formato atuais</label>`:''}
     ${!restart && directory?'<label class="checkbox"><input type="checkbox" name="choosePlayers">Escolher da lista de jogadores guardados</label>':''}
     <p class="hint">Começas com zero pontos e um novo sorteio. O torneio anterior fica no histórico com todos os resultados.</p>`,restart?'Reiniciar':'Criar torneio',data=>{
    const name=data.get('title').trim();
    if(!name)return error('Escreve o nome do torneio.');
    const next=T.blank(name);next.draft=true;
    if(data.has('repeat')) {next.players=t.players.slice();next.playerTeams=t.playerTeams?.slice()||[];next.config={...t.config};}
    tournaments.push(next);switchTo(tournaments.length-1);
    if(data.has('choosePlayers') && !data.has('repeat'))reusePlayers();
  });
  const repeat=dialog.querySelector('[name=repeat]'),choose=dialog.querySelector('[name=choosePlayers]');
  if(repeat && choose){
    repeat.onchange=()=>{if(repeat.checked)choose.checked=false;};
    choose.onchange=()=>{if(choose.checked)repeat.checked=false;};
  }
  dialog.querySelector('input')?.select();
}
function deleteTournament(i){
  const item=tournaments[i];
  if(!item || spectator || lobby)return;
  const id=item.share?.id, revision=item.revision;
  const count=item.stages.flat().filter(m=>m.score).length;
  modal('Apagar torneio?',`<p>Vais apagar <b>${esc(item.title)}</b> e os respetivos resultados (${games(count)}).${item.record?' Esta edição também sai do histórico e deixa de contar para os totais.':''}</p>
    <p class="hint">${id?'O torneio será removido do site e deste navegador. O link público deixará de funcionar.':'Esta cópia será removida deste navegador.'} ${i===current?'Serão abertas novas inscrições em branco.':''}</p>
    ${button('export:'+i,'Exportar cópia antes de apagar','btn quiet big','export')}`,'Apagar torneio',()=>runOnline(async()=>{
      if(tournaments[i]!==item || item.revision!==revision)return error('O torneio foi atualizado. Revê os dados e volta a tentar.');
      if(item.share?.pending || (id && flights.has(id)))return error('Aguarda pela sincronização dos resultados.');
      if(id){
        if(await Live.role()!=='owner')return error('Inicia sessão com a conta do organizador.');
        await Live.unpublish(id,revision);
        clearTimeout(retryTimers.get(id));retryTimers.delete(id);
        deferred.delete(id);baseline.delete(id);retryCounts.delete(id);
      }
      const pos=tournaments.indexOf(item);
      if(pos<0)return;
      const wasActive=pos===current;
      tournaments.splice(pos,1);
      if(wasActive){
        tournaments.push({...T.blank(),draft:true});
        switchTo(tournaments.length-1);
      }else{
        current=tournaments.indexOf(t);
        store();dialog.close();library();
      }
      toast('Torneio apagado.');
    }),{danger:true,symbol:'trash'});
}
function exportCopy(i=current) {
  const item=tournaments[i],a=document.createElement('a');
  const copy={...item};delete copy.share;
  const url=URL.createObjectURL(new Blob([JSON.stringify(copy)],{type:'application/json'}));
  a.href=url;
  a.download=(item.title.replace(/[^\p{L}\d_-]+/gu,'-').slice(0,50)||'Torneio')+'-'+new Date().toISOString().slice(0,10)+'.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
$('#import').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  e.target.value='';
  try {
    if(file.size>5000000)throw Error();
    const imported=JSON.parse(await file.text());
    delete imported.share;delete imported.streams;delete imported.record;
    if(!T.valid(imported))throw Error();
    imported.privateCopy=true;
    tournaments.push(imported);switchTo(tournaments.length-1);toast('Cópia importada. Usa Partilhar para a publicar.');
  } catch {error('Cópia inválida. Escolhe um ficheiro JSON exportado pelo Matchday.');}
};
function rules(){
  const q=T.cut(t), two=t.config.consoles===2;
  const pairings=q?Liga.bracket(Array.from({length:q},(_,i)=>i+1)):[];
  const ties=pairings.map((id,i)=>i%2?'':`<div class="line"><span>${q===2?'Final':'Jogo '+(1+i/2)}</span><b>${id}.º contra ${pairings[i+1]}.º</b></div>`).join('');
  modal('Regras do torneio',`<article class="rules-copy">
    <h3>Liga todos contra todos</h3>
    <p>Cada jogador defronta todos os outros ${t.config.legs===2?'duas vezes, uma em casa e outra fora. Os pontos acumulam nas duas voltas.':'uma vez.'} Com um número ímpar de jogadores, há uma folga por jornada.</p>
    <div class="points"><span><b>3</b> Vitória</span><span><b>1</b> Empate</span><span><b>0</b> Derrota</span></div>
    <p>Em igualdade de pontos contam, por ordem, a diferença de golos, os golos marcados, as vitórias e a ordem do sorteio inicial.</p>
    <h3>${two?'Dois campos em simultâneo':'Um campo'}</h3>
    <p>Quem joga em casa usa o comando da esquerda. Quem joga fora usa o da direita. Nos confrontos a duas mãos, trocam de lado na segunda.</p>
    <p>${two?'Quando há duas duplas disponíveis, podes iniciar os dois jogos em simultâneo.':'Os jogos acontecem um de cada vez.'} Consulta o calendário em Jogos e acompanha os marcadores no Live.</p>
    <p>Cada parte de 45 minutos dura 3 minutos reais. Por defeito há mais 2 minutos de descontos por parte (8 segundos reais). O relógio é uma estimativa. Em Live, o organizador pode pausar, acertar os minutos e alterar os descontos de cada campo. No intervalo, escolhe Iniciar 2.ª parte. Confirma o resultado em Terminar jogo.</p>
    <p>A classificação inclui os jogos da liga em direto. O 0–0 dá logo 1 ponto a cada jogador. Cada golo atualiza os pontos e os desempates. Ao terminar o jogo, o resultado final substitui o parcial. Só os resultados finais decidem o apuramento.</p>
    <p>Só o organizador pode publicar resultados. Usa + e − para corrigir os golos. O melhor marcador é quem marcou mais golos em jogos terminados, somando todos os clubes e fases. Os penáltis de desempate ficam de fora.</p>
    <h3>Quem passa?</h3>
    <p>${formatDescription()}</p>
    ${ties?`<div class="rule-cuts">${ties}</div>`:''}
    <h3>Desempate das eliminatórias</h3>
    <p>Conta o total das duas mãos ou o resultado do jogo único. Se houver empate, inclui o prolongamento e regista os penáltis à parte.</p>
    </article>`,'Entendi',()=>dialog.close(),{left:'<span></span>'});
}
document.addEventListener('input',e=>{if(e.target.id==='name'){scratch=e.target.value;e.target.setCustomValidity('');}});
document.addEventListener('submit',e=>{
  if(e.target.id!=='register')return;
  e.preventDefault();
  const field=$('#name'),message=addNames([field.value.trim()]);
  if(message){field.setCustomValidity(message);field.reportValidity();}
});
app.addEventListener('change',e=>{
  const {name,value,checked}=e.target;
  if(name==='record-order' && tab==='records'){archive.order=value;render();return;}
  if(['consoles','legs','ko','finalLegs','cut'].includes(name) && !t.stages.length && !spectator && !lobby){
    if(!(name==='cut'?cutOptions:legOptions).some(([choice])=>choice===+value))return;
    t.config[name]=+value;persist();render();
  }else if(name==='stage'){stage=+value;resetFilters();render();}
  else if(name==='filter'){playerFilter=+value;viewed=false;render();}
  else if(name==='pending'){pending=checked;viewed=false;render();}
  else if(name==='page'){slotPage=+value;viewed=true;render();window.scrollTo(0,0);}
});
document.addEventListener('click',e=>{
  const button=e.target.closest('button[data-action]');
  if(!button || button.disabled)return;
  const [act,...args]=button.dataset.action.split(':');
  if(lobby && !guestActions.includes(act))return;
  if(spectator && !historyActions.includes(act) && !(canCertify() && ['certify','certify-all'].includes(act)) && !['account','logout','online','attach','summary','live','setup','games','standings','bracket','player','rules','close','reset','next','prev','jump'].includes(act) && !(editorRole && (act==='startboth' || ((act.startsWith('clock') || ['start','goal','score','clear','partial','stoplive'].includes(act)) && canScore(+args[0])))))return;
  const [i,j]=args.map(Number);
  switch(act){
    case 'close':dialog.close();break;
    case 'records':navigate('records');break;
    case 'reload-records':refreshArchive();break;
    case 'career':archive.career(i);break;
    case 'edition':archive.edition(i);break;
    case 'certify':case 'certify-all':prepareRecords(act==='certify-all');break;
    case 'games':navigate('games',true,args[0]==='upcoming');break;
    case 'live':case 'summary':case 'setup':case 'bracket':case 'standings':navigate(act);break;
    case 'rename':editName();break;
    case 'edit':editName(i);break;
    case 'remove':
      if(t.stages.length)return;
      t.playerTeams?.splice(i,1);t.players.splice(i,1);
      update('',true);break;
    case 'batch':batch();break;
    case 'reuse-players':reusePlayers();break;
    case 'clubs':clubSettings();break;
    case 'defaults':
      if(!t.stages.length){t.config=T.blank().config;update('Formato padrão reposto.');}
      break;
    case 'draw':draw();break;
    case 'unlock':confirmBox('Voltar às inscrições?','O sorteio e o calendário serão descartados. Os jogadores e o formato serão mantidos.','Voltar às inscrições',()=>{
      t.order=[];t.clubs=[];t.stages=[];update();
    });break;
    case 'library':library();break;
    case 'new':newTournament();break;
    case 'restart':newTournament(true);break;
    case 'remote':openRemote(args[0]);break;
    case 'open':switchTo(i);break;
    case 'import':$('#import').click();break;
    case 'export':exportCopy(i);break;
    case 'account':account();break;
    case 'logout':runOnline(async()=>{await Live.logout();editorRole=null;dialog.close();if(hosted)location.replace(location.pathname);else render();});break;
    case 'refresh':loadPublicHome();break;
    case 'online':publicList();break;
    case 'attach':attach();break;
    case 'share':shareSettings();break;
    case 'copy':copyURL();break;
    case 'unpublish':unpublish();break;
    case 'startboth':both();break;
    case 'clockstart':case 'clockpause':case 'clockresume':case 'clockedit':case 'clocknext':controlClock(i,j,act);break;
    case 'start':case 'goal':liveScore(i,j,act,...args.slice(2).map(Number));break;
    case 'partial':case 'stoplive':partial(i,j,act==='stoplive');break;
    case 'delete':deleteTournament(i);break;
    case 'rules':rules();break;
    case 'advance':advance();break;
    case 'score':scoreModal(i,j);break;
    case 'clear':setScore(i,j,null,null);break;
    case 'reset':resetFilters();render();break;
    case 'next':case 'prev':slotPage+=act==='next'?1:-1;viewed=true;render();window.scrollTo(0,0);break;
    case 'jump':viewed=false;render();$('.slot:has(h3 .pill, h3 .live-label)')?.scrollIntoView({block:'start'});break;
    case 'player':resetFilters();playerFilter=i;stage=0;tab='games';render();window.scrollTo(0,0);break;
  }
});

function canScore(s) {
  return !lobby && (!spectator || (editorRole==='owner' && s===t.stages.length-1));
}
function controlClock(s,i,action) {
  const m=t.stages[s]?.[i];
  if(!canScore(s) || s!==t.stages.length-1 || !m?.live || m.score)return;
  const clock=Liga.clock,now=Date.now(),c=m.clock;
  const v=c && clock.read(c,now);
  if(action==='clockedit')return editClock(s,i,m);
  if(!c && action==='clockstart')m.clock=clock.start(1,now);
  else if(v?.running && action==='clockpause')m.clock={...c,elapsed:v.elapsed,since:null};
  else if(c?.since===null && !v.ended && action==='clockresume')m.clock={...c,since:now};
  else if(v?.ended && c.half===1 && action==='clocknext')m.clock=clock.start(2,now);
  else return;
  persist();render();
}
function editClock(s,i,m) {
  const c=m.clock||Liga.clock.start(),v=Liga.clock.read(c);
  const field=m.field||m.console;
  modal('Acertar relógio · Campo '+field,`
    <p class="hint">Copia o tempo da consola. Cada parte dura 3 minutos reais.</p>
    <div class="clock-form">
      <label class="stack">Parte${select('Parte','half',c.half,[[1,'1.ª parte'],[2,'2.ª parte']])}</label>
      <label class="stack">Descontos${select('Descontos','added',c.added,Array.from({length:16},(_,n)=>[n,'+'+n+' min']))}</label>
      <label class="stack">Minuto<input name="minute" type="number" min="0" max="105" inputmode="numeric" value="${v.minute}" required></label>
      <label class="stack">Segundo<input name="second" type="number" min="0" max="59" inputmode="numeric" value="${String(v.second).padStart(2,'0')}" required></label>
    </div>
    <label class="stack">Relógio${select('Relógio','state',c.since===null?'paused':'running',[['running','A contar'],['paused','Em pausa']])}</label>
    <p class="hint">A 2.ª parte começa aos 45 minutos. Para 45+2, indica o minuto 47 da 1.ª parte.</p>`,
    'Guardar relógio',data=>{
      const game=t.stages[s]?.[i];
      if(!canScore(s) || !game?.live || game.score || s!==t.stages.length-1)return error('O jogo já não está em direto.');
      const half=+data.get('half'),minute=+data.get('minute'),second=+data.get('second'),added=+data.get('added');
      const now=Date.now(),run=data.get('state')==='running';
      let next=Liga.clock.set(half,minute,second,added,run,now);
      if(!next)return error('Escolhe um tempo entre '+(half===1?'00':'45')+':00 e '+(45*half+added)+':00 para esta parte.');
      // Se só mudaram os descontos, manter o tempo decorrido enquanto o diálogo esteve aberto.
      if(m.clock && half===c.half && minute===v.minute && second===v.second){
        const current=Liga.clock.read(c,now);
        next.elapsed=Liga.clock.read({...next,elapsed:current.elapsed},now).elapsed;
      }
      game.clock=next;
      update('Relógio do Campo '+field+' atualizado.');
    },{symbol:'time'});
  const form=$('#modal-form');
  form.dataset.scoreGame=s+':'+i;
  form.onchange=e=>{
    if(e.target.name!=='half')return;
    form.elements.minute.value=e.target.value==='2'?45:0;
    form.elements.second.value='00';
    form.elements.added.value='2';
    form.elements.state.value='running';
  };
}
function liveScore(s,i,action,side,delta) {
  if(!canScore(s) || s!==t.stages.length-1)return;
  const m=t.stages[s][i];
  if(!m || m.score)return;
  if(action==='start') {
    const idx=T.liveGames(t).indexOf(m);
    if(idx<0 || m.live)return;
    m.live=[0,0];m.field=idx+1;m.clock=Liga.clock.start();
  }else{
    if(!m.live)return;
    m.live=m.live.slice();
    m.live[side]=Math.min(99,Math.max(0,m.live[side]+delta));
  }
  persist();render();
}
function both(){
  const pair=T.liveGames(t);
  if(!canScore(t.stages.length-1) || pair.length!==2 || !pair.every(m=>m && !m.score && !m.live))return;
  const now=Date.now();
  pair.forEach((m,i)=>{m.live=[0,0];m.field=i+1;m.clock=Liga.clock.start(1,now);});
  update('Os dois campos estão em direto.');
}
function partial(s,index,clear) {
  if(!canScore(s) || s!==t.stages.length-1)return;
  const m=t.stages[s][index];
  if(m.score)return;
  if(clear) {
    confirmBox('Limpar o marcador parcial?','O jogo volta a ficar por jogar.','Limpar',()=>{
      const currentGame=t.stages[s]?.[index];
      if(!currentGame?.live)return;
      delete currentGame.live;delete currentGame.field;delete currentGame.clock;update();
    });
    $('#modal-form').dataset.scoreGame=s+':'+index;return;
  }
  const form=$('#modal-form');
  const inputs=[form.elements.g0,form.elements.g1];
  if(inputs.some(input=>!input.reportValidity()))return;
  const idx=T.liveGames(t).indexOf(m);
  if(idx<0)return error('Este jogo ainda não tem campo disponível. Vê os próximos jogos na aba Live.');
  if(t.config.mode==='manual') {
    const teams=[form.elements.team0.value.trim(),form.elements.team1.value.trim()];
    if(!teams.every(T.validTeam))return error('Verifica os nomes das equipas.');
    m.teams=teams;
  }
  m.field=idx+1;
  if(!m.live)m.clock=Liga.clock.start();
  m.live=inputs.map(input=>Number(input.value));
  update('Marcador parcial atualizado.');
}

// O dono tem uma cópia local. Outros dispositivos usam apenas o link partilhado.
function syncLabel() {
  return !t.share?'Partilhar':t.share.pending?(flights.has(t.share.id)?'A enviar…':'Por enviar'):'Partilhado';
}
function watchStatus() {
  const statuses={online:'Online',offline:'Sem ligação',connecting:'A ligar…',error:'Falha na ligação'};
  return icon('live',18)+(t.share?.pending?syncLabel():statuses[connection]);
}
function refreshStatus(){
  if($('.share span'))$('.share span').textContent=syncLabel();
  if($('.saving span') && t.share && saved)
    $('.saving span').textContent=t.share.pending?'A aguardar confirmação':connection==='offline'?'Sem ligação':'Guardado online';
  if($('.watch-status'))$('.watch-status').innerHTML=watchStatus();
}
function findItem(id){return tournaments.find(item=>item.share?.id===id);}
function unavailable(text) {
  loaded=false;
  dialog.close();
  topbar.innerHTML='';
  app.innerHTML=`<div class="wrap content"><section class="panel placeholder">${icon('live',38)}<h2>Matchday</h2><p>${esc(text)}</p>
    <a class="text-link" href="./">Página inicial</a></section></div>`;
}
function receive(id,doc,force=false,mergeBase=null) {
  const old=findItem(id);
  if(!force && old?.share?.pending){
    deferred.set(id,doc);return;
  }
  if(!doc) {
    if(spectator){unavailable('O torneio não existe ou deixou de estar partilhado.');if(!location.search)setTimeout(()=>location.reload(),1800);}
    if(old){delete old.share;delete old.streams;old.privateCopy=true;store();if(!spectator && t===old)render();}
    return;
  }
  if(old && !force && old.revision>=doc.revision)return;
  let next;
  try{next=Sharing.restore(doc);}catch{
    if(spectator)unavailable('O torneio não é compatível com esta versão. Atualiza a página.');
    else toast('Não foi possível ler a cópia online.');
    return;
  }
  next.share={id,streams:next.streams,pending:!!mergeBase};delete next.streams;
  if(mergeBase)next.share.base=mergeBase;
  const index=spectator?0:tournaments.indexOf(old);
  if(index<0)return;
  baseline.set(id,structuredClone(mergeBase||doc));
  tournaments[index]=next;store();
  if(index!==current)return;
  const moved=next.stages.length!==t.stages.length;
  if(dialog.open && $('#modal-form')?.dataset.scoreGame) {
    const [s,i]=$('#modal-form').dataset.scoreGame.split(':').map(Number);
    if(JSON.stringify(next.stages[s]?.[i])!==JSON.stringify(t.stages[s]?.[i])){
      dialog.close();toast('Este jogo foi atualizado noutro dispositivo.');
    }
  }
  t=next;
  if(spectator && !loaded) {if(tab!=='records')tab='summary';loaded=true;}
  if(tab==='records' && old?.record?.at!==next.record?.at)refreshArchive();
  if(moved){stage=t.stages.length-1;resetFilters();}
  render();
}
function watch() {
  const id=spectator?query.get('torneio'):t.share?.creating?null:t.share?.id;
  if(id===watching && unsubscribe)return;
  unsubscribe?.();unsubscribe=null;watching=id;
  if(spectator)unavailable('A carregar o torneio…');
  if(!id || !Sharing.validId(id) || !Live.configured) {
    if(spectator)unavailable('Link do torneio inválido ou ligação indisponível.');
    return;
  }
  if(spectator)Live.role().then(role=>{editorRole=role==='owner'?'owner':null;if(loaded)render();}).catch(()=>{});
  else if(!t.share.pending)baseline.set(id,Sharing.snapshot(t));
  else if(t.share.base)baseline.set(id,t.share.base);
  unsubscribe=Live.watch(id,doc=>receive(id,doc),status=>{
    connection=status;refreshStatus();
    if(spectator && !loaded && ['error','offline'].includes(status))unavailable('Sem ligação ao torneio. A tentar novamente…');
    if(status==='online' && t.share?.pending)pushLive(t);
  });
}
// Aplicar alterações em campos distintos mesmo quando os dois telemóveis
// gravam a mesma revisão. Nunca substituir uma alteração ao mesmo jogo.
function mergeChanges(base,mine,remote) {
  if(!base || !remote)return null;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fields=['players','clubs','order','title','streams'];
  if(base.record?.at!==mine.record?.at || base.record?.at!==remote.record?.at)return null;
  if(fields.some(k=>!equal(base[k],mine[k])||!equal(base[k],remote[k])) ||
    base.results.length!==mine.results.length || base.results.length!==remote.results.length)return null;
  const result=JSON.parse(JSON.stringify(remote));
  for(const [s,stage] of mine.results.entries())for(const [i,game] of stage.entries()){
    const key=s+':'+i;
    const state=doc=>{
      const c=doc.clocks?.[key];
      return [doc.results[s][i],c && [c.half,c.elapsed,c.since,c.added]];
    };
    if(equal(state(mine),state(base)))continue;
    if(!equal(state(remote),state(base)) && !equal(state(mine),state(remote)))return null;
    result.results[s][i]=game;
    if(mine.clocks?.[key])(result.clocks??={})[key]=mine.clocks[key];
    else if(result.clocks)delete result.clocks[key];
  }
  result.updated=Date.now();
  try{Sharing.restore(result);}catch{return null;}
  return result;
}
function sameData(a,b){
  if(!a || !b)return false;
  const content=doc=>JSON.stringify({...Sharing.snapshot(Sharing.restore(doc)),revision:0,updated:0});
  return content(a)===content(b);
}
function retryLater(id){
  const attempt=retryCounts.get(id)||0;
  retryCounts.set(id,attempt+1);
  clearTimeout(retryTimers.get(id));
  retryTimers.set(id,setTimeout(()=>{
    retryTimers.delete(id);
    const item=findItem(id);
    if(item?.share?.pending)pushLive(item);
  },Math.min(30000,1500*2**Math.min(attempt,5))));
}
async function pushLive(item) {
  const id=item.share?.id;
  if(!id || !Live.configured || flights.has(id) || (hosted && editorRole!=='owner'))return;
  clearTimeout(retryTimers.get(id));retryTimers.delete(id);
  flights.set(id,true);
  let merges=0;
  try {
    while((item=findItem(id))?.share?.pending) {
      const previous=item.revision||0;
      const creating=item.share.creating===true;
      // Repetir o último pedido se a ligação caiu antes de chegar a confirmação.
      const snapshot=item.share.sent||Sharing.snapshot(item);
      snapshot.revision=previous+1;
      if(!spectator){item.share.sent=snapshot;store();}
      const version=snapshot.updated;
      try {
        if(creating)await Live.publish(id,snapshot);
        else await Live.save(id,snapshot,previous);
      } catch(err) {
        if(!err.conflict)throw err;
        const latest=await Live.read(id),local=findItem(id);
        if(!local)return;
        if(sameData(snapshot,latest)){
          snapshot.revision=latest.revision;
        }else{
          const combined=mergeChanges(local.share.base||baseline.get(id),Sharing.snapshot(local),latest);
          if(combined) {
            receive(id,combined,true,latest);
            if(++merges>3)throw Error('Outra sessão está a atualizar o torneio. Vou tentar novamente.');
            continue;
          }
          if(!spectator && latest){
            const backup=JSON.parse(JSON.stringify(local));
            delete backup.share;
            backup.privateCopy=true;
            backup.title=('Cópia local · '+backup.title).slice(0,T.limits.title);
            tournaments.push(backup);
          }
          receive(id,latest,true);
          toast(latest?'Confirma o resultado online.'+(!spectator?' Guardei a alteração em “Cópia local”.':''):'A partilha foi desativada.');
          return;
        }
      }
      const currentItem=findItem(id);if(!currentItem)return;
      baseline.set(id,structuredClone(snapshot));
      currentItem.revision=snapshot.revision;
      currentItem.share.pending=currentItem.updated!==version;
      delete currentItem.share.creating;
      delete currentItem.share.sent;
      if(currentItem.share.pending)currentItem.share.base=snapshot;
      else delete currentItem.share.base;
      retryCounts.delete(id);
      store();
      if(creating && currentItem===t){watch();toast('Torneio online. O link está em Partilhado.');}
    }
  } catch(err) {
    if(spectator){
      if(baseline.get(id))receive(id,baseline.get(id),true);
      try{receive(id,await Live.read(id),true);}catch{}
    }else if(!err.permanent)retryLater(id);
    toast((spectator?'Alteração não confirmada. ':'Guardado só localmente. ')+err.message);
  }finally{
    flights.delete(id);
    if(deferred.has(id) && !findItem(id)?.share?.pending) {
      const doc=deferred.get(id);
      deferred.delete(id);
      if(findItem(id))receive(id,doc);
    }
    refreshStatus();
  }
}
window.addEventListener('online',()=>{for(const item of tournaments)if(item.share?.pending)pushLive(item);});
function runOnline(fn) {
  const form=$('#modal-form');
  const submit=form?.querySelector('[type=submit]');
  if(submit)submit.disabled=true;
  return Promise.resolve().then(fn).catch(e=>{
    if(dialog.open)error(e.message||'Ligação indisponível.');
    else toast(e.message||'Ligação indisponível.');
  }).finally(()=>{if(submit)submit.disabled=false;});
}
function login(after=account) {
  modal('Acesso do organizador',`<p>Entra para gerir o torneio. Qualquer pessoa pode acompanhar os jogos sem iniciar sessão.</p>
    <label class="stack">Email<input autofocus type="email" name="email" autocomplete="username" required></label>
    <label class="stack">Palavra-passe<input type="password" name="password" required autocomplete="current-password"></label>
    <p class="hint">A sessão fica iniciada neste navegador. Usa um dispositivo de confiança.</p>`,
    'Entrar',data=>runOnline(async()=>{
      await Live.login(data.get('email'),data.get('password'));
      editorRole=await Live.role();
      if(editorRole!=='owner'){await Live.logout();return error('Este endereço só tem acesso de leitura. A edição está reservada ao email do organizador.');}
      dialog.close();
      if(lobby || (spectator && !directLink)){
        if(location.search)location.replace(location.pathname+location.hash);
        else location.reload();
        return;
      }
      render();await after();
    }));
}
function account(){
  runOnline(async()=>{
    const email=await Live.user();
    if(!email)return login();
    editorRole=await Live.role();
    if(spectator && loaded)render();
    const msg=editorRole==='owner'?'Organizador':'Espectador';
    modal('A minha conta',`<h3>${msg}</h3><p>${esc(email)}</p>
      ${!editorRole?'<p class="hint">Apenas a conta do organizador pode editar resultados.</p>':''}

      ${editorRole==='owner' && spectator?button('attach','Abrir como organizador','btn big','trophy'):''}
      ${editorRole==='owner' && !spectator && t.stages.length?button('share','Partilhar torneio','btn big primary','share'):''}
      ${button('logout','Terminar sessão','btn quiet big')}`);
  });
}
function publicList(){
  runOnline(async()=>{
    const rows=await Live.list();
    modal('Torneios públicos',`<p class="hint">Acompanha os resultados sem conta. Só o organizador pode alterar os resultados.</p>
      <div class="library-list">${rows.map(r=>`<a class="public-item" href="${esc(Live.url(r.id))}">${icon('live',19)}${esc(r.title)}${icon('right',16)}</a>`).join('')||'<p>Ainda não há torneios públicos.</p>'}</div>
      ${button('account','A minha conta','btn big','person')}`);
  });
}
function attach(){
  if(!spectator || editorRole!=='owner' || !loaded)return;
  try{
    const data=JSON.parse(localStorage.getItem(KEY))||{list:[],active:0};
    const i=data.list.findIndex(x=>x.share?.id===t.share.id);
    data.active=i<0?data.list.push(t)-1:i;
    if(i>=0 && !data.list[i].share?.pending)data.list[i]=t;
    localStorage.setItem(KEY,JSON.stringify(data));
    location.replace(location.pathname+location.hash);
  }catch{error('Este navegador não conseguiu guardar o torneio.');}
}
function copyURL(){
  const field=$('#live-url');field.select();
  navigator.clipboard?.writeText(field.value).then(()=>{$('#copied').textContent='Link copiado.';}).catch(()=>{$('#copied').textContent='Copia o link selecionado.';});
}
function shareSettings(){
  if(!Live.configured){modal('Partilha desativada','<p>Configura o projeto Supabase em cloud-config.js.</p>');return;}
  if(t.share?.pending){
    if(!flights.has(t.share.id))pushLive(t);
    refreshStatus();
    toast('A confirmar a gravação online…');
    return;
  }
  runOnline(async()=>{
    if(!await Live.user())return login(shareSettings);
    editorRole=await Live.role();
    if(editorRole!=='owner')return account();
    const shared=t.share, id=shared?.id||crypto.randomUUID();
    const link=Live.url(id,true);
    modal(shared?'Partilhar torneio':'Publicar resultados',`${shared?`<p>Quem abrir o link pode acompanhar os jogos sem conta.</p>
      <div class="line copy"><input id="live-url" readonly aria-label="Link público" value="${esc(link)}">${button('copy','Copiar','btn','share')}</div><small id="copied"></small>
`:
      '<p>O nome do torneio, os jogadores, os clubes, os links e os resultados ficarão públicos. Usa alcunhas se preferires.</p>'}
      ${Array.from({length:t.config.consoles},(_,i)=>`<label class="stack">Transmissão opcional · ${fieldLabel(i+1)}<input name="url${i}" type="url" maxlength="500" placeholder="Link do YouTube ou Twitch" value="${esc(shared?.streams?.[i]||'')}"></label>`).join('')}
      ${shared?button('unpublish','Desativar partilha','text-link danger-link','close'):''}`,
      shared?'Guardar e sincronizar':'Publicar torneio',data=>runOnline(async()=>{
        const streams=Array.from({length:t.config.consoles},(_,i)=>data.get('url'+i).trim());
        if(!streams.every(Sharing.validStream))return error('Usa ligações HTTPS do YouTube ou Twitch.');
        if(!link)return error('Falta o endereço do GitHub Pages em cloud-config.js.');
        if(shared) {t.share.streams=streams;update('Alterações guardadas.');return;}
        const item=t,doc=Sharing.snapshot(item);
        doc.streams=streams;doc.revision=1;
        await Live.publish(id,doc);
        delete item.privateCopy;item.share={id,streams,pending:false};item.revision=1;
        baseline.set(id,structuredClone(doc));
        store();watch();render();shareSettings();
      }),{symbol:'share'});
  });
}
function unpublish(){
  confirmBox('Desativar a partilha?','O torneio sai do site e do histórico público. A tua cópia local mantém-se.','Desativar',()=>runOnline(async()=>{
    const item=t,id=item.share.id;
    await Live.unpublish(id,item.revision);
    item.privateCopy=true;
    delete item.share;delete item.revision;store();watch();render();toast('Partilha desativada.');
  }),true);
}


document.addEventListener('change',event=>{
  const input=event.target;
  if(!input.matches('input[data-default-club],input[data-club]') || lobby || t.config.mode!=='manual')return;
  if(input.value===input.defaultValue)return;
  const value=input.value.trim();
  if(!T.validTeam(value)){
    input.value=input.defaultValue;
    if(dialog.open)error('Verifica o nome da equipa.');else toast('Verifica o nome da equipa.');
    return;
  }
  if(input.hasAttribute('data-default-club')) {
    if(spectator || t.stages.length)return;
    const id=Number(input.dataset.defaultClub);
    if(!t.playerTeams?.length)t.playerTeams=t.players.map(()=>'');
    t.playerTeams[id]=value;
    const other=app.querySelector('[data-default-club="'+id+'"]');
    if(other)other.value=value;
  }else{
    const [s,index,side]=input.dataset.club.split(':').map(Number);
    if(!canScore(s))return;
    const m=t.stages[s]?.[index];if(!m)return;
    m.teams??=['',''];m.teams[side]=value;
  }
  input.defaultValue=value;
  persist();refreshStatus();
});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter' && e.target.matches('input[data-club],input[data-default-club]')) {
    e.preventDefault();e.target.blur();
  }
});
let publicTimer,notice='';
function renderLobby() {
  const inline=tab==='live'||tab==='summary';
  const headline=tab==='games'?'Calendário':tab==='bracket'?'Eliminatórias':tab==='standings'?'Classificação':'À espera do torneio';
  const message=notice||'Quando o organizador publicar o torneio, os resultados aparecem aqui automaticamente.';
  app.innerHTML=header()+`<div class="wrap content lobby">
    <div class="panel-title">${h2(inline?'live':'trophy',headline)}${button('refresh','Atualizar','text-link','repeat')}</div>
    <p class="hint">${esc(message)}</p>
    ${inline?`<div class="grid-matches">${[1,2].map(n=>`<section class="panel empty-field">
      <div class="line"><span class="ps ps${n}">${icon('game',19)}${fieldLabel(n)}</span><small>Livre</small></div>
      <img src="lineup.svg" alt="" width="184"><h3>Sem jogo em curso</h3>
    </section>`).join('')}</div>`:
    `<section class="panel placeholder">${icon(tab==='games'?'calendar':tab==='bracket'?'tree':'table',38)}
    <h3>O torneio ainda não começou.</h3>${button('summary','Ver resumo','btn')}</section>`}
  </div>`;
}
let checking=false;
async function loadPublicHome() {
  if(directLink || (!lobby && !spectator) || checking)return;
  checking=true;clearTimeout(publicTimer);
  try {
    const list=await Live.list();
    if(list.length && !dialog.open && !t.share?.pending && (lobby || list[0].id!==watching)){
      query.set('torneio',list[0].id);
      spectator=true;lobby=false;
      tournaments=[T.blank()];current=0;t=tournaments[0];saved=true;
      watch();return;
    }
    notice='';
  } catch {notice='Não foi possível carregar os torneios. A tentar novamente.';}
  finally {
    checking=false;
    publicTimer=setTimeout(loadPublicHome,lobby?10000:45000);
  }
  if(lobby)render();
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden && hosted && !directLink && (lobby||spectator))loadPublicHome();
});
// Um novo dispositivo do organizador começa pela versão pública mais recente.
// Um rascunho local em preparação, uma cópia privada ou um envio pendente tem prioridade.
async function resumeOnline(){
  if(t.share || t.draft || t.privateCopy || corrupted || (t.players.length && !t.stages.length))return;
  const local=t;
  const list=await Live.list();
  if(local!==t)return;
  if(list.length){
    const id=list[0].id;
    const doc=await Live.read(id);
    if(local!==t || !doc)return;
    const next=Sharing.restore(doc);
    if(local.stages.length){
      if(!sameData(Sharing.snapshot(local),doc)){
        // Uma cópia antiga não deve substituir resultados de outro dispositivo.
        local.privateCopy=true;
        if(local.title!==next.title || JSON.stringify(local.players)!==JSON.stringify(next.players) ||
          JSON.stringify(local.order)!==JSON.stringify(next.order)){
          store();return;
        }
        local.title=('Cópia local · '+local.title).slice(0,T.limits.title);
        current=tournaments.length;
      }
    }
    next.share={id,streams:next.streams,pending:false};delete next.streams;
    t=tournaments[current]=next;tab='summary';stage=t.stages.length-1;
    store();
  }else if(shouldPublish(local)){
    queuePublication(local);
    store();
  }
}
window.addEventListener('matchday:logout',()=>{
  if(editorRole!=='owner')return;
  editorRole=null;
  if(hosted)location.reload();
});
let checkSessionAgain=false;
async function retrySession() {
  if(!checkSessionAgain || document.hidden)return;
  checkSessionAgain=false;
  try {
    if(await Live.role()==='owner')location.reload();
  } catch {checkSessionAgain=true;}
}
window.addEventListener('online',retrySession);
document.addEventListener('visibilitychange',retrySession);
async function startApp() {
  if(spectator){watch();return;}
  if(hosted){
    app.innerHTML='<div class="wrap placeholder">A abrir o Matchday…</div>';
    try{editorRole=await Live.role();}catch{checkSessionAgain=true;}
    if(editorRole!=='owner'){
      t=T.blank();tab='summary';render();
      if(query.has('conta') || query.has('registo'))login();
      await loadPublicHome();return;
    }
    lobby=false;
    if(location.search)history.replaceState(history.state,'',location.pathname+location.hash);
    try{await resumeOnline();}catch{toast('Não foi possível consultar os torneios online. Verifica a ligação.');}
  }
  startDirectory();
  render();watch();
  for(const item of tournaments)if(item.share?.pending)pushLive(item);
}
startApp();
})();
