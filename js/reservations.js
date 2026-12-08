// ── 예약 관리 (Reservation Management) ──

// ── 이름/전화번호 입력 중 신규·기존 손님 실시간 표시 ──
// 전화번호(8자리 완성 시)를 우선으로, 없으면 이름으로 기존 고객 매칭
function matchGuestByInput(custList, name, phoneDigits) {
  if (phoneDigits && phoneDigits.length === 8) {
    var full = '010' + phoneDigits;
    return custList.filter(function(c){ return (c.phone||'').replace(/\D/g,'') === full; })[0] || null;
  }
  var nm = (name||'').trim().toLowerCase();
  if (nm) return custList.filter(function(c){ return (c.name||'').trim().toLowerCase() === nm; })[0] || null;
  return undefined; // 아직 판단할 정보 없음
}
function updateGuestStatusEl(el, cust) {
  if (!el) return;
  if (cust === undefined) { el.className = 'guest-status'; el.textContent = ''; return; }
  if (!cust || !cust.total) { el.className = 'guest-status new show'; el.textContent = '신규 손님'; return; }
  el.className = 'guest-status returning show';
  el.textContent = '기존 손님 · 총 ' + cust.total + '회 방문' + (cust.last ? ' · 최근 ' + fmtDateShort(cust.last) : '');
}
function bindGuestStatus(nameId, phoneId, badgeId) {
  var nameEl = document.getElementById(nameId), phoneEl = document.getElementById(phoneId), badgeEl = document.getElementById(badgeId);
  if (!nameEl || !badgeEl) return;
  var custList = getAllCustomers();
  function update() {
    var digits = phoneEl ? phoneEl.value.replace(/\D/g,'') : '';
    updateGuestStatusEl(badgeEl, matchGuestByInput(custList, nameEl.value, digits));
  }
  nameEl.addEventListener('input', update);
  if (phoneEl) phoneEl.addEventListener('input', update);
  update();
}
// ── 예약 추가 시 이름으로 기존 손님 찾기 → 눌러서 이름·연락처 자동 입력 ──
function phoneToInputVal(phone) {
  var d = (phone||'').replace(/\D/g,'');
  if (d.length === 11 && d.indexOf('010') === 0) d = d.slice(3);
  if (d.length === 8) return d.slice(0,4) + '-' + d.slice(4);
  return d;
}
function bindGuestSuggest(nameId, phoneId, boxId) {
  var nameEl = document.getElementById(nameId), phoneEl = document.getElementById(phoneId), box = document.getElementById(boxId);
  if (!nameEl || !phoneEl || !box) return;
  var custList = getAllCustomers().filter(function(c){ return c.phone && c.name; });
  function hide() { box.innerHTML = ''; box.classList.remove('show'); }
  function update() {
    var q = nameEl.value.trim().toLowerCase();
    var qd = q.replace(/\D/g,'');
    if (!q) { hide(); return; }
    var curPh = phoneEl.value.replace(/\D/g,'');
    var list = custList.filter(function(c) {
      var nm = c.name.toLowerCase();
      return nm.indexOf(q) >= 0 || (qd.length >= 3 && c.phone.replace(/\D/g,'').indexOf(qd) >= 0);
    });
    // 이미 고른 손님(이름·번호 모두 일치)만 남으면 목록 숨김
    if (list.length === 1 && list[0].name.toLowerCase() === q && list[0].phone.replace(/\D/g,'').slice(-8) === curPh) { hide(); return; }
    list.sort(function(a, b) {
      var as = a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1, bs = b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      if (as !== bs) return as - bs;
      if ((b.total||0) !== (a.total||0)) return (b.total||0) - (a.total||0);
      return (b.last||'') > (a.last||'') ? 1 : -1;
    });
    list = list.slice(0, 6);
    if (!list.length) { hide(); return; }
    box.innerHTML = '<div class="guest-suggest-hd">기존 손님 · 눌러서 불러오기</div>'
      + list.map(function(c, i) {
        return '<button type="button" class="guest-suggest-item" data-i="'+i+'">'
          + '<span class="guest-suggest-nm">'+esc(c.name)+'</span>'
          + '<span class="guest-suggest-ph">'+esc(c.phone)+'</span>'
          + '<span class="guest-suggest-meta">'+(c.total ? c.total+'회' + (c.last ? ' · '+fmtDateShort(c.last) : '') : '방문 전')+'</span>'
          + '</button>';
      }).join('');
    box.classList.add('show');
    box.querySelectorAll('.guest-suggest-item').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var c = list[+this.getAttribute('data-i')];
        if (!c) return;
        nameEl.value = c.name;
        phoneEl.value = phoneToInputVal(c.phone);
        // 신규/기존 손님 표시 갱신
        nameEl.dispatchEvent(new Event('input'));
        phoneEl.dispatchEvent(new Event('input'));
        hide();
      });
    });
  }
  nameEl.addEventListener('input', update);
  phoneEl.addEventListener('input', update);
}
// 이미 저장된 예약 레코드(완성된 전화번호 보유)로 기존 고객 매칭
function matchGuestByRecord(custList, r) {
  var full = (r.phone||'').replace(/\D/g,'');
  if (full) {
    var m = custList.filter(function(c){ return (c.phone||'').replace(/\D/g,'') === full; })[0];
    if (m) return m;
  }
  var nm = (r.nm||'').trim().toLowerCase();
  if (nm) return custList.filter(function(c){ return (c.name||'').trim().toLowerCase() === nm; })[0] || null;
  return null;
}
// 예약 목록(날짜별 예약 상황 등)에 표시할 이름 옆 신규·기존 손님 배지
// 예약 날짜(date) 기준으로 그 이전 방문 수 + 1 = 이번 예약이 몇 번째 방문인지
// (현재까지의 총 방문 수가 아니라 예약 날짜 기준이므로 날짜가 지나도 표기가 바뀌지 않음)
function guestVisitOrdinal(cust, date) {
  if (!cust) return 1;
  var dates = cust.visitDates || [];
  var before = dates.filter(function(d){ return !date || d < date; }).length;
  // 가져오기(import)로만 기록된 과거 방문 수 보정
  var extra = Math.max(0, (cust.manualCount||0) - dates.length);
  if (extra && (!date || !cust.manualLast || cust.manualLast < date)) before += extra;
  return before + 1;
}
// 기존 손님은 이번 예약이 몇 번째 방문인지(예약 날짜 기준) 표기
function guestVisitBadgeHtml(cust, date) {
  var n = guestVisitOrdinal(cust, date);
  if (n > 1) return '<span class="rvtbl-guest-badge old" title="기존 손님 · 총 '+cust.total+'회 방문">'+n+'번째</span>';
  return '<span class="rvtbl-guest-badge new" title="신규 손님">신규</span>';
}
// ── 예약 변경 후 현재 화면 갱신 (홈 탭의 캘린더/좌석도, 손님 탭의 취소 목록 등) ──
function renderReservations(){
  renderHeader();
  if (currentTab === 'floor') {
    if (hallViewMode === 'hall') { renderCanvas(); renderStats(); renderSidebar(); }
    else renderSchedView();
  } else if (currentTab === 'cust') {
    renderCustTab();
  }
}
function openAddRv(date){
  gvRvAdd=2; var df=(typeof date==='string'&&date)?date:(schedSelDate||calSel||today()), avTids=[];
  var allT=S.tables.filter(function(t){return !isSlaveTbl(t.id);});
  allT.sort(function(a,b){var av=a.st==='empty'?0:1,bv=b.st==='empty'?0:1;if(av!==bv)return av-bv;return String(a.n).localeCompare(String(b.n),'ko');});
  var tpH='<div style="display:flex;flex-wrap:wrap;gap:5px" id="avtbl">'
    +allT.map(function(t){return '<button type="button" class="tag-pill" data-tid="'+t.id+'" data-cap="'+t.c+'">'+esc(t.n)+' ('+t.c+'인)</button>';}).join('')+'</div>'
    +'<div id="avtbl-info" style="font-size:11px;color:var(--text3);margin-top:4px">미배정</div>';
  showModal('<div class="md-hd"><span class="md-title">예약 추가</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>'
    +'<div class="mb"><div class="g2">'
    +'<div class="fg"><label class="fl">이름 *</label><input class="fi" id="avn" placeholder="홍길동"></div>'
    +'<div class="fg"><label class="fl">연락처</label>'+phHtml('avp','')+'</div></div>'
    +'<div class="guest-suggest" id="avsuggest"></div>'
    +'<div class="guest-status" id="avguest"></div>'
    +'<div class="g2"><div class="fg"><label class="fl">날짜 *</label><input class="fi" id="avd" type="date" value="'+df+'"></div>'
    +'<div class="fg"><label class="fl">시간 *</label><input class="fi" id="avt" type="time" value="18:00"></div></div>'
    +'<div class="fg"><label class="fl">인원</label>'+guestSelectHtml('g-addrv', 2, 50)+'</div>'
    +'<div class="fg"><label class="fl">테이블</label>'+tpH+'</div>'
    +'<div class="fg"><label class="fl">태그(선택)</label>'+tagHtml('avtags',[])+'</div>'
    +'<div class="fg"><label class="fl">메모</label><textarea class="fi" id="avm" placeholder="알레르기, 특별 요청 등…"></textarea></div>'
    +'<button class="ab" style="background:var(--green);width:100%" id="avsubmit">예약 등록</button></div>');
  bindPh('avp'); bindTag('avtags'); bindGuestStatus('avn','avp','avguest'); bindGuestSuggest('avn','avp','avsuggest');
  var tp=document.getElementById('avtbl');
  var info=document.getElementById('avtbl-info');
  function updateInfo(){
    if(!avTids.length){info.textContent='미배정';return;}
    var totalCap=0;
    var names=avTids.map(function(tid){var t=allT.filter(function(x){return String(x.id)===tid;})[0];if(t)totalCap+=t.c;return t?t.n:'?';});
    info.textContent=names.join(' + ')+' · 총 '+totalCap+'인 수용';
  }
  if(tp) tp.querySelectorAll('[data-tid]').forEach(function(btn){
    btn.addEventListener('click',function(){var tid=this.getAttribute('data-tid');var idx=avTids.indexOf(tid);if(idx>=0){avTids.splice(idx,1);this.classList.remove('on');}else{avTids.push(tid);this.classList.add('on');}updateInfo();});
  });
  document.getElementById('avsubmit').addEventListener('click',function(){
    var nm=document.getElementById('avn').value.trim(), d=document.getElementById('avd').value, t=document.getElementById('avt').value;
    if(!nm||!d||!t){alert('이름, 날짜, 시간은 필수입니다');return;}
    var tableIds=avTids.map(Number), tableId=tableIds[0]||null;
    var nr={id:uid(),nm:nm,phone:getPh('avp'),date:d,time:t,g:getGuestVal('g-addrv'),memo:document.getElementById('avm').value,tags:getTags('avtags'),st:'confirmed',tableId:tableId,tableIds:tableIds};
    S.ress.push(nr);
    if(tableIds.length){
      var ro={name:nm,g:getGuestVal('g-addrv'),time:t,date:d,phone:nr.phone,memo:nr.memo,tags:nr.tags,resId:nr.id};
      S.tables=S.tables.map(function(tb){return tableIds.indexOf(tb.id)<0?tb:(tb.st==='empty'?Object.assign({},tb,{st:'reserved',res:ro}):tb);});
      S.tables.forEach(function(tb){cardCache[tb.id]='';});
    }
    closeModal(); saveData(); renderReservations();
  });
}
function openRvDetail(rid){
  var r=S.ress.filter(function(x){return x.id==rid;})[0]; if(!r)return;
  var isCancelled=r.st==='cancelled';
  var tblIds=getRvTableIds(r);
  var tbls=tblIds.map(function(tid){return S.tables.filter(function(t){return t.id===tid;})[0];}).filter(Boolean);
  showModal('<div class="md-hd"><span class="md-title">'+esc(r.nm)+' 예약</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>'
    +'<div class="ib" style="background:var(--surf2);border-color:var(--border2)">'
    +'<div class="ir"><span class="il">날짜</span><span class="iv">'+dlabel(r.date)+'</span></div>'
    +'<div class="ir"><span class="il">시간</span><span class="iv">'+esc(r.time)+'</span></div>'
    +'<div class="ir"><span class="il">인원</span><span class="iv">'+r.g+'명</span></div>'
    +(r.phone?'<div class="ir"><span class="il">연락처</span><span class="iv"><a href="tel:'+esc(r.phone)+'" style="color:var(--blue);text-decoration:none">'+esc(r.phone)+'</a></span></div>':'')
    +(r.memo?'<div class="ir"><span class="il">메모</span><span class="iv" style="text-align:right;max-width:160px">'+esc(r.memo)+'</span></div>':'')
    +(r.tags&&r.tags.length?'<div class="ir"><span class="il">태그</span><span class="iv" style="text-align:right">'+r.tags.map(function(t){return'<span class="rvi-tag">'+esc(t)+'</span>';}).join(' ')+'</span></div>':'')
    +'<div class="ir"><span class="il">테이블</span><span class="iv" style="color:'+(tbls.length?'var(--blue)':'var(--text3)')+'">'+(tbls.length?tbls.map(function(t){return esc(t.n);}).join(' + '):'미배정')+'</span></div>'
    +(isCancelled?'<div class="ir"><span class="il">상태</span><span class="iv" style="color:var(--text3)">취소됨</span></div>':'')
    +'</div>'
    +'<button style="width:100%;padding:8px 0;border:none;border-radius:8px;margin-bottom:9px;font-weight:700;font-size:12px;cursor:pointer;font-family:inherit;background:'+(isCancelled?'rgba(42,154,90,.12)':'var(--surf3)')+';color:'+(isCancelled?'#2a9a5a':'var(--text2)')+'" id="btoggle-cancel">'+(isCancelled?'🔄 취소 해제':'✕ 예약 취소')+'</button>'
    +(!tbls.length?'<button class="ab" style="background:var(--blue);width:100%;margin-bottom:7px" id="bassign">🪑 테이블 배정</button>':'<button class="ab" style="background:var(--surf3);color:var(--text2);width:100%;margin-bottom:7px" id="bunassign">배정 해제</button>')
    +(r.phone?'<button class="ab" style="background:var(--surf3);color:var(--text2);width:100%;margin-bottom:7px" id="bcustinfo">👤 고객 정보</button>':'')
    +(r.st==='completed'?'<button class="ab" style="background:var(--green);width:100%;margin-bottom:7px" id="brestore">🔄 완료 취소 (예약 복구)</button>':'')
    +'<div class="abs"><button class="ab" style="background:var(--indigo)" id="bedit2">✏️ 수정</button>'
    +'<button class="ab" style="background:var(--red)" id="bcanc">완전 삭제</button></div>');
  var btoggle=document.getElementById('btoggle-cancel');
  if(btoggle) btoggle.addEventListener('click',function(){
    var newSt=isCancelled?'confirmed':'cancelled';
    S.ress=S.ress.map(function(x){return x.id==rid?Object.assign({},x,{st:newSt}):x;});
    if(newSt==='cancelled'&&tblIds.length){S.tables=S.tables.map(function(t){return tblIds.indexOf(t.id)>=0&&t.st==='reserved'?Object.assign({},t,{st:'empty',res:null}):t;});S.tables.forEach(function(t){cardCache[t.id]='';});}
    saveData(); closeModal(); renderReservations(); renderHeader(); renderStats(); renderSidebar(); if(currentTab==='floor'){ if(hallViewMode==='hall') renderCanvas(); else renderSchedView(); }
  });
  var ba=document.getElementById('bassign');
  if(ba) ba.addEventListener('click',function(){closeModal();openAssignTable(rid);});
  var bu=document.getElementById('bunassign');
  if(bu) bu.addEventListener('click',function(){
    if(tbls.length){var ids=tbls.map(function(t){return t.id;});S.tables=S.tables.map(function(t){return ids.indexOf(t.id)>=0?Object.assign({},t,{st:'empty',res:null}):t;});S.tables.forEach(function(t){cardCache[t.id]='';});}
    S.ress=S.ress.map(function(x){return x.id==rid?Object.assign({},x,{tableId:null,tableIds:[]}):x;});
    saveData(); closeModal(); renderReservations();
  });
  var bci=document.getElementById('bcustinfo');
  if(bci) bci.addEventListener('click',function(){closeModal();openCustInfo(r.phone,r.nm);});
  var brestore=document.getElementById('brestore');
  if(brestore) brestore.addEventListener('click',function(){
    S.ress=S.ress.map(function(x){return x.id==rid?Object.assign({},x,{st:'confirmed'}):x;});
    saveData(); closeModal(); renderReservations();
  });
  document.getElementById('bedit2').addEventListener('click',function(){closeModal();openEditRv(rid);});
  document.getElementById('bcanc').addEventListener('click',function(){
    if(!confirm('예약을 삭제할까요?'))return;
    if(tblIds.length){S.tables=S.tables.map(function(t){return tblIds.indexOf(t.id)>=0&&t.st==='reserved'?Object.assign({},t,{st:'empty',res:null}):t;});S.tables.forEach(function(t){cardCache[t.id]='';});}
    S.ress=S.ress.filter(function(x){return x.id!=rid;}); saveData(); closeModal(); renderReservations();
  });
}
function openCustInfo(phone, name) {
  if(!S.customers)S.customers=[];
  // 전화번호는 숫자만 비교 (010-1234-5678 / 01012345678 등 형식 차이 무시)
  var pd=(phone||'').replace(/\D/g,'');
  function samePhone(p){ return !!pd && (p||'').replace(/\D/g,'')===pd; }
  var cust=null;
  for(var ci=0;ci<S.customers.length;ci++){if(!S.customers[ci].deleted&&samePhone(S.customers[ci].phone)){cust=S.customers[ci];break;}}
  if(!cust)cust={phone:phone,name:name,memo:''};
  var td=today();
  var mine=S.ress.filter(function(r){return samePhone(r.phone)&&r.st!=='cancelled'&&r.date;});
  // 지난 방문: 취소되지 않고 방문 날짜가 지난 예약
  var visits=mine.filter(function(r){return r.date<td;});
  visits.sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:0;});
  // 예약 일정: 오늘 이후 예약 (노쇼·완료 제외)
  var upcoming=mine.filter(function(r){return r.date>=td&&r.st!=='noshow'&&r.st!=='completed';});
  upcoming.sort(function(a,b){return (a.date+(a.time||''))<(b.date+(b.time||''))?-1:1;});
  // 방문 통계는 손님 탭과 같은 계산(getAllCustomers: 가져온 기록 포함)을 사용
  var agg=getAllCustomers().filter(function(c){return samePhone(c.phone);})[0];
  var total=agg?agg.total:visits.length;
  var first=agg?agg.first:(visits.length?visits[0].date:null);
  var last=agg?agg.last:(visits.length?visits[visits.length-1].date:null);
  var recent=visits.slice().reverse().slice(0,5);
  var avatarChar=(cust.name||name||'?').charAt(0);
  function tblLabel(r){
    var names=getRvTableIds(r).map(function(tid){var t=S.tables.filter(function(x){return x.id===tid;})[0];return t?t.n:null;}).filter(Boolean);
    return names.length?'🪑'+esc(names.join(' + ')):'';
  }
  function dayShort(s){var p=s.split('-');return ['일','월','화','수','목','금','토'][new Date(+p[0],+p[1]-1,+p[2]).getDay()];}
  // 예약 일정 HTML
  var upcomingHtml='';
  if(upcoming.length){
    upcomingHtml='<div class="ci-visits ci-upcoming"><div class="ci-visits-hd">예약 일정</div>'
      +upcoming.map(function(r){
        var tl=tblLabel(r);
        return '<div class="ci-visit-row upcoming">'
          +'<span class="ci-visit-date">'+(r.date===td?'<span class="ci-today">오늘</span>':'')+esc(dlabel(r.date))+'</span>'
          +'<span class="ci-visit-time">'+(r.time?esc(r.time)+' · ':'')+esc(String(r.g||''))+'명'+(tl?' · '+tl:'')+'</span>'
          +'</div>';
      }).join('')
      +'</div>';
  }
  // 최근 방문 내역 HTML
  var visitsHtml='';
  if(recent.length){
    visitsHtml='<div class="ci-visits"><div class="ci-visits-hd">최근 방문 내역</div>'
      +recent.map(function(r){
        var tl=tblLabel(r);
        return '<div class="ci-visit-row">'
          +'<span class="ci-visit-date">'+fmtDateShort(r.date)+' ('+dayShort(r.date)+')</span>'
          +'<span class="ci-visit-time">'+(r.time?esc(r.time)+' · ':'')+esc(String(r.g||''))+'명'+(tl?' · '+tl:'')+'</span>'
          +'</div>';
      }).join('')
      +'</div>';
  } else if(total>0&&(first||last)){
    visitsHtml='<div class="ci-note">가져온 기록: 최초 '+(first?fmtDateShort(first):'—')+' · 최근 '+(last?fmtDateShort(last):'—')+'</div>';
  }
  var firstNote='';
  if(!total&&upcoming.length){
    firstNote='<div class="ci-note ci-note-first">첫 방문 예정 · <b>'+esc(dlabel(upcoming[0].date))+(upcoming[0].time?' '+esc(upcoming[0].time):'')+'</b></div>';
  }
  showModal('<div class="md-hd"><span class="md-title">고객 정보</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>'
    // 프로필 헤더
    +'<div style="text-align:center;padding:6px 0 10px;border-bottom:1px solid var(--border);margin-bottom:10px">'
    +'<div class="ci-avatar">'+esc(avatarChar)+'</div>'
    +'<div class="ci-name">'+esc(cust.name||name)+' 님</div>'
    +'<div class="ci-phone"><a href="tel:'+esc(phone)+'" style="color:var(--blue);text-decoration:none">'+esc(phone)+'</a></div>'
    +'</div>'
    // 예약 일정
    +upcomingHtml
    // 통계 그리드
    +'<div class="ci-stats">'
    +'<div class="ci-stat"><div class="ci-stat-n">'+total+'</div><div class="ci-stat-l">총 방문</div></div>'
    +'<div class="ci-stat"><div class="ci-stat-n" style="font-size:12px;margin-top:2px">'+(first?fmtDateShort(first):'—')+'</div><div class="ci-stat-l">최초 방문</div></div>'
    +'<div class="ci-stat"><div class="ci-stat-n" style="font-size:12px;margin-top:2px">'+(last?fmtDateShort(last):'—')+'</div><div class="ci-stat-l">마지막 방문</div></div>'
    +'</div>'
    +firstNote
    // 최근 방문 내역
    +visitsHtml
    // 메모
    +'<div class="fg"><label class="fl">메모</label>'
    +'<textarea class="fi" id="ci-memo" rows="2" placeholder="특이사항, 선호 테이블 등…">'+esc(cust.memo||'')+'</textarea></div>'
    +'<button class="ab" style="background:var(--blue);width:100%" id="ci-save">저장</button>');
  document.getElementById('ci-save').addEventListener('click',function(){
    if(!S.customers)S.customers=[];
    var memo=document.getElementById('ci-memo').value;
    var found=false;
    // 기존 고객 정보(가져온 방문 기록 등)는 그대로 두고 이름·메모만 갱신
    S.customers=S.customers.map(function(c){
      if(!found&&!c.deleted&&samePhone(c.phone)){found=true;return Object.assign({},c,{name:c.name||name,memo:memo});}
      return c;
    });
    if(!found)S.customers.push({phone:phone,name:name,memo:memo});
    closeModal();saveData();
  });
}
function openAssignTable(rid) {
  var r = S.ress.filter(function(x){ return x.id == rid; })[0];
  if (!r) return;

  var currentDate = floorDate || today();
  var et = S.tables.filter(function(t){ return !isSlaveTbl(t.id); });
  // 항상 1~6번 → 바1~3번 순서 고정 (배정 상태와 무관하게 이름의 접두어+번호 기준 정렬)
  function tableSortKey(t){
    var m = String(t.n).match(/^(\D*)(\d+)/);
    return m ? [m[1], parseInt(m[2], 10)] : [String(t.n), 0];
  }
  et.sort(function(a, b){
    var ka = tableSortKey(a), kb = tableSortKey(b);
    if (ka[0] !== kb[0]) return ka[0] < kb[0] ? -1 : 1;
    return ka[1] - kb[1];
  });

  // 마스터 테이블의 수용인원 = 마스터 자신 + 병합된 슬레이브 테이블의 합산
  function getEffectiveCap(t) {
    var cap = t.c || 0;
    if (t.mergeIds && t.mergeIds.length) {
      t.mergeIds.forEach(function(mid) {
        var slave = S.tables.filter(function(x){ return String(x.id) === String(mid); })[0];
        if (slave) cap += (slave.c || 0);
      });
    }
    return cap;
  }

  // selTids는 String 타입으로 통일하여 숫자/문자열 ID 혼재 시 indexOf 오류 방지
  var selTids = getRvTableIds(r).map(String);

  var assignSrc = r.tableAssignBy === 'guest' ? 'guest' : 'store';

  var html = '<div class="md-hd"><span class="md-title">' + esc(r.nm) + ' — 테이블 배정</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>';
  if (!et.length) html += '<p style="font-size:13px;color:var(--text3);text-align:center;padding:16px 0">배정 가능한 테이블 없음</p>';
  else html += '<p style="font-size:13px;color:var(--text2);margin-bottom:6px">테이블을 선택하세요 (복수 선택 가능)</p>'
    + '<div id="assign-info" style="font-size:11px;color:var(--text3);margin-bottom:8px">미배정</div>'
    + '<div class="fg" style="margin-bottom:8px"><label class="fl">지정 방식</label>'
    + '<div class="tag-picker" id="assign-src-picker">'
    + '<button type="button" class="tag-pill' + (assignSrc === 'store' ? ' on' : '') + '" data-src="store">가게 지정</button>'
    + '<button type="button" class="tag-pill' + (assignSrc === 'guest' ? ' on' : '') + '" data-src="guest">손님 지정</button>'
    + '</div></div>'
    + '<div style="display:flex;flex-direction:column;gap:6px">'
    + et.map(function(t){
      var assignedCount = S.ress.filter(function(x){
        return getRvTableIds(x).map(String).indexOf(String(t.id))>=0 && x.date===r.date && x.st!=='cancelled' && x.st!=='noshow' && x.id!=rid;
      }).length;
      var effCap = getEffectiveCap(t);
      var mergeLabel = (t.mergeIds && t.mergeIds.length) ? (' +' + t.mergeIds.length + '테이블') : '';
      var rightInfo = ({'sq':'정방형','wide':'가로형','bar':'바형'}[t.shape]||t.shape) + ' ' + t.sz.toUpperCase() + mergeLabel + ' · ' + effCap + '인'
        + (assignedCount > 0 ? (' · ' + assignedCount + '팀') : '');
      var isSel = selTids.indexOf(String(t.id)) >= 0;
      return '<button class="tpb' + (isSel ? ' on' : '') + '" data-tid="' + t.id + '"><span>' + esc(t.n) + '</span><span class="tps">' + rightInfo + '</span></button>';
    }).join('')
    + '</div>'
    + '<button class="ab" style="background:var(--blue);width:100%;margin-top:10px" id="bassign-ok">배정 완료</button>';

  showModal(html);

  function updateAssignInfo(){
    var el=document.getElementById('assign-info'); if(!el)return;
    if(!selTids.length){el.textContent='미배정';return;}
    var totalCap=0;
    var names=selTids.map(function(tid){
      var t=et.filter(function(x){ return String(x.id)===tid; })[0];
      if(t) totalCap += getEffectiveCap(t);
      return t ? t.n : '?';
    });
    var capColor = (r.g > totalCap) ? 'var(--red2)' : 'var(--text3)';
    el.innerHTML = '<span>' + names.join(' + ') + ' · 총 ' + totalCap + '인 수용'
      + (r.g > totalCap ? ' <span style="color:var(--red2);font-weight:700">(예약 ' + r.g + '명 초과 ⚠)</span>' : '') + '</span>';
  }
  updateAssignInfo();

  document.getElementById('mdc').querySelectorAll('.tpb').forEach(function(btn){
    btn.addEventListener('click', function(){
      // getAttribute 결과는 항상 문자열이므로 그대로 사용 (+ 변환 제거)
      var tid = this.getAttribute('data-tid');
      var idx = selTids.indexOf(tid);
      if(idx>=0){selTids.splice(idx,1);this.classList.remove('on');}
      else{selTids.push(tid);this.classList.add('on');}
      updateAssignInfo();
    });
  });

  var srcPicker = document.getElementById('assign-src-picker');
  if (srcPicker) srcPicker.querySelectorAll('.tag-pill').forEach(function(btn){
    btn.addEventListener('click', function(){
      assignSrc = this.getAttribute('data-src');
      srcPicker.querySelectorAll('.tag-pill').forEach(function(b){ b.classList.toggle('on', b===btn); });
    });
  });

  var bOk = document.getElementById('bassign-ok');
  if(bOk) bOk.addEventListener('click', function(){
    // 수용인원 초과 시 확인 다이얼로그
    if(selTids.length) {
      var totalCap = selTids.reduce(function(sum, tid){
        var t = et.filter(function(x){ return String(x.id) === tid; })[0];
        return sum + (t ? getEffectiveCap(t) : 0);
      }, 0);
      if(totalCap < r.g) {
        if(!confirm(r.g + '명 예약이지만 선택 테이블 총 수용인원은 ' + totalCap + '명입니다.\n계속 배정하시겠습니까?')) return;
      }
    }

    // 기존 배정 해제 — String 비교로 ID 타입 혼재 방지
    var oldTblIds = getRvTableIds(r);
    if(oldTblIds.length){
      S.tables = S.tables.map(function(t){
        return oldTblIds.map(String).indexOf(String(t.id))>=0 && t.st==='reserved'
          ? Object.assign({},t,{st:'empty',res:null}) : t;
      });
    }

    // 저장 시 원래 숫자 ID 형식 유지 (숫자 파싱 가능한 경우 숫자로 변환)
    var savedIds = selTids.map(function(s){ var n = +s; return isNaN(n) ? s : n; });
    var tableId = savedIds[0] != null ? savedIds[0] : null;
    S.ress = S.ress.map(function(x){
      return x.id==rid ? Object.assign({},x,{tableId:tableId, tableIds:savedIds.slice(), tableAssignBy: savedIds.length ? assignSrc : null}) : x;
    });

    if(selTids.length && r.date===currentDate){
      var ro = {name:r.nm, g:r.g, time:r.time, date:r.date, phone:r.phone, memo:r.memo, tags:r.tags, resId:r.id};
      S.tables = S.tables.map(function(t){
        if(selTids.indexOf(String(t.id))<0) return t;
        return t.st==='empty' ? Object.assign({},t,{st:'reserved',res:ro}) : t;
      });
    }
    S.tables.forEach(function(t){ cardCache[t.id]=''; });
    saveData(); closeModal(); renderReservations();
    if(currentDate===(floorDate||today())) renderAll();
  });
}
function openEditRv(rid){
  var r=S.ress.filter(function(x){return x.id==rid;})[0]; if(!r)return;
  gvRvEdit=r.g||2;
  showModal('<div class="md-hd"><span class="md-title">예약 수정</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>'
    +'<div class="mb"><div class="g2">'
    +'<div class="fg"><label class="fl">이름 *</label><input class="fi" id="evn" value="'+esc(r.nm)+'"></div>'
    +'<div class="fg"><label class="fl">연락처</label>'+phHtml('evp',r.phone||'')+'</div></div>'
    +'<div class="guest-status" id="evguest"></div>'
    +'<div class="g2"><div class="fg"><label class="fl">날짜 *</label><input class="fi" id="evd" type="date" value="'+esc(r.date||'')+'"></div>'
    +'<div class="fg"><label class="fl">시간 *</label><input class="fi" id="evt" type="time" value="'+esc(r.time||'')+'"></div></div>'
    +'<div class="fg"><label class="fl">인원</label>'+guestSelectHtml('g-editrv', gvRvEdit, 50)+'</div>'
    +'<div class="fg"><label class="fl">태그(선택)</label>'+tagHtml('evtags',r.tags||[])+'</div>'
    +'<div class="fg"><label class="fl">메모</label><textarea class="fi" id="evm">'+esc(r.memo||'')+'</textarea></div>'
    +'<button class="ab" style="background:var(--green);width:100%" id="evsubmit">저장</button></div>');
  bindPh('evp'); bindTag('evtags'); bindGuestStatus('evn','evp','evguest');
  document.getElementById('evsubmit').addEventListener('click',function(){
    var nm=document.getElementById('evn').value.trim(), d=document.getElementById('evd').value, t=document.getElementById('evt').value;
    if(!nm||!d||!t){alert('이름, 날짜, 시간은 필수입니다');return;}
    S.ress=S.ress.map(function(x){return x.id==rid?Object.assign({},x,{nm:nm,phone:getPh('evp'),date:d,time:t,g:getGuestVal('g-editrv'),memo:document.getElementById('evm').value,tags:getTags('evtags')}):x;});
    closeModal(); saveData(); renderReservations();
  });
}


