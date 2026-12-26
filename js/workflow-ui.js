/* Preparation checklist, presentation controls and full offline event backup. */
(function (global) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function escape(s) { return String(s || '').replace(/[&<>"']/g,function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function stats() {
    return {employees:AppState.employees.length, eligible:Lottery.getEligibleEmployees(AppState.employees).length,
      total:AppState.prizes.reduce(function (n,p) { return n+p.quantity; },0), remaining:AppState.prizes.reduce(function (n,p) { return n+Math.max(0,AppState.getPrizeRemaining(p)); },0)};
  }
  function warnings() {
    var s=stats(), items=[];
    if (!s.employees) items.push('Chưa có nhân viên.');
    if (!AppState.prizes.length) items.push('Chưa có giải thưởng.');
    if (s.remaining>s.eligible) items.push('Còn '+s.remaining+' suất nhưng chỉ có '+s.eligible+' người đủ điều kiện.');
    if (AppState.pendingDraw) items.push('Có lượt quay cần khôi phục. Vào Live Draw và chọn Khôi phục lượt quay.');
    return items;
  }
  function refresh() {
    var s=stats();
    $('readinessStats').innerHTML=[[s.employees,'Nhân viên'],[s.eligible,'Còn đủ điều kiện'],[s.total,'Tổng suất giải'],[s.remaining,'Suất chưa trao']].map(function (item) { return '<div class="readiness-stat"><strong>'+item[0]+'</strong><span>'+item[1]+'</span></div>'; }).join('');
    var message=warnings();
    $('readinessMessage').textContent=(message.length ? message.join(' ') : 'Đã có dữ liệu để bắt đầu.') + ' Logo: '+(AppState.logoUrl?'đã tải':'tùy chọn')+' · Nền: '+(AppState.backgroundUrl?'đã tải':'mặc định')+' · Nhạc nền: '+(AppState.audioMeta.background?'đã tải':'chưa tải (tùy chọn)')+' · Đếm ngược/chiến thắng: '+(AppState.audioMeta.countdown?'file riêng':'mặc định')+'/'+(AppState.audioMeta.victory?'file riêng':'mặc định');
    $('readinessMessage').classList.toggle('warning',!!message.length);
    $('saveStatus').textContent=AppState.pendingDraw?'Lượt quay đang chờ hoàn tất':'Dữ liệu đã nạp từ bộ nhớ trình duyệt';
    var p=AppState.prizes.find(function (p) { return p.id===AppState.currentPrizeId; }) || AppState.prizes[0];
    $('backgroundPreviewText').innerHTML=escape(AppState.settings.titleVN)+'<br>'+escape(p?p.nameVN:'Chưa có giải')+'<span>'+escape(p?p.description:'')+'</span>';
  }
  async function enterLive() {
    if (Workflow.busy) { showToast('Đang xử lý dữ liệu, vui lòng đợi.'); return; }
    var message=warnings();
    var answer=await Workflow.choose({title:'Kiểm tra trước khi trình chiếu',message:(message.length?message.join('\n'):'Danh sách và giải thưởng đã sẵn sàng.')+'\nLogo, nền và nhạc tùy chỉnh không bắt buộc. Hãy thử loa trước khi chạy chương trình.\nĐây là màn hình sử dụng dữ liệu thật: bấm quay sẽ lưu kết quả thật.',choices:[{label:'Quay lại chuẩn bị',value:null},{label:AppState.pendingDraw?'Vào khôi phục lượt quay':'Vào Live Draw',value:'live',primary:true}]});
    if (answer==='live') setView('live');
  }
  function ensureIdle() {
    if (global.isDrawing() || AppState.pendingDraw || Workflow.busy) throw new Error('Hãy hoàn tất lượt quay hoặc tác vụ dữ liệu hiện tại trước.');
  }
  function controlsHidden(hidden,fromShortcut) {
    document.body.classList.toggle('controls-hidden',hidden);
    if (hidden) document.querySelectorAll('.presentation-settings').forEach(function (el) { el.open=false; });
    // After the H shortcut nothing may hold focus, so SPACE still means "draw".
    if (fromShortcut) document.activeElement.blur();
    else $(hidden?'showControlsBtn':'muteToggle').focus();
  }
  // Only one tab may operate the event: two tabs hold separate in-memory copies.
  // The browser releases the lock by itself when a tab closes or crashes.
  function guardSingleTab() {
    if (!global.navigator.locks) return;
    var LOCK='condor-lucky-draw-active-tab', overlay=null, lost=false;
    function block() {
      if (overlay) return;
      overlay=document.createElement('div'); overlay.className='workflow-dialog'; overlay.id='secondTabOverlay';
      overlay.innerHTML='<div class="workflow-dialog-card"><h2>Chương trình đang mở ở tab khác</h2><p>Chỉ được dùng một tab để tránh sai lệch kết quả. Hãy quay lại tab đang chạy, hoặc chuyển sang dùng tab này.</p><div class="form-actions"><button type="button" class="btn btn-primary" id="useThisTabBtn">Dùng tab này</button></div></div>';
      document.body.appendChild(overlay); Workflow.openModal(overlay);
      $('useThisTabBtn').onclick=function () { request({steal:true}); };
    }
    async function hold() {
      if (overlay || lost) {
        // The other tab may have changed the data: load it again before use.
        while (global.isDrawing()) await new Promise(function (r) { setTimeout(r,200); });
        await AppState.init();
        if (overlay) { Workflow.closeModal(overlay); overlay.remove(); overlay=null; }
        lost=false;
      }
      return new Promise(function () { /* keep the lock while this tab is open */ });
    }
    function request(options) {
      navigator.locks.request(LOCK,options,function () { clearTimeout(timer); return hold(); }).catch(function (error) {
        if (error && error.name==='AbortError') { lost=true; block(); request({}); }
      });
    }
    var timer=setTimeout(block,1200); // a reloading tab needs a moment to release its lock
    request({});
  }
  document.addEventListener('DOMContentLoaded', async function () {
    try { await AppState.ready; } catch (error) { $('saveStatus').textContent='Không thể mở dữ liệu: '+error.message; return; }
    refresh(); AppState.onChange(refresh);
    guardSingleTab();
    var sections = ['eventSetup','employeeSetup','prizeSetup','brandingSetup','audioSetup','resultsSetup'], visible = {}, clickedAt = 0;
    function markStep(id) {
      document.querySelectorAll('.setup-nav a').forEach(function (link) {
        if (link.hash === '#'+id) link.setAttribute('aria-current','step'); else link.removeAttribute('aria-current');
      });
    }
    document.querySelector('.setup-nav').addEventListener('click',function (e) {
      var link=e.target.closest('a'); if (link) { clickedAt=Date.now(); markStep(link.hash.slice(1)); }
    });
    if (global.IntersectionObserver) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) { visible[entry.target.id]=entry.isIntersecting; });
        if (Date.now()-clickedAt < 1000) return; // the clicked step wins over side-by-side cards
        var current=sections.find(function (id) { return visible[id]; });
        if (current) markStep(current);
      }, {rootMargin:'-10% 0px -55% 0px'});
      sections.forEach(function (id) { observer.observe($(id)); });
    }
    $('goLiveBtn').addEventListener('click',function (e) { e.stopImmediatePropagation(); enterLive(); },true);
    $('previewLiveBtn').onclick=enterLive;
    $('testAudioBtn').onclick=function () { AudioSystem.ensureContext(); AudioSystem.setMuted(false); $('muteToggle').classList.remove('is-muted'); AudioSystem.playRevealChime(); showToast('Đang phát âm thử. Kiểm tra loa và âm lượng thiết bị.'); };
    $('backgroundPreset').onchange=async function (e) {
      var presets={light:{overlayDark:60,overlayRed:8,overlayGold:0,vignette:45},dark:{overlayDark:15,overlayRed:0,overlayGold:6,vignette:20},busy:{overlayDark:65,overlayRed:5,overlayGold:0,vignette:60}};
      if (presets[e.target.value]) try { await AppState.saveBackgroundSettings(presets[e.target.value]); showToast('Đã áp dụng preset nền.'); } catch (error) { showToast(error.message); }
    };
    function preference(key,value) { try { localStorage.setItem(key,String(value)); } catch (e) { /* session still works */ } }
    ['hideRosterToggle','reducedMotionToggle'].forEach(function (id) {
      var className=id==='hideRosterToggle'?'hide-roster':'reduce-motion', key='condor-'+className;
      $(id).checked = id === 'hideRosterToggle';
      try { var savedPreference=localStorage.getItem(key); if (savedPreference !== null) $(id).checked=savedPreference==='true'; } catch (e) { /* default */ }
      document.body.classList.toggle(className,$(id).checked);
      $(id).onchange=function () { document.body.classList.toggle(className,this.checked); preference(key,this.checked); if (global.Effects) Effects.clearAll(); };
    });
    $('hideControlsBtn').onclick=function () { controlsHidden(true); };
    $('showControlsBtn').onclick=function () { controlsHidden(false); };
    document.addEventListener('keydown',function (e) {
      if (e.defaultPrevented || e.repeat || !document.body.classList.contains('mode-live') || document.activeElement.closest('input,textarea,select,[contenteditable=true]')) return;
      if (e.code==='KeyH') { e.preventDefault(); controlsHidden(!document.body.classList.contains('controls-hidden'),true); }
    });
    // Visible focus stays inside these modal surfaces and returns to the launcher.
    ['employeeListModal','resultsListModal'].forEach(function (id) { $(id).addEventListener('cancel-dialog',function () { Workflow.closeModal($(id)); }); });
    $('backupBtn').onclick=async function () {
      try {
        ensureIdle(); Workflow.busy=true; this.disabled=true; $('backupStatus').textContent='Đang đóng gói dữ liệu và media…';
        var snapshot=await Storage.snapshot();
        if (snapshot.settings.some(function (s) { return s.key==='pendingDraw'; })) throw new Error('Có lượt quay chưa hoàn tất.');
        var data=await EventBackup.encode(snapshot);
        EventBackup.download(new Blob([JSON.stringify(data)],{type:'application/json'}),EventBackup.filename('Sao_luu','.json'));
        $('backupStatus').textContent='Đã tạo file sao lưu đầy đủ. Kiểm tra file trong thư mục tải xuống.';
      } catch (error) { $('backupStatus').textContent='Chưa sao lưu: '+error.message; }
      finally { Workflow.busy=false; this.disabled=false; }
    };
    $('restoreBtn').onclick=function () { try { ensureIdle(); $('restoreInput').click(); } catch (error) { showToast(error.message); } };
    $('restoreInput').onchange=async function () {
      var file=this.files[0]; this.value=''; if (!file) return;
      try {
        ensureIdle(); Workflow.busy=true; $('restoreBtn').disabled=true;
        if (file.size>150*1024*1024) throw new Error('File sao lưu vượt quá 150MB.');
        var data=EventBackup.decode(JSON.parse(await file.text()));
        var choice=await Workflow.choose({title:'Khôi phục sự kiện',message:data.employees.length+' nhân viên · '+data.prizes.length+' giải · '+data.winners.length+' kết quả · '+data.media.length+' file media.\nDữ liệu hiện tại sẽ được thay thế. Hãy hủy và sao lưu trước nếu cần giữ lại.',choices:[{label:'Hủy',value:null},{label:'Thay thế và khôi phục',value:'restore',primary:true}]});
        if (choice!=='restore') { $('backupStatus').textContent='Đã hủy khôi phục. Không thay đổi dữ liệu.'; return; }
        await Storage.replaceSnapshot(data);
        $('backupStatus').textContent='Khôi phục thành công. Đang tải lại sự kiện…';
        Workflow.busy=false; // data is committed: do not trigger the "leave page?" prompt
        location.reload();
      } catch (error) { $('backupStatus').textContent='Không khôi phục: '+error.message; }
      finally { Workflow.busy=false; $('restoreBtn').disabled=false; }
    };
    window.addEventListener('beforeunload',function (e) { if (global.isDrawing() || AppState.pendingDraw || Workflow.busy) { e.preventDefault(); e.returnValue=''; } });
    window.addEventListener('unhandledrejection',function (e) { showToast('Không thể hoàn tất: '+(e.reason && e.reason.message || 'Vui lòng thử lại.')); });
  });
})(window);
