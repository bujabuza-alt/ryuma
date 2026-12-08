// ── 📊 통계 탭 (Reservation statistics dashboard) ──
// 저장 데이터는 건드리지 않고 S.ress + getAllCustomers()만 읽어서 계산한다.

var STATS_PERIOD_KEY = 'stats_period_v1';
var STATS_PERIODS = [
  { key: 'thisMonth', label: '이번 달' },
  { key: 'lastMonth', label: '지난 달' },
  { key: 'last3',     label: '최근 3개월' },
  { key: 'last12',    label: '최근 12개월' }
];
var statsPeriod = (function() {
  try { var v = localStorage.getItem(STATS_PERIOD_KEY); if (v) return v; } catch (e) {}
  return 'thisMonth';
})();

function statsYm(y, m) { // m: 0-based, 범위 밖이면 연도 보정
  var d = new Date(y, m, 1);
  return { y: d.getFullYear(), m: d.getMonth() };
}
function statsMonthStart(ym) { return ym.y + '-' + pad(ym.m + 1) + '-01'; }
function statsMonthEnd(ym) { return ym.y + '-' + pad(ym.m + 1) + '-' + pad(new Date(ym.y, ym.m + 1, 0).getDate()); }

function statsRange(key) {
  var n = new Date(), y = n.getFullYear(), m = n.getMonth();
  var cur = statsYm(y, m);
  if (key === 'lastMonth') { var p = statsYm(y, m - 1); return { from: statsMonthStart(p), to: statsMonthEnd(p) }; }
  if (key === 'last3')  return { from: statsMonthStart(statsYm(y, m - 2)),  to: statsMonthEnd(cur) };
  if (key === 'last12') return { from: statsMonthStart(statsYm(y, m - 11)), to: statsMonthEnd(cur) };
  return { from: statsMonthStart(cur), to: statsMonthEnd(cur) };
}
function statsRangeLabel(r) {
  return fmtDateShort(r.from) + ' ~ ' + fmtDateShort(r.to);
}

function statsDigits(p) { return (p || '').replace(/\D/g, ''); }
// 취소·노쇼가 아닌 예약 = 실제 방문(예정) 예약
function statsIsActive(r) { return r.st !== 'cancelled' && r.st !== 'noshow'; }

// 전화번호별 첫 방문(예약)일: 예약 기록 + 가져온 기록(impFirst 등) 중 가장 이른 날
function statsFirstDates() {
  var first = {};
  (S.ress || []).forEach(function(r) {
    var k = statsDigits(r.phone);
    if (!k || !r.date || !statsIsActive(r)) return;
    if (!first[k] || r.date < first[k]) first[k] = r.date;
  });
  getAllCustomers().forEach(function(c) {
    var k = statsDigits(c.phone);
    if (!k || !c.first) return;
    if (!first[k] || c.first < first[k]) first[k] = c.first;
  });
  return first;
}

function statsNiceMax(v) {
  if (v <= 10) return Math.max(4, Math.ceil(v / 2) * 2);
  var mag = Math.pow(10, Math.floor(Math.log10(v)));
  var steps = [1, 2, 2.5, 5, 10];
  for (var i = 0; i < steps.length; i++) {
    var t = steps[i] * mag;
    if (t >= v && (t / 2) % 1 === 0) return t;
  }
  return 10 * mag;
}
function statsFmtNum(n) { return Number(n).toLocaleString('ko-KR'); }

// ── 차트 HTML ──
// 세로 막대(단일 시리즈). items: [{label, value, tip}]
function statsColumnChart(items, opts) {
  opts = opts || {};
  var max = 0;
  items.forEach(function(it) { var t = opts.stack ? it.a + it.b : it.value; if (t > max) max = t; });
  if (!max) return '<div class="st-empty">이 기간 예약 없음</div>';
  var top = statsNiceMax(max);
  var grid = '<div class="st-grid">'
    + [top, top / 2, 0].map(function(v) {
        return '<div class="st-gl"><span class="st-tick">' + statsFmtNum(v) + '</span></div>';
      }).join('')
    + '</div>';
  var cols = items.map(function(it) {
    var segs;
    if (opts.stack) {
      var ha = it.a / top * 100, hb = it.b / top * 100;
      segs = '<div class="st-stack" style="height:' + (ha + hb) + '%">'
        + (it.b ? '<div class="st-seg s2" style="flex:' + it.b + '"></div>' : '')
        + (it.a && it.b ? '<div class="st-gap"></div>' : '')
        + (it.a ? '<div class="st-seg s1" style="flex:' + it.a + '"></div>' : '')
        + '</div>';
    } else {
      segs = '<div class="st-stack" style="height:' + (it.value / top * 100) + '%">'
        + (it.value ? '<div class="st-seg s1" style="flex:1"></div>' : '') + '</div>';
    }
    return '<div class="st-col" tabindex="0" data-tip="' + esc(it.tip) + '" aria-label="' + esc(it.tip) + '">'
      + '<div class="st-plot">' + segs + '</div>'
      + '<div class="st-xl">' + esc(it.label) + '</div>'
      + '</div>';
  }).join('');
  return '<div class="st-chart">' + grid + '<div class="st-cols">' + cols + '</div></div>';
}

