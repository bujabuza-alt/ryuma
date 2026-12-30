// ══════════════════════════════════════════════════════════
// ── 외부발주 (술·소모품 등 사장님께 요청하는 품목) ──
// 재고 확인 → 모자란 품목이 요청 목록에 자동으로 담김 → 문구 복사 → 받음 처리
// 식자재 발주(order.js)와는 품목·목록·내역이 모두 별개다.
//
// S.inventory 품목 필드
//   n 이름, cat 카테고리, unit 단위, qty 남은 수, min 적정 수량, memo, unused, hist, upd
//   mode 'num'(숫자) | 'state'(충분/부족/없음)  — 없으면 카테고리 이름으로 추정
//   lv   'ok' | 'low' | 'out'                   — 상태 품목의 현재 상태
//   chk  마지막 확인 시각 (0 = 미확인)
//   rq   직접 정한 요청 수량 (0 = 요청에서 뺌, 없으면 자동 계산)
//   sent {q, ts} 사장님께 보내고 기다리는 중
//   fav  true = 자주 쓰는 품목 (해제하면 필드를 지운다)
// S.stockMenus: [{id, n 메뉴 이름, items:[품목 id]}] — 메뉴별 보기용. 레시피(recipe.js)와는 별개다.
// 주의: Firebase는 undefined 값을 저장하지 못하므로 필드를 비울 때는 반드시 delete 한다.
// ══════════════════════════════════════════════════════════

var DEFAULT_STOCK_CATS  = ['식재료','소모품','포장재','주류','음료','기타','사케-세계','사케-쿠마','와인'];
var DEFAULT_STOCK_UNITS = ['개','kg','L','병','박스','팩'];

var DEFAULT_INVENTORY = (function() {
  var now = Date.now();
  var items = [
    {n:'닷사이 준마이 다이긴조 23', cat:'사케-세계'},
    {n:'닷사이 준마이 다이긴조 39', cat:'사케-세계'},
    {n:'미오', cat:'사케-세계'},
    {n:'반슈잇콘 준마이 초카라구치', cat:'사케-세계'},
    {n:'슈호 긴죠 초카라구치', cat:'사케-세계'},
    {n:'시라타키', cat:'사케-세계'},
    {n:'쿠보타 만쥬', cat:'사케-세계'},
    {n:'쿠보타 센쥬', cat:'사케-세계'},
    {n:'타카시미즈', cat:'사케-세계'},
    {n:'미무로스기 준마이다이긴조 사케미라이', cat:'사케-쿠마'},
    {n:'본 고쿠히조 다이긴조', cat:'사케-쿠마'},
    {n:'스이게이', cat:'사케-쿠마'},
    {n:'우고노츠키 준마이다이긴조 핫탄니시키', cat:'사케-쿠마'},
    {n:'유키노보우샤300', cat:'사케-쿠마'},
    {n:'유키노보우샤 720', cat:'사케-쿠마'},
    {n:'이치넨후도 토쿠베츠준마이', cat:'사케-쿠마'},
    {n:'키타야', cat:'사케-쿠마'},
    {n:'텐부', cat:'사케-쿠마'},
    {n:'토요비진 준마이긴조 초카라구치', cat:'사케-쿠마'},
    {n:'토요비진', cat:'사케-쿠마'},
    {n:'토카이자카리 토쿠베츠준마이 야마다니시키', cat:'사케-쿠마'},
    {n:'하야시혼텐', cat:'사케-쿠마'},
    {n:'핫카이산 블루라벨 생원주', cat:'사케-쿠마'},
    {n:'핫카이산 콩고신', cat:'사케-쿠마'},
    {n:'핫카이산 토쿠베츠 준마이', cat:'사케-쿠마'},
    {n:'호라이센 카스미스키', cat:'사케-쿠마'},
    {n:'엡실론 골드', cat:'와인'},
    {n:'에라주리즈 까베르네소비뇽', cat:'와인'},
    {n:'빌라 안티노리 키안티 글르시코 리제르바', cat:'와인'},
    {n:'노통 배럴 셀렉트 말백', cat:'와인'},
    {n:'싼테로 안젤리 로쏘', cat:'와인'}
  ];
  return items.map(function(item, i) {
    return {id: 'def_' + (i+1), n: item.n, cat: item.cat, unit: '병', qty: 0, min: 0, memo: '', upd: now, hist: []};
  });
})();

var EXT_HISTORY_MAX = 200;
var STOCK_LV_LABEL  = {ok:'충분', low:'부족', out:'없음'};

var stockSub       = 'check';  // 'check' | 'req' | 'hist'
var stockTab       = '전체';
var stockSearch    = '';
var stockView      = 'cat';    // 재고 확인 묶음: 'cat'(분류별) | 'menu'(메뉴별)
var stockMenuTab   = '';       // 고른 메뉴 id ('' = 전체)
var stockAddCat    = null;     // 이름 입력칸이 열려 있는 카테고리
var stockPickCat   = '';       // 검색 결과 아래 '추가'에서 고른 카테고리
var stockSel       = null;     // 선택 모드: {품목 id: true}, 꺼져 있으면 null
var stockComposing = false;    // 목록 안 입력칸에서 한글 조합 중
var stockRenderPending = false;

// 매장 전환 시 화면 상태 초기화
function resetStockUi() {
  stockSub = 'check'; stockTab = '전체'; stockSearch = ''; stockAddCat = null; stockPickCat = ''; stockSel = null; stockView = 'cat'; stockMenuTab = '';
  stockComposing = false; stockRenderPending = false;
  document.getElementById('stock-srch').value = '';
  document.getElementById('stock-list').innerHTML = '';
}