function renderCancelTab(){
  var q=(document.getElementById('cancelsrch').value||'').trim().toLowerCase();
  var list=S.ress.filter(function(r){return r.st==='cancelled';});
  if(q) list=list.filter(function(r){return (r.nm||'').toLowerCase().indexOf(q)>=0||(r.phone||'').indexOf(q)>=0;});
  list.sort(function(a,b){
    var ka=(a.date||'0000')+(a.time||'00:00'), kb=(b.date||'0000')+(b.time||'00:00');
    return ka>kb?-1:1;
  });
  var el=document.getElementById('cancel-list');
  if(!el)return;
  if(!list.length){
    el.innerHTML='<div style="padding:32px;text-align:center;color:var(--text3);font-size:13px">취소된 예약 없음</div>';
    return;
  }
  el.innerHTML=list.map(function(r){
    var tbl=r.tableId?S.tables.filter(function(t){return t.id===r.tableId;})[0]:null;
    return '<div class="rvi" data-rid="'+esc(String(r.id))+'">'
      +'<div class="rvi-t">'+esc(r.time||'–')+'</div>'
      +'<div class="rvi-b"><div class="rvi-n">'+esc(r.nm)+'</div>'
      +'<div class="rvi-s">'+(r.date?dlabel(r.date)+' ':'')+r.g+'명'+(r.phone?' · '+esc(r.phone):'')
      +(tbl?' · <span style="color:var(--blue)">🪑'+esc(tbl.n)+'</span>':'')+'</div>'
      +(r.tags&&r.tags.length?'<div class="rvi-tags">'+r.tags.map(function(t){return'<span class="rvi-tag">'+esc(t)+'</span>';}).join('')+'</div>':'')
      +(r.memo?'<div class="rvi-m">📝'+esc(r.memo)+'</div>':'')
      +'</div><div class="rvi-st" style="color:var(--text3);background:var(--surf3)">취소</div></div>';
  }).join('');
  el.querySelectorAll('.rvi').forEach(function(el2){
    el2.addEventListener('click',function(){openRvDetail(this.getAttribute('data-rid'));});
  });
}

