/* Preparation checklist, presentation controls and full offline event backup. */
(function (global) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function escape(s) { return String(s || '').replace(/[&<>"']/g,function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function stats() {
    return {employees:AppState.employees.length, eligible:Lottery.getEligibleEmployees(AppState.employees).length,
      total:AppState.prizes.reduce(function (n,p) { return n+p.quantity; },0), remaining:AppState.prizes.reduce(function (n,p) { return n+Math.max(0,AppState.getPrizeRemaining(p)); },0)};
  }
  // What still needs attention, each with the section where it is settled.
  function warnings() {
    var s=stats(), items=[];
    if (AppState.pendingDraw) items.push({text:'Bấm Bắt đầu trình chiếu rồi chọn Khôi phục để lưu đúng người đã chọn.'});
    if (!s.employees) items.push({text:'Chưa có nhân viên.',to:'employeeSetup'});
    if (!AppState.prizes.length) items.push({text:'Chưa có giải thưởng.',to:'prizeSetup'});
    if (s.remaining>s.eligible && s.employees) items.push({text:'Còn '+s.remaining+' suất nhưng chỉ có '+s.eligible+' người đủ điều kiện.',to:'prizeSetup'});
    if (s.employees && s.total && !s.remaining) items.push({text:'Tất cả suất giải đã có người trúng.',to:'resultsSetup'});
    if (Workflow.reducedMotion()) items.push({text:'Đang bật Giảm chuyển động: vòng quay sẽ không quay, người trúng hiện ra ngay.'});
    return items;
  }
  function readinessTitle(s) {
    if (AppState.pendingDraw) return 'Có lượt quay chưa hoàn tất';
    if (!s.employees || !s.total) return 'Chưa sẵn sàng chạy chương trình';
    if (!s.remaining) return 'Đã trao hết giải';
    return s.remaining>s.eligible ? 'Cần kiểm tra lại trước khi chạy' : 'Sẵn sàng chạy chương trình';
  }
  function mediaLine() {
    var bg=AppState.backgroundUrl, music=AppState.audioMeta.background;
    return 'Nền '+(bg?'riêng':'mặc định')+', '+(!music?'chưa có nhạc nền (không bắt buộc).':AudioSystem.isMusicBroken()?'nhạc nền không phát được.':'có nhạc nền.');
  }

  /* ---------- Published page: keep a copy of its files, so it opens without a network (sw.js) ---------- */
  var opensOffline=false;
  if (navigator.serviceWorker && /^https?:$/.test(location.protocol)) {
    global.addEventListener('load',function () { navigator.serviceWorker.register('sw.js').catch(function () { /* works as before, with a network */ }); });
    navigator.serviceWorker.ready.then(function () { return AppState.ready; }).then(function () { opensOffline=true; refresh(); });
  }

  /* ---------- Overview ---------- */
  function renderHero() {
    var s=stats(), title=readinessTitle(s), set=AppState.settings, items=warnings();
    $('readinessTitle').textContent=title;
    $('readinessTitle').classList.toggle('is-warn',title!=='Sẵn sàng chạy chương trình' && title!=='Đã trao hết giải');
    $('overviewTitle').textContent=set.titleVN || 'Chưa đặt tên sự kiện'; $('overviewTitle').classList.toggle('is-long',set.titleVN.length>26);
    $('overviewSub').innerHTML=(set.titleJP?'<span lang="ja">'+escape(set.titleJP)+'</span>':'')+(set.subtitleVN?'<span>'+escape(set.subtitleVN)+'</span>':'');
    $('readinessMessage').innerHTML=items.length ? items.map(function (item) {
      return item.to ? '<a href="#'+item.to+'">'+escape(item.text)+'<svg class="ic" aria-hidden="true"><use href="#i-next"/></svg></a>' : '<b>'+escape(item.text)+'</b>';
    }).join('') : mediaLine();
    var scene=$('overviewScene'), picture=AppState.backgroundUrl || 'assets/stage/preview.jpg';
    if (scene.getAttribute('src')!==picture) scene.src=picture;
    $('readinessStats').innerHTML=[[s.employees,'Nhân viên'],[s.eligible,'Còn đủ điều kiện'],[s.total,'Tổng suất giải'],[s.remaining,'Suất chưa trao']].map(function (item) { return '<div><strong>'+item[0]+'</strong>'+item[1]+'</div>'; }).join('');
  }
  function renderLatest() {
    var active=AppState.winners.filter(function (w) { return w.status!=='yielded'; });
    var latest=active.slice().sort(function (a,b) { return new Date(b.drawTime)-new Date(a.drawTime); }).slice(0,4);
    var onePrize=latest.length && latest.every(function (w) { return w.prizeNameVN===latest[0].prizeNameVN; });
    $('overviewWinnersCount').textContent=active.length ? active.length+' người đã trúng' : '';
    $('overviewWinners').innerHTML=!latest.length ? '<p class="a-empty">Chưa quay lượt nào. Người trúng sẽ hiện ở đây.</p>' :
      (onePrize ? '<p>'+escape(latest[0].prizeNameVN)+'</p>' : '')+latest.map(function (w) {
        return '<div class="a-winner"><span>'+escape(w.employeeId)+'</span><b>'+escape(w.employeeName)+'</b><span title="'+escape(onePrize?w.department:w.prizeNameVN)+'">'+escape(onePrize?w.department:w.prizeNameVN)+'</span></div>';
      }).join('');
    $('navResultsCount').textContent=active.length; $('navResultsCount').classList.toggle('hidden',!active.length);
  }
  function renderCurrentPrize() {
    var chosen=AppState.prizes.find(function (p) { return p.id===AppState.currentPrizeId; });
    var prize=chosen || AppState.prizes.find(function (p) { return AppState.getPrizeRemaining(p)>0; }) || AppState.prizes[0];
    $('currentHeading').textContent=chosen || !prize ? 'Giải hiện tại' : 'Giải tiếp theo';
    if (!prize) $('overviewPrize').innerHTML='<p class="a-empty">Chưa có giải nào. Thêm giải để bắt đầu.</p>';
    else {
      var drawn=AppState.getPrizeDrawnCount(prize.id), left=Math.max(0,prize.quantity-drawn);
      $('overviewPrize').innerHTML='<h3>'+escape(prize.nameVN)+'</h3><p>'+escape(prize.description)+'</p>'+
        '<div class="a-progress" aria-hidden="true"><i style="width:'+Math.min(100,Math.round(drawn/prize.quantity*100))+'%"></i></div>'+
        '<div class="a-spread"><span>Đã trao '+drawn+'/'+prize.quantity+'</span><b>'+(left?'Còn '+left+' suất':'Đã trao đủ')+'</b></div>';
    }
    $('backgroundPreviewText').innerHTML=prize ? escape(prize.nameVN)+(prize.description?'<span>'+escape(prize.description)+'</span>':'') : 'Tên giải';
  }
  var PRESETS={normal:BackgroundView.DEFAULTS,light:{overlayDark:60,overlayRed:8,overlayGold:0,vignette:45},dark:{overlayDark:15,overlayRed:0,overlayGold:6,vignette:20},busy:{overlayDark:65,overlayRed:5,overlayGold:0,vignette:60}};
  function refresh() {
    renderHero(); renderLatest(); renderCurrentPrize();
    $('saveStatus').textContent='Dữ liệu chỉ lưu trong trình duyệt này. Nhớ bấm Sao lưu.'+(opensOffline?' Trang này mở được cả khi mất mạng.':'');
    var now=AppState.backgroundSettings;
    $('backgroundPreset').value=Object.keys(PRESETS).find(function (name) { return Object.keys(PRESETS[name]).every(function (key) { return now[key]===PRESETS[name][key]; }); }) || '';
  }

  /* ---------- One section at a time ---------- */
  // The address keeps the section (#prizeSetup), so Back and reload stay where the admin was.
  function showSection() {
    var panels=Array.from(document.querySelectorAll('.a-panel'));
    var open=panels.find(function (p) { return '#'+p.id===location.hash; }) || panels[0];
    panels.forEach(function (p) { p.hidden=p!==open; });
    document.querySelectorAll('.a-nav a').forEach(function (link) {
      if (link.hash==='#'+open.id) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
    });
    global.scrollTo(0,0);
  }
  function openSection(id) { location.hash=id; showSection(); }
  global.openAdminSection=openSection;

  function motionOn() { $('reducedMotionToggle').checked=false; $('reducedMotionToggle').onchange(); }
  async function enterRehearsal() {
    var s=stats();
    try { ensureIdle(); } catch (error) { showToast(error.message); return; }
    if (!s.employees || !s.total) { showToast('Nhập nhân viên và giải thưởng trước khi quay thử.'); return; }
    var calm=Workflow.reducedMotion();
    var answer=await Workflow.choose({title:'Quay thử',message:'Quay từ giải đầu với danh sách thật, đủ hiệu ứng và âm thanh.\nKhông lưu gì: người trúng thử vẫn được quay trong buổi tiệc.'+(calm?'\nĐang bật Giảm chuyển động nên vòng quay sẽ không quay.':''),choices:[{label:'Hủy',value:null},{label:'Bắt đầu quay thử',value:'go',primary:!calm}].concat(calm?[{label:'Bật chuyển động và quay thử',value:'motion',primary:true}]:[])});
    if (answer==='motion') motionOn();
    if (answer) startRehearsal();
  }
  async function enterLive() {
    if (Workflow.busy) { showToast('Đang xử lý dữ liệu, vui lòng đợi.'); return; }
    var items=warnings();
    var answer=await Workflow.choose({title:'Kiểm tra trước khi trình chiếu',message:(items.length?items.map(function (item) { return item.text; }).join('\n'):'Danh sách và giải thưởng đã sẵn sàng.')+(navigator.wakeLock?'':'\nTrình duyệt này không giữ được màn hình luôn sáng: hãy tắt chế độ tự tắt màn hình của máy.')+'\nHãy thử loa trước khi chạy chương trình.\nMàn hình này dùng dữ liệu thật: bấm quay sẽ lưu kết quả thật.',choices:[{label:'Quay lại chuẩn bị',value:null},{label:AppState.pendingDraw?'Vào khôi phục lượt quay':'Vào trình chiếu',value:'live',primary:!Workflow.reducedMotion()}].concat(Workflow.reducedMotion()?[{label:'Bật chuyển động và vào',value:'motion',primary:true}]:[])});
    if (answer==='motion') motionOn();
    if (answer) setView('live');
  }
  function ensureIdle() {
    var reason=AppState.lockedReason();
    if (reason) throw new Error(reason);
  }
  function controlsHidden(hidden,fromShortcut) {
    document.body.classList.toggle('controls-hidden',hidden);
    if (hidden) document.querySelectorAll('.presentation-settings').forEach(function (el) { el.open=false; });
    // After the H shortcut nothing may hold focus, so SPACE still means "draw".
    if (fromShortcut) { if (!document.activeElement.closest('[role=dialog]')) document.activeElement.blur(); }
    else $(hidden?'showControlsBtn':'muteToggle').focus();
  }
  // iPad and iPhone ask before every download, in the middle of the show: there the automatic backup starts switched off.
  var asksBeforeDownload=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  // Each switch is a class on <body>, remembered on this device.
  var SWITCHES={
    hideRosterToggle:{className:'hide-roster',start:function () { return true; }},
    reducedMotionToggle:{className:'reduce-motion',start:function () { return global.matchMedia('(prefers-reduced-motion: reduce)').matches; }},
    autoBackupToggle:{className:'auto-backup',start:function () { return !asksBeforeDownload; }}
  };
  function restoreSwitches() {
    Object.keys(SWITCHES).forEach(function (id) {
      var className=SWITCHES[id].className, saved=null;
      try { saved=localStorage.getItem('condor-'+className); } catch (e) { /* default */ }
      $(id).checked=saved!==null ? saved==='true' : SWITCHES[id].start();
      document.body.classList.toggle(className,$(id).checked);
    });
  }

  async function saveBackupFile(prefix) {
    var snapshot=await Storage.snapshot();
    // A draw that is still turning is not a result yet; a restored event starts without it.
    snapshot.settings=snapshot.settings.filter(function (s) { return s.key!=='pendingDraw'; });
    var data=await EventBackup.encode(snapshot);
    EventBackup.download(new Blob([JSON.stringify(data)],{type:'application/json'}),EventBackup.filename(prefix,'.json'));
    return new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'});
  }
  // After the last slot of a prize (js/app.js). Quiet on the stage; the admin page says when it happened.
  global.autoBackup=async function (prizeName) {
    try { $('backupStatus').textContent='Đã tự tạo file sao lưu lúc '+await saveBackupFile('Tu_sao_luu')+', sau '+prizeName+'. File nằm trong thư mục tải xuống.'; }
    catch (error) { $('backupStatus').textContent='Chưa tự sao lưu được: '+error.message; showToast('Chưa tự sao lưu được. Hãy bấm Sao lưu ở trang Quản trị.'); }
  };

  // Only one tab may operate the event: two tabs hold separate in-memory copies.
  // The browser releases the lock by itself when a tab closes or crashes.
  // Until the browser has answered, this tab changes nothing.
  Workflow.inactive=!!global.navigator.locks;
  AppState.ready=AppState.ready.then(guardSingleTab);
  function guardSingleTab() {
    if (!global.navigator.locks) return;
    var LOCK='condor-lucky-draw-active-tab', overlay=null, lost=false, turn=0, timer;
    function block() {
      Workflow.inactive=true; // nothing may be drawn or saved here until this tab is the one in use
      if (overlay) return;
      overlay=document.createElement('div'); overlay.className='workflow-dialog'; overlay.id='secondTabOverlay';
      overlay.innerHTML='<div class="workflow-dialog-card"><h2>Chương trình đang mở ở tab khác</h2><p>Chỉ được dùng một tab để tránh sai lệch kết quả. Hãy quay lại tab đang chạy, hoặc chuyển sang dùng tab này.</p><div class="form-actions"><button type="button" class="btn btn-primary" id="useThisTabBtn">Dùng tab này</button></div></div>';
      document.body.appendChild(overlay); Workflow.openModal(overlay);
      $('useThisTabBtn').onclick=function () { request({steal:true}); };
    }
    async function hold() {
      var mine=++turn;
      if (overlay || lost) {
        // The other tab may have changed the data: load it again before use.
        while (global.isDrawing()) await new Promise(function (r) { setTimeout(r,200); });
        restoreSwitches();
        await AppState.resume();
        if (mine!==turn) return; // taken over again meanwhile: stay set aside
        if (overlay) { Workflow.closeModal(overlay); overlay.remove(); overlay=null; }
        lost=false;
      }
      Workflow.inactive=false;
      return new Promise(function () { /* keep the lock while this tab is open */ });
    }
    function request(options,answered) {
      var asked=false;
      navigator.locks.request(LOCK,options,function (lock) {
        asked=true;
        if (lock) { clearTimeout(timer); var held=hold(); if (answered) answered(); return held; }
        lost=true; timer=setTimeout(block,1200); // in use; a reloading tab needs a moment to release its lock
        request({}); answered();
      }).catch(function (error) {
        if (error && error.name==='AbortError') { turn++; lost=true; block(); AudioSystem.stopCues(); AudioSystem.pauseBackgroundMusic(); request({}); }
        else if (asked) block(); // could not load the data again
        else { Workflow.inactive=false; if (answered) answered(); } // this browser offers no locks here: work without the guard
      });
    }
    return new Promise(function (answered) { request({ifAvailable:true},answered); });
  }
  document.addEventListener('DOMContentLoaded', async function () {
    try { await AppState.ready; } catch (error) { Workflow.inactive=false; $('readinessTitle').textContent='Chưa mở được dữ liệu'; $('saveStatus').textContent='Không thể mở dữ liệu: '+error.message; return; }
    if (!Workflow.inactive) Storage.endRehearsal();
    restoreSwitches(); refresh(); AppState.onChange(refresh);
    showSection(); global.addEventListener('hashchange',showSection);
    $('goLiveBtn').addEventListener('click',function (e) { e.stopImmediatePropagation(); enterLive(); },true);
    $('previewLiveBtn').onclick=function () { setView('preview'); };
    $('rehearseBtn').onclick=enterRehearsal;
    $('testAudioBtn').onclick=function () { // same as tapping the first victory sound under Âm thanh
      var sample = document.querySelector('#soundList_victory .sound-btn'), playing = sample.getAttribute('aria-pressed') === 'true';
      var level = Math.round(AudioSystem.getVolume()*100);
      sample.click(); if (!playing) showToast(level < 10 ? 'Âm lượng của chương trình đang là '+level+'% nên khó nghe được. Tăng ở nút Cài đặt trình chiếu trên trang quay số.' : 'Đang phát âm thử. Kiểm tra loa và âm lượng thiết bị.');
    };
    $('backgroundPreset').onchange=async function (e) {
      var preset=PRESETS[e.target.value];
      if (!preset) return;
      try { await AppState.saveBackgroundSettings(preset); showToast('Đã đổi mức làm nền.'); } catch (error) { refresh(); showToast('Chưa đổi được mức làm nền: '+error.message); }
    };
    function preference(key,value) { try { localStorage.setItem(key,String(value)); } catch (e) { /* session still works */ } }
    Object.keys(SWITCHES).forEach(function (id) {
      var className=SWITCHES[id].className;
      $(id).onchange=function () { document.body.classList.toggle(className,this.checked); preference('condor-'+className,this.checked); if (global.Effects) Effects.clearAll(); refresh(); };
    });
    // The settings panel closes like any other menu: a press outside it, or Escape.
    var panel=document.querySelector('.presentation-settings');
    document.addEventListener('click',function (e) { if (panel.open && !panel.contains(e.target)) panel.open=false; });
    document.addEventListener('keydown',function (e) {
      if (e.key!=='Escape' || !panel.open || e.defaultPrevented) return;
      e.preventDefault(); if (panel.contains(document.activeElement)) panel.querySelector('summary').focus(); panel.open=false;
    });
    $('hideControlsBtn').onclick=function () { controlsHidden(true); };
    $('showControlsBtn').onclick=function () { controlsHidden(false); };
    document.addEventListener('keydown',function (e) {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !document.body.classList.contains('mode-live') || document.activeElement.closest('input,textarea,select,[contenteditable=true]')) return;
      if (e.code==='KeyH') { e.preventDefault(); controlsHidden(!document.body.classList.contains('controls-hidden'),true); }
    });
    // Visible focus stays inside these modal surfaces and returns to the launcher.
    ['employeeListModal','resultsListModal'].forEach(function (id) { $(id).addEventListener('cancel-dialog',function () { Workflow.closeModal($(id)); }); });
    $('backupBtn').onclick=async function () {
      try {
        ensureIdle(); Workflow.busy=true; this.disabled=true; $('backupStatus').textContent='Đang tạo file sao lưu…';
        $('backupStatus').textContent='Đã tạo file sao lưu lúc '+await saveBackupFile('Sao_luu')+' trong thư mục tải xuống. Thay đổi sau giờ này chưa có trong file.';
      } catch (error) { $('backupStatus').textContent='Chưa sao lưu: '+error.message; }
      finally { Workflow.busy=false; this.disabled=false; }
    };
    $('restoreBtn').onclick=function () { try { ensureIdle(); $('restoreInput').click(); } catch (error) { showToast(error.message); } };
    $('restoreInput').onchange=async function () {
      var file=this.files[0]; this.value=''; if (!file) return;
      try {
        ensureIdle(); Workflow.busy=true; $('restoreBtn').disabled=true;
        if (file.size>150*1024*1024) throw new Error('File sao lưu vượt quá 150MB.');
        var text=await file.text(), parsed;
        try { parsed=JSON.parse(text); } catch (e) { throw new Error('file này không phải file sao lưu, hoặc đã bị hỏng. Hãy chọn file .json do nút Sao lưu tạo ra.'); }
        var data=EventBackup.decode(parsed);
        var choice=await Workflow.choose({title:'Khôi phục sự kiện',message:'File này có '+data.employees.length+' nhân viên, '+data.prizes.length+' giải, '+data.winners.length+' kết quả và '+data.media.length+' file ảnh, nhạc.\nDữ liệu hiện tại sẽ bị thay thế. Nếu cần giữ lại, hãy bấm Hủy rồi Sao lưu trước.',choices:[{label:'Hủy',value:null},{label:'Thay thế và khôi phục',value:'restore',primary:true}]});
        if (choice!=='restore') { $('backupStatus').textContent='Đã hủy khôi phục. Không thay đổi dữ liệu.'; return; }
        await Storage.replaceSnapshot(data);
        $('backupStatus').textContent='Khôi phục thành công. Đang tải lại sự kiện…';
        Workflow.busy=false; // data is committed: do not trigger the "leave page?" prompt
        location.reload();
      } catch (error) { $('backupStatus').textContent='Không khôi phục: '+error.message; }
      finally { Workflow.busy=false; $('restoreBtn').disabled=false; }
    };
    window.addEventListener('beforeunload',function (e) { if (!Workflow.inactive && (global.isDrawing() || AppState.pendingDraw || Workflow.busy)) { e.preventDefault(); e.returnValue=''; } });
    window.addEventListener('unhandledrejection',function (e) { showToast('Không thể hoàn tất: '+(e.reason && e.reason.message || 'Vui lòng thử lại.')); });
  });
})(window);
