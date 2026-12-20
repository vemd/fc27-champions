// Cálculos puros, sem dependências do DOM ou do armazenamento do torneio.
(() => {
  'use strict';

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function autoCut(n) {
    return n < 2 ? 0 : 2 ** Math.floor(Math.log2(Math.min(n, 16)));
  }

  // Um turno pode terminar na jornada seguinte, mas nunca se sobrepõem
  // dois jogos da mesma pessoa. Com 2 ou 3 jogadores só se usa uma PS5.
  function slots(matches, consoles) {
    const busy = new Set();
    let slot = 1;
    for (const match of matches) {
      if (busy.size >= 2 * consoles || busy.has(match.home) || busy.has(match.away)) {
        busy.clear();
        slot++;
      }
      match.slot = slot;
      match.console = busy.size / 2 + 1;
      busy.add(match.home);
      busy.add(match.away);
    }
    return matches;
  }

  function league(ids, legs = 1, consoles = 2) {
    const n = ids.length;
    if (n < 2) return [];
    const perRound = Math.floor(n / 2);
    const rounds = n % 2 ? n : n - 1;
    const matches = [];

    // Método circular. Com número par há um jogador fixo, com número
    // ímpar o adversário desse lugar folga. Cada distância d aparece
    // uma vez à esquerda e uma vez à direita para cada jogador móvel.
    for (let leg = 0; leg < legs; leg++) {
      for (let r = 0; r < rounds; r++) {
        const round = leg * rounds + r + 1;
        for (let d = n % 2; d <= Math.floor(rounds / 2); d++) {
          const a = ids[(r + d) % rounds];
          const b = d === 0 ? ids[rounds] : ids[(r - d + rounds) % rounds];
          const reverse = ((d || r) + leg) % 2;
          matches.push({ home: reverse ? b : a, away: reverse ? a : b, round, score: null });
        }
      }
    }

    // Sem rodízio, o jogador fixo poderia ficar sempre na mesma consola.
    // Trocar apenas pares do mesmo turno e jornada preserva as folgas.
    if (consoles === 2 && n >= 4) {
      for (let i = 0; i + 1 < matches.length; i += 2) {
        if (matches[i].round !== matches[i + 1].round) continue;
        const r = matches[i].round - 1;
        const swap = perRound % 2 ? r % 2 : n % 2 === 0 && Math.floor(r / 2) % 2;
        if (swap) [matches[i], matches[i + 1]] = [matches[i + 1], matches[i]];
      }
    }
    return slots(matches, consoles);
  }

  function hasScore(score) {
    return Array.isArray(score) && score.length === 2 &&
      score.every(value => Number.isInteger(value) && value >= 0);
  }

  function table(ids, matches) {
    const rows = new Map(ids.map(id => [id, {
      id, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, gd: 0, pts: 0
    }]));
    for (const { home, away, score, live } of matches) {
      // Contar uma só vez por jogo. O resultado final substitui o parcial.
      const result = score ?? live;
      if (!hasScore(result)) continue;
      const a = rows.get(home);
      const b = rows.get(away);
      const [x, y] = result;
      a.played++;
      b.played++;
      a.gf += x;
      a.ga += y;
      b.gf += y;
      b.ga += x;
      if (x === y) {
        a.draws++;
        b.draws++;
        if (!score) a.livePts = b.livePts = 1;
      } else {
        const [winner, loser] = x > y ? [a, b] : [b, a];
        winner.wins++;
        loser.losses++;
        if (!score) {
          winner.livePts = 3;
          loser.livePts = 0;
        }
      }
    }
    for (const row of rows.values()) {
      row.gd = row.gf - row.ga;
      row.pts = 3 * row.wins + row.draws;
    }
    // A ordenação estável conserva a ordem do sorteio em caso de igualdade total.
    return [...rows.values()].sort((a, b) =>
      b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || b.wins - a.wins
    );
  }

  // Expandir cada posição com o seu par complementar mantém as duas
  // primeiras cabeças de série em metades opostas até à final.
  function bracket(ids) {
    if (ids.length < 2) return [...ids];
    if (!Number.isInteger(Math.log2(ids.length))) {
      throw new RangeError('O quadro exige uma potência de dois.');
    }
    let seeds = [0, 1];
    for (let size = 4; size <= ids.length; size *= 2) {
      seeds = seeds.flatMap(seed => [seed, size - 1 - seed]);
    }
    return seeds.map(seed => ids[seed]);
  }

  function knockout(ids, legs = 2, consoles = 2, finalLegs = 1) {
    if (ids.length % 2) throw new RangeError('Falta um adversário.');
    const matches = [];
    const rounds = ids.length === 2 ? finalLegs : legs;
    for (let round = 1; round <= rounds; round++) {
      const last = round === rounds;
      for (let i = 0; i < ids.length; i += 2) {
        const a = ids[i];
        const b = ids[i + 1];
        matches.push({
          home: last ? a : b, away: last ? b : a, round,
          tie: i / 2, score: null, pens: null
        });
      }
    }
    return slots(matches, consoles);
  }

  function outcome(matches, tie) {
    const games = matches.filter(match => match.tie === tie);
    if (!games.length) throw new RangeError('Eliminatória inexistente.');
    const last = games.reduce((x, y) => x.round > y.round ? x : y);
    const { home: a, away: b, pens } = last;
    let goalsA = 0;
    let goalsB = 0;
    let played = true;
    for (const game of games) {
      if (!hasScore(game.score)) {
        played = false;
        continue;
      }
      goalsA += game.score[game.home === a ? 0 : 1];
      goalsB += game.score[game.home === b ? 0 : 1];
    }
    const needsPens = played && goalsA === goalsB;
    const complete = played && (!needsPens || (hasScore(pens) && pens[0] !== pens[1]));
    let winner = null;
    if (complete) {
      const firstWins = needsPens ? pens[0] > pens[1] : goalsA > goalsB;
      winner = firstWins ? a : b;
    }
    return { a, b, goalsA, goalsB, complete, needsPens, winner };
  }

  // 3 minutos reais por parte. O relógio é calculado a partir da última
  // sincronização e não de uma contagem de ticks (a aba pode ficar suspensa).
  const clock = (() => {
    const minuteMs = 4000;
    const duration = added => (45 + added) * minuteMs;
    const start = (half = 1, now = Date.now()) => ({half, elapsed:0, since:now, added:2});
    const integer = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
    function valid(c) {
      return !!c && !Array.isArray(c) && (c.half === 1 || c.half === 2) &&
        integer(c.added, 15) && integer(c.elapsed, duration(c.added)) &&
        (c.since === null || integer(c.since, 8640000000000000)) &&
        Object.keys(c).length === 4;
    }
    function read(c, now = Date.now()) {
      const limit = duration(c.added);
      const elapsed = Math.min(limit, c.elapsed + (c.since === null ? 0 : Math.max(0, now - c.since)));
      const ended = elapsed === limit;
      const running = !ended && c.since !== null;
      const minute = (c.half - 1) * 45 + Math.floor(elapsed / minuteMs);
      const second = Math.floor((elapsed % minuteMs) * 60 / minuteMs);
      const extra = elapsed >= 45 * minuteMs && c.added > 0;
      const pad = n => String(n).padStart(2, '0');
      const digits = ended && extra ? c.half * 45 + '+' + c.added + '′' : pad(minute) + ':' + pad(second);
      const label = ended ? (c.half === 1 ? 'Intervalo' : 'Tempo esgotado') :
        (!running ? 'Pausa · ' : '') + c.half + '.ª parte';
      return {half:c.half, elapsed, ended, running, minute, second, extra:extra && !ended, digits, label};
    }
    function set(half, minute, second, added, running, now = Date.now()) {
      if (!Number.isInteger(minute) || !integer(second, 59)) return null;
      const elapsed = (minute - (half - 1) * 45) * minuteMs + Math.ceil(second * minuteMs / 60);
      const c = {half, elapsed, since:running ? now : null, added};
      return valid(c) ? c : null;
    }
    return Object.freeze({start, valid, read, set});
  })();

  const api = Object.freeze({ shuffle, autoCut, league, table, bracket, knockout, outcome, clock });
  globalThis.Liga = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
