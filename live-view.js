'use strict';
const clubSearchAttrs='role="combobox" aria-autocomplete="list" aria-expanded="false" autocomplete="off" spellcheck="false" data-club-search';
function fieldLabel(n) {
  const owner = n === 1 ? 'Victor' : 'Helmar';
  return `Campo ${n} · PS5 (Play do ${owner})`;
}
function phaseTitle(t,s) {
  return Tournament.hasThirdPlace(t,s)?'Final e 3.º lugar':Tournament.stageTitle(t,s);
}
function fixtureLabel(t,s,m) {
  if(!s)return 'Jornada '+m.round;
  const two=t.stages[s].some(g=>g.tie===m.tie && g.round===2);
  const leg=two?m.round+'.ª mão':'Jogo único';
  if(!Tournament.hasThirdPlace(t,s))return leg;
  return m.tie===1?'3.º lugar':two?'Final · '+leg:'Final';
}

function livePoints(row) {
  if(row.livePts===undefined)return '';
  return `<span class="live-points">Em direto · +${row.livePts} ${row.livePts===1?'pt':'pts'}</span>`;
}

function clockButton(key, value, button) {
  if(!value)return button('clockstart:'+key,'Iniciar relógio','clock-action','play');
  if(value.ended)return value.half===1?button('clocknext:'+key,'Iniciar 2.ª parte','clock-action','play'):'';
  return value.running?button('clockpause:'+key,'Pausar','clock-action','pause'):
    button('clockresume:'+key,'Retomar','clock-action','play');
}

function clockDigits(c,v) {
  return `<span role="timer" class="clock-digits">${v.digits}</span>
    <span class="clock-extra" ${v.extra?'':'hidden'}>+${c.added}′</span>`;
}

function matchClock(m,key) {
  if(!m.live || !m.clock)return '';
  const v=Liga.clock.read(m.clock);
  return `<div class="match-clock compact" data-clock="${key}">
    <span class="clock-phase">${v.label}</span>${clockDigits(m.clock,v)}
  </div>`;
}

function sideLabel(i) {
  return i===0
    ? '<span class="control-side home"><strong><span aria-hidden="true">← </span>Casa</strong> <span>Comando esquerdo</span></span>'
    : '<span class="control-side away"><strong>Fora<span aria-hidden="true"> →</span></strong> <span>Comando direito</span></span>';
}

