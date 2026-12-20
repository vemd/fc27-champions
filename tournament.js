// Dados do torneio. A ordem do sorteio fica guardada, incluindo o último desempate.
const Tournament = (() => {
  'use strict';
  const catalog = [
    'Real Madrid', 'Barcelona', 'Manchester City', 'Liverpool', 'Arsenal', 'Bayern Munique',
    'Paris Saint-Germain', 'Inter', 'Atlético de Madrid', 'Chelsea', 'Borussia Dortmund', 'Juventus',
    'Manchester United', 'AC Milan', 'Tottenham', 'Napoli', 'Bayer Leverkusen', 'Newcastle',
    'Aston Villa', 'RB Leipzig', 'Benfica', 'Sporting CP', 'FC Porto', 'Roma',
    'Atalanta', 'Athletic Club', 'Villarreal', 'Bournemouth', 'Marselha', 'Mónaco', 'Lyon', 'Lille',
    'Brighton', 'Crystal Palace', 'West Ham', 'Nottingham Forest', 'Everton', 'Fulham',
    'Eintracht Frankfurt', 'Stuttgart', 'Wolfsburgo', 'Friburgo', 'Lazio', 'Fiorentina',
    'Bologna', 'Real Sociedad', 'Real Betis', 'Sevilha', 'Valência', 'Celta de Vigo',
    'Ajax', 'PSV', 'Feyenoord', 'Galatasaray', 'Fenerbahçe', 'Beşiktaş', 'Braga', 'Celtic',
    'Rangers', 'Club Brugge', 'Al Hilal', 'Al Nassr', 'Al Ittihad', 'Al Ahli',
    'Inter Miami',
    // Restantes participantes da fase de liga da Champions 2026/27.
    'AEK Atenas', 'Bodø/Glimt', 'Como', 'LASK', 'Lens', 'Slovan Bratislava',
    'Sabah FK', 'Shakhtar Donetsk', 'Slavia Praga', 'Viking FK',
    'Olympiacos', 'Union Saint-Gilloise', 'Copenhaga', 'Pafos', 'Qarabağ',
    'Kairat Almaty', 'Estrela Vermelha', 'Dinamo Zagreb', 'Salzburgo', 'Young Boys',
    'Anderlecht', 'Basel', 'Panathinaikos', 'Sparta Praga', 'Rennes', 'Nice',
    'Real Mallorca', 'Girona', 'Osasuna', 'Vitória de Guimarães', 'Boavista',
    'Santos', 'Flamengo', 'Palmeiras', 'Corinthians', 'São Paulo', 'Fluminense',
    'Botafogo', 'Grêmio', 'Internacional', 'Atlético Mineiro', 'Vasco da Gama', 'Cruzeiro',
    'Boca Juniors', 'River Plate', 'Peñarol', 'Nacional de Montevideu', 'Colo-Colo',
    'Club América', 'Monterrey', 'LA Galaxy', 'Los Angeles FC', 'New York City FC',
    'Al Ain', 'Al Sadd', 'Al Ahly', 'Wydad Casablanca', 'Mamelodi Sundowns',
    'Petro de Luanda', '1.º de Agosto', 'Sagrada Esperança', 'Vissel Kobe', 'Urawa Red Diamonds'
  ];
  // As alcunhas ajudam a procurar. Só o nome do catálogo é sugerido.
  const aliases = {
    'Real Madrid':['Real Madrid CF','RMA'],
    Barcelona:['Barça','FC Barcelona'],
    'Manchester City':['Man City','ManCity','MCFC'],
    'Manchester United':['Man Utd','Man United','Manchester Utd','MUFC'],
    'Bayern Munique':['Bayern Munich','Bayern München','FC Bayern'],
    'Paris Saint-Germain':['PSG','Paris SG'],
    Inter:['Inter de Milão','Inter Milão','Inter Milan','Internazionale'],
    'Atlético de Madrid':['Atlético Madrid','Atleti'],
    'Borussia Dortmund':['BVB'], Juventus:['Juve'], Tottenham:['Spurs'],
    'AC Milan':['Milan','AC Milão'], Napoli:['Nápoles'],
    Benfica:['SL Benfica','SLB'], 'Sporting CP':['Sporting Lisboa','SCP'],
    'FC Porto':['FCP'], Braga:['SC Braga'], 'Athletic Club':['Athletic Bilbao'],
    Marselha:['Olympique de Marseille','OM'], 'Mónaco':['AS Monaco'],
    Wolfsburgo:['Wolfsburg'], Friburgo:['Freiburg'], Sevilha:['Sevilla'],
    PSV:['PSV Eindhoven'], 'Club Brugge':['Club Bruges'],
    'Al Nassr':['Al Nasr','Cristiano Ronaldo','CR7'],
    'Inter Miami':['Inter Miami CF','Lionel Messi'],
    'AEK Atenas':['AEK Athens'], 'Slavia Praga':['Slavia Praha','Slavia Prague'],
    'Sparta Praga':['Sparta Praha','Sparta Prague'], 'Como':['Como 1907'],
    Lens:['RC Lens'], 'Viking FK':['Viking Stavanger'], 'Sabah FK':['Sabah Baku'],
    'Shakhtar Donetsk':['Shakhtar Donetsk FC','Shakhtar Donetsque'],
    'Bodø/Glimt':['FK Bodo Glimt'], 'Estrela Vermelha':['Crvena Zvezda','Red Star Belgrade'],
    Copenhaga:['FC Copenhagen','Kobenhavn'], Salzburgo:['RB Salzburg','Red Bull Salzburg'],
    'Vitória de Guimarães':['Vitória SC'], 'Los Angeles FC':['LAFC'],
    'Petro de Luanda':['Petro Atlético'], '1.º de Agosto':['Primeiro de Agosto','1 de Agosto','1º de Agosto']
  };
  const searchKey = text => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'')
    .replaceAll('ø','o').replaceAll('ł','l').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const clubIndex = catalog.map(name=>({
    name, terms:[name,...(aliases[name]||[])].map(text=>{
      const key=searchKey(text);
      return {key, tight:key.replaceAll(' ',''), words:key.split(' ')};
    })
  }));
  function suggestClubs(query='') {
    const key=searchKey(query);
    if(!key)return catalog.slice();
    const tight=key.replaceAll(' ',''), parts=key.split(' ');
    function rank(term) {
      if(term.tight===tight)return 0;
      if(term.key.startsWith(key+' '))return 1;
      if(term.tight.startsWith(tight))return 2;
      if(parts.every(p=>term.words.some(word=>word.startsWith(p))))return 3;
      return tight.length>=3 && term.tight.includes(tight)?4:Infinity;
    }
    // Em caso de empate, preferir o nome original e depois a ordem do catálogo.
    return clubIndex.map(({name,terms})=>({
      name, score:Math.min(...terms.map((term,i)=>rank(term)*2+(i?1:0)))
    })).filter(item=>Number.isFinite(item.score)).sort((a,b)=>a.score-b.score).map(item=>item.name);
  }
  const limits = {players:64, name:32, title:48, team:40, clubs:128};
  const stages = {2:'Final',4:'Meias-finais',8:'Quartos de final',16:'Oitavos de final'};
  const key = name => name.trim().toLocaleLowerCase('pt').normalize('NFC');
  const unique = names => new Set(names.map(key)).size === names.length;
  const blank = (title='FC 27 Champions') => ({
    version:1, title, updated:Date.now(), players:[], playerTeams:[],
    config:{consoles:2, legs:2, cut:4, ko:2, finalLegs:1, mode:'manual', clubs:null},
    order:[], clubs:[], stages:[]
  });
  function cut(t) {
    const n=t.players.length;
    if(t.config.cut) return t.config.cut;
    if(!t.stages?.length) return Liga.autoCut(n);
    // As cópias antigas com corte automático já iniciadas conservam a regra da época.
    return n>=20 ? 16 : n>=12 ? 8 : n>=6 ? 4 : 2;
  }
  function validFormat(c) {
    return [c.legs,c.consoles,c.ko].every(k=>k===1 || k===2) &&
      (c.finalLegs===undefined || c.finalLegs===1 || c.finalLegs===2) &&
      (c.thirdPlace===undefined || typeof c.thirdPlace==='boolean') &&
      [0,2,4,8,16].includes(c.cut) && ['manual','fixed','random'].includes(c.mode);
  }
  const pool = t => t.config.clubs || catalog.slice(0, Math.max(16, t.players.length));
  const stageTitle = (t,s) => s === 0 ? 'Fase de liga' : stages[cut(t) / 2**(s-1)];
  const hasThirdPlace = (t,s) => t.config.thirdPlace===true && s>1 && stageTitle(t,s)==='Final';
  const standings = t => Liga.table(t.order, t.stages[0]);
  function scorers(t) {
    const rows=t.players.map((_,id)=>({id,goals:0,played:0}));
    t.stages.forEach((matches,s)=>{
      for(const m of matches) {
        if(!m.score) continue;
        const deciding=s && !matches.some(g=>g.tie===m.tie && g.round>m.round);
        if(deciding && !Liga.outcome(matches,m.tie).complete) continue;
        rows[m.home].goals+=m.score[0];
        rows[m.away].goals+=m.score[1];
        rows[m.home].played++;
        rows[m.away].played++;
      }
    });
    return rows.sort((a,b)=>b.goals-a.goals);
  }
  const ties = matches => matches.filter(m=>m.round===1).map(m=>Liga.outcome(matches,m.tie));
  function complete(t,s) {
    const matches=t.stages[s];
    return !!matches && (s === 0 ? matches.every(m=>m.score) : ties(matches).every(o=>o.complete));
  }
  function champion(t) {
    const s = t.stages.length-1;
    return s>0 && stageTitle(t,s)==='Final' ? Liga.outcome(t.stages[s],0).winner : null;
  }
  function participants(t,s) {
    if(s===0) return t.order;
    if(s===1) return Liga.bracket(standings(t).slice(0,cut(t)).map(row=>row.id));
    const previous=ties(t.stages[s-1]);
    const winners=previous.map(o=>o.winner);
    if(!hasThirdPlace(t,s))return winners;
    return winners.concat(previous.map(o=>o.complete ? (o.winner===o.a ? o.b : o.a) : null));
  }
  function fixtures(t,s) {
    const ids=participants(t,s), {legs,consoles,ko,finalLegs}=t.config;
    const third=hasThirdPlace(t,s);
    const matches=s===0 ? Liga.league(ids,legs,consoles)
                        : Liga.knockout(third ? ids.slice(0,2) : ids,ko,consoles,finalLegs);
    if(third) {
      // A final conserva a ordem de casa/fora das suas mãos. O bronze
      // joga-se uma só vez, ao lado da ida ou no turno seguinte.
      const [bronze]=Liga.knockout(ids.slice(2),1,consoles);
      bronze.tie=1;
      bronze.console=consoles;
      bronze.slot=consoles===2 ? 1 : 2;
      if(matches[1])matches[1].slot=bronze.slot+1;
      matches.splice(1,0,bronze);
    }
    if(t.config.mode==='manual') {
      for(const m of matches) m.teams=[t.clubs[m.home]||'',t.clubs[m.away]||''];
    }
    return matches;
  }
  function advance(t) {
    const s=t.stages.length;
    if(!s) {
      if(t.order.length<2 || t.order.length!==t.players.length || !validFormat(t.config) || cut(t)>t.order.length) return false;
      // Fixar o corte ao iniciar para que o quadro seja sempre reproduzível.
      t.config={...t.config,cut:cut(t),finalLegs:t.config.finalLegs??1};
    }
    if(s && (!complete(t,s-1) || champion(t)!==null)) return false;
    const matches=fixtures(t,s);
    if(t.config.mode==='random') {
      const clubs=pool(t);
      for(const m of matches) m.teams= Liga.shuffle(clubs).slice(0,2);
    }
    t.stages.push(matches);
    return true;
  }
  function draw(draft) {
    const n=draft.players.length;
    if(n<2) throw new Error('São necessários pelo menos 2 jogadores.');
    if(n>limits.players) throw new Error('São permitidos até '+limits.players+' jogadores.');
    if(!validFormat(draft.config)) throw new Error('Formato de torneio inválido.');
    if(draft.config.cut>n) throw new Error('São necessários pelo menos '+draft.config.cut+' jogadores para este formato.');
    if(draft.config.mode==='fixed' && pool(draft).length<draft.players.length)
      throw new Error('Faltam equipas para o sorteio.');
    const t={...draft, stages:[], order:Liga.shuffle(draft.players.map((_,i)=>i))};
    if(t.config.mode==='manual') {
      if(!validDefaults(t)) throw new Error('Verifica os nomes das equipas.');
      t.clubs=t.players.map((_,id)=>t.playerTeams?.[id]?.trim()||'');
    } else t.clubs=t.config.mode==='fixed' ? Liga.shuffle(pool(t)).slice(0,t.order.length) : [];
    advance(t);
    return t;
  }
  function canPlay(t,s,m) {
    return !s || m.round===1 || t.stages[s].some(a=>a.tie===m.tie && a.round===1 && a.score);
  }
  // Cada posição representa o campo efetivo. A sugestão não altera a consola
  // prevista no calendário, nem substitui as referências usadas nos marcadores.
  function liveGames(t) {
    const fields=Array(t.config.consoles).fill(null);
    const s=t.stages.length-1, matches=t.stages[s];
    if(!matches) return fields;
    const ready=matches.filter(m=>{
      if(!canPlay(t,s,m)) return false;
      if(!m.score) return true;
      if(!s || matches.some(g=>g.tie===m.tie && g.round>m.round)) return false;
      return !Liga.outcome(matches,m.tie).complete; // Faltam os penáltis.
    });
    if(!ready.length) return fields;
    const running=ready.filter(m=>m.live);
    if(fields.length===1) return [running[0]||ready[0]];

    const separate=(a,b)=>a.home!==b.home && a.home!==b.away && a.away!==b.home && a.away!==b.away;
    const field=m=>(m.field===1 || m.field===2 ? m.field : m.console)-1;
    // Dentro do mesmo turno, preferir um jogo previsto para o campo livre.
    function partner(start,free,busy) {
      let first=null;
      for(let i=start;i<ready.length;i++) {
        const m=ready[i];
        if(first && first.slot!==m.slot) break;
        if(m.live || !busy.every(g=>separate(g,m))) continue;
        if(field(m)===free) return m;
        first ||= m;
      }
      return first;
    }
    if(running.length) {
      // Dar prioridade aos campos já confirmados sobre as gravações antigas.
      running.sort((a,b)=>Number(!!b.field)-Number(!!a.field));
      for(const m of running) {
        if(fields.some(g=>g && !separate(g,m))) continue;
        const preferred=field(m);
        if(!fields[preferred]) fields[preferred]=m;
        else if(!m.field && fields.includes(null)) fields[1-preferred]=m;
      }
      const free=fields.indexOf(null);
      if(free>=0) fields[free]=partner(0,free,running);
      return fields;
    }
    // O primeiro jogo pode bloquear dois outros que cabem em simultâneo.
    for(let i=0;i<ready.length-1;i++) {
      const first=ready[i], preferred=field(first);
      const other=partner(i+1,1-preferred,[first]);
      if(other) {
        fields[preferred]=first;
        fields[1-preferred]=other;
        return fields;
      }
    }
    fields[field(ready[0])]=ready[0];
    return fields;
  }
  // Refaz só as fases dependentes cujo conjunto ou ordem de participantes mudou.
  function withScore(t,s,index,score,pens=null) {
    const next={...t,stages:t.stages.slice()};
    const matches=next.stages[s]=t.stages[s].slice();
    const m=matches[index]={...matches[index],score};
    if(!canPlay(t,s,m)) throw new Error('Primeiro regista a primeira mão.');
    if(!validScore(score) || !validScore(pens) || (pens && (!s || pens[0]===pens[1] ||
       matches.some(g=>g.tie===m.tie && g.round>m.round) || !Liga.outcome(matches,m.tie).needsPens)))
      throw new Error('Resultado inválido.');
    delete m.live;
    delete m.clock;
    if(!score)delete m.field;
    if(score)m.finishedAt=m.finishedAt||Date.now();
    else delete m.finishedAt;
    if(s) {
      m.pens=pens;
      const other=matches.findIndex(a=>a.tie===m.tie && a.round===2);
      if(m.round===1 && other>=0) {
        const leg2=matches[other];
        if(!score) {
          matches[other]={...leg2,score:null,pens:null};
          delete matches[other].live;
          delete matches[other].clock;
          delete matches[other].field;
          delete matches[other].finishedAt;
        }
        else if(!Liga.outcome(matches,m.tie).needsPens) matches[other]={...leg2,pens:null};
      }
    }
    if(t.stages[s+1] && (!complete(next,s) || participants(next,s+1).some((id,i)=>id!==participants(t,s+1)[i])))
      next.stages.length=s+1;
    return next;
  }
  function validNames(list,max,len) {
    return Array.isArray(list) && list.length<=max && list.every(n=>typeof n==='string' && n.trim() && n.length<=len) && unique(list);
  }
  // Os nomes das equipas são opcionais e podem repetir-se entre jogadores.
  function validTeam(name) {
    return typeof name==='string' && name.length<=limits.team && !/[<>\u0000-\u001f\u007f-\u009f]/u.test(name);
  }
  function validTeams(list,n) {
    return Array.isArray(list) && list.length===n && Array.from(list).every(validTeam);
  }
  function validDefaults(t) {
    return t.playerTeams===undefined || validTeams(t.playerTeams,0) || validTeams(t.playerTeams,t.players.length);
  }
  function validScore(score) {
    return score===null || (Array.isArray(score) && score.length===2 && score.every(n=>Number.isInteger(n) && n>=0 && n<=99));
  }
  // Não confiar no texto, nos participantes ou na sequência de jogos de um ficheiro importado.
  function valid(t) {
    try {
      const {config:c,players,order,clubs,stages:rounds}=t;
      const n=players.length;
      if(t.version!==1 || !validNames([t.title],1,limits.title) || !Number.isFinite(t.updated) ||
         !validNames(players,limits.players,limits.name) || !validFormat(c) ||
         (c.clubs!==null && (!validNames(c.clubs,limits.clubs,limits.team) || c.clubs.length<2)) ||
         !validDefaults(t) || !Array.isArray(clubs) || !Array.isArray(order) || !Array.isArray(rounds)) return false;
      if(!rounds.length) return !clubs.length && !order.length;
      if(cut(t)>n || rounds.length>1+Math.log2(cut(t))) return false;
      if(n<2 || order.length!==n || new Set(order).size!==n || !order.every(i=>Number.isInteger(i) && i>=0 && i<n)) return false;
      if(c.mode==='manual') {
        if(!validTeams(clubs,n)) return false;
      } else if(!validNames(clubs,n,limits.team) || clubs.length!==(c.mode==='fixed'?n:0) ||
                !clubs.every(team=>pool(t).includes(team))) return false;
      for(let s=0;s<rounds.length;s++) {
        if(s && !complete(t,s-1)) return false;
        const matches=rounds[s], expected=fixtures(t,s);
        if(!Array.isArray(matches) || matches.length!==expected.length) return false;
        const fields=new Set(),busy=new Set();
        for(let i=0;i<matches.length;i++) {
          const m=matches[i];
          if(m.finishedAt!==undefined && (!Number.isSafeInteger(m.finishedAt) || m.finishedAt<0))return false;
          if(m.field!==undefined && (!Number.isInteger(m.field) || m.field<1 || m.field>c.consoles))return false;
          if(m.live) {
            if(fields.has(m.field||m.console) || busy.has(m.home) || busy.has(m.away))return false;
            fields.add(m.field||m.console);busy.add(m.home);busy.add(m.away);
          }
          if(m.live!==undefined && (!validScore(m.live) || !m.live || m.score || !canPlay(t,s,m))) return false;
          if(m.clock!==undefined && (!m.live || !Liga.clock.valid(m.clock))) return false;
          if(['round','home','away','console','slot','tie'].some(f=>m[f]!==expected[i][f]) || !validScore(m.score)) return false;
          if(c.mode==='manual') {
            if(m.teams!==undefined && !validTeams(m.teams,2)) return false;
          } else if(c.mode==='random') {
            if(!validNames(m.teams,2,limits.team) || m.teams.length!==2 || !m.teams.every(club=>pool(t).includes(club))) return false;
          } else if(m.teams!==undefined) return false;
          if(s===0 && m.pens!==undefined) return false;
          if(s && (!validScore(m.pens) || (m.score && !canPlay(t,s,m)))) return false;
          if(s && m.pens && (m.pens[0]===m.pens[1] || !Liga.outcome(matches,m.tie).needsPens ||
              matches.some(g=>g.tie===m.tie && g.round>m.round))) return false;
        }
      }
      return true;
    } catch {return false;}
  }
  return {catalog,suggestClubs,limits,stages,key,unique,blank,cut,pool,stageTitle,hasThirdPlace,standings,scorers,ties,complete,champion,validTeam,
    participants,fixtures,advance,draw,canPlay,liveGames,withScore,valid};
})();
if(typeof module!=='undefined' && module.exports) module.exports=Tournament;
