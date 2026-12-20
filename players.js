// Diretório de nomes separado dos resultados. A chave de cada pessoa é
// a mesma usada para juntar as suas participações no histórico.
const MatchdayPlayers=(()=>{
  'use strict';
  const T=typeof module!=='undefined' && module.exports?require('./tournament.js'):Tournament;
  const key='matchday.players.v1';
  const nameOk=name=>typeof name==='string' && name.trim().length>0 &&
    name.length<=T.limits.name && !/[\u0000-\u001f\u007f]/.test(name);
  const valid=row=>nameOk(row?.name) && row.player_key===T.key(row.name) && typeof row.hidden==='boolean';
  function create({online,cloud,storage,onChange=()=>{}}){
    const rows=new Map(), pending=new Map();
    let writing,loading,retry,failed=false,unsaved=false,attempts=0;
    const additions=new Set();
    const names=()=>[...rows.values()].filter(r=>!r.hidden).map(r=>r.name).sort((a,b)=>a.localeCompare(b,'pt'));
    const status=()=>({count:names().length,pending:pending.size,failed,unsaved});
    function merge(row){
      if(valid(row))rows.set(row.player_key,{player_key:row.player_key,name:row.name,hidden:row.hidden});
    }
    try{
      const saved=JSON.parse(storage.getItem(key));
      if(Array.isArray(saved?.rows))saved.rows.forEach(merge);
      if(online && Array.isArray(saved?.pending)){
        for(const k of saved.pending)if(rows.has(k))pending.set(k,rows.get(k));
      }
    }catch{unsaved=true;}
    function persist(){
      try{
        storage.setItem(key,JSON.stringify({rows:[...rows.values()],pending:[...pending.keys()]}));
        unsaved=false;
      }catch{unsaved=true;}
      onChange();
    }
    function change(list,hidden=false,onlyNew=false){
      let changed=false;
      for(const raw of list){
        if(!nameOk(raw))continue;
        const name=raw.trim(), player_key=T.key(name), old=rows.get(player_key);
        if(old && (onlyNew || (old.name===name && old.hidden===hidden)))continue;
        const row={player_key,name,hidden};
        rows.set(player_key,row);
        if(online)pending.set(player_key,row);
        changed=true;
      }
      if(changed)persist();
      return flush();
    }
    // Uma alteração feita durante o envio permanece na fila até o servidor
    // confirmar exatamente essa versão do nome.
    function flush(){
      if(!online || !pending.size)return Promise.resolve();
      if(writing)return writing;
      clearTimeout(retry);
      writing=Promise.resolve().then(async()=>{
        while(pending.size){
          const batch=[...pending.values()].slice(0,200);
          await cloud.savePlayers(batch);
          for(const row of batch)if(pending.get(row.player_key)===row)pending.delete(row.player_key);
          attempts=0;failed=false;persist();
        }
      }).catch(()=>{
        failed=true;
        retry=setTimeout(flush,Math.min(60000,2500*2**Math.min(attempts++,5)));
        onChange();
      }).finally(()=>{writing=null;});
      return writing;
    }
    async function refresh(previous=[]){
      if(!online){await change(previous,false,true);return;}
      for(const name of previous)if(nameOk(name))additions.add(name);
      if(loading)return loading;
      loading=Promise.resolve().then(async()=>{
        const before=new Map(rows), sending=new Set(pending.keys());
        const remote=await cloud.players();
        for(const row of remote){
          const k=row?.player_key;
          if(!sending.has(k) && !pending.has(k) && rows.get(k)===before.get(k))merge(row);
        }
        failed=false;persist();
        do{
          const fresh=[...additions];
          additions.clear();
          await change(fresh,false,true);
        }while(additions.size);
      }).catch(()=>{failed=true;onChange();}).finally(()=>{loading=null;});
      return loading;
    }
    return {names,status,refresh,flush,remember:list=>change(list),hide:name=>change([name],true)};
  }
  function groups(current,local,remote){
    const lists=new Map();
    function add(id,title,players,updated){
      if(typeof title!=='string'||!Array.isArray(players)||!players.length||!players.every(nameOk))return;
      lists.set(id,{title,keys:new Set(players.map(T.key)),updated:Number(updated)||0,players});
    }
    local.forEach((item,i)=>{
      if(item!==current)add(item.share?.id||i,item.title,item.players,item.updated);
    });
    for(const item of remote)add(item.id,item.title,item.players,item.updated);
    return [...lists.values()].sort((a,b)=>b.updated-a.updated);
  }
  return {create,groups};
})();
if(typeof module!=='undefined' && module.exports)module.exports=MatchdayPlayers;