// Uma vista para controlar os marcadores e outra para acompanhar o torneio.
function LiveView({t,T,button,icon,esc,h2,avatar,phaseBanner,matchDone,canEdit,tab,liveGames}) {
  const s=t.stages.length-1;
  if(s<0) return `<section class="panel placeholder">${icon('game',42)}<h2>À espera do sorteio</h2>
    <p>Os jogos aparecem aqui assim que o torneio começar.</p>${button('setup','Preparar torneio','btn primary')}</section>`;
  const matches=t.stages[s];
  const topScorers=T.scorers(t);
  const pending=matches.filter(m=>!matchDone(s,m));
  const running=pending.filter(m=>m.live);
  const startBoth=canEdit && liveGames.length===2 && liveGames.every(m=>m && !m.score && !m.live);
  const phase=phaseTitle(t,s);
  const label=(m,stage=s)=>fixtureLabel(t,stage,m);
  const name=(m,i)=>esc(t.players[i?m.away:m.home]);
  const club=(m,i)=>esc(m.teams?.[i] ?? t.clubs[i?m.away:m.home] ?? '');
  const ps=n=>`<span class="ps ps${n}">${icon('game',18)}${fieldLabel(n)}</span>`;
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
    const team=canEdit && t.config.mode==='manual'
      ? `<input type="text" data-club="${key}:${i}" aria-label="Equipa de ${name(m,i)}" placeholder="Equipa"
          maxlength="${T.limits.team}" value="${club(m,i)}" ${clubSearchAttrs}>`
      : `<small>${club(m,i)}</small>`;
    const control=delta=>button(`goal:${key}:${i}:${delta}`,'','lv-goal',delta>0?'add':'remove',
      `aria-label="${delta>0?'Adicionar golo a':'Retirar golo a'} ${name(m,i)}" ${score===0 && delta<0 || score===99 && delta>0?'disabled':''}`);
    return `<div class="side">${sideLabel(i)}${avatar(i?m.away:m.home)}<b>${name(m,i)}</b>${team}</div>
      <div class="lv-score">${score??'–'}</div>
      ${m.live && canEdit?`<div class="lv-adjust">${control(-1)}${control(1)}</div>`:''}`;
  }
  function consoleCard(n) {
    const m=liveGames[n-1];
    if(!m) return `<article class="panel lv-board"><div>${ps(n)}</div>
      <div class="lv-idle">${icon('game',42)}<h3>Campo livre</h3><p>Sem jogo disponível de momento.</p></div></article>`;
    const key=s+':'+matches.indexOf(m), done=matchDone(s,m);
    const time=m.live && m.clock?Liga.clock.read(m.clock):null;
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
    return `<article class="panel lv-board ${m.live?'lv-on':''}"${time?` data-clock="${key}"`:''}>
      <header class="line">${ps(n)}<span class="lv-state">${state}</span></header>
      <small class="lv-label">Turno ${m.slot} · ${label(m)}${time?` · <span class="clock-phase">${time.label}</span>`:''}</small>
      ${canEdit && m.live?`<div class="clock-actions"><span data-clock-primary>${clockButton(key,time,button)}</span>
        ${button('clockedit:'+key,'Acertar','clock-action secondary','tune')}</div>`:''}
      <div class="lv-pitch">${scorer(m,0,key)}
        ${time?`<div class="clock-readout">${clockDigits(m.clock,time)}</div>`:''}
        <span aria-hidden="true">${m.score||m.live?'–':'VS'}</span>${scorer(m,1,key)}</div>
      ${detail?`<b class="lv-total">${detail}</b>`:''}
      ${stream(m)}${actions?`<footer>${actions}</footer>`:''}
    </article>`;
  }
  function live() {
    if(!pending.length) return `<div class="lv-summary">${recentGames()}${scorers()}</div>`;
    const following=pending.filter(m=>!m.live && !m.score && !liveGames.includes(m)).slice(0,t.config.consoles);
    return `<div class="panel-title lv-title">${h2('live',liveGames.length===1?'Campo':'Campos')}
      ${button('games','Ver jogos','text-link','calendar')}
      ${startBoth?button('startboth','Iniciar os dois jogos','btn primary','play'):''}</div>
      <section class="grid-matches lv-boards">${Array.from({length:t.config.consoles},(_,i)=>consoleCard(i+1)).join('')}</section>
      <p class="hint lv-help">${canEdit?'Atualiza os golos de cada campo durante o jogo. ':''}${s===0?'Cada golo atualiza a classificação. '+button('standings','Ver classificação','text-link'):'Os jogos das eliminatórias não alteram os pontos da liga.'}</p>
      ${upcoming(following)}
      ${t.stages.some((stage,j)=>stage.some(m=>matchDone(j,m)))?
        `<div class="lv-summary lv-history">${recentGames()}${scorers()}</div>`:scorers()}`;
  }
  function upcoming(list) {
    if(!list.length)return '';
    return `<section class="panel lv-list lv-upcoming">
      <div class="panel-title">${h2('calendar','Próximos jogos')}${button('games:upcoming','Ver todos','text-link')}</div>
      <div class="lv-queue">${list.map(m=>fixture(m)).join('')}</div></section>`;
  }
  function fixture(m,stage=s) {
    const score=m.score||m.live;
    const field=m.field || (liveGames.indexOf(m)+1) || m.console;
    const subtitle=m.pens?'Penáltis · '+m.pens.join(' – '):m.score && !matchDone(stage,m)?'Aguarda penáltis':
      stage===s && !m.score?aggregate(m):'';
    return `<div class="lv-fixture ${m.live?'lv-on':matchDone(stage,m)?'lv-finished':''}">
      <div class="lv-info"><span class="ps ps${field}">${fieldLabel(field)}</span>
      ${m.live?'<span class="lv-state">Em direto</span>':matchDone(stage,m)?'<span class="finished-label">Terminado</span>':''}
      <small>${m.score?(T.hasThirdPlace(t,stage)?'':T.stageTitle(t,stage)+' · '):'Turno '+m.slot+' · '}${label(m,stage)}</small></div>
      ${m.live?matchClock(m,stage+':'+t.stages[stage].indexOf(m)):''}
      <div class="lv-result">
        <div>${sideLabel(0)}<b>${name(m,0)}</b><small>${club(m,0)}</small></div>
        <strong>${score?score.join(' – '):'VS'}</strong>
        <div>${sideLabel(1)}<b>${name(m,1)}</b><small>${club(m,1)}</small></div>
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
      ${s===0 && running.length?'<small>Os totais já incluem os jogos em direto.</small>':''}
      <ol class="lv-leaders">${rows.map((r,i)=>`<li><span>${i+1}</span>${avatar(r.id)}
        <b>${esc(t.players[r.id])}<small>${r.played===1?'1 jogo':r.played+' jogos'}${livePoints(r)}</small></b>
        <strong>${r.pts} ${r.pts===1?'pt':'pts'}</strong></li>`).join('')}</ol></section>`;
  }
  function scorers() {
    const rows=topScorers;
    const tied=rows[0].goals>0 && rows[0].goals===rows[1]?.goals;
    let rank=1;
    return `<section class="panel lv-scorers">
      <div>
        <div class="panel-title">${h2('medal','Melhores marcadores')}</div>
        <p class="hint">Os golos da liga e das eliminatórias contam para cada jogador, mesmo que mude de equipa.</p>
        <small>Só jogos terminados. Os desempates por penáltis ficam de fora.</small>
      </div>
      <ol role="list" tabindex="0" aria-label="Golos por jogador">${rows.map((row,i)=>{
        if(i && row.goals!==rows[i-1].goals) rank=i+1;
        const top=rank===1 && row.goals>0;
        const games=row.played===1?'1 jogo':row.played+' jogos';
        return `<li value="${rank}" class="${top?'lv-best':''}">
          <span class="lv-rank">${row.goals?rank+'.º':'–'}</span>${avatar(row.id)}
          <div><b>${esc(t.players[row.id])}</b><small>${games}${top && tied?' · Liderança partilhada':''}</small></div>
          <strong>${row.goals} <span>${row.goals===1?'golo':'golos'}</span></strong>
        </li>`;
      }).join('')}</ol>
    </section>`;
  }
  function summary() {
    const done=matches.length-pending.length;
    const goals=topScorers.reduce((sum,row)=>sum+row.goals,0);
    const next=[...new Set([...liveGames,...pending])].filter(m=>m && !m.live && !m.score).slice(0,4);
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
          ${upcoming(next)}${leaders()}</div>`:recentGames()}
        <div class="lv-column">${scorers()}${pending.length?recentGames():leaders()}</div>
      </div>`;
  }
  return phaseBanner()+(tab==='live'?live():summary());
}
