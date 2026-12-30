// ── 매장 선택 흐름 ──
function showStore() {
  _pendingStore = null;
  document.getElementById('step-store').style.display = '';
  document.getElementById('step-pw').style.display    = 'none';
  document.getElementById('pw-input').value = '';
  document.getElementById('pw-err').textContent = '';
}
function doEnter(store) {
  // 이전 매장에서 예약돼있던 저장(400ms 디바운스)이 매장 전환 후에 실행되면
  // 아직 로딩되지 않은(비어있는) 새 매장 데이터로 원격을 덮어써버릴 수 있어 반드시 취소한다.
  clearTimeout(saveTimer);
  pendingSaveAfterReconnect = false;
  closeSaveErrorModal();
  currentStore = store;
  STORAGE_KEY  = 'tv5_' + store;
  if (fbRef) fbRef.off();
  fbRef = null;
  serverLoaded = false;
  resetImagesState();
  lastSavedTs = 0;  // 매장 전환 시 반드시 초기화
  clearTimeout(fbReconnectTimer); fbReconnectTimer = null;
  fbRef = fbDb.ref('tableApp/' + store);
  S = {tables:[],waits:[],ress:[],tags:[],daily:[],customers:[],inventory:[],stockCats:[],stockUnits:[],images:[],imageCats:[],staffActive:[],staffResigned:[],staffLogs:[],staffRecords:[],staffFavTimes:[],staffSchedule:[],dailyMemos:{},weeklyMemos:{},mealOptions:{meal:[],soup:[],side:[]},dailyMeals:{},orderProducts:[],orderItems:[],orderHistory:[],orderInit:false,extHistory:[],stockMenus:[],recipes:[]};
  cardCache = {};
  resetStockUi();
  resetRecipeUi();
  orderSide = 'order'; orderSub = 'list'; orderBuiltSub = null; orderSearch = ''; orderCollapsed = {};
  imgSearch = '';
  staffTopTab = 'schedule'; staffSubTab = 'logs';
  document.getElementById('cvi').innerHTML = '';
  editMode = false;
  floorDate = today();
  calY = new Date().getFullYear();
  calM = new Date().getMonth();
  calSel = null;

  document.getElementById('hd-store').textContent = STORE_NAMES[store];
  document.getElementById('bedit').textContent = '✏️';
  document.getElementById('bedit').classList.remove('on');
  document.getElementById('sel').style.display  = 'none';
  // 데이터 로딩이 끝나기 전까지는 wrap을 숨겨둔다.
  // (앱 실행 시 착석 인원/테이블 등이 전부 0으로 표시된 빈 화면이
  //  잠깐 보였다가 실제 데이터로 갱신되는 "깜빡임" 방지)
  document.getElementById('wrap').style.display = 'none';
  try { localStorage.setItem('ryuma_auth', JSON.stringify({store:store})); } catch(e) {}

  // 로딩 표시
  showBadge('saving');
  document.getElementById('badge').textContent = '불러오는 중…';

  // ── 로컬 캐시가 있으면 화면부터 바로 띄운다 ──
  // 서버 응답을 기다리는 동안 빈 화면 대신 마지막으로 본 데이터를 보여준다.
  // 서버 데이터가 도착하면(아래 첫 스냅샷) 그 값으로 덮어쓴다. 그 전까지는 saveData()가
  // 막혀 있어서(serverLoaded=false) 오래된 캐시가 서버를 덮어쓰는 일은 없다.
  var shownFromCache = false;
  try {
    var cached = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (cached && Array.isArray(cached.tables) && cached.tables.length) {
      loadData();
      shownFromCache = true;
      syncToday();
      switchTab('floor');
      document.getElementById('wrap').style.display = '';
      document.getElementById('badge').textContent = '불러오는 중…';
    }
  } catch(e) { shownFromCache = false; }

  // ── 실시간 리스너 하나로 첫 로딩과 이후 동기화를 모두 처리 ──
  // (과거엔 once('value')로 전체 데이터를 받은 뒤 on('value')를 새로 붙여 같은 데이터를
  //  한 번 더 내려받았다 → 실행할 때마다 다운로드가 두 배였다.)
  var gotFirst = false;
  fbRef.on('value', function(snap) {
    if (store !== currentStore) return;
    if (gotFirst) { applyRemoteSnapshot(snap.val(), store); return; }
    gotFirst = true;
    onFirstSnapshot(snap.val());
  }, function(err) {
    if (!gotFirst && store === currentStore) {
      gotFirst = true;
      bootOffline();
    }
    handleFbListenError(err, store);
  });

  function onFirstSnapshot(newData) {
    // 이 기기의 로컬 캐시를 먼저 baseline으로 채워둔다. 아래 applyData()가
    // 방금 받아온 서버(Firebase)의 실제 값으로 다시 덮어써서, 이 기기의
    // 로컬 캐시가 오래됐거나 비어있어도(신규 기기 등) 서버 값이 항상 이기도록 한다.
    // (과거엔 applyData() 다음에 loadData()를 호출해 순서가 반대였고, 그 결과
    // 서버에 있던 최신 태그/데이터가 이 기기의 오래된 로컬 캐시로 되돌려써진 뒤
    // 저장 시 서버까지 덮어써버리는 데이터 유실 버그가 있었다.)
    loadData();

    // 매장 데이터 안에 남아있는 사진(구버전 구조)을 별도 경로로 옮긴다
    if (newData && newData.images) migrateImagesOut(store, newData.images);

    function applyData(d) {
      if (!d) return;
      if (d.tables && d.tables.length) S.tables = d.tables;
      if (d.waits)  S.waits = d.waits;
      if (d.ress)   S.ress  = d.ress;
      if (d.daily)  S.daily = d.daily;
      if (d.tags && d.tags.length) S.tags = d.tags;
      if (Array.isArray(d.customers)) S.customers = d.customers;
      if (Array.isArray(d.inventory)) S.inventory = d.inventory;
      if (Array.isArray(d.stockCats) && d.stockCats.length) S.stockCats = d.stockCats;
      if (Array.isArray(d.stockUnits) && d.stockUnits.length) S.stockUnits = d.stockUnits;
      if (Array.isArray(d.imageCats) && d.imageCats.length) S.imageCats = d.imageCats;
      if (Array.isArray(d.staffActive)) S.staffActive = d.staffActive;
      if (Array.isArray(d.staffResigned)) S.staffResigned = d.staffResigned;
      if (Array.isArray(d.staffLogs)) S.staffLogs = d.staffLogs;
      if (Array.isArray(d.staffRecords)) S.staffRecords = d.staffRecords;
      if (Array.isArray(d.staffFavTimes)) S.staffFavTimes = d.staffFavTimes;
      if (Array.isArray(d.staffSchedule)) S.staffSchedule = d.staffSchedule;
      if (d._staffLogsMigrated) S._staffLogsMigrated = d._staffLogsMigrated;
      if (d.dailyMemos && typeof d.dailyMemos === 'object') S.dailyMemos = d.dailyMemos;
      if (d.weeklyMemos && typeof d.weeklyMemos === 'object') S.weeklyMemos = d.weeklyMemos;
      S.mealOptions = normMealOptions(d.mealOptions);
      S.dailyMeals = normDailyMeals(d.dailyMeals);
      applyOrderData(d);
    }

    function boot() {
      // 서버 데이터 적용 완료 → 이제부터 저장 허용
      serverLoaded = true;
      // ── localStorage 구버전 키(tv5)도 확인 ──
      try {
        var oldLocal = JSON.parse(localStorage.getItem('tv5') || 'null');
        if (oldLocal && oldLocal.tables && oldLocal.tables.length && !S.tables.length) {
          // localStorage 구버전 데이터 발견 → 적용 후 Firebase에 저장
          applyData(oldLocal);
          // set() 대신 update()를 사용: 여기 payload에 없는 필드(customers, images,
          // staffLogs, confirmItems 등)까지 set()이 통째로 지워버리는 유실 버그가 있었다.
          fbRef.update({
            tables: S.tables, waits: S.waits, ress: S.ress,
            tags: S.tags, daily: S.daily, _ts: Date.now()
          }).then(function() {
            localStorage.removeItem('tv5'); // 구버전 키 정리
            console.log('localStorage 마이그레이션 완료: tv5 → tv5_' + store);
          });
        }
      } catch(e) {}

      var init = store === 'covent' ? INIT_COVENT : INIT_PARAGON;
      if (!S.tables.length) S.tables = init.map(mkTable);
      if (!S.daily) S.daily = [];
      if (!S.tags || !S.tags.length) S.tags = DEFAULT_TAGS.slice();
      seedOrderDataIfNeeded();
      showBadge('');
      syncToday();
      // 진입 시 항상 홈 탭으로 이동 (캐시로 먼저 띄웠다면 그 사이 사용자가 옮긴 탭 유지)
      if (!shownFromCache) switchTab('floor');
      else renderAll();
      document.getElementById('wrap').style.display = '';
      // 받은 스냅샷을 실시간 리스너와 같은 경로(applyRemoteSnapshot)로 한 번 더 반영해
      // 로컬 캐시·확인 사항까지 갱신한다 (기존 startFb() 첫 콜백과 동일한 동작).
      applyRemoteSnapshot(newData, store);
      // 이미지 탭을 열었을 때 바로 보이도록, 화면을 띄운 뒤 조금 있다가 사진 목록을 미리 받아둔다
      setTimeout(function() { if (store === currentStore) ensureImagesLoaded(); }, 3000);
    }

    if (newData && newData.tables && newData.tables.length) {
      // 새 경로(tableApp/store)에 데이터 있음 → 바로 사용
      applyData(newData);
      boot();
    } else {
      // 새 경로 비어있음 → Firebase 구버전(tableApp 루트) 확인
      fbDb.ref('tableApp').once('value').then(function(oldSnap) {
        var oldFb = oldSnap.val();
        // 구버전은 tables 배열이 tableApp 바로 아래에 있음
        if (oldFb && oldFb.tables && oldFb.tables.length) {
          applyData(oldFb);
          // set() 대신 update()를 사용: 여기 payload에 없는 필드(customers, images,
          // staffLogs, confirmItems 등)까지 set()이 통째로 지워버리는 유실 버그가 있었다.
          fbRef.update({
            tables: S.tables, waits: S.waits, ress: S.ress,
            tags: S.tags, daily: S.daily, _ts: Date.now()
          }).then(function() {
            console.log('Firebase 마이그레이션 완료: tableApp → tableApp/' + store);
          });
        }
        boot();
      }).catch(function() { boot(); });
    }
  }

  // 서버 연결 자체가 실패한 경우: 로컬 캐시로 동작 (기존과 동일)
  function bootOffline() {
    loadData();
    var init = store === 'covent' ? INIT_COVENT : INIT_PARAGON;
    if (!S.tables.length) S.tables = init.map(mkTable);
    if (!S.daily) S.daily = [];
    if (!S.tags || !S.tags.length) S.tags = DEFAULT_TAGS.slice();
    serverLoaded = true;
    showBadge('');
    syncToday();
    if (!shownFromCache) switchTab('floor');
    else renderAll();
    document.getElementById('wrap').style.display = '';
  }
}
function logout() {
  clearTimeout(saveTimer);
  pendingSaveAfterReconnect = false;
  closeSaveErrorModal();
  if (fbRef) { fbRef.off(); fbRef = null; }
  serverLoaded = false;
  resetImagesState();
  currentStore = null;
  S = {tables:[],waits:[],ress:[],tags:[],daily:[],customers:[],inventory:[],stockCats:[],stockUnits:[],images:[],imageCats:[],staffActive:[],staffResigned:[],staffLogs:[],staffRecords:[],staffFavTimes:[],staffSchedule:[],dailyMemos:{},weeklyMemos:{},mealOptions:{meal:[],soup:[],side:[]},dailyMeals:{},orderProducts:[],orderItems:[],orderHistory:[],orderInit:false,extHistory:[],stockMenus:[],recipes:[]};
  cardCache = {};
  editMode = false;
  staffTopTab = 'schedule'; staffSubTab = 'logs';
  try { localStorage.removeItem('ryuma_auth'); } catch(e) {}
  document.getElementById('cvi').innerHTML = '';
  document.getElementById('wrap').style.display = 'none';
  document.getElementById('sel').style.display  = '';
  showStore();
}