function openTagMgr(pid){
  var mo2=document.getElementById('mo2'), mdc2=document.getElementById('mdc2');
  var sel=pid?getTags(pid):[];
  function mkH(){ return '<div class="md-hd"><span class="md-title">태그 관리</span><button class="md-x" id="tm2x" aria-label="닫기">×</button></div><div class="mb"><div style="display:flex;flex-wrap:wrap;gap:7px;margin-bottom:8px" id="tmlist">'+S.tags.map(function(t,i){return'<div style="display:flex;align-items:center;gap:3px;background:var(--surf3);border-radius:99px;padding:3px 6px 3px 11px"><span style="font-size:13px;font-weight:700;color:var(--text)">'+esc(t)+'</span><button type="button" style="border:none;background:none;color:var(--text3);font-size:14px;cursor:pointer;padding:0 3px;line-height:1" data-tidx="'+i+'">×</button></div>';}).join('')+'</div><div style="display:flex;gap:6px"><input class="fi" id="tmnew" placeholder="새 태그" style="flex:1"><button class="bp" id="tmadd">추가</button></div><button class="ab" style="background:var(--indigo);width:100%;margin-top:8px" id="tmdone">완료</button></div>'; }
  function returnToParent(){ mo2.classList.remove('on'); mdc2.innerHTML=''; if(pid){var tp=document.getElementById(pid);if(tp){var html=S.tags.map(function(t){var on=sel.indexOf(t)>=0;return'<button type="button" class="tag-pill'+(on?' on':'')+'" data-tag="'+esc(t)+'">'+esc(t)+'</button>';}).join('')+'<button type="button" class="tag-add-btn" id="'+pid+'_mgr">⚙ 태그</button>';tp.innerHTML=html;tp.querySelectorAll('.tag-pill').forEach(function(b){b.addEventListener('click',function(){this.classList.toggle('on');});});var mgr=document.getElementById(pid+'_mgr');if(mgr)mgr.addEventListener('click',function(){openTagMgr(pid);});}}}
  function bnd(){ document.getElementById('tm2x').addEventListener('click',returnToParent); document.getElementById('tmlist').querySelectorAll('[data-tidx]').forEach(function(btn){btn.addEventListener('click',function(){S.tags.splice(+this.getAttribute('data-tidx'),1);saveData();mdc2.innerHTML=mkH();bnd();});}); document.getElementById('tmadd').addEventListener('click',function(){var v=document.getElementById('tmnew').value.trim();if(!v)return;if(S.tags.indexOf(v)>=0){alert('이미 있습니다');return;}S.tags.push(v);saveData();mdc2.innerHTML=mkH();bnd();}); document.getElementById('tmnew').addEventListener('keydown',function(e){if(e.key==='Enter')document.getElementById('tmadd').click();}); document.getElementById('tmdone').addEventListener('click',returnToParent); }
  mdc2.innerHTML=mkH(); mo2.classList.add('on'); bnd();
}