// 가로 막대(단일 시리즈, 값은 막대 끝에)
function statsBarChart(items) {
  var max = 0;
  items.forEach(function(it) { if (it.value > max) max = it.value; });
  if (!max) return '<div class="st-empty">이 기간 예약 없음</div>';
  return '<div class="st-hbars">' + items.map(function(it) {
    return '<div class="st-hrow" tabindex="0" data-tip="' + esc(it.tip) + '" aria-label="' + esc(it.tip) + '">'
      + '<span class="st-hl">' + esc(it.label) + '</span>'
      + '<span class="st-htrack"><span class="st-hbar" style="width:' + (it.value / max * 100) + '%"></span>'
      + '<span class="st-hv">' + statsFmtNum(it.value) + '</span></span>'
      + '</div>';
  }).join('') + '</div>';
}

function statsTable(headers, rows) {
  return '<details class="st-tbl"><summary>표로 보기</summary><table><thead><tr>'
    + headers.map(function(h) { return '<th>' + esc(h) + '</th>'; }).join('')
    + '</tr></thead><tbody>'
    + rows.map(function(r) { return '<tr>' + r.map(function(c) { return '<td>' + esc(String(c)) + '</td>'; }).join('') + '</tr>'; }).join('')
    + '</tbody></table></details>';
}

function statsCard(title, sub, body, wide) {
  return '<section class="st-card' + (wide ? ' wide' : '') + '"><div class="st-card-hd"><span class="st-card-t">' + esc(title) + '</span>'
    + (sub ? '<span class="st-card-s">' + esc(sub) + '</span>' : '') + '</div>' + body + '</section>';
}

