// ══════════════════════════════════════════════════════════
// ── 레시피 (목록 · 상세 · 편집) ──
//
// S.recipes 필드
//   id, n 이름, cat 분류, base 기준 분량(숫자), unit 분량 단위(인분·ml …)
//   ings [{n 재료, q 양(글자), u 단위}], steps [문장], memo, keep 보관기한
//   img 사진 id (사진 자체는 images.js의 사진 저장소에 '레시피' 분류로 저장), fav, upd
// 외부발주의 메뉴별 품목(S.stockMenus)과는 별개다.
// 주의: Firebase는 빈 배열·undefined를 저장하지 않으므로 읽을 때는 (r.ings || []) 로 다룬다.
// ══════════════════════════════════════════════════════════

var RECIPE_CATS    = ['메인','사이드','소스','음료'];
var RECIPE_IMG_CAT = '레시피';

var recipeView   = 'list';  // 'list' | 'detail' | 'edit'
var recipeId     = null;    // 보고 있거나 편집 중인 레시피 (새 레시피 편집 중이면 null)
var recipeCat    = '전체';
var recipeSearch = '';
var recipeAmt    = null;    // 상세에서 고른 분량 (null = 기준 분량). 저장하지 않는다
var recipeDraft  = null;    // 편집 중: {start 처음 내용, img 기존 사진 id, out 새 사진, busy, store}
var recipeBuilt  = null;    // 현재 화면에 그려진 보기 (검색창·편집 입력칸 유지용)

function resetRecipeUi() {
  recipeView = 'list'; recipeId = null; recipeCat = '전체'; recipeSearch = '';
  recipeAmt = null; recipeDraft = null; recipeBuilt = null;
  document.getElementById('recipe-body').innerHTML = '';
}

// ── 헬퍼 ──
function recipeOf(id) { return (S.recipes || []).filter(function(r){ return r.id === id; })[0] || null; }
function recipeCatOf(r) { return r.cat || '기타'; }
function recipeThumb(id) {
  var im = id ? (S.images || []).filter(function(x){ return x.id === id; })[0] : null;
  return im && im.thumb || '';
}
// 양에 들어 있는 숫자만 배수로 바꾼다: '1/2' → 1, '1~2' → 2~4, '약 100' → 약 200, '약간' → 그대로
function scaleRecipeQty(q, times) {
  q = String(q == null ? '' : q);
  if (times === 1) return q;
  return q.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|\d+(?:\.\d+)?/g, function(m, w, a, b, c, d){
    var v = w ? +w + a / b : c ? c / d : +m;
    if (!isFinite(v)) return m;
    v *= times;
    return String(v >= 100 ? Math.round(v) : v >= 1 ? Math.round(v * 100) / 100 : +v.toPrecision(2));
  });
}
function recipeNum(v) { return Math.round(v * 100) / 100; }
function recipeStep(base) { return base >= 1000 ? 100 : base >= 100 ? 10 : 1; } // 1000ml를 1씩 올리지 않도록

// ══════════════════════════════════════════════════════════
// 렌더
// ══════════════════════════════════════════════════════════
function openRecipeTab() { // 탭을 열 때: 앞서 사진 목록을 못 받았으면 다시 시도
  imgLoadError = false;
  renderRecipeTab();
}
function renderRecipeTab() {
  if (!Array.isArray(S.recipes)) S.recipes = [];
  if (!imgLoaded && !imgLoadError) ensureImagesLoaded();
  if (recipeView === 'detail' && !recipeOf(recipeId)) recipeView = 'list'; // 다른 기기에서 삭제됨
  if (recipeView === 'edit') {
    // 다른 기기의 저장으로 다시 그려져도 입력하던 내용을 건드리지 않는다
    if (recipeBuilt !== 'edit') buildRecipeEdit();
  } else if (recipeView === 'detail') renderRecipeDetail();
  else renderRecipeList();
  recipeBuilt = recipeView;
}
function goRecipe(view, id) {
  recipeView = view; recipeId = id || null; recipeBuilt = null;
  if (view !== 'edit') recipeDraft = null;
  renderRecipeTab();
  document.getElementById('recipe-body').scrollTop = 0;
}

