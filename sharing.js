// Cada dispositivo recalcula a classificação a partir dos resultados e parciais.
// O calendário é reconstituído pela ordem do sorteio para manter as mensagens pequenas.
const Sharing = (()=>{
  'use strict';
  const T=typeof module!=='undefined' && module.exports ? require('./tournament.js') : Tournament;
  const R=typeof module!=='undefined' && module.exports ? require('./records.js') : MatchdayRecords;
  const validId=id=>typeof id==='string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
  function validStream(value) {
    if(!value)return value==='';
    try {
      const url=new URL(value);
      return value.length<=500 && url.protocol==='https:' && !url.username && !url.password &&
        ['youtube.com','www.youtube.com','m.youtube.com','youtu.be','twitch.tv','www.twitch.tv'].includes(url.hostname);
    }catch{return false;}
  }
  function snapshot(t) {
    const {title,players,config,clubs,order,updated}=t;
    const {consoles,legs,ko,cut,mode,finalLegs=1,thirdPlace}=config;
    const pool=mode==='manual' ? null : [...T.pool(t)];
    function teams(m) {
      if(mode==='manual') return m.teams ?? [clubs[m.home],clubs[m.away]];
      return (m.teams||[]).map(name=>pool.indexOf(name));
    }
    // Só os jogos em direto têm relógio. Manter as posições antigas em results.
    const clocks={};
    const results=t.stages.map((stage,s)=>stage.map((m,i)=>{
      if(m.clock) {
        const {half,elapsed,since,added}=m.clock;
        clocks[s+':'+i]={half,elapsed,since,added};
      }
      return [m.score?.slice()||null, m.pens?.slice()||null, m.live?.slice()||null,
        m.finishedAt??null, m.field??null, ...teams(m)];
    }));
    return {version:1,revision:t.revision||0,title,players:[...players],config:{consoles,legs,ko,finalLegs,cut,mode,clubs:pool,...(thirdPlace?{thirdPlace:true}:{})},clubs:[...clubs],order:[...order],updated,
      streams:[...(t.share?.streams||t.streams||[])],
      results,...(Object.keys(clocks).length?{clocks}:{}),
      ...(t.record && R.matches(t,t.record)?{record:t.record}:{})};
  }
  function restore(data) {
    if(!data || data.version!==1 || !Array.isArray(data.results) || data.results.length<1 || data.results.length>5)throw Error('Fases inválidas');
    const {title,players,config,clubs,order,updated,streams,clocks={}}=JSON.parse(JSON.stringify(data));
    if(!Array.isArray(streams) || streams.length>2 || !streams.every(validStream))throw Error('Transmissão inválida');
    if(!Array.isArray(order) || order.length>64 || !T.valid({...T.blank(title),title,players,config,updated}))throw Error('Formato inválido');
    if(!clocks || typeof clocks!=='object' || Array.isArray(clocks) || Object.keys(clocks).length>config.consoles)throw Error('Relógios inválidos');
    const t={version:1,revision:data.revision||0,title,players,config,clubs,order,updated,stages:[],streams};
    if(config.mode==='manual') t.playerTeams=[...clubs];
    for(const rows of data.results) {
      const s=t.stages.length;
      if((s && !T.complete(t,s-1)) || s>1+Math.log2(T.cut(t)))throw Error('Sequência inválida');
      const matches=T.fixtures(t,s);
      if(!Array.isArray(rows) || rows.length!==matches.length)throw Error('Calendário inválido');
      matches.forEach((m,i)=>{
        const row=rows[i];
        if(!Array.isArray(row))throw Error('Jogo inválido');
        // As versões anteriores não registavam o campo nem a hora de fim.
        const indexed=config.mode==='random';
        const columns=row.length-(indexed?2:0);
        const [score,pens,live,finishedAt,field]=row;
        m.score=score?.slice()||null;
        if(s)m.pens=pens?.slice()||null;
        if(live) {
          m.live=live.slice();
          const key=s+':'+i;
          if(Object.hasOwn(clocks,key)) {
            m.clock=clocks[key];
            delete clocks[key];
          }
        }
        if(columns>=4 && finishedAt!=null)m.finishedAt=finishedAt;
        if(columns>=5 && field!=null)m.field=field;
        if(indexed) {
          const indexes=row.slice(-2);
          if(columns<3 || columns>5 || !indexes.every(Number.isInteger))throw Error('Equipa inválida');
          m.teams=indexes.map(index=>config.clubs[index]);
        } else if(config.mode==='manual') {
          if(row.length===7) m.teams=row.slice(5);
          else if(row.length!==5)throw Error('Equipas inválidas');
        }
      });
      t.stages.push(matches);
    }
    if(Object.keys(clocks).length)throw Error('Relógio sem jogo em direto');
    if(!T.valid(t))throw Error('Torneio inválido');
    if(data.record && R.matches(t,data.record))t.record=data.record;
    return t;
  }
  return {snapshot,restore,validStream,validId};
})();
if(typeof module!=='undefined' && module.exports)module.exports=Sharing;
