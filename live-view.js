'use strict';
// Uma vista para controlar os marcadores e outra para acompanhar o torneio.
function LiveView({t,T,button,icon,esc,h2,avatar,phaseBanner,matchDone,canEdit,tab,liveGames}) {
  const s=t.stages.length-1;
  if(s<0) return `<section class="panel placeholder">${icon('game',42)}<h2>À espera do sorteio</h2>
    <p>Os jogos aparecem aqui assim que o torneio começar.</p>${button('setup','Preparar torneio','btn primary')}</section>`;
  const matches=t.stages[s];
  const pending=matches.filter(m=>!matchDone(s,m));
  const running=pending.filter(m=>m.live);
  const startBoth=canEdit && liveGames.length===2 && liveGames.every(m=>m && !m.score && !m.live);
  const phase=T.stageTitle(t,s);
  const label=(m,stage=s)=>stage===0?'Jornada '+m.round:
    t.stages[stage].some(a=>a.round===2)?m.round+'.ª mão':'Jogo único';
  const name=(m,i)=>esc(t.players[i?m.away:m.home]);
  const club=(m,i)=>esc(m.teams?.[i] || t.clubs[i?m.away:m.home]);
  const ps=n=>`<span class="ps ps${n}">${icon('game',18)}Campo ${n} · PS5</span>`;
  function stream(m) {
    const url=(t.streams||t.share?.streams)?.[(m.field||m.console)-1];
    return m.live && url && Sharing.validStream(url)
      ? `<a class="stream" href="${esc(url)}" rel="noopener noreferrer" target="_blank">${icon('play',16)}Ver transmissão</a>` : '';
  }
  function aggregate(m) {
    if(!s || m.round!==2) return '';
    const first=matches.find(x=>x.tie===m.tie && x.round===1)?.score;
    if(!first) return '';
    const score=m.score||m.live;
    return score?`Total · ${first[1]+score[0]} – ${first[0]+score[1]}`:`1.ª mão · ${first[1]} – ${first[0]}`;
  }
  function scorer(m,i,key) {
    const score=(m.live||m.score)?.[i];
    const control=delta=>button(`goal:${key}:${i}:${delta}`,'','lv-goal',delta>0?'add':'remove',
      `aria-label="${delta>0?'Adicionar golo a':'Retirar golo a'} ${name(m,i)}" ${score===0 && delta<0 || score===99 && delta>0?'disabled':''}`);
    return `<div class="side">${avatar(i?m.away:m.home)}<b>${name(m,i)}</b><small>${club(m,i)}</small></div>
      <div class="lv-score">${score??'–'}</div>
      ${m.live && canEdit?`<div class="lv-adjust">${control(-1)}${control(1)}</div>`:''}`;
  }
  function consoleCard(n) {
    const m=liveGames[n-1];
    if(!m) return `<article class="panel lv-board"><div>${ps(n)}</div>
      <div class="lv-idle">${icon('game',42)}<h3>Campo livre</h3><p>Sem jogo disponível de momento.</p></div></article>`;
    const key=s+':'+matches.indexOf(m), done=matchDone(s,m);
    const busy=running.some(x=>x!==m && [x.home,x.away].some(id=>id===m.home || id===m.away));
    const state=done?'Terminado':m.live?'Em direto':m.score?'Aguarda penáltis':'Por jogar';
    const detail=m.pens?'Penáltis · '+m.pens.join(' – '):aggregate(m);
    let actions='';
    if(done) actions='<small>A aguardar o fim do turno</small>';
    else if(busy) actions='<small>Um dos jogadores está no outro campo.</small>';
    else if(canEdit) {
      if(m.live) actions=button('stoplive:'+key,'Limpar parcial','text-link','close')
        +button('score:'+key,'Terminar jogo','btn primary','check');
      else if(m.score) actions=button('score:'+key,'Registar penáltis','btn primary','edit');
      else actions=button('start:'+key,'Iniciar jogo',startBoth?'btn action':'btn primary','play');
    }
    return `<article class="panel lv-board ${m.live?'lv-on':''}">
      <header class="line">${ps(n)}<span class="lv-state">${state}</span></header>
      <small class="lv-label">Turno ${m.slot} · ${label(m)}</small>
      <div class="lv-pitch">${scorer(m,0,key)}<span aria-hidden="true">${m.score||m.live?'–':'VS'}</span>${scorer(m,1,key)}</div>
      ${detail?`<b class="lv-total">${detail}</b>`:''}
      ${stream(m)}${actions?`<footer>${actions}</footer>`:''}
    </article>`;
  }
  function live() {
    if(!pending.length) return recentGames();
    return `<div class="panel-title lv-title">${h2('live',liveGames.length===1?'Campo':'Campos')}
      ${button('games','Ver jogos','text-link','calendar')}
      ${startBoth?button('startboth','Iniciar os dois jogos','btn primary','play'):''}</div>
      <section class="grid-matches lv-boards">${Array.from({length:t.config.consoles},(_,i)=>consoleCard(i+1)).join('')}</section>
      <p class="hint lv-help">${canEdit?'Atualiza os golos de cada campo durante o jogo. ':''}Os resultados parciais não contam para a classificação.</p>`;
  }
  function fixture(m,stage=s) {
    const score=m.score||m.live;
    const subtitle=m.pens?'Penáltis · '+m.pens.join(' – '):m.score && !matchDone(stage,m)?'Aguarda penáltis':
      stage===s && !m.score?aggregate(m):'';
    return `<div class="lv-fixture ${m.live?'lv-on':''}">
      <div class="lv-info"><span class="ps ps${(m.field||m.console)}">Campo ${(m.field||m.console)}</span>
      ${m.live?'<span class="lv-state">Em direto</span>':''}
      <small>${m.score?T.stageTitle(t,stage):'Turno '+m.slot} · ${label(m,stage)}</small></div>
      <div class="lv-result">
        <div><b>${name(m,0)}</b><small>${club(m,0)}</small></div>
        <strong>${score?score.join(' – '):'VS'}</strong>
        <div><b>${name(m,1)}</b><small>${club(m,1)}</small></div>
      </div>
      ${subtitle?`<small class="center">${subtitle}</small>`:''}${stream(m)}</div>`;
  }
  function recentGames() {
    const recent=t.stages.flatMap((stage,j)=>stage.filter(m=>matchDone(j,m)).map(m=>({m,j})))
      .reverse().sort((x,y)=>(y.m.finishedAt||0)-(x.m.finishedAt||0)).slice(0,4);
    return `<section class="panel lv-list">
      <div class="panel-title">${h2('time','Últimos resultados')}${button('games','Ver jogos','text-link')}</div>
      ${recent.length?recent.map(({m,j})=>fixture(m,j)).join(''):'<p class="hint">Ainda não há jogos terminados.</p>'}</section>`;
  }
  function leaders() {
    const rows=T.standings(t).slice(0,5);
    return `<section class="panel lv-list">
      <div class="panel-title">${h2('table','Classificação')}${button('standings','Ver todos','text-link')}</div>
      <ol class="lv-leaders">${rows.map((r,i)=>`<li><span>${i+1}</span>${avatar(r.id)}
        <b>${esc(t.players[r.id])}<small>${r.played===1?'1 jogo':r.played+' jogos'}</small></b>
        <strong>${r.pts} pts</strong></li>`).join('')}</ol></section>`;
  }
  function summary() {
    const done=matches.length-pending.length;
    const goals=t.stages.reduce((acc,stage,j)=>stage.reduce((sum,m)=>sum+(matchDone(j,m)?m.score[0]+m.score[1]:0),acc),0);
    const next=[...new Set([...liveGames,...pending])].filter(m=>m && !m.live).slice(0,4);
    return `<section class="panel lv-progress">
      <div class="panel-title">${h2('grid',phase)}${button('bracket','Eliminatórias','text-link','tree')}</div>
      <progress value="${done}" max="${matches.length}" aria-label="Jogos terminados nesta fase"></progress>
      <div class="line"><span><b>${done} / ${matches.length}</b> jogos nesta fase</span>
        <span><b>${goals}</b> ${goals===1?'golo':'golos'} no torneio</span></div></section>
      <div class="lv-summary">
        ${pending.length?`<div class="lv-column">
          <section class="panel lv-list">
            <div class="panel-title">${h2('live','Em direto')}${button('live',canEdit?'Gerir jogos':'Ver jogos','text-link')}</div>
            ${running.length?running.map(m=>fixture(m)).join(''):'<p class="hint">Nenhum jogo a decorrer.</p>'}</section>
          ${next.length?`<section class="panel lv-list">
            <div class="panel-title">${h2('calendar','Próximos jogos')}${button('games','Ver todos','text-link')}</div>
            ${next.map(m=>fixture(m)).join('')}</section>`:''}</div>`:recentGames()}
        <div class="lv-column">${pending.length?recentGames():''}${leaders()}</div>
      </div>`;
  }
  return phaseBanner()+(tab==='live'?live():summary());
}