// ── 목록 ──
function renderRecipeList() {
  var body = document.getElementById('recipe-body');
  if (recipeBuilt !== 'list') {
    body.innerHTML = '<div class="rc-wrap"><div class="rc-top"><input class="rv-srch" id="rc-srch" type="search" placeholder="레시피·재료 찾기 (ㄱㄷ)" aria-label="레시피 찾기" value="' + esc(recipeSearch) + '">'
      + '<button class="bp" data-act="new">+ 레시피</button></div><div class="rc-cats" id="rc-cats"></div><div id="rc-list"></div></div>';
    document.getElementById('rc-srch').addEventListener('input', function(){ recipeSearch = this.value; drawRecipeList(); });
  }
  drawRecipeList();
}
function drawRecipeList() {
  var cats = [];
  S.recipes.forEach(function(r){ var c = recipeCatOf(r); if (cats.indexOf(c) < 0) cats.push(c); });
  cats.sort(function(a, b){
    function pos(c) { var i = RECIPE_CATS.indexOf(c); return i < 0 ? 99 : i; }
    return pos(a) - pos(b) || a.localeCompare(b, 'ko');
  });
  if (cats.indexOf(recipeCat) < 0) recipeCat = '전체';
  document.getElementById('rc-cats').innerHTML = cats.length > 1 ? ['전체'].concat(cats).map(function(c){
    return '<button class="scat' + (c === recipeCat ? ' on' : '') + '" data-act="cat" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
  }).join('') : '';
  var q = stockNorm(recipeSearch);
  var list = S.recipes.filter(function(r){
    if (recipeCat !== '전체' && recipeCatOf(r) !== recipeCat) return false;
    return !q || stockMatch(r.n, q) || (r.ings || []).some(function(i){ return stockMatch(i.n, q); });
  }).sort(stockSortFav);
  document.getElementById('rc-list').innerHTML = list.length ? '<div class="rc-grid">' + list.map(function(r){
    var th = recipeThumb(r.img);
    return '<div class="rc-card" data-id="' + esc(r.id) + '"><button class="rc-open" data-act="open">'
      + '<span class="rc-ph">' + (th ? '<img src="' + th + '" alt="" loading="lazy" decoding="async">' : '🍽') + '</span>'
      + '<span class="rc-name">' + esc(r.n) + '</span><span class="rc-sub">' + esc(recipeCatOf(r)) + ' · 재료 ' + (r.ings || []).length + '</span></button>'
      + recipeFavHtml(r) + '</div>';
  }).join('') + '</div>'
    : S.recipes.length ? '<div class="sk-empty">찾는 레시피가 없어요</div>'
    : '<div class="od-empty"><div class="od-empty-ic">📖</div><div>아직 레시피가 없어요</div><button class="bp od-empty-btn" data-act="new">첫 레시피 만들기</button></div>';
}
function recipeFavHtml(r) {
  return '<button class="sk-fav rc-fav' + (r.fav ? ' on' : '') + '" data-act="fav" data-id="' + esc(r.id) + '" aria-pressed="' + !!r.fav + '" aria-label="' + esc(r.n) + ' 즐겨찾기">' + (r.fav ? '★' : '☆') + '</button>';
}

