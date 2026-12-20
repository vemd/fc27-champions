// O fragmento identifica a vista sem alterar a consulta ?torneio= nem o ficheiro local.
const MatchdayNavigation = (() => {
  'use strict';
  const names = {setup:'torneio', summary:'resumo', live:'live', games:'jogos',
    standings:'classificacao', bracket:'eliminatorias', records:'historico'};
  const tabs = new Map(Object.entries(names).map(([tab, name]) => [name, tab]));
  const panels = ['.table-scroll', '.bracket-scroll', '.roster-list', '.lv-scorers ol'];

  // O endereço conta a partir de 1. Na aplicação estes valores são índices.
  function decode(hash, t, fallback, lobby) {
    const [name, query] = hash.slice(1).split('?');
    const tab = tabs.get(name) || fallback;
    const params = new URLSearchParams(tab === 'games' ? query : '');
    const last = Math.max(0, t.stages.length - 1);
    function index(key, max, defaultValue) {
      const value = params.get(key);
      return /^[1-9]\d*$/.test(value) && +value <= max ? +value - 1 : defaultValue;
    }
    const page = index('pagina', Number.MAX_SAFE_INTEGER, -1);
    return {
      tab: lobby && tab === 'setup' ? 'summary' : tab,
      stage: index('fase', t.stages.length, last),
      playerFilter: index('jogador', t.players.length, -1),
      pending: params.get('pendentes') === '1',
      slotPage: Math.max(0, page), viewed: page >= 0
    };
  }
  function encode(view, last) {
    const hash = '#' + names[view.tab];
    if (view.tab !== 'games') return hash;
    const params = new URLSearchParams();
    if (last > 0 || view.stage > 0) params.set('fase', view.stage + 1);
    if (view.playerFilter >= 0) params.set('jogador', view.playerFilter + 1);
    if (view.pending) params.set('pendentes', '1');
    if (view.viewed || view.slotPage > 0) params.set('pagina', view.slotPage + 1);
    return params.size ? hash + '?' + params : hash;
  }

  function create(onChange, win = window) {
    const {history, location, document} = win;
    let active, currentHash, last, timer, restore, readNext = true, waiting = false;
    try { history.scrollRestoration = 'manual'; } catch {}

    // Guardar a posição só nesta entrada do histórico, nunca no link partilhado.
    function remember() {
      win.clearTimeout(timer);
      if (readNext || waiting || restore || currentHash !== location.hash) return;
      const position = {hash:currentHash, x:win.scrollX, y:win.scrollY, panels:{}};
      for (const key of panels) {
        const box = document.querySelector(key);
        if (box && (box.scrollLeft || box.scrollTop)) position.panels[key] = [box.scrollLeft, box.scrollTop];
      }
      try {
        history.replaceState({...history.state, matchday:position}, '');
      } catch {
        try { win.sessionStorage.setItem('matchday.position:' + location.href, JSON.stringify(position)); } catch {}
      }
    }
    function positionForPage() {
      let position = history.state?.matchday;
      if (!position) {
        try { position = JSON.parse(win.sessionStorage.getItem('matchday.position:' + location.href)); } catch {}
      }
      return position?.hash === location.hash ? position : {x:0, y:0};
    }
    function apply(position) {
      // O torneio e as fontes podem chegar já depois do carregamento da página.
      win.requestAnimationFrame(() => {
        if (restore !== position) return;
        for (const key of panels) {
          const box = document.querySelector(key), offsets = position.panels?.[key];
          if (box && offsets) [box.scrollLeft, box.scrollTop] = offsets;
        }
        win.scrollTo(position.x, position.y);
        restore = null;
      });
    }

    // Ler antes de desenhar. O ecrã público vazio é provisório. Só validar os
    // filtros e a posição em definitivo quando chegar o torneio do servidor.
    function read(t, fallback, lobby = false) {
      last = t.stages.length - 1;
      if (!readNext && !(waiting && !lobby)) return null;
      readNext = false;
      waiting = lobby;
      currentHash = location.hash;
      const view = decode(currentHash, t, fallback, lobby);
      active = view.tab;
      restore = lobby ? null : positionForPage();
      return view;
    }
    // Sincronizar depois de desenhar, já com a página ajustada à lista filtrada.
    function sync(view, lobby = false) {
      if (lobby && active === view.tab) return;
      const changed = active !== view.tab;
      const hash = encode(view, last);
      if (changed) {
        remember();
        restore = null;
      }
      if (hash !== location.hash) {
        const state = {...history.state, matchday:restore ? {...restore, hash} : null};
        try {
          if (changed) history.pushState(state, '', hash);
          else history.replaceState(state, '', hash);
        } catch {
          // Alguns navegadores limitam a API History em file://.
          try { location.replace(hash); } catch { location.hash = hash; }
        }
      }
      active = view.tab;
      currentHash = hash;
      if (restore) apply(restore);
    }
    win.addEventListener('hashchange', () => {
      if (location.hash === currentHash) return;
      readNext = true;
      restore = null;
      onChange();
    });
    win.addEventListener('scroll', () => {
      win.clearTimeout(timer);
      timer = win.setTimeout(remember, 300);
    }, {capture:true, passive:true});
    win.addEventListener('pagehide', remember);
    document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });
    return {read, sync};
  }
  return {create};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = MatchdayNavigation;
