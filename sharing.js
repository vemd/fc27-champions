// Um resultado parcial não altera a classificação. O calendário é reconstituído
// pela ordem do sorteio para manter as mensagens pequenas, mesmo com 64 inscritos.
const Sharing = (()=>{
  'use strict';
  const T=Tournament;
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
    const {consoles,legs,ko,cut,mode}=config;
    const pool=T.pool(t);
    return {version:1,revision:t.revision||0,title,players:[...players],config:{consoles,legs,ko,cut,mode,clubs:[...pool]},clubs:[...clubs],order:[...order],updated,
      streams:t.share?.streams||t.streams||[],
      results:t.stages.map(stage=>stage.map(m=>[
        m.score?.slice()||null, m.pens?.slice()||null, m.live?.slice()||null, m.finishedAt||null, m.field||null, ...(m.teams||[]).map(name=>pool.indexOf(name))
      ]))};
  }
  function restore(data) {
    if(!data || data.version!==1 || !Array.isArray(data.results) || data.results.length<1 || data.results.length>5)throw Error('Fases inválidas');
    const {title,players,config,clubs,order,updated,streams}=JSON.parse(JSON.stringify(data));
    if(!Array.isArray(streams) || streams.length>2 || !streams.every(validStream))throw Error('Transmissão inválida');
    if(!Array.isArray(order) || order.length>64 || !T.valid({...T.blank(title),title,players,config,updated}))throw Error('Formato inválido');
    const t={version:1,revision:data.revision||0,title,players,config,clubs,order,updated,stages:[],streams};
    for(const rows of data.results) {
      const s=t.stages.length;
      if((s && !T.complete(t,s-1)) || s>1+Math.log2(T.cut(t)))throw Error('Sequência inválida');
      const matches=T.fixtures(t,s);
      if(rows.length!==matches.length)throw Error('Calendário inválido');
      matches.forEach((m,i)=>{
        const [score,pens,live,finishedAt,field,a,b]=rows[i];
        m.score=score?.slice()||null;
        if(s)m.pens=pens?.slice()||null;
        if(live)m.live=live.slice();
        if(finishedAt)m.finishedAt=finishedAt;
        if(field)m.field=field;
        if(config.mode==='random')m.teams=[config.clubs[a],config.clubs[b]];
      });
      t.stages.push(matches);
    }
    if(!T.valid(t))throw Error('Torneio inválido');
    return t;
  }
  return {snapshot,restore,validStream,validId};
})();
if(typeof module!=='undefined' && module.exports)module.exports=Sharing;
