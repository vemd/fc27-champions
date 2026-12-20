// Cada apuramento resume uma edição. Os totais são sempre reconstruídos por edição.
const MatchdayRecords = (() => {
  'use strict';
  const common = typeof module !== 'undefined' && module.exports;
  const league = common ? require('./engine.js') : Liga;
  const T = common ? require('./tournament.js') : Tournament;
  const stats = ['played', 'wins', 'draws', 'losses', 'goals', 'against'];
  const fields = ['name', 'place', ...stats];
  const shape = (obj, keys) => !!obj && typeof obj === 'object' && !Array.isArray(obj) &&
    Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key));
  const integer = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max;
  const date = value => integer(value, 8640000000000000);
  const pair = (values, max) => Array.isArray(values) && values.length === 2 &&
    integer(values[0], max) && integer(values[1], max);

  function build(t, at = Date.now()) {
    if (!t?.stages?.length || t.stages.length < 2 || !T.valid(t)) return null;
    if (T.champion(t) === null || !T.complete(t, t.stages.length - 1)) return null;

    // Fora das eliminatórias mantém-se a posição da liga. Em cada ronda
    // os vencidos partilham o lugar seguinte ao dos jogadores apurados.
    const players = t.players.map(name => ({name}));
    T.standings(t).forEach(({id}, i) => { players[id].place = i + 1; });
    for (const stage of t.stages.slice(1, -1)) {
      const ties = T.ties(stage);
      for (const {a, b, winner} of ties) {
        players[winner === a ? b : a].place = ties.length + 1;
      }
    }
    for (const {id, played, wins, draws, losses, gf, ga} of league.table(t.order, t.stages.flat())) {
      Object.assign(players[id], {played, wins, draws, losses, goals:gf, against:ga});
    }

    // O motor calcula o agregado na ordem da última mão. Na ficha da final
    // mantemos a ordem do primeiro jogo, incluindo no desempate por penáltis.
    let finishedAt = 0;
    function decide(tie, place) {
      const games = t.stages.at(-1).filter(m => m.tie === tie);
      if (!games.length) return null;
      const {home, away} = games[0], last = games.at(-1);
      const {a, b, winner, goalsA, goalsB} = league.outcome(games, tie);
      players[winner].place = place;
      players[winner === a ? b : a].place = place + 1;
      finishedAt = Math.max(finishedAt, last.finishedAt ?? t.updated);
      const orient = values => home === a ? [...values] : [values[1], values[0]];
      return {home, away, score:orient([goalsA, goalsB]), pens:last.pens ? orient(last.pens) : null};
    }
    const final = decide(0, 1), bronze = decide(1, 3);
    const record = {at, finishedAt, players, final, ...(bronze ? {bronze} : {})};
    return valid(record) ? record : null;
  }

  function validResult(game, players, place) {
    if (!shape(game, ['home','away','score','pens'])) return false;
    const {home, away, score, pens} = game, n = players.length;
    if (!integer(home, n - 1) || !integer(away, n - 1) || home === away ||
        !pair(score, place === 1 ? 198 : 99)) return false;
    const tied = score[0] === score[1];
    if (tied ? !pair(pens, 99) || pens[0] === pens[1] : pens !== null) return false;
    if (score[0] > players[home].goals || score[0] > players[away].against ||
        score[1] > players[away].goals || score[1] > players[home].against) return false;
    const result = tied ? pens : score;
    const [winner, runner] = result[0] > result[1] ? [home, away] : [away, home];
    return players[winner].place === place && players[runner].place === place + 1;
  }

  function valid(record) {
    const keys = ['at','finishedAt','players','final'];
    if (record?.bronze) keys.push('bronze');
    if (!shape(record, keys) || !date(record.at) || !date(record.finishedAt) || !Array.isArray(record.players)) return false;
    const {players, final, bronze} = record, n = players.length;
    if (n < 2 || n > T.limits.players) return false;
    const names = new Set(), places = [];
    let balance = 0, difference = 0, draws = 0;
    for (const player of players) {
      if (!shape(player, fields) || typeof player.name !== 'string' || !player.name.trim() || player.name.length > T.limits.name ||
          !integer(player.place, n)) return false;
      const key = T.key(player.name);
      if (names.has(key)) return false;
      names.add(key);
      places.push(player.place);
      const {played, wins, losses, goals, against} = player;
      if (!integer(played, 2 * (n - 1) + 8) || played < n - 1 ||
          !stats.every(stat => integer(player[stat], 99 * played)) || wins + losses + player.draws !== played) return false;
      balance += wins - losses;
      difference += goals - against;
      draws += player.draws;
    }
    if (balance || difference || draws % 2 || !validResult(final, players, 1) ||
        (bronze && !validResult(bronze, players, 3))) return false;
    places.sort((a,b) => a - b);
    const knockout = [1,2,3,bronze ? 4 : 3,5,5,5,5,9,9,9,9,9,9,9,9];
    return [2,4,8,16].some(cut => n >= cut && (!bronze || cut >= 4) &&
      places.every((place,i) => place === (i < cut ? knockout[i] : i + 1)));
  }

  function sameResult(a, b) {
    if (!a || !b) return a === b;
    return a.home === b.home && a.away === b.away &&
      a.score.every((value,i) => value === b.score[i]) &&
      (a.pens === null ? b.pens === null : a.pens.every((value,i) => value === b.pens?.[i]));
  }

  function matches(t, record) {
    if (!valid(record)) return false;
    const current = build(t, record.at);
    if (!current || current.players.length !== record.players.length) return false;
    // A base de dados pode devolver as chaves dos objetos noutra ordem.
    return sameResult(current.final, record.final) && sameResult(current.bronze, record.bronze) &&
      current.players.every((p,i) => fields.every(key => p[key] === record.players[i][key]));
  }

  function aggregate(entries) {
    const seen = new Set(), totals = new Map();
    for (const entry of entries) {
      const {id, record} = entry || {};
      if (!(typeof id === 'string' && id.trim()) && !Number.isSafeInteger(id)) continue;
      if (seen.has(id) || !valid(record)) continue;
      seen.add(id);
      for (const p of record.players) {
        const key = T.key(p.name);
        if (!totals.has(key)) totals.set(key, {
          name:p.name.trim(), first:0, second:0, third:0, entries:0,
          played:0, wins:0, draws:0, losses:0, goals:0, against:0
        });
        const row = totals.get(key);
        row.entries++;
        if (p.place === 1) row.first++;
        if (p.place === 2) row.second++;
        if (p.place === 3) row.third++;
        for (const stat of stats) row[stat] += p[stat];
      }
    }
    return [...totals.values()].sort((a,b) => b.first - a.first || b.second - a.second ||
      b.third - a.third || a.name.localeCompare(b.name, 'pt'));
  }

  return {build, valid, matches, aggregate};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = MatchdayRecords;