function renderStatsTab() {
  var body = document.getElementById('stats-body');
  if (!body) return;
  var ress = S.ress || [];
  var firstDates = statsFirstDates();
  var td = today();

  // ── 최근 12개월 추이 (기간 선택과 무관) ──
  var n = new Date(), months = [];
  for (var i = 11; i >= 0; i--) months.push(statsYm(n.getFullYear(), n.getMonth() - i));
  var trend = months.map(function(ym) {
    var from = statsMonthStart(ym), to = statsMonthEnd(ym), nw = 0, tot = 0;
    ress.forEach(function(r) {
      if (!r.date || r.date < from || r.date > to || !statsIsActive(r)) return;
      tot++;
      var k = statsDigits(r.phone);
      if (k && firstDates[k] === r.date) nw++;
    });
    return { ym: ym, total: tot, nw: nw };
  });
  var trendItems = trend.map(function(t) {
    return { label: (t.ym.m + 1) + '월', a: t.total - t.nw, b: t.nw,
      tip: t.ym.y + '년 ' + (t.ym.m + 1) + '월 · 예약 ' + t.total + '팀 (신규 ' + t.nw + ' · 재방문·기타 ' + (t.total - t.nw) + ')' };
  });
  var trendHtml = statsCard('최근 12개월 추이', '월별 예약 팀 수',
    '<div class="st-legend"><span><i class="st-key s2"></i>신규 손님</span><span><i class="st-key s1"></i>재방문·기타</span></div>'
    + statsColumnChart(trendItems, { stack: true })
    + statsTable(['월', '예약(팀)', '신규', '재방문·기타'], trend.map(function(t) {
        return [t.ym.y + '.' + pad(t.ym.m + 1), t.total, t.nw, t.total - t.nw];
      })), true);

  // ── 선택 기간 ──
  var range = statsRange(statsPeriod);
  var inRange = ress.filter(function(r) { return r.date && r.date >= range.from && r.date <= range.to; });
  var active = inRange.filter(statsIsActive);
  var cancelled = inRange.filter(function(r) { return r.st === 'cancelled'; }).length;
  var guests = active.reduce(function(a, r) { return a + (Number(r.g) || 0); }, 0);
  var avg = active.length ? (guests / active.length) : 0;

  // 손님(전화번호) 단위: 신규 / 재방문
  var byPhone = {};
  active.forEach(function(r) {
    var k = statsDigits(r.phone);
    if (!k) return;
    if (!byPhone[k]) byPhone[k] = { phone: r.phone, name: r.nm || '', cnt: 0, firstIn: r.date, latest: r.date };
    var p = byPhone[k];
    p.cnt++;
    if (r.date < p.firstIn) p.firstIn = r.date;
    if (r.date >= p.latest) { p.latest = r.date; if (r.nm) p.name = r.nm; }
  });
  var phoneKeys = Object.keys(byPhone);
  var newCnt = 0, returning = 0;
  phoneKeys.forEach(function(k) {
    var f = firstDates[k];
    if (f && f >= range.from && f <= range.to) newCnt++;
    if (f && f < byPhone[k].firstIn) returning++;
  });
  var revisitRate = phoneKeys.length ? Math.round(returning / phoneKeys.length * 100) : null;
  var cancelRate = inRange.length ? Math.round(cancelled / inRange.length * 100) : null;

  function tile(label, value, sub) {
    return '<div class="st-tile"><div class="st-tile-l">' + esc(label) + '</div><div class="st-tile-v">' + value + '</div>'
      + (sub ? '<div class="st-tile-s">' + esc(sub) + '</div>' : '') + '</div>';
  }
  var futureCnt = active.filter(function(r) { return r.date >= td; }).length;
  var tiles = '<div class="st-tiles">'
    + tile('예약', statsFmtNum(active.length) + '<small>팀</small>', futureCnt ? '이 중 앞으로 ' + futureCnt + '팀' : '취소 제외')
    + tile('총 인원', statsFmtNum(guests) + '<small>명</small>', '')
    + tile('팀당 평균', (active.length ? avg.toFixed(1) : '—') + (active.length ? '<small>명</small>' : ''), '')
    + tile('신규 손님', statsFmtNum(newCnt) + '<small>명</small>', '이 기간 첫 예약')
    + tile('재방문율', revisitRate == null ? '—' : revisitRate + '<small>%</small>', phoneKeys.length ? '연락처 있는 손님 ' + phoneKeys.length + '명 기준' : '')
    + tile('취소율', cancelRate == null ? '—' : cancelRate + '<small>%</small>', inRange.length ? '취소 ' + cancelled + ' / 전체 ' + inRange.length + '건' : '')
    + '</div>';

  // 요일별
  var dowNames = ['월', '화', '수', '목', '금', '토', '일'];
  var dow = [0, 0, 0, 0, 0, 0, 0], dowG = [0, 0, 0, 0, 0, 0, 0];
  active.forEach(function(r) {
    var p = r.date.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]).getDay();
    var idx = (d + 6) % 7;
    dow[idx]++; dowG[idx] += Number(r.g) || 0;
  });
  var dowHtml = statsCard('요일별 예약', '팀 수', statsColumnChart(dowNames.map(function(nm, i) {
    return { label: nm, value: dow[i], tip: nm + '요일 · ' + dow[i] + '팀 · ' + dowG[i] + '명' };
  })) + statsTable(['요일', '예약(팀)', '인원'], dowNames.map(function(nm, i) { return [nm, dow[i], dowG[i]]; })));

  // 시간대별
  var hours = {}, hMin = 24, hMax = -1;
  active.forEach(function(r) {
    var h = parseInt(String(r.time || '').split(':')[0], 10);
    if (isNaN(h) || h < 0 || h > 23) return;
    if (!hours[h]) hours[h] = { c: 0, g: 0 };
    hours[h].c++; hours[h].g += Number(r.g) || 0;
    if (h < hMin) hMin = h; if (h > hMax) hMax = h;
  });
  var hourItems = [], hourRows = [];
  for (var h = hMin; h <= hMax; h++) {
    var hv = hours[h] || { c: 0, g: 0 };
    hourItems.push({ label: h + '시', value: hv.c, tip: h + '시대 · ' + hv.c + '팀 · ' + hv.g + '명' });
    hourRows.push([h + ':00~', hv.c, hv.g]);
  }
  var hourHtml = statsCard('시간대별 예약', '팀 수', statsColumnChart(hourItems)
    + (hourRows.length ? statsTable(['시간', '예약(팀)', '인원'], hourRows) : ''));

  // 인원 규모
  var sizeDefs = [
    { label: '1–2명', test: function(g) { return g <= 2; } },
    { label: '3–4명', test: function(g) { return g >= 3 && g <= 4; } },
    { label: '5–6명', test: function(g) { return g >= 5 && g <= 6; } },
    { label: '7명 이상', test: function(g) { return g >= 7; } }
  ];
  var sizeCnt = sizeDefs.map(function(sd) { return active.filter(function(r) { return sd.test(Number(r.g) || 0); }).length; });
  var sizeHtml = statsCard('인원 규모', '팀 수', statsBarChart(sizeDefs.map(function(sd, i) {
    var pct = active.length ? Math.round(sizeCnt[i] / active.length * 100) : 0;
    return { label: sd.label, value: sizeCnt[i], tip: sd.label + ' · ' + sizeCnt[i] + '팀 (' + pct + '%)' };
  })));

  // 단골 TOP 5
  var top = phoneKeys.map(function(k) { return byPhone[k]; })
    .sort(function(a, b) { return b.cnt - a.cnt || (a.latest < b.latest ? 1 : -1); })
    .filter(function(p) { return p.cnt >= 2; })
    .slice(0, 5);
  var topHtml = statsCard('자주 온 손님 TOP 5', '이 기간 예약 2회 이상',
    top.length ? '<div class="st-top">' + top.map(function(p, i) {
      return '<button type="button" class="st-top-row" data-phone="' + esc(p.phone) + '" data-name="' + esc(p.name) + '">'
        + '<span class="st-top-rank">' + (i + 1) + '</span>'
        + '<span class="st-top-nm">' + esc(p.name || p.phone) + '</span>'
        + '<span class="st-top-ph">' + esc(p.phone) + '</span>'
        + '<span class="st-top-c">' + p.cnt + '회</span></button>';
    }).join('') + '</div>'
    : '<div class="st-empty">이 기간 2회 이상 예약한 손님 없음</div>');

  var filter = '<div class="st-filter" role="tablist">'
    + STATS_PERIODS.map(function(p) {
        return '<button type="button" class="staff-toptab' + (p.key === statsPeriod ? ' on' : '') + '" data-period="' + p.key + '">' + esc(p.label) + '</button>';
      }).join('')
    + '</div><div class="st-range">' + esc(statsRangeLabel(range)) + '</div>';

  body.innerHTML = trendHtml + filter + tiles
    + '<div class="st-cards">' + dowHtml + hourHtml + sizeHtml + topHtml + '</div>';

  body.querySelectorAll('[data-period]').forEach(function(b) {
    b.addEventListener('click', function() {
      statsPeriod = this.getAttribute('data-period');
      try { localStorage.setItem(STATS_PERIOD_KEY, statsPeriod); } catch (e) {}
      renderStatsTab();
    });
  });
  body.querySelectorAll('.st-top-row').forEach(function(b) {
    b.addEventListener('click', function() { openCustInfo(this.getAttribute('data-phone'), this.getAttribute('data-name')); });
  });
  statsBindTips(body);
}