// ── 상세 ──
function renderRecipeDetail() {
  var r = recipeOf(recipeId), body = document.getElementById('recipe-body'), top = body.scrollTop;
  var base = r.base > 0 ? r.base : 1, th = recipeThumb(r.img);
  var ings = r.ings || [], steps = r.steps || [];
  body.innerHTML = '<div class="rc-wrap"><div class="rc-bar"><button class="bg" data-act="list">‹ 목록</button><span></span>' + recipeFavHtml(r)
    + '<button class="bg" data-act="edit">수정</button><button class="bg rc-del" data-act="del">삭제</button></div>'
    + '<div class="rc-head">' + (th ? '<button class="rc-photo" data-act="photo" aria-label="사진 크게 보기"><img src="' + esc(imgFullCache[r.img] || th) + '" alt="' + esc(r.n) + '"></button>' : '')
      + '<div class="rc-h"><div class="rc-title">' + esc(r.n) + '</div><div class="rc-sub">' + esc(recipeCatOf(r)) + (r.keep ? ' · 보관 ' + esc(r.keep) : '') + '</div></div></div>'
    + '<section class="rc-box"><div class="rc-box-hd">재료</div>'
      + '<div class="rc-amt"><div class="sk-num"><button data-d="-1" aria-label="분량 줄이기">−</button><span class="sk-val" id="rc-amt" aria-live="polite"></span><button data-d="1" aria-label="분량 늘리기">+</button></div>'
      + '<div class="rc-times">' + [0.5, 1, 2, 3].map(function(t){ return '<button class="scat" data-act="times" data-t="' + t + '">' + (t === 0.5 ? '½' : t) + '배</button>'; }).join('') + '</div></div>'
      + (ings.length ? ings.map(function(i){ return '<div class="rc-ing"><span>' + esc(i.n) + '</span><b></b></div>'; }).join('') : '<div class="sk-empty">적어 둔 재료가 없어요</div>') + '</section>'
    + (steps.length ? '<section class="rc-box"><div class="rc-box-hd">만드는 순서</div><ol class="rc-steps">' + steps.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></section>' : '')
    + (r.memo ? '<section class="rc-box"><div class="rc-box-hd">메모</div><div class="rc-memo">' + esc(r.memo) + '</div></section>' : '') + '</div>';
  drawRecipeAmt();
  body.scrollTop = top;
}
// 분량을 바꿀 때는 숫자만 갱신한다 (버튼을 길게 누르는 동안 버튼이 바뀌지 않도록)
function drawRecipeAmt() {
  var r = recipeOf(recipeId), el = document.getElementById('rc-amt');
  if (!r || !el) return;
  var base = r.base > 0 ? r.base : 1, amt = recipeAmt || base, times = amt / base;
  el.textContent = recipeNum(amt) + (r.unit || '인분');
  document.querySelectorAll('#recipe-body .rc-times button').forEach(function(b){ b.classList.toggle('on', Math.abs(+b.getAttribute('data-t') - times) < 0.0001); });
  var ings = r.ings || [];
  document.querySelectorAll('#recipe-body .rc-ing b').forEach(function(b, i){
    if (ings[i]) b.textContent = scaleRecipeQty(ings[i].q, times) + (ings[i].u || '');
  });
}
function openRecipePhoto(r) {
  showModal('<div class="md-hd"><div class="md-title">' + esc(r.n) + '</div><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>'
    + '<div class="mb img-viewer"><img id="rc-full" src="' + esc(imgFullCache[r.img] || recipeThumb(r.img)) + '" alt="' + esc(r.n) + '"></div>');
  var el = document.getElementById('rc-full');
  loadFullImage(r.img).then(function(u){ el.src = u; }).catch(function(){ showToast('원본 사진을 불러오지 못했어요'); });
}

// ── 편집 ──
function recipeIngRow(i) {
  i = i || {};
  return '<div class="rc-ing-row"><input class="fi rc-i-n" maxlength="30" placeholder="재료" aria-label="재료" value="' + esc(i.n || '') + '">'
    + '<input class="fi rc-i-q" maxlength="12" placeholder="양" aria-label="양" value="' + esc(i.q || '') + '">'
    + '<input class="fi rc-i-u" maxlength="8" placeholder="단위" aria-label="단위" list="rc-units" value="' + esc(i.u || '') + '">'
    + '<button class="od-del" data-act="ing-del" aria-label="재료 줄 삭제">×</button></div>';
}
function buildRecipeEdit() {
  var r = recipeId ? recipeOf(recipeId) : null, body = document.getElementById('recipe-body');
  if (recipeId && !r) { recipeView = 'list'; renderRecipeList(); return; }
  var ings = r && r.ings && r.ings.length ? r.ings : [{}, {}, {}];
  var cats = RECIPE_CATS.slice();
  S.recipes.forEach(function(x){ if (x.cat && cats.indexOf(x.cat) < 0) cats.push(x.cat); });
  function opts(list) { return list.map(function(v){ return '<option value="' + esc(v) + '">'; }).join(''); }
  body.innerHTML = '<div class="rc-wrap"><div class="rc-bar"><button class="bg" data-act="cancel">취소</button><span class="rc-bar-t">' + (r ? '레시피 수정' : '새 레시피') + '</span><button class="bp" data-act="save">저장</button></div>'
    + '<section class="rc-box rc-form">'
      + '<div class="fg"><div class="fl">이름 *</div><input class="fi" id="rc-n" maxlength="40" placeholder="예: 규동" value="' + esc(r ? r.n : '') + '"></div>'
      + '<div class="g2"><div class="fg"><div class="fl">분류</div><input class="fi" id="rc-cat" maxlength="12" list="rc-catlist" placeholder="메인, 소스…" value="' + esc(r ? r.cat || '' : recipeCat === '전체' ? '' : recipeCat) + '"></div>'
      + '<div class="fg"><div class="fl">기준 분량</div><div class="rc-base"><input class="fi" id="rc-base" inputmode="decimal" maxlength="7" aria-label="기준 분량" value="' + esc(r && r.base || 1) + '"><input class="fi" id="rc-unit" maxlength="8" list="rc-baseunits" aria-label="분량 단위" value="' + esc(r && r.unit || '인분') + '"></div></div></div>'
      + '<div class="fg"><div class="fl">사진</div><div class="rc-pick"><span class="rc-ph" id="rc-prev"></span><label class="bg" for="rc-file">📷 사진 고르기</label><button class="bg rc-del" data-act="img-del" id="rc-img-del">사진 빼기</button><input type="file" id="rc-file" accept="image/*" style="display:none"></div></div>'
    + '</section>'
    + '<section class="rc-box rc-form"><div class="rc-box-hd">재료</div><div id="rc-ings">' + ings.map(recipeIngRow).join('') + '</div><button class="bg rc-add" data-act="ing-add">+ 재료 줄 추가</button></section>'
    + '<section class="rc-box rc-form"><div class="fg"><div class="fl">만드는 순서 (한 줄에 한 단계)</div><textarea class="fi" id="rc-steps" rows="7" placeholder="양파를 얇게 썬다&#10;소스를 끓인다">' + esc(r ? (r.steps || []).join('\n') : '') + '</textarea></div>'
      + '<div class="fg"><div class="fl">보관기한</div><input class="fi" id="rc-keep" maxlength="30" placeholder="예: 냉장 3일" value="' + esc(r ? r.keep || '' : '') + '"></div>'
      + '<div class="fg"><div class="fl">메모</div><textarea class="fi" id="rc-memo" rows="3" maxlength="500" placeholder="주의사항, 알레르기 등">' + esc(r ? r.memo || '' : '') + '</textarea></div></section>'
    + '<button class="od-copy" data-act="save">저장</button>'
    + '<datalist id="rc-catlist">' + opts(cats) + '</datalist><datalist id="rc-units">' + opts(['g','kg','ml','L','개','큰술','작은술','컵']) + '</datalist><datalist id="rc-baseunits">' + opts(['인분','개','ml','L','kg']) + '</datalist></div>';
  recipeDraft = {img: r && r.img || '', oldImg: r && r.img || '', out: null, busy: false, store: currentStore, start: ''};
  recipeDraft.start = JSON.stringify(readRecipeForm());
  drawRecipePick();
  document.getElementById('rc-file').addEventListener('change', function(){ pickRecipePhoto(this.files[0]); this.value = ''; });
}
function drawRecipePick() {
  var el = document.getElementById('rc-prev'), d = recipeDraft;
  if (!el || !d) return;
  var src = d.out ? d.out.thumb : recipeThumb(d.img);
  el.innerHTML = d.busy ? '…' : src ? '<img src="' + src + '" alt="고른 사진">' : '🍽';
  document.getElementById('rc-img-del').style.display = d.out || d.img ? '' : 'none';
}
function pickRecipePhoto(file) {
  var d = recipeDraft;
  if (!file || !d) return;
  if (imgLoaded && !d.oldImg && S.images.length >= IMG_MAX_COUNT) { showToast('사진은 최대 ' + IMG_MAX_COUNT + '장이에요. 이미지 탭에서 정리해 주세요'); return; }
  d.busy = true; drawRecipePick();
  compressImageFile(file).then(function(out){ d.out = out; }).catch(function(){ showToast('사진을 읽지 못했어요'); }).then(function(){
    d.busy = false;
    if (d === recipeDraft) drawRecipePick();
  });
}
function readRecipeForm() {
  function val(id) { return document.getElementById(id).value.trim(); }
  return {
    n: val('rc-n'), cat: val('rc-cat'), base: stockNum(val('rc-base')) || 1, unit: val('rc-unit') || '인분',
    ings: Array.prototype.map.call(document.querySelectorAll('#rc-ings .rc-ing-row'), function(row){
      return {n: row.querySelector('.rc-i-n').value.trim(), q: row.querySelector('.rc-i-q').value.trim(), u: row.querySelector('.rc-i-u').value.trim()};
    }).filter(function(i){ return i.n || i.q; }),
    steps: val('rc-steps').split('\n').map(function(s){ return s.replace(/^\s*\d{1,2}[.)]\s+/, '').trim(); }).filter(Boolean),
    keep: val('rc-keep'), memo: val('rc-memo')
  };
}
function leaveRecipeEdit() {
  var d = recipeDraft, id = recipeId;
  function leave() { goRecipe(id && recipeOf(id) ? 'detail' : 'list', id); }
  if (d.busy || d.out || d.img !== d.oldImg || JSON.stringify(readRecipeForm()) !== d.start) {
    showConfirm('저장하지 않고 나가기', '입력한 내용이 사라져요.', '나가기', leave);
  } else leave();
}
function saveRecipe() {
  var d = recipeDraft, f = readRecipeForm(), store = currentStore;
  if (!d || d.store !== store) return;
  if (!serverLoaded) { showToast('불러오는 중이에요. 잠시 후 다시 저장해 주세요'); return; }
  if (d.busy) { showToast('사진을 준비 중이에요. 잠시 후 다시 눌러 주세요'); return; }
  if (!f.n) { showToast('이름을 입력하세요'); document.getElementById('rc-n').focus(); return; }
  if (f.ings.some(function(i){ return !i.n; })) { showToast('재료 이름이 빠진 줄이 있어요'); return; }
  if (S.recipes.some(function(x){ return x.id !== recipeId && stockNorm(x.n) === stockNorm(f.n); })) { showToast('이미 같은 이름의 레시피가 있어요'); return; }
  var r = recipeId ? recipeOf(recipeId) : null; // 편집하는 동안 동기화로 객체가 바뀌었을 수 있어 다시 찾는다
  if (!r) { r = {id: recipeId || uid()}; S.recipes.push(r); }
  Object.keys(f).forEach(function(k){ r[k] = f[k]; });
  r.upd = Date.now();
  var id = r.id, old = d.oldImg;
  if (d.out) {
    if (!S.imageCats || !S.imageCats.length) S.imageCats = DEFAULT_IMAGE_CATS.slice();
    if (S.imageCats.indexOf(RECIPE_IMG_CAT) < 0) S.imageCats.push(RECIPE_IMG_CAT);
    var up = saveImageData(d.out, f.n, RECIPE_IMG_CAT);
    r.img = up.id;
    up.done.then(function(){
      if (old && store === currentStore) removeImageData(old); // 새 사진이 저장된 뒤에만 이전 사진을 지운다
    }, function(){
      var x = store === currentStore ? recipeOf(id) : null;
      if (!x || x.img !== up.id) return;
      if (old) x.img = old; else delete x.img;
      saveData();
      if (currentTab === 'recipe') renderRecipeTab();
    });
  } else if (!d.img && old) { delete r.img; removeImageData(old); }
  saveData();
  recipeAmt = null;
  goRecipe('detail', id);
  showToast('✅ ' + f.n + ' 저장');
}
function deleteRecipe(id) {
  var r = recipeOf(id);
  if (!r) return;
  showConfirm('레시피 삭제', '\'' + r.n + '\' 레시피를 삭제할까요?\n' + (r.img ? '사진도 함께 삭제되고, ' : '') + '되돌릴 수 없어요.', '삭제', function(){
    var cur = recipeOf(id);
    if (cur && cur.img) removeImageData(cur.img);
    S.recipes = S.recipes.filter(function(x){ return x.id !== id; });
    saveData(); goRecipe('list');
    showToast('🗑 삭제했어요');
  });
}