// ── 설정 ──
function openCfg() {
  showModal(
    '<div class="md-hd"><span class="md-title">⚙ 전체 설정</span><button class="md-x" id="mxbtn" aria-label="닫기">×</button></div>' +
    '<div class="mb">' +
    '<div class="ss-label">데이터 백업</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:8px">예약·손님·재고·확인 사항 등 매장의 정보를 파일로 저장하거나, 저장해둔 파일에서 복원합니다 (용량이 큰 이미지는 제외)</div>' +
    '<div style="display:flex;gap:7px">' +
    '<button class="ab" style="background:var(--green);flex:1" id="btn-data-export">📁 파일로 저장</button>' +
    '<button class="ab" style="background:var(--indigo);flex:1" id="btn-data-import">📂 파일 불러오기</button>' +
    '</div>' +
    '<input type="file" id="data-import-input" accept=".txt,.json,application/json" style="display:none">' +
    '<div class="divider"></div>' +
    '<div class="ss-label">노션 백업</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:8px">예약 데이터를 노션에 저장합니다</div>' +
    '<button class="ab" style="background:#2e2e2e;width:100%;display:flex;align-items:center;justify-content:center;gap:5px" id="btn-backup">📋 예약 백업</button>' +
    '<div id="backup-status" style="font-size:11px;text-align:center;min-height:16px;margin-top:4px"></div>' +
    '<div class="divider"></div>' +
    '<div class="ss-label">Gemini API (네이버 예약 가져오기)</div>' +
    '<div style="font-size:11px;color:var(--text2);margin-bottom:8px">스크린샷으로 예약 정보를 자동 파싱합니다 (무료)</div>' +
    '<button class="ab" style="background:var(--indigo);width:100%" id="btn-gemini-key">🔑 API 키 ' + (localStorage.getItem('ryuma_gemini_key') ? '변경' : '설정') + '</button>' +
    '<div id="gemini-key-status" style="font-size:11px;text-align:center;min-height:14px;margin-top:4px;color:var(--green)">' + (localStorage.getItem('ryuma_gemini_key') ? '✓ 설정됨' : '') +
    '</div>' +
    '<div class="divider"></div>' +
    '<button class="ab" style="background:var(--surf3);color:var(--text2);width:100%" id="btn-out">← 매장 선택으로</button>' +
    '</div>'
  );
  document.getElementById('btn-data-export').addEventListener('click', function() {
    exportBackupToFile();
  });
  document.getElementById('btn-data-import').addEventListener('click', function() {
    document.getElementById('data-import-input').click();
  });
  document.getElementById('data-import-input').addEventListener('change', function(e) {
    var file = e.target.files && e.target.files[0];
    importBackupFromFile(file);
    e.target.value = '';
  });
  document.getElementById('btn-backup').addEventListener('click', function() {
    runNotionBackup();
  });
  document.getElementById('btn-gemini-key').addEventListener('click', function() {
    closeModal(); setTimeout(openGeminiKeyInput, 150);
  });
  document.getElementById('btn-out').addEventListener('click', function() {
    closeModal(); setTimeout(logout, 150);
  });
}