// ── 막대 툴팁 (마우스 오버·포커스·터치) ──
function statsBindTips(root) {
  var tip = document.getElementById('st-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'st-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  function show(el) {
    root.querySelectorAll('.st-hover').forEach(function(x) { x.classList.remove('st-hover'); });
    el.classList.add('st-hover');
    tip.textContent = el.getAttribute('data-tip');
    tip.style.display = 'block';
    var r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = Math.max(6, Math.min(window.innerWidth - tw - 6, r.left + r.width / 2 - tw / 2));
    var y = r.top - th - 6; if (y < 6) y = r.bottom + 6;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  function hide() {
    tip.style.display = 'none';
    root.querySelectorAll('.st-hover').forEach(function(x) { x.classList.remove('st-hover'); });
  }
  root.querySelectorAll('[data-tip]').forEach(function(el) {
    el.addEventListener('pointerenter', function() { show(el); });
    el.addEventListener('pointerdown', function() { show(el); });
    el.addEventListener('pointerleave', function(e) { if (e.pointerType === 'mouse') hide(); });
    el.addEventListener('focus', function() { show(el); });
    el.addEventListener('blur', hide);
  });
  if (!root._stTipBound) {
    root._stTipBound = true;
    document.addEventListener('scroll', hide, { capture: true, passive: true });
    root.addEventListener('pointerdown', function(e) { if (!e.target.closest('[data-tip]')) hide(); });
  }
}
