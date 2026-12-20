'use strict';
// Histórico público e pré-visualização do organizador. Todos os índices usados
// nas ações apontam para a lista visível. Os nomes são sempre texto escapado.
function RecordsView({icon,button,select,esc,fmt,h2,modal,online,canCertify}) {
  const R=MatchdayRecords;
  const options=[['first','Títulos'],['second','Segundos lugares'],['third','Terceiros lugares'],
    ['entries','Participações'],['wins','Vitórias em jogos'],['goals','Golos marcados']];
  let entries=[],players=[],signature;
  const state={order:'first',failed:false,active:false,load,hero,page,review,career,edition};
  const date=ms=>new Date(ms).toLocaleDateString('pt-PT',{day:'numeric',month:'short',year:'numeric'});
  const byPlace=record=>[...record.players].sort((a,b)=>a.place-b.place);
  function load(rows) {
    const seen=new Set();
    const next=rows.filter(({id,title,record})=>{
      if((online && !Sharing.validId(id)) || seen.has(id) || typeof title!=='string' || !R.valid(record))return false;
      seen.add(id);return true;
    }).map(({id,title,record})=>({id,title,record})).sort((a,b)=>b.record.finishedAt-a.record.finishedAt || b.record.at-a.record.at);
    const key=JSON.stringify(next);
    if(!state.failed && signature===key)return false;
    signature=key;state.failed=false;
    entries=next;players=R.aggregate(entries);
    return true;
  }
  function hero() {
    return `<div class="hero-content rec-hero">
      <div class="eyebrow">${icon('medal',16)} Todos os torneios</div>
      <div class="title-line"><h1>Histórico</h1></div>
      <div class="metadata">${signature===undefined?'<span>Palmarés dos jogadores</span>':
        `<span>${icon('trophy',17)}${fmt(entries.length,'torneio','torneios')}</span>
        <span>${icon('users',17)}${fmt(players.length,'jogador','jogadores')}</span>
        <span>${icon('game',18)}${fmt(players.reduce((n,p)=>n+p.played,0)/2,'jogo','jogos')}</span>`}</div></div>`;
  }
  function review(batch,pending) {
    const row=({title,record},i)=>{
      const best=byPlace(record).filter(p=>p.place<=3);
      return `<label class="review-row">${batch.length>1?`<input type="checkbox" checked data-edition="${i}" aria-label="Incluir ${esc(title)}">`:icon('trophy',20)}
        <span><b>${esc(title)}</b><small>${date(record.finishedAt)} · ${record.players.length} jogadores</small>
        <span class="review-places">${best.map(p=>`<span><strong>${p.place}.º</strong> ${esc(p.name)}</span>`).join('')}</span></span></label>`;
    };
    return `<p>${batch.length>1?'Confirma os torneios que queres incluir.':'Confirma o resultado antes de o incluir no histórico.'} ${online?'Todos poderão consultar as posições e estatísticas.':'Os dados ficam guardados neste navegador.'}</p>
      <div class="draw-list">${batch.map(row).join('')}</div>
      <p class="hint">Cada torneio conta uma vez. Os resultados de jogadores com o mesmo nome são somados.</p>
      ${pending?'<p class="hint warning">Há resultados por sincronizar. Volta a apurá-los mais tarde.</p>':''}`;
  }
  function page() {
    const title=`<div class="panel-title rec-heading">${h2('trophy','Palmarés')}
      <div class="line">${online?button('reload-records','Atualizar','text-link','repeat'):''}
      ${canCertify()?button('certify-all','Apurar torneios terminados','btn primary','check'):''}</div></div>`;
    const alert=state.failed?'<p class="rec-alert" role="alert">Não foi possível atualizar o histórico. Verifica a ligação e tenta novamente.</p>':'';
    if(signature===undefined)return title+alert+(state.failed?'':'<p class="hint" role="status">A consultar o histórico…</p>');
    if(!entries.length)return title+alert+`<section class="panel rec-empty">
      <div class="rec-emblem" aria-hidden="true"><i>✦</i>${icon('trophy',54)}<i>✦</i></div>
      <h2>À espera do primeiro campeão</h2>
      <p>${canCertify()?'Quando os jogos decisivos terminarem, apura os dados para registar o pódio e as estatísticas de cada jogador.':'Assim que o organizador confirmar os resultados, poderás ver aqui os campeões e as estatísticas de todos os torneios.'}</p>
      ${button('summary','Ver resumo do torneio','text-link','right')}</section>`;
    return title+alert+`<section class="rec-highlights" aria-label="Destaques">
      ${highlight('first','Mais títulos','trophy')+highlight('second','Mais segundos lugares','medal')+highlight('third','Mais terceiros lugares','medal')+highlight('goals','Mais golos','game')}
    </section>${ranking()}
    <section class="panel rec-editions"><div class="panel-title">${h2('calendar','Campeões por torneio',entries.length)}</div>
    ${entries.map(({title,record},i)=>{
      const [one,two]=byPlace(record);
      const third=record.players.filter(p=>p.place===3).map(p=>esc(p.name)).join(' e ');
      return button('edition:'+i,`<span class="rec-edition-name">${esc(title)}<small>${date(record.finishedAt)} · ${record.players.length} jogadores</small></span>
        <span class="rec-podium"><span><small>Campeão</small>${esc(one.name)}</span><span><small>2.º lugar</small>${esc(two.name)}</span><span><small>3.º lugar</small>${third||'–'}</span></span>
        ${icon('right',18)}`,'rec-edition');
    }).join('')}</section>`;
  }
  function highlight(key,label,symbol) {
    const top=players.reduce((n,p)=>Math.max(n,p[key]),0);
    const leaders=top?players.filter(p=>p[key]===top):[];
    return `<article class="panel rec-stat rec-${key}"><div class="line">${icon(symbol,18)}${label}</div>
      <div class="rec-champs"><strong>${top}</strong><div>${leaders.slice(0,2).map(p=>`<b>${esc(p.name)}</b>`).join('')||'–'}
      ${leaders.length>2?`<small>e mais ${leaders.length-2}</small>`:''}</div></div></article>`;
  }
  const columns='<th title="Jogos">J</th><th title="Vitórias">V</th><th title="Empates">E</th><th title="Derrotas">D</th><th title="Golos marcados">GM</th><th title="Golos sofridos">GS</th><th title="Diferença de golos">DG</th>';
  function stats(p){
    const diff=p.goals-p.against;
    return `<td>${p.played}</td><td>${p.wins}</td><td>${p.draws}</td><td>${p.losses}</td><td>${p.goals}</td><td>${p.against}</td><td>${diff>0?'+':''}${diff}</td>`;
  }
  function ranking() {
    const by=options.some(([key])=>state.order===key)?state.order:'first';
    const sorted=[...players].sort((a,b)=>b[by]-a[by]);
    let pos=0;
    return `<section class="panel rec-ranking"><div class="panel-title">
      ${h2('table','Classificação geral')}
      <div class="line"><small>Ordenar por</small>${select('Ordenar por','record-order',by,options)}</div></div>
      <div class="table-scroll" tabindex="0" role="region" aria-label="Resultados por jogador"><table>
        <thead><tr><th>#</th><th>Jogador</th><th class="rec-first">1.º</th><th class="rec-second">2.º</th><th class="rec-third">3.º</th><th>Torneios</th>${columns}</tr></thead>
        <tbody>${sorted.map((p,i)=>{
          const prev=sorted[i-1];
          if(!prev || prev[by]!==p[by] || (by==='first' && (prev.second!==p.second || prev.third!==p.third)))pos=i+1;
          return `<tr><td>${pos}</td><td>${button('career:'+players.indexOf(p),esc(p.name)+icon('right',15),'player-link')}</td>
          <td class="rec-first"><b>${p.first}</b></td><td class="rec-second">${p.second}</td><td class="rec-third">${p.third}</td><td>${p.entries}</td>${stats(p)}</tr>`;
        }).join('')}</tbody></table></div>
      <div class="legend"><p>Toca no nome para ver cada participação. Em caso de igualdade de títulos, contam os segundos e depois os terceiros lugares.</p>
      <p>J · Jogos &nbsp; V · Vitórias &nbsp; E · Empates &nbsp; D · Derrotas &nbsp; GM · Golos marcados &nbsp; GS · Golos sofridos &nbsp; DG · Diferença de golos</p>
      <p>Cada jogo conta pelo resultado antes dos penáltis. Os penáltis de desempate não entram nos golos.</p></div></section>`;
  }
  function career(index) {
    const p=players[index];
    if(!p)return;
    modal(p.name,`<p>${fmt(p.entries,'participação','participações')} · ${fmt(p.first,'título','títulos')} · ${fmt(p.first+p.second+p.third,'pódio','pódios')}</p>
      <p class="hint">${p.played} jogos · ${p.wins} V · ${p.draws} E · ${p.losses} D · ${p.goals} golos marcados · ${p.against} sofridos</p>
      <div class="rec-career">${entries.map(({title,record},i)=>{
        const row=record.players.find(x=>Tournament.key(x.name)===Tournament.key(p.name));
        return row?button('edition:'+i,`<strong>${row.place}.º</strong><span>${esc(title)}<small>${date(record.finishedAt)} · ${fmt(row.goals,'golo','golos')}</small></span>${icon('right',17)}`,'rec-edition'):'';
      }).join('')}</div>`);
  }
  function edition(index) {
    const entry=entries[index];
    if(!entry)return;
    const {id,title,record}=entry;
    function result(label,game) {
      if(!game)return '';
      const {home,away,score,pens}=game;
      return `<div class="rec-result"><small>${label}</small>
        <b>${esc(record.players[home].name)}</b><strong>${score.join(' – ')}</strong><b>${esc(record.players[away].name)}</b>
        ${pens?`<small>Penáltis · ${pens.join(' – ')}</small>`:''}</div>`;
    }
    const shared=record.players.filter(p=>p.place===3).length>1;
    modal(title,`<p>${date(record.finishedAt)} · ${record.players.length} jogadores</p>
      ${result('Final · Resultado global',record.final)}${result('Jogo pelo 3.º lugar',record.bronze)}
      ${shared?'<p class="hint">Nesta edição, os vencidos das meias-finais partilharam o 3.º lugar.</p>':''}
      <div class="table-scroll rec-detail"><table><thead><tr><th>Lugar</th><th>Jogador</th>${columns}</tr></thead>
      <tbody>${byPlace(record).map(p=>`<tr><td>${p.place}.º</td><td>${esc(p.name)}</td>${stats(p)}</tr>`).join('')}</tbody></table></div>
      ${online?`<a class="btn big rec-link" href="${esc(Live.url(id))}#resumo">Abrir torneio ${icon('right',17)}</a>`:button('open:'+id,'Abrir torneio','btn big','right')}`,null,null,{wide:true});
  }
  return state;
}