// ── 이벤트 바인딩 ──
(function(){
  var body = document.getElementById('recipe-body');
  bindStockSteps(body, function(b){
    var d = +b.getAttribute('data-d');
    return function(){
      var r = recipeOf(recipeId);
      if (!r) return;
      var base = r.base > 0 ? r.base : 1, step = recipeStep(base), next = recipeNum((recipeAmt || base) + d * step);
      if (next <= 0) return;
      recipeAmt = next;
      drawRecipeAmt();
    };
  });
  body.addEventListener('keydown', function(e){
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    var row = e.target.closest('.rc-ing-row');
    if (!row) return;
    e.preventDefault(); // 엔터: 다음 재료 줄로 (마지막 줄이면 새 줄)
    if (!row.nextElementSibling) row.insertAdjacentHTML('afterend', recipeIngRow());
    row.nextElementSibling.querySelector('.rc-i-n').focus();
  });
  body.addEventListener('click', function(e){
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act'), holder = b.closest('[data-id]');
    var r = recipeOf(holder ? holder.getAttribute('data-id') : recipeId);
    if (act === 'new') goRecipe('edit');
    else if (act === 'cat') { recipeCat = b.getAttribute('data-cat'); drawRecipeList(); }
    else if (act === 'open' && r) { recipeAmt = null; goRecipe('detail', r.id); }
    else if (act === 'fav' && r) { if (r.fav) delete r.fav; else r.fav = true; saveData(); renderRecipeTab(); }
    else if (act === 'list') goRecipe('list');
    else if (act === 'edit' && r) goRecipe('edit', r.id);
    else if (act === 'del' && r) deleteRecipe(r.id);
    else if (act === 'photo' && r) openRecipePhoto(r);
    else if (act === 'times' && r) { recipeAmt = (r.base > 0 ? r.base : 1) * +b.getAttribute('data-t'); drawRecipeAmt(); }
    else if (act === 'cancel') leaveRecipeEdit();
    else if (act === 'save') saveRecipe();
    else if (act === 'ing-add') {
      document.getElementById('rc-ings').insertAdjacentHTML('beforeend', recipeIngRow());
      document.querySelector('#rc-ings .rc-ing-row:last-child .rc-i-n').focus();
    }
    else if (act === 'ing-del') b.closest('.rc-ing-row').remove();
    else if (act === 'img-del') { recipeDraft.out = null; recipeDraft.img = ''; drawRecipePick(); }
  });
})();