// ══════════════════════════════════════════════════════════
// 헬퍼
// ══════════════════════════════════════════════════════════
function stockItem(id) {
  return (S.inventory || []).filter(function(i){ return i.id === id; })[0] || null;
}
function stockNum(v) { // 0 이상, 소수 둘째 자리까지. 숫자가 아니면 null
  var n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
  return isNaN(n) ? null : Math.round(Math.max(0, n) * 100) / 100;
}
function stockCatOf(item) { // 삭제된 카테고리의 품목은 '기타'로 본다
  return S.stockCats.indexOf(item.cat) >= 0 ? item.cat : '기타';
}
function stockCatList() {
  var cats = S.stockCats.slice();
  if (cats.indexOf('기타') < 0 && (S.inventory || []).some(function(i){ return stockCatOf(i) === '기타'; })) cats.push('기타');
  return cats;
}
function stockGuessMode(cat) {
  return /사케|와인|주류|음료|맥주|소주|위스키|하이볼|술/.test(cat || '') ? 'num' : 'state';
}
function stockMode(item) { return item.mode || stockGuessMode(item.cat); }
function stockCatPeer(cat) { return (S.inventory || []).filter(function(i){ return !i.unused && stockCatOf(i) === cat; }); }
function stockCatMode(cat) {
  var peer = stockCatPeer(cat)[0];
  return peer ? stockMode(peer) : stockGuessMode(cat);
}
function stockChecked(item) {
  if (item.chk != null) return item.chk > 0;
  return (item.qty || 0) > 0 || (item.hist || []).length > 0;
}
// 현재 상태: 'ok' | 'low' | 'out' | '' (미확인)
function stockStatus(item) {
  if (!stockChecked(item)) return '';
  if (stockMode(item) === 'state' && item.lv) return item.lv;
  if ((item.qty || 0) <= 0) return 'out';
  return item.min > 0 && item.qty < item.min ? 'low' : 'ok';
}
// 자동으로 계산한 필요 수량
function stockNeed(item) {
  var st = stockStatus(item);
  if (item.unused || !st || st === 'ok') return 0;
  if (stockMode(item) === 'state') return 1;
  return item.min > 0 ? stockNum(item.min - (item.qty || 0)) : 1;
}
// 요청 목록에 실제로 들어가는 수량 (보내고 기다리는 품목은 제외)
function stockReqQty(item) {
  if (item.unused || item.sent) return 0;
  return item.rq != null ? item.rq : stockNeed(item);
}
function stockMenu(id) { return (S.stockMenus || []).filter(function(m){ return m.id === id; })[0] || null; }
function stockMenuItems(m) { return (m.items || []).map(stockItem).filter(function(i){ return i && !i.unused; }).sort(stockSortFav); }
function stockSortFav(a, b) { return (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || stockSortName(a, b); }
function stockSelItems() { return (S.inventory || []).filter(function(i){ return stockSel && stockSel[i.id]; }); }
function stockUnitOf(item) { return item.unit || '개'; }
function stockSortName(a, b) { return (a.n || '').localeCompare(b.n || '', 'ko'); }
function stockByCat(items) { // [{cat, items}] — 카테고리 순서, 그 안에서는 이름순
  return stockCatList().map(function(cat){
    return {cat: cat, items: items.filter(function(i){ return stockCatOf(i) === cat; }).sort(stockSortName)};
  }).filter(function(g){ return g.items.length; });
}
function stockReqItems()  { return (S.inventory || []).filter(function(i){ return stockReqQty(i) > 0; }); }
function stockWaitItems() { return (S.inventory || []).filter(function(i){ return i.sent && !i.unused; }); }

// ── 검색: 띄어쓰기 무시 + 초성 (ㅅㅇㄱ → 스이게이) ──
var STOCK_CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
function stockNorm(s) { return String(s || '').normalize('NFC').toLowerCase().replace(/\s+/g, ''); }
function stockMatch(name, query) {
  var n = stockNorm(name), q = stockNorm(query);
  function same(a, b) {
    if (a === b) return true;
    var code = a.charCodeAt(0) - 0xAC00;
    return code >= 0 && code < 11172 && STOCK_CHO.charAt(Math.floor(code / 588)) === b;
  }
  for (var i = 0; i + q.length <= n.length; i++) {
    var j = 0;
    while (j < q.length && same(n.charAt(i + j), q.charAt(j))) j++;
    if (j === q.length) return true;
  }
  return false;
}
function stockFindByName(name) {
  var k = stockNorm(name);
  return (S.inventory || []).filter(function(i){ return stockNorm(i.n) === k; })[0] || null;
}

// ══════════════════════════════════════════════════════════
// 값 변경
// ══════════════════════════════════════════════════════════
// 남은 수·상태를 바꾸는 모든 경로가 거치는 곳
function stockApplyCount(item, change) {
  var before = stockNeed(item);
  change();
  item.chk = item.upd = Date.now();
  var after = stockNeed(item);
  if (before > 0 && after === 0) { delete item.rq; delete item.sent; } // 다 채워짐 → 요청·대기 종료
  else if (item.rq === 0) delete item.rq;                              // 다시 확인했으니 '뺌' 해제
}
function stockPushHist(item, d, memo) {
  if (!item.hist) item.hist = [];
  var last = item.hist[0], now = Date.now();
  // −/+ 를 연달아 누른 것은 한 건으로 합친다
  if (d && !memo && last && last.d && !last.m && now - last.ts < 60000) {
    last.d = Math.round((last.d + d) * 100) / 100; last.r = item.qty; last.ts = now;
    if (!last.d) item.hist.shift();
    return;
  }
  item.hist.unshift({d:d, r:item.qty || 0, ts:now, m:memo || ''});
  if (item.hist.length > 200) item.hist = item.hist.slice(0, 200);
}
function setStockQty(id, v, memo) {
  var item = stockItem(id);
  if (!item || v == null) return;
  if (stockChecked(item) && item.qty === v) return;
  stockApplyCount(item, function(){
    var d = Math.round((v - (item.qty || 0)) * 100) / 100;
    item.qty = v;
    if (d) stockPushHist(item, d, memo);
  });
  saveData();
}
function setStockLv(id, lv, memo) {
  var item = stockItem(id);
  if (!item) return;
  var changed = item.lv !== lv;
  stockApplyCount(item, function(){ item.lv = lv; });
  if (changed) stockPushHist(item, 0, memo || STOCK_LV_LABEL[lv]);
  saveData();
}
function setStockMode(item, mode) {
  if (stockMode(item) !== mode) {
    if (mode === 'state') { var st = stockStatus(item); if (st) item.lv = st; }
    else { delete item.lv; item.chk = 0; } // 상태만 알던 품목은 개수를 새로 세야 한다
  }
  item.mode = mode;
}

// ── 품목 추가 ──
// 한 줄에서 이름과 적정 수량을 읽는다. '스이게이 6병'처럼 개수 단위가 붙은 숫자만 수량으로 보고,
// '닷사이 39', '유키노보우샤 720', '식용유 18L' 의 숫자는 이름으로 남긴다.
function parseStockLine(line) {
  var s = String(line || '').normalize('NFC').replace(/^\s*(?:[-•·*▪■□☐✓✔]+|\d{1,3}[.)](?=\s))\s*/, '').trim();
  var units = S.stockUnits.filter(function(u){ return !/^(kg|g|l|ml|cl)$/i.test(u); })
    .sort(function(a, b){ return b.length - a.length; })
    .map(function(u){ return u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
  var m = units.length ? s.match(new RegExp('^(.*\\S)\\s+(\\d+(?:\\.\\d+)?)\\s*(' + units.join('|') + ')$')) : null;
  return m ? {n:m[1].slice(0, 40), min:stockNum(m[2]), unit:m[3]} : {n:s.slice(0, 40), min:0, unit:''};
}
function parseStockLines(text) {
  var seen = {};
  return String(text || '').split(/[\n,]+/).map(parseStockLine).filter(function(p){ return p.n; }).map(function(p){
    var k = stockNorm(p.n);
    p.dup = !!seen[k] || !!stockFindByName(p.n);
    seen[k] = true;
    return p;
  });
}
function pushStockItem(p, cat) {
  var peer = stockCatPeer(cat)[0];
  var mode = stockCatMode(cat);
  var item = {id:uid(), n:p.n, cat:cat, unit:p.unit || (peer ? stockUnitOf(peer) : mode === 'num' ? '병' : '개'),
    qty:0, min:p.min || 0, memo:'', unused:false, hist:[], upd:Date.now(), mode:mode, chk:0};
  S.inventory.push(item);
  return item;
}
// 이름 하나로 바로 추가. 성공하면 true
function quickAddStock(name, cat) {
  var p = parseStockLine(name);
  if (!p.n) return false;
  var dup = stockFindByName(p.n);
  if (dup) {
    showToast(dup.unused ? '미사용 품목에 있어요 (⋯ → 미사용 품목)' : '이미 있는 품목이에요 (' + stockCatOf(dup) + ')');
    return false;
  }
  pushStockItem(p, cat);
  saveData();
  showToast('✓ ' + p.n + ' 추가');
  return true;
}

// ══════════════════════════════════════════════════════════
// 렌더
// ══════════════════════════════════════════════════════════
function renderStock() {
  if (!Array.isArray(S.inventory)) S.inventory = [];
  if (!Array.isArray(S.extHistory)) S.extHistory = [];
  if (!Array.isArray(S.stockMenus)) S.stockMenus = [];
  if (stockMenuTab && !stockMenu(stockMenuTab)) stockMenuTab = '';
  if (!S.stockCats || !S.stockCats.length) S.stockCats = DEFAULT_STOCK_CATS.slice();
  if (!S.stockUnits || !S.stockUnits.length) S.stockUnits = DEFAULT_STOCK_UNITS.slice();
  if (stockTab !== '전체' && stockCatList().indexOf(stockTab) < 0) stockTab = '전체';
  renderStockSubtabs();
  document.getElementById('stock-top').style.display = stockSub === 'check' ? '' : 'none';
  document.getElementById('stock-btn-bulk').style.display = stockSel ? 'none' : '';
  document.getElementById('stock-btn-more').style.display = stockSel ? 'none' : '';
  document.getElementById('stock-btn-sel').textContent = stockSel ? '취소' : '선택';
  renderStockCats();
  renderStockBody();
}
function renderStockSubtabs() {
  var n = stockReqItems().length;
  document.querySelectorAll('#stock-subtabs .staff-toptab').forEach(function(b){
    var sub = b.getAttribute('data-sub');
    b.classList.toggle('on', sub === stockSub);
    if (sub === 'req') b.textContent = '📨 요청 목록' + (n ? ' ' + n : '');
  });
  renderOrderSides();
}
function renderStockCats() {
  document.querySelectorAll('#stock-view [data-view]').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-view') === stockView); });
  if (stockView === 'menu') {
    document.getElementById('stock-cats').innerHTML = [{id:'', n:'전체'}].concat(S.stockMenus).map(function(m){
      return '<button class="scat' + (m.id === stockMenuTab ? ' on' : '') + '" data-menu="' + esc(m.id) + '">' + esc(m.n) + '</button>';
    }).join('') + '<button class="scat" data-menu-new>+ 메뉴</button>';
    return;
  }
  document.getElementById('stock-cats').innerHTML = ['전체'].concat(stockCatList()).map(function(c){
    return '<button class="scat' + (c === stockTab ? ' on' : '') + '" data-act="cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
  }).join('');
}

// 다른 기기의 저장으로 화면이 다시 그려져도 입력 중이던 칸의 글자·커서를 유지한다
function renderStockBody() {
  var el = document.getElementById('stock-list');
  if (stockComposing) {
    if (el.contains(document.activeElement)) { stockRenderPending = true; return; }
    stockComposing = false;
  }
  stockRenderPending = false;
  var drafts = {};
  el.querySelectorAll('[data-keep]').forEach(function(inp){
    drafts[inp.getAttribute('data-keep')] = {v:inp.value, f:inp === document.activeElement, s:inp.selectionStart, e:inp.selectionEnd};
  });
  var html = stockSub === 'check' ? (stockView === 'menu' && !stockNorm(stockSearch) ? stockMenuHtml() : stockCheckHtml()) : stockSub === 'req' ? stockReqHtml() : stockHistHtml();
  var scroll = document.getElementById('stock-scroll'), top = scroll.scrollTop;
  el.innerHTML = html;
  scroll.scrollTop = top;
  renderStockSelBar();
  el.querySelectorAll('[data-keep]').forEach(function(inp){
    var d = drafts[inp.getAttribute('data-keep')];
    if (!d) return;
    inp.value = d.v;
    if (d.f) { inp.focus({preventScroll:true}); try { inp.setSelectionRange(d.s, d.e); } catch(e) {} }
  });
}

// 선택 모드 하단 바
function renderStockSelBar() {
  var bar = document.getElementById('stock-selbar'), on = !!stockSel && stockSub === 'check';
  bar.style.display = on ? '' : 'none';
  if (!on) return;
  var n = stockSelItems().length, vis = stockVisible(), all = stockAllSel(vis);
  bar.innerHTML = '<button class="bg" id="sk-sel-all"' + (vis.length ? '' : ' disabled') + '>' + (all ? '전체 해제' : '전체 선택') + '</button>'
    + '<span class="sk-sel-cnt" aria-live="polite">' + n + '개 선택</span>'
    + '<button class="bp" id="sk-sel-del"' + (n ? '' : ' disabled') + '>🗑 ' + (n ? n + '개 ' : '') + '삭제</button>';
}

// ── ① 재고 확인 ──
// 지금 화면에 보이는 품목 (카테고리·검색 적용)
function stockVisible() {
  var q = stockNorm(stockSearch);
  return S.inventory.filter(function(i){
    if (q) return stockMatch(i.n, q); // 검색 중에는 미사용 품목도 찾아 준다
    return !i.unused && (stockTab === '전체' || stockCatOf(i) === stockTab);
  });
}
function stockAllSel(items) { return items.length > 0 && items.every(function(i){ return stockSel[i.id]; }); }
// 보이는 것이 모두 선택돼 있으면 해제, 아니면 모두 선택
function stockToggleSel(items) {
  var all = stockAllSel(items);
  items.forEach(function(i){ if (all) delete stockSel[i.id]; else stockSel[i.id] = true; });
  renderStockBody();
}
function stockSelRowHtml(item) {
  var on = !!stockSel[item.id];
  return '<button class="sk-row sk-pick ' + stockStatus(item) + (item.unused ? ' unused' : '') + (on ? ' sel' : '') + '" data-act="sel" data-id="' + esc(item.id) + '" aria-pressed="' + on + '">'
    + '<span class="sk-chk">' + (on ? '✓' : '') + '</span><span class="sk-pick-main"><span class="sk-name">' + esc(item.n) + '</span>'
    + '<span class="sk-sub">' + (item.unused ? '미사용 · ' : '') + esc(stockNowText(item)) + '</span></span></button>';
}
function stockRowHtml(item) {
  var st = stockStatus(item), unit = esc(stockUnitOf(item)), sub = [];
  if (item.unused) sub.push('미사용');
  if (!st) sub.push('미확인');
  if (stockMode(item) === 'num' && item.min > 0) sub.push('적정 ' + item.min);
  var rq = stockReqQty(item);
  if (item.sent) sub.push('<b class="wait">⏳ ' + item.sent.q + unit + ' 기다리는 중</b>');
  else if (rq > 0) sub.push('<b>📨 ' + rq + unit + ' 요청</b>');
  var ctl;
  if (stockMode(item) === 'num') {
    ctl = '<div class="sk-num">'
      + '<button data-d="-1" aria-label="1 빼기">−</button>'
      + '<span class="sk-val" aria-live="polite" aria-label="' + esc(item.n) + ' 남은 수">' + (st ? item.qty || 0 : '?') + '</span>'
      + '<button data-d="1" aria-label="1 더하기">+</button>'
      + '<span class="sk-unit">' + unit + '</span></div>';
  } else {
    ctl = '<div class="sk-lv" role="group" aria-label="' + esc(item.n) + ' 상태">' + ['ok','low','out'].map(function(k){
      return '<button class="' + k + (st === k ? ' on' : '') + '" data-act="lv" data-lv="' + k + '" aria-pressed="' + (st === k) + '">' + STOCK_LV_LABEL[k] + '</button>';
    }).join('') + '</div>';
  }
  return '<div class="sk-row ' + st + (item.unused ? ' unused' : '') + '" data-id="' + esc(item.id) + '">'
    + '<button class="sk-fav' + (item.fav ? ' on' : '') + '" data-act="fav" aria-pressed="' + !!item.fav + '" aria-label="' + esc(item.n) + ' 즐겨찾기">' + (item.fav ? '★' : '☆') + '</button>'
    + '<button class="sk-main" data-act="detail"><span class="sk-name">' + esc(item.n) + '</span>'
    + (sub.length ? '<span class="sk-sub">' + sub.join(' · ') + '</span>' : '') + '</button>'
    + ctl + '</div>';
}
function stockCheckHtml() {
  var q = stockNorm(stockSearch), list = stockVisible();
  var groups = stockByCat(list), favs = [];
  if (!q && !stockSel) {
    if (stockTab === '전체') { // 즐겨찾기는 맨 위 구역으로 모으고 아래 분류에서는 뺀다
      groups.forEach(function(g){
        favs = favs.concat(g.items.filter(function(i){ return i.fav; }));
        g.items = g.items.filter(function(i){ return !i.fav; });
      });
    } else groups.forEach(function(g){ g.items.sort(stockSortFav); });
  }
  if (!q) { // 비어 있어도 고른 카테고리·입력 중인 카테고리는 보여 준다
    [stockTab, stockAddCat].forEach(function(c){
      if (c && c !== '전체' && (stockTab === '전체' || stockTab === c) && !groups.some(function(g){ return g.cat === c; })) groups.push({cat:c, items:[]});
    });
  }
  var html = (favs.length ? '<section class="sk-sec"><div class="sk-sec-hd"><span class="sk-sec-name">⭐ 자주 쓰는 품목</span><span class="sk-sec-cnt">' + favs.length + '</span></div>'
    + '<div class="sk-sec-body">' + favs.map(stockRowHtml).join('') + '</div></section>' : '')
  + groups.map(function(g){
    var open = !q && stockAddCat === g.cat;
    return '<section class="sk-sec">'
      + '<div class="sk-sec-hd"><span class="sk-sec-name">' + esc(g.cat) + '</span><span class="sk-sec-cnt">' + g.items.length + '</span>'
        + (stockSel ? '<button class="bg" data-act="sel-cat" data-cat="' + esc(g.cat) + '">' + (stockAllSel(g.items) ? '해제' : '모두 선택') + '</button>' : q ? '' : '<button class="bg" data-act="add-open" data-cat="' + esc(g.cat) + '">' + (open ? '닫기' : '+ 추가') + '</button>') + '</div>'
      + (open ? '<div class="sk-add"><input class="fi" data-keep="add" id="sk-add-inp" maxlength="50" autocomplete="off" enterkeyhint="done" placeholder="이름 입력 후 엔터 (계속 추가)" aria-label="' + esc(g.cat) + ' 새 품목 이름"><button class="bp" data-act="add-one">추가</button></div>' : '')
      + (g.items.length ? '<div class="sk-sec-body">' + g.items.map(stockSel ? stockSelRowHtml : stockRowHtml).join('') + '</div>'
        : open ? '' : '<div class="sk-empty">' + (favs.some(function(i){ return stockCatOf(i) === g.cat; }) ? '모두 위 ⭐에 있어요' : '아직 품목이 없어요') + '</div>')
    + '</section>';
  }).join('');
  if (stockSel) return html || '<div class="sk-empty">선택할 품목이 없어요</div>';
  if (q && !stockFindByName(stockSearch)) {
    var cats = stockCatList();
    var pick = cats.indexOf(stockPickCat) >= 0 ? stockPickCat : cats[0];
    html += (list.length ? '' : '<div class="sk-empty">찾는 품목이 없어요</div>')
      + '<div class="sk-add" style="padding-top:8px"><select class="fi" id="sk-pick-cat" aria-label="카테고리">' + cats.map(function(c){
        return '<option' + (c === pick ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('')
      + '</select><button class="bp" style="flex:1;min-width:0;overflow-wrap:anywhere" data-act="add-search">+ "' + esc(stockSearch.trim()) + '" 추가</button></div>';
  }
  return html || '<div class="sk-empty">등록된 품목이 없어요.<br>위의 <b>+ 여러 개</b>로 한 번에 넣어 보세요.</div>';
}
// 메뉴별 보기: 메뉴마다 쓰는 품목을 같은 줄 모양으로 보여 준다 (여러 메뉴에 겹쳐도 된다)
function stockMenuHtml() {
  if (!S.stockMenus.length) return '<div class="sk-empty">메뉴를 만들고 쓰는 품목을 골라 두면<br>메뉴별로 재고를 확인할 수 있어요.<br><button class="bp" style="margin-top:12px" data-act="menu-new">+ 메뉴 만들기</button></div>';
  return S.stockMenus.filter(function(m){ return !stockMenuTab || m.id === stockMenuTab; }).map(function(m){
    var items = stockMenuItems(m);
    return '<section class="sk-sec"><div class="sk-sec-hd"><span class="sk-sec-name">🍽 ' + esc(m.n) + '</span><span class="sk-sec-cnt">' + items.length + '</span>'
      + '<button class="bg" data-act="menu-edit" data-menu="' + esc(m.id) + '">편집</button></div>'
      + (items.length ? '<div class="sk-sec-body">' + items.map(stockRowHtml).join('') + '</div>' : '<div class="sk-empty">편집을 눌러 쓰는 품목을 골라 주세요</div>') + '</section>';
  }).join('');
}
// 한 줄의 내용만 갱신한다. 요소를 갈아 끼우면 연달아 누르거나 길게 누를 때
// (누르는 도중에 버튼이 바뀌어) 터치가 씹히므로 그대로 두고 값만 바꾼다.
function refreshStockRow(id) {
  var item = stockItem(id);
  document.querySelectorAll('#stock-list .sk-row').forEach(function(row){
    if (!item || row.getAttribute('data-id') !== id) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = stockRowHtml(item);
    row.className = tmp.firstChild.className;
    row.querySelector('.sk-main').innerHTML = tmp.querySelector('.sk-main').innerHTML;
    var val = row.querySelector('.sk-val');
    if (val) val.textContent = tmp.querySelector('.sk-val').textContent;
    var fresh = tmp.querySelectorAll('.sk-lv button');
    row.querySelectorAll('.sk-lv button').forEach(function(b, i){
      b.className = fresh[i].className;
      b.setAttribute('aria-pressed', fresh[i].getAttribute('aria-pressed'));
    });
  });
  renderStockSubtabs();
}

// ── ② 요청 목록 ──
function extText(groups, ts) { // groups: [{cat, lines:[...]}]
  var d = new Date(ts);
  return '[' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' 필요 품목]\n\n'
    + groups.map(function(g){ return '■ ' + g.cat + '\n' + g.lines.join('\n'); }).join('\n\n');
}
function stockReqText() {
  return extText(stockByCat(stockReqItems()).map(function(g){
    return {cat:g.cat, lines:g.items.map(function(i){ return i.n + ' ' + stockReqQty(i) + stockUnitOf(i); })};
  }), Date.now());
}
function extHistText(h) {
  var groups = [];
  (h.items || []).forEach(function(it){
    var g = groups.filter(function(x){ return x.cat === it.c; })[0];
    if (!g) groups.push(g = {cat:it.c, lines:[]});
    g.lines.push(it.n + ' ' + it.q + it.u);
  });
  return extText(groups, h.ts);
}
function stockReqHtml() {
  var req = stockReqItems(), wait = stockWaitItems();
  var skipped = S.inventory.filter(function(i){ return i.rq === 0 && !i.sent && stockNeed(i) > 0; });
  var html = '<div class="od-wrap">';
  if (!req.length) {
    html += '<div class="od-empty"><div class="od-empty-ic">📨</div><div>요청할 품목이 없어요</div>'
      + '<div class="od-empty-sub">재고 확인에서 모자란 품목이 자동으로 담겨요</div>'
      + '<button class="bp od-empty-btn" data-act="go-check">재고 확인하러 가기</button></div>';
  }
  stockByCat(req).forEach(function(g){
    html += '<div class="sk-req-hd">' + esc(g.cat) + '</div>' + g.items.map(function(i){
      return '<div class="sk-line" data-id="' + esc(i.id) + '"><div class="sk-line-main"><span class="sk-name">' + esc(i.n) + '</span>'
        + '<span class="sk-sub">' + esc(stockNowText(i)) + '</span></div>'
        + '<div class="od-qty"><button class="od-qty-btn" data-d="-1" aria-label="수량 감소">−</button>'
        + '<span class="sk-val" aria-live="polite" aria-label="' + esc(i.n) + ' 요청 수량">' + stockReqQty(i) + '</span>'
        + '<button class="od-qty-btn" data-d="1" aria-label="수량 증가">+</button><span class="od-unit">' + esc(stockUnitOf(i)) + '</span></div>'
        + '<button class="od-del" data-act="rq-del" aria-label="요청에서 빼기">×</button></div>';
    }).join('');
  });
  if (skipped.length) {
    html += '<div class="sk-back">뺀 품목: ' + skipped.map(function(i){
      return '<button class="bg" data-act="rq-back" data-id="' + esc(i.id) + '">' + esc(i.n) + ' ↩</button>'; }).join('') + '</div>';
  }
  if (req.length) {
    html += '<div class="od-preview"><div class="od-preview-hd">사장님께 보낼 내용</div><div class="od-preview-txt" id="sk-req-text">' + esc(stockReqText()) + '</div></div>'
      + '<div class="od-actions"><button class="od-copy" data-act="req-copy">📋 문구 복사</button></div>';
  }
  if (wait.length) {
    html += '<div class="sk-req-hd" style="padding-top:14px">⏳ 기다리는 중 ' + wait.length + '</div>'
      + wait.sort(stockSortName).map(function(i){
        return '<div class="sk-line" data-id="' + esc(i.id) + '"><div class="sk-line-main"><span class="sk-name">' + esc(i.n) + '</span>'
          + '<span class="sk-sub">' + i.sent.q + esc(stockUnitOf(i)) + ' · ' + esc(stockDay(i.sent.ts)) + ' 요청</span></div>'
          + '<button class="bg" data-act="wait-undo">취소</button><button class="bp" data-act="wait-got">받음</button></div>';
      }).join('');
  }
  return html + '</div>';
}
function stockNowText(item) {
  var st = stockStatus(item);
  if (!st) return '남은 수 미확인';
  return stockMode(item) === 'num' ? '남은 수 ' + (item.qty || 0) + (item.min > 0 ? ' / 적정 ' + item.min : '') : STOCK_LV_LABEL[st];
}
function stockDay(ts) {
  var d = new Date(ts);
  return orderFmtDate(d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()));
}
function copyStockRequest() {
  if (!stockReqItems().length) return;
  // 복사가 끝난 시점의 목록이 아니라, 실제로 복사한 내용을 그대로 기록한다
  var ts = Date.now(), items = [], store = currentStore;
  stockByCat(stockReqItems()).forEach(function(g){
    g.items.forEach(function(i){ items.push({id:i.id, n:i.n, q:stockReqQty(i), u:stockUnitOf(i), c:g.cat}); });
  });
  copyText(stockReqText(), function(){
    if (store !== currentStore) return;
    S.extHistory.unshift({ts:ts, items:items});
    S.extHistory = S.extHistory.slice(0, EXT_HISTORY_MAX);
    items.forEach(function(it){
      var i = stockItem(it.id);
      if (i) { i.sent = {q:it.q, ts:ts}; delete i.rq; }
    });
    saveData(); renderStock();
    showToast('📋 복사했어요. 사장님께 붙여넣어 보내세요');
  });
}
function receiveStock(id) {
  var item = stockItem(id);
  if (!item || !item.sent) return;
  var q = item.sent.q;
  delete item.sent;
  if (stockMode(item) === 'state') {
    setStockLv(id, 'ok', '받음');
    showToast('✓ ' + item.n + ': 충분');
  } else if (stockChecked(item)) {
    setStockQty(id, stockNum((item.qty || 0) + q), '받음');
    showToast('✓ ' + item.n + ': 남은 수 ' + item.qty + stockUnitOf(item));
  } else {
    saveData(); // 원래 몇 개였는지 모르므로 숫자를 지어내지 않는다
    showToast('✓ ' + item.n + ' 받음 — 남은 수를 확인해 주세요');
  }
  renderStock();
}

// ── ③ 요청 내역 ──
function stockHistHtml() {
  if (!S.extHistory.length) return '<div class="od-wrap"><div class="od-empty"><div class="od-empty-ic">📭</div><div>아직 요청 내역이 없어요</div><div class="od-empty-sub">요청 문구를 복사하면 자동으로 기록돼요</div></div></div>';
  return '<div class="od-wrap">' + S.extHistory.map(function(h){
    var items = h.items || [];
    return '<div class="od-hist" data-ts="' + h.ts + '"><div class="od-hist-hd"><span class="od-hist-date">' + esc(stockDay(h.ts)) + '<span class="od-hist-time">' + fmtTime(h.ts) + '</span></span>'
      + '<span class="od-hist-cnt">' + items.length + '개 품목</span>'
      + '<button class="bg od-hist-btn" data-act="hist-copy">문구 복사</button>'
      + '<button class="od-del" data-act="hist-del" aria-label="내역 삭제">×</button></div>'
      + '<div class="od-hist-items">' + items.map(function(it){ return '<span class="od-chip">' + esc(it.n) + ' ' + esc(it.q + it.u) + '</span>'; }).join('') + '</div></div>';
  }).join('') + '</div>';
}

// ══════════════════════════════════════════════════════════
// 모달
// ══════════════════════════════════════════════════════════
function stockModal(title, body) {
  showModal('<div class="md-hd"><div class="md-title">' + esc(title) + '</div><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div><div class="mb">' + body + '</div>');
}
function stockOpts(list, sel) {
  return list.map(function(v){ return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
}
// −/+ 버튼으로만 바꾸는 숫자. empty: 값이 없을 때 보여 줄 글자
function stockStepHtml(id, v, label, min, empty) {
  return '<div class="sk-num sk-step" id="' + esc(id) + '" data-v="' + v + '" data-min="' + (min || 0) + '" role="group" aria-label="' + esc(label) + '">'
    + '<button type="button" data-d="-1" aria-label="1 빼기">−</button><span class="sk-val" aria-live="polite">' + (v === '' ? empty : v) + '</span>'
    + '<button type="button" data-d="1" aria-label="1 더하기">+</button></div>';
}
function stockStepVal(el) { return stockNum(el.getAttribute('data-v')); } // 값이 없으면 null
function setStockStep(el, v) {
  v = Math.max(+el.getAttribute('data-min'), stockNum(v));
  el.setAttribute('data-v', v);
  el.querySelector('.sk-val').textContent = v;
}
// −/+ 버튼: 한 번 누르면 1씩, 길게 누르면 계속 바뀐다.
// getStep(버튼)은 한 칸 바꾸는 함수를 돌려준다 (도중에 화면이 다시 그려져도 동작하도록 버튼을 기억하지 않는다)
function bindStockSteps(root, getStep) {
  var timer = null, held = false;
  function stop() { clearTimeout(timer); timer = null; }
  root.addEventListener('pointerdown', function(e){
    stop(); held = false;
    var b = e.target.closest('[data-d]'), run = b && !e.button ? getStep(b) : null;
    if (!run) return;
    timer = setTimeout(function tick(){ held = true; run(); timer = setTimeout(tick, 90); }, 450);
  });
  ['pointerup', 'pointercancel', 'blur'].forEach(function(ev){ window.addEventListener(ev, stop); });
  root.addEventListener('click', function(e){
    var b = e.target.closest('[data-d]'), run = b ? getStep(b) : null;
    if (!run) return;
    if (held) { held = false; return; } // 길게 누른 뒤 손을 뗄 때의 클릭
    run();
  });
  root.addEventListener('contextmenu', function(e){ if (e.target.closest('[data-d]')) e.preventDefault(); });
}
function stockOn(id, ev, fn) { document.getElementById(id).addEventListener(ev, fn); }

// ── 더보기 ──
function openStockMenu() {
  var unused = S.inventory.filter(function(i){ return i.unused; }).length;
  stockModal('더보기', '<div class="sk-menu">'
    + '<button class="ab" onclick="closeModal();setStockSelMode(true)">🗑 품목 선택해서 삭제</button>'
    + '<button class="ab" onclick="openStockPar()">🎯 적정 수량 정하기</button>'
    + '<button class="ab" onclick="openStockListMgr()">🗂 카테고리 · 단위 관리</button>'
    + '<button class="ab" onclick="openStockUnused()">🚫 미사용 품목 ' + unused + '</button>'
    + '<button class="ab" onclick="closeModal();exportStockCSV()">↓ 엑셀용 파일(CSV) 저장</button></div>');
}

// ── 여러 개 한꺼번에 추가 ──
function openStockBulk() {
  var cat = stockTab !== '전체' ? stockTab : (stockPickCat || stockCatList()[0]);
  stockModal('여러 개 추가',
    '<div class="fg"><div class="fl">카테고리</div><select class="fi" id="sk-b-cat">' + stockOpts(stockCatList(), cat) + '</select></div>'
    + '<div class="fg"><div class="fl">한 줄에 하나씩 (메모장·카톡에서 붙여넣기)</div><textarea class="fi" id="sk-b-txt" rows="7" style="font-size:16px" placeholder="스이게이 6병&#10;텐부 6병&#10;닷사이 39"></textarea></div>'
    + '<div class="od-hint">"6병"처럼 단위를 붙이면 적정 수량으로 들어가요.</div>'
    + '<div class="sk-prev" id="sk-b-prev" style="display:none"></div>'
    + '<div class="abs"><button class="ab" style="background:var(--surf3);color:var(--text2);" onclick="closeModal()">취소</button>'
    + '<button class="ab" style="background:var(--red);flex:2" id="sk-b-ok" disabled>추가</button></div>');
  function fresh() { return parseStockLines(document.getElementById('sk-b-txt').value); }
  stockOn('sk-b-txt', 'input', function(){
    var all = fresh(), ok = all.filter(function(p){ return !p.dup; }).length;
    var prev = document.getElementById('sk-b-prev'), btn = document.getElementById('sk-b-ok');
    prev.style.display = all.length ? '' : 'none';
    prev.innerHTML = all.map(function(p){
      return '<div>' + (p.dup ? '<span class="dup">' + esc(p.n) + '</span> 이미 있음' : esc(p.n) + (p.min ? ' <b>· 적정 ' + p.min + esc(p.unit) + '</b>' : '')) + '</div>';
    }).join('');
    btn.disabled = !ok;
    btn.textContent = ok ? ok + '개 추가' : '추가';
  });
  stockOn('sk-b-ok', 'click', function(){
    var cat2 = document.getElementById('sk-b-cat').value, all = fresh();
    var add = all.filter(function(p){ return !p.dup; });
    if (!add.length) return;
    add.forEach(function(p){ pushStockItem(p, cat2); });
    saveData(); closeModal();
    stockSearch = ''; document.getElementById('stock-srch').value = '';
    stockTab = cat2; stockSub = 'check';
    renderStock();
    showToast('✅ ' + add.length + '개 추가' + (all.length > add.length ? ' (이미 있는 ' + (all.length - add.length) + '개 제외)' : ''));
  });
  setTimeout(function(){ var t = document.getElementById('sk-b-txt'); if (t) t.focus(); }, 150);
}

// ── 메뉴 만들기 · 편집 ──
function openStockMenuEdit(id) {
  var menu = id ? stockMenu(id) : null, sel = {}, store = currentStore;
  if (id && !menu) return;
  (menu && menu.items || []).forEach(function(x){ sel[x] = true; });
  // 고른 품목 → 즐겨찾기 → 이름순. 누를 때마다 줄이 움직이지 않도록 순서는 열 때 한 번만 정한다
  var order = S.inventory.filter(function(i){ return !i.unused; }).sort(function(a, b){
    return (sel[b.id] ? 1 : 0) - (sel[a.id] ? 1 : 0) || stockSortFav(a, b);
  }).map(function(i){ return i.id; });
  var cats = stockCatList(), pick = cats.indexOf('식재료') >= 0 ? '식재료' : cats[0];
  stockModal(menu ? '메뉴 편집' : '새 메뉴',
    '<div class="fg"><div class="fl">메뉴 이름 *</div><input class="fi" id="sk-m-n" maxlength="30" placeholder="예: 규동" value="' + esc(menu ? menu.n : '') + '"></div>'
    + '<div class="fg"><div class="fl">쓰는 품목 <span id="sk-m-cnt"></span></div><input class="fi" id="sk-m-q" type="search" autocomplete="off" placeholder="품목 찾기 · 없으면 추가"></div>'
    + '<div class="sk-par-list" id="sk-m-list" style="max-height:38vh"></div>'
    + '<div class="abs"><button class="ab" style="background:var(--surf3);color:' + (menu ? 'var(--red2)' : 'var(--text2)') + '" id="sk-m-del">' + (menu ? '삭제' : '취소') + '</button>'
    + '<button class="ab" style="background:var(--red);flex:2" id="sk-m-ok">저장</button></div>');
  var qEl = document.getElementById('sk-m-q'), listEl = document.getElementById('sk-m-list');
  function draw() {
    var q = stockNorm(qEl.value);
    var items = order.map(stockItem).filter(function(i){ return i && (!q || stockMatch(i.n, q)); });
    document.getElementById('sk-m-cnt').textContent = order.filter(function(x){ return sel[x] && stockItem(x); }).length + '개';
    listEl.innerHTML = items.map(function(i){
      return '<button class="sk-row sk-pick' + (sel[i.id] ? ' sel' : '') + '" data-id="' + esc(i.id) + '" aria-pressed="' + !!sel[i.id] + '"><span class="sk-chk">' + (sel[i.id] ? '✓' : '') + '</span>'
        + '<span class="sk-pick-main"><span class="sk-name">' + (i.fav ? '★ ' : '') + esc(i.n) + '</span><span class="sk-sub">' + esc(stockCatOf(i)) + '</span></span></button>';
    }).join('') + (q && !stockFindByName(qEl.value)
      ? '<div class="sk-add" style="padding:8px"><select class="fi" id="sk-m-cat" aria-label="카테고리">' + stockOpts(cats, pick) + '</select><button class="bp" style="flex:1;min-width:0;overflow-wrap:anywhere" id="sk-m-add">+ "' + esc(qEl.value.trim()) + '" 추가</button></div>'
      : items.length ? '' : '<div class="sk-empty">' + (q ? '미사용 품목에 있어요' : '등록된 품목이 없어요') + '</div>');
  }
  draw();
  qEl.addEventListener('input', draw);
  listEl.addEventListener('change', function(e){ if (e.target.id === 'sk-m-cat') pick = e.target.value; });
  listEl.addEventListener('click', function(e){
    if (e.target.closest('#sk-m-add')) {
      if (!quickAddStock(qEl.value, pick)) return;
      var added = S.inventory[S.inventory.length - 1];
      sel[added.id] = true; order.unshift(added.id);
      qEl.value = ''; draw(); renderStock();
      return;
    }
    var b = e.target.closest('[data-id]');
    if (!b) return;
    var x = b.getAttribute('data-id'), top = listEl.scrollTop;
    if (sel[x]) delete sel[x]; else sel[x] = true;
    draw(); listEl.scrollTop = top;
  });
  stockOn('sk-m-ok', 'click', function(){
    if (store !== currentStore) return;
    var n = document.getElementById('sk-m-n').value.trim();
    if (!n) { showToast('메뉴 이름을 입력하세요'); return; }
    if (S.stockMenus.some(function(m){ return m.id !== id && stockNorm(m.n) === stockNorm(n); })) { showToast('이미 같은 이름의 메뉴가 있어요'); return; }
    var m = id ? stockMenu(id) : null; // 창이 열린 동안 동기화로 객체가 바뀌었을 수 있어 다시 찾는다
    if (!m) { m = {id:id || uid()}; S.stockMenus.push(m); }
    m.n = n;
    m.items = Object.keys(sel).filter(stockItem);
    if (!id) stockMenuTab = '';
    stockView = 'menu';
    saveData(); closeModal(); renderStock();
    showToast('✅ ' + n + ' 저장');
  });
  stockOn('sk-m-del', 'click', function(){
    if (!menu) { closeModal(); return; }
    showConfirm('메뉴 삭제', '\'' + menu.n + '\' 메뉴를 삭제할까요?\n품목과 재고는 그대로 남아요.', '삭제', function(){
      S.stockMenus = S.stockMenus.filter(function(m){ return m.id !== id; });
      saveData(); closeModal(); renderStock();
      showToast('🗑 삭제했어요');
    });
  });
}

// ── 적정 수량 정하기 ──
function openStockPar(cat) {
  var groups = stockByCat(S.inventory.filter(function(i){ return !i.unused && stockMode(i) === 'num'; }));
  if (!groups.length) { showToast('숫자로 관리하는 품목이 없어요'); return; }
  var g = groups.filter(function(x){ return x.cat === (cat || stockTab); })[0] || groups[0];
  stockModal('적정 수량 정하기',
    '<div class="od-hint">항상 이만큼 있어야 하는 수량이에요. 모자라면 차이만큼 요청돼요.</div>'
    + '<div class="fg"><div class="fl">카테고리</div><select class="fi" id="sk-p-cat">' + stockOpts(groups.map(function(x){ return x.cat; }), g.cat) + '</select></div>'
    + '<div style="display:flex;gap:10px;align-items:center">' + stockStepHtml('sk-p-all', 1, '한번에 채울 수량', 1) + '<button class="bg" style="flex:1;min-height:38px" id="sk-p-fill">0인 품목 모두 채우기</button></div>'
    + '<div class="sk-par-list">' + g.items.map(function(i){
      return '<div class="sk-par-row" data-id="' + esc(i.id) + '"><span>' + esc(i.n) + '</span>' + stockStepHtml('sk-p-' + i.id, i.min || 0, i.n + ' 적정 수량') + '<span class="sk-unit">' + esc(stockUnitOf(i)) + '</span></div>';
    }).join('') + '</div>'
    + '<div class="abs"><button class="ab" style="background:var(--surf3);color:var(--text2);" onclick="closeModal()">닫기</button><button class="ab" style="background:var(--red);flex:2" id="sk-p-ok">저장</button></div>');
  function steps() { return Array.prototype.slice.call(document.querySelectorAll('.sk-par-row .sk-step')); }
  function save() {
    var changed = false;
    steps().forEach(function(el){
      var i = stockItem(el.closest('[data-id]').getAttribute('data-id')), v = stockStepVal(el) || 0;
      if (i && (i.min || 0) !== v) { i.min = v; i.upd = Date.now(); changed = true; }
    });
    if (changed) { saveData(); renderStock(); }
  }
  stockOn('sk-p-cat', 'change', function(){ save(); openStockPar(this.value); }); // 옮기기 전에 바꾼 값 저장
  stockOn('sk-p-fill', 'click', function(){
    var v = stockStepVal(document.getElementById('sk-p-all'));
    steps().forEach(function(el){ if (!stockStepVal(el)) setStockStep(el, v); });
  });
  stockOn('sk-p-ok', 'click', function(){ save(); closeModal(); showToast('✅ 적정 수량을 저장했어요'); });
}

// ── 미사용 품목 ──
function openStockUnused() {
  var list = S.inventory.filter(function(i){ return i.unused; }).sort(stockSortName);
  stockModal('미사용 품목', list.length
    ? '<div class="sk-par-list">' + list.map(function(i){
        return '<div class="sk-par-row"><span>' + esc(i.n) + '</span><button class="bg" data-id="' + esc(i.id) + '">다시 사용</button></div>'; }).join('') + '</div>'
    : '<div class="sk-empty">미사용 품목이 없어요</div>');
  document.querySelectorAll('.sk-par-row button').forEach(function(b){
    b.addEventListener('click', function(){
      var i = stockItem(this.getAttribute('data-id'));
      if (i) { i.unused = false; saveData(); renderStock(); }
      openStockUnused();
    });
  });
}

// ── 상세 ──
function openStockDetail(id) {
  var item = stockItem(id);
  if (!item) return;
  var st = stockStatus(item), num = stockMode(item) === 'num', unit = esc(stockUnitOf(item));
  var rq = stockReqQty(item);
  var hist = (item.hist || []).slice(0, 50).map(function(h){
    return '<div class="sk-hist-row"><span>' + esc(stockDay(h.ts)) + ' ' + fmtTime(h.ts) + '</span>'
      + (h.d ? '<b class="' + (h.d > 0 ? 'in' : 'out') + '">' + (h.d > 0 ? '+' : '') + h.d + '</b><span>→ ' + h.r + '</span>' : '')
      + (h.m ? '<span>' + esc(h.m) + '</span>' : '') + '</div>';
  }).join('');
  stockModal(item.n,
    '<div class="sk-now"><div>' + esc(stockCatOf(item)) + (num && item.min > 0 ? ' · 적정 ' + item.min + unit : '') + (item.memo ? ' · ' + esc(item.memo) : '')
      + '<strong>' + (!st ? '미확인' : num ? (item.qty || 0) + unit : STOCK_LV_LABEL[st]) + '</strong></div>'
      + (item.chk ? '<div>' + esc(stockDay(item.chk)) + '<br>확인</div>' : '') + '</div>'
    + (item.unused ? '' : item.sent
      ? '<div class="od-hint">⏳ ' + item.sent.q + unit + ' 요청하고 기다리는 중</div>'
      : '<div style="display:flex;gap:6px;align-items:center">' + stockStepHtml('sk-d-q', rq || stockNeed(item) || 1, '요청 수량', 1) + '<span class="sk-unit">' + unit + '</span>'
        + '<button class="bp" style="flex:1;min-height:40px" id="sk-d-req">' + (rq ? '📨 요청 수량 바꾸기' : '📨 요청에 담기') + '</button></div>')
    + '<div class="fl">이력</div><div class="sk-hist-wrap">' + (hist || '<div class="sk-hist-row">기록 없음</div>') + '</div>'
    + '<div class="abs"><button class="ab" style="background:var(--surf3);color:var(--text2);" onclick="closeModal()">닫기</button><button class="ab" style="background:var(--surf3);color:var(--red2);" id="sk-d-del">🗑 삭제</button><button class="ab" style="background:var(--indigo);" id="sk-d-edit">수정</button></div>');
  stockOn('sk-d-del', 'click', function(){ delStockItems([id]); });
  stockOn('sk-d-edit', 'click', function(){ openEditStock(id); });
  if (document.getElementById('sk-d-req')) stockOn('sk-d-req', 'click', function(){
    var v = stockStepVal(document.getElementById('sk-d-q')), i = stockItem(id);
    if (i) { i.rq = v; saveData(); }
    closeModal(); renderStock();
    showToast('📨 요청 목록에 담았어요');
  });
}

// ── 수정 ──
function openEditStock(id) {
  var item = stockItem(id);
  if (!item) return;
  var cats = stockCatList(), units = S.stockUnits.slice(), mode = stockMode(item), checked = stockChecked(item);
  if (units.indexOf(stockUnitOf(item)) < 0) units.push(stockUnitOf(item));
  stockModal('품목 수정',
    '<div class="fg"><div class="fl">이름 *</div><input class="fi" id="sk-n" value="' + esc(item.n) + '" maxlength="40"></div>'
    + '<div class="g2"><div class="fg"><div class="fl">카테고리</div><select class="fi" id="sk-cat">' + stockOpts(cats, stockCatOf(item)) + '</select></div>'
      + '<div class="fg"><div class="fl">단위</div><select class="fi" id="sk-unit">' + stockOpts(units, stockUnitOf(item)) + '</select></div></div>'
    + '<div class="fg"><div class="fl">관리 방식</div><select class="fi" id="sk-mode"><option value="num"' + (mode === 'num' ? ' selected' : '') + '>숫자 (남은 개수)</option><option value="state"' + (mode === 'state' ? ' selected' : '') + '>상태 (충분/부족/없음)</option></select></div>'
    + '<div class="g2" id="sk-num-row"><div class="fg"><div class="fl">남은 수</div>' + stockStepHtml('sk-qty', checked && mode === 'num' ? item.qty || 0 : '', '남은 수', 0, '?') + '</div>'
      + '<div class="fg"><div class="fl">적정 수량 (0 = 없음)</div>' + stockStepHtml('sk-min', item.min || 0, '적정 수량') + '</div></div>'
    + '<div class="fg"><div class="fl">메모</div><input class="fi" id="sk-memo" value="' + esc(item.memo || '') + '" maxlength="80"></div>'
    + '<label style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--text2);"><input type="checkbox" id="sk-unused" style="width:18px;height:18px;"' + (item.unused ? ' checked' : '') + '>사용 안 함 (목록에서 숨기기)</label>'
    + '<div class="abs"><button class="ab" style="background:var(--surf3);color:var(--red2);" id="sk-e-del">삭제</button><button class="ab" style="background:var(--red);flex:2" id="sk-e-ok">저장</button></div>');
  function syncMode() { document.getElementById('sk-num-row').style.display = document.getElementById('sk-mode').value === 'num' ? '' : 'none'; }
  syncMode();
  stockOn('sk-mode', 'change', syncMode);
  stockOn('sk-e-ok', 'click', function(){ saveStockItem(id); });
  stockOn('sk-e-del', 'click', function(){ delStockItems([id]); });
}
function saveStockItem(id) {
  function val(x) { return document.getElementById(x).value.trim(); }
  var item = stockItem(id), n = val('sk-n');
  if (!item) { closeModal(); return; }
  if (!n) { showToast('이름을 입력하세요'); return; }
  var dup = stockFindByName(n);
  if (dup && dup.id !== id && stockNorm(n) !== stockNorm(item.n)) { showToast('이미 같은 이름의 품목이 있어요'); return; }
  var mode = val('sk-mode');
  item.n = n;
  if (val('sk-cat') !== stockCatOf(item)) { item.mode = stockMode(item); item.cat = val('sk-cat'); }
  item.unit = val('sk-unit');
  item.memo = val('sk-memo');
  item.unused = document.getElementById('sk-unused').checked;
  item.upd = Date.now();
  setStockMode(item, mode);
  if (mode === 'num') {
    item.min = stockStepVal(document.getElementById('sk-min')) || 0;
    setStockQty(id, stockStepVal(document.getElementById('sk-qty')), '수정');
  }
  saveData(); closeModal(); renderStock();
  showToast('✅ 수정했어요');
}
function delStockItems(ids) {
  var items = ids.map(stockItem).filter(Boolean);
  if (!items.length) return;
  var names = items.slice(0, 5).map(function(i){ return i.n; }).join(', ') + (items.length > 5 ? ' 외 ' + (items.length - 5) + '개' : '');
  showConfirm('품목 삭제', items.length === 1 ? '\'' + names + '\' 품목을 삭제할까요?' : names + '\n\n품목 ' + items.length + '개를 삭제할까요? 되돌릴 수 없어요.', items.length === 1 ? '삭제' : items.length + '개 삭제', function(){
    // 확인 창이 떠 있는 동안 다른 기기에서 목록이 바뀌었을 수 있으므로 id로 지운다
    S.inventory = S.inventory.filter(function(i){ return ids.indexOf(i.id) < 0; });
    S.stockMenus.forEach(function(m){ m.items = (m.items || []).filter(function(x){ return ids.indexOf(x) < 0; }); });
    stockSel = null;
    saveData(); renderStock();
    showToast('🗑 ' + (items.length > 1 ? items.length + '개 ' : '') + '삭제했어요');
  });
}
function setStockSelMode(on) {
  stockSel = on ? {} : null;
  if (on) { stockView = 'cat'; stockSub = 'check'; stockAddCat = null; }
  renderStock();
}

// ── CSV 내보내기 ──
function exportStockCSV() {
  if (!S.inventory.length) { showToast('내보낼 데이터가 없습니다'); return; }
  var rows = [['이름','카테고리','남은 수/상태','단위','적정 수량','메모']].concat(S.inventory.map(function(i){
    var st = stockStatus(i);
    return [i.n, stockCatOf(i), !st ? '미확인' : stockMode(i) === 'num' ? i.qty || 0 : STOCK_LV_LABEL[st], stockUnitOf(i), i.min || '', i.memo || ''];
  }));
  var csv = rows.map(function(r){ return r.map(function(v){ return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n');
  var url = URL.createObjectURL(new Blob(['\uFEFF' + csv], {type:'text/csv;charset=utf-8'}));
  var a = document.createElement('a');
  a.href = url; a.download = '외부발주_재고_' + today() + '.csv'; a.click();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
}

// ── 카테고리/단위 관리 ──
function openStockListMgr() {
  var catsHtml = S.stockCats.map(function(c, i){
    var has = stockCatPeer(c).length;
    return '<div class="list-mgr-row"><span class="list-mgr-name">' + esc(c) + '</span>'
      + (has ? '<button class="list-mgr-mode" onclick="toggleStockCatMode(' + i + ')" title="관리 방식 바꾸기">' + (stockCatMode(c) === 'num' ? '숫자' : '상태') + ' ⇄</button>' : '')
      + '<button class="list-mgr-edit" onclick="renameStockCat(' + i + ')" aria-label="이름 수정">✏</button>'
      + '<button class="list-mgr-del" onclick="removeStockCat(' + i + ')" aria-label="삭제">×</button></div>';
  }).join('');
  var unitsHtml = S.stockUnits.map(function(u, i){
    return '<div class="list-mgr-row"><span class="list-mgr-name">' + esc(u) + '</span><button class="list-mgr-del" onclick="removeStockUnit(' + i + ')" aria-label="삭제">×</button></div>';
  }).join('');
  var box = '<div style="background:var(--surf2);border:1px solid var(--border);border-radius:10px;padding:6px 10px;overflow-y:auto;max-height:';
  stockModal('카테고리 · 단위 관리',
    '<div class="fl">카테고리 (숫자/상태를 누르면 관리 방식이 바뀌어요)</div>' + box + '220px;">' + catsHtml + '</div>'
    + '<div style="display:flex;gap:6px;"><input class="fi" id="new-cat-inp" placeholder="새 카테고리" maxlength="20" style="flex:1;"><button class="bp" onclick="addStockCat()">추가</button></div>'
    + '<div class="fl">단위</div>' + box + '120px;">' + unitsHtml + '</div>'
    + '<div style="display:flex;gap:6px;"><input class="fi" id="new-unit-inp" placeholder="새 단위" maxlength="10" style="flex:1;"><button class="bp" onclick="addStockUnit()">추가</button></div>'
    + '<button class="ab" style="background:var(--surf3);color:var(--text2);" onclick="closeModal()">닫기</button>');
}
function stockListChanged() { saveData(); renderStock(); openStockListMgr(); }
function toggleStockCatMode(idx) {
  var cat = S.stockCats[idx], to = stockCatMode(cat) === 'num' ? 'state' : 'num';
  function go() {
    S.inventory.forEach(function(i){ if (stockCatOf(i) === cat) setStockMode(i, to); });
    stockListChanged();
  }
  // 상태 → 숫자는 확인해 둔 상태가 '미확인'으로 돌아가므로 먼저 묻는다
  if (to === 'num' && stockCatPeer(cat).some(stockChecked)) {
    showConfirm('숫자로 바꾸기', '"' + cat + '" 품목의 남은 수를 새로 세야 해서 모두 미확인으로 바뀝니다.', '바꾸기', go);
  } else go();
}
function addStockCat() {
  var v = document.getElementById('new-cat-inp').value.trim();
  if (!v) return;
  if (v === '전체' || S.stockCats.indexOf(v) >= 0) { showToast('이미 있는 카테고리입니다'); return; }
  S.stockCats.push(v);
  stockListChanged();
}
function renameStockCat(idx) {
  var oldName = S.stockCats[idx];
  var v = prompt('카테고리 이름 수정', oldName);
  v = (v || '').trim();
  if (!v || v === oldName) return;
  if (v === '전체' || S.stockCats.indexOf(v) >= 0) { showToast('이미 있는 카테고리입니다'); return; }
  S.inventory.forEach(function(i){ if (i.cat === oldName) { i.mode = stockMode(i); i.cat = v; } }); // 이름이 바뀌어도 관리 방식은 유지
  S.stockCats[idx] = v;
  if (stockTab === oldName) stockTab = v;
  if (stockAddCat === oldName) stockAddCat = v;
  stockListChanged();
}
function removeStockCat(idx) {
  var name = S.stockCats[idx];
  if (S.stockCats.length <= 1) { showToast('카테고리는 하나 이상 있어야 해요'); return; }
  var cnt = S.inventory.filter(function(i){ return i.cat === name; }).length;
  showConfirm('카테고리 삭제', '"' + name + '" 카테고리를 삭제할까요?' + (cnt ? '\n품목 ' + cnt + '개는 "기타"로 옮겨집니다.' : ''), '삭제', function(){
    S.stockCats.splice(idx, 1);
    if (stockAddCat === name) stockAddCat = null;
    stockListChanged();
  });
}
function addStockUnit() {
  var v = document.getElementById('new-unit-inp').value.trim();
  if (!v) return;
  if (S.stockUnits.indexOf(v) >= 0) { showToast('이미 있는 단위입니다'); return; }
  S.stockUnits.push(v);
  stockListChanged();
}
function removeStockUnit(idx) {
  if (S.stockUnits.length <= 1) { showToast('단위는 하나 이상 있어야 해요'); return; }
  S.stockUnits.splice(idx, 1);
  stockListChanged();
}

// ══════════════════════════════════════════════════════════
// 이벤트 바인딩
// ══════════════════════════════════════════════════════════
document.getElementById('stock-btn-bulk').addEventListener('click', openStockBulk);
document.getElementById('stock-btn-more').addEventListener('click', openStockMenu);
document.getElementById('stock-btn-sel').addEventListener('click', function(){ setStockSelMode(!stockSel); });
document.getElementById('stock-selbar').addEventListener('click', function(e){
  if (!stockSel) return;
  if (e.target.closest('#sk-sel-all')) stockToggleSel(stockVisible());
  else if (e.target.closest('#sk-sel-del')) delStockItems(stockSelItems().map(function(i){ return i.id; }));
});
bindStockSteps(document.getElementById('mdc'), function(b){
  var el = b.closest('.sk-step');
  return el && function(){ setStockStep(el, (stockStepVal(el) || 0) + +b.getAttribute('data-d')); };
});
document.getElementById('stock-subtabs').addEventListener('click', function(e){
  var b = e.target.closest('.staff-toptab');
  if (!b) return;
  stockSub = b.getAttribute('data-sub');
  stockSel = null;
  renderStock();
  document.getElementById('stock-scroll').scrollTop = 0;
});
document.getElementById('stock-srch').addEventListener('input', function(){
  stockSearch = this.value;
  if (stockSearch.trim() && stockTab !== '전체') { stockPickCat = stockTab; stockTab = '전체'; renderStockCats(); }
  renderStockBody();
  document.getElementById('stock-scroll').scrollTop = 0;
});
document.getElementById('stock-view').addEventListener('click', function(e){
  var b = e.target.closest('[data-view]');
  if (!b) return;
  stockView = b.getAttribute('data-view');
  stockSel = null; stockAddCat = null;
  stockSearch = ''; document.getElementById('stock-srch').value = '';
  renderStock();
  document.getElementById('stock-scroll').scrollTop = 0;
});
document.getElementById('stock-cats').addEventListener('click', function(e){
  if (e.target.closest('[data-menu-new]')) { openStockMenuEdit(null); return; }
  var mb = e.target.closest('[data-menu]');
  if (mb) {
    stockMenuTab = mb.getAttribute('data-menu');
    stockSearch = ''; document.getElementById('stock-srch').value = '';
    this.querySelectorAll('.scat').forEach(function(x){ x.classList.toggle('on', x === mb); });
    renderStockBody();
    document.getElementById('stock-scroll').scrollTop = 0;
    return;
  }
  var b = e.target.closest('[data-cat]');
  if (!b) return;
  stockTab = b.getAttribute('data-cat');
  stockAddCat = null;
  stockSearch = ''; document.getElementById('stock-srch').value = '';
  this.querySelectorAll('.scat').forEach(function(x){ x.classList.toggle('on', x === b); });
  renderStockBody();
  document.getElementById('stock-scroll').scrollTop = 0;
});

(function(){
  var list = document.getElementById('stock-list');

  function addFromInput() {
    var inp = document.getElementById('sk-add-inp');
    if (!inp) return;
    if (quickAddStock(inp.value, stockAddCat)) { inp.value = ''; renderStock(); }
    inp = document.getElementById('sk-add-inp');
    if (inp) inp.focus({preventScroll:true});
  }
  bindStockSteps(list, function(b){
    var id = b.closest('[data-id]').getAttribute('data-id'), d = +b.getAttribute('data-d');
    return b.closest('.sk-row') ? function(){
      var item = stockItem(id);
      if (!item) return;
      setStockQty(id, stockNum((stockChecked(item) ? item.qty || 0 : 0) + d));
      refreshStockRow(id);
    } : function(){ stepReq(id, d); };
  });
  function stepReq(id, d) {
    var item = stockItem(id), txt = document.getElementById('sk-req-text');
    if (!item || !stockReqQty(item)) return;
    item.rq = Math.max(1, stockNum(stockReqQty(item) + d));
    saveData();
    // 전체를 다시 그리지 않고 숫자와 문구만 바꾼다
    list.querySelectorAll('.sk-line').forEach(function(row){
      if (row.getAttribute('data-id') === id && row.querySelector('.sk-val')) row.querySelector('.sk-val').textContent = item.rq;
    });
    if (txt) txt.textContent = stockReqText();
  }

  // 추가 버튼을 눌러도 입력칸 포커스(키보드)가 사라지지 않게
  list.addEventListener('pointerdown', function(e){ if (e.target.closest('[data-act="add-one"]')) e.preventDefault(); });
  list.addEventListener('mousedown',   function(e){ if (e.target.closest('[data-act="add-one"]')) e.preventDefault(); });

  list.addEventListener('compositionstart', function(){ stockComposing = true; });
  list.addEventListener('compositionend', function(){
    stockComposing = false;
    if (stockRenderPending) setTimeout(renderStock, 0);
  });
  list.addEventListener('change', function(e){ if (e.target.id === 'sk-pick-cat') stockPickCat = e.target.value; });
  list.addEventListener('keydown', function(e){
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return; // 한글 조합 확정 엔터는 무시
    if (e.target.id === 'sk-add-inp') { e.preventDefault(); addFromInput(); }
  });

  list.addEventListener('click', function(e){
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act'), holder = b.closest('[data-id]');
    var id = holder ? holder.getAttribute('data-id') : null, item = id ? stockItem(id) : null;
    if (act === 'detail') openStockDetail(id);
    else if (act === 'fav' && item) {
      if (item.fav) delete item.fav; else item.fav = true;
      saveData(); renderStockBody();
      showToast(item.fav ? '⭐ 자주 쓰는 품목에 넣었어요' : '즐겨찾기를 해제했어요');
    }
    else if (act === 'menu-new') openStockMenuEdit(null);
    else if (act === 'menu-edit') openStockMenuEdit(b.getAttribute('data-menu'));
    else if (act === 'sel' && item && stockSel) stockToggleSel([item]);
    else if (act === 'sel-cat' && stockSel) {
      var sc = b.getAttribute('data-cat');
      stockToggleSel(stockVisible().filter(function(i){ return stockCatOf(i) === sc; }));
    }
    else if (act === 'lv') { setStockLv(id, b.getAttribute('data-lv')); refreshStockRow(id); }
    else if (act === 'add-open') {
      var c = b.getAttribute('data-cat');
      stockAddCat = stockAddCat === c ? null : c;
      var old = document.getElementById('sk-add-inp'); if (old) old.value = '';
      renderStockBody();
      var inp = document.getElementById('sk-add-inp'); if (inp) inp.focus({preventScroll:true});
    }
    else if (act === 'add-one') addFromInput();
    else if (act === 'add-search') {
      if (quickAddStock(stockSearch, document.getElementById('sk-pick-cat').value)) {
        stockSearch = parseStockLine(stockSearch).n; // '텐부 6병'으로 추가해도 방금 넣은 품목이 보이게
        document.getElementById('stock-srch').value = stockSearch;
        renderStock();
      }
    }
    else if (act === 'go-check') { stockSub = 'check'; renderStock(); }
    else if (act === 'rq-del' && item) { item.rq = 0; saveData(); renderStockSubtabs(); renderStockBody(); }
    else if (act === 'rq-back' && item) { delete item.rq; saveData(); renderStock(); }
    else if (act === 'req-copy') copyStockRequest();
    else if (act === 'wait-got') receiveStock(id);
    else if (act === 'wait-undo' && item && item.sent) {
      item.rq = item.sent.q; delete item.sent; // 보냈던 수량 그대로 요청 목록으로
      saveData(); renderStock();
      showToast('요청 목록으로 되돌렸어요');
    }
    else if (act === 'hist-copy' || act === 'hist-del') {
      var ts = +b.closest('[data-ts]').getAttribute('data-ts');
      var h = S.extHistory.filter(function(x){ return x.ts === ts; })[0];
      if (!h) return;
      if (act === 'hist-copy') copyText(extHistText(h), function(){ showToast('📋 복사했어요'); });
      else showConfirm('내역 삭제', '이 요청 내역을 삭제할까요?', '삭제', function(){
        S.extHistory = S.extHistory.filter(function(x){ return x.ts !== ts; });
        saveData(); renderStock();
      });
    }
  });
})();
