/* DOM integration tests; no browser, network, real user data or visual assertions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('../.test-runtime/node_modules/jsdom');
const { IDBFactory } = require('../.test-runtime/node_modules/fake-indexeddb');
const root = path.resolve(__dirname, '..');
const delay = () => new Promise(resolve => setTimeout(resolve, 25));
let checks = 0;
function pass(message) { checks++; console.log('PASS', message); }

async function boot() {
  const dom = new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'), {url:'https://condor-test.invalid/',runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window;
  await new Promise(resolve => w.addEventListener('load', resolve, {once:true}));
  w.indexedDB = new IDBFactory(); w.structuredClone = structuredClone;
  // fake-indexeddb uses Node structuredClone, so media must be native Blobs.
  w.Blob = Blob;
  w.FileReader = class { readAsDataURL(blob) { blob.arrayBuffer().then(buffer => { this.result='data:'+blob.type+';base64,'+Buffer.from(buffer).toString('base64'); this.onload(); },()=>this.onerror()); } };
  w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  w.requestAnimationFrame = () => 1; w.cancelAnimationFrame = () => {};
  w.HTMLCanvasElement.prototype.getContext = () => ({setTransform(){},clearRect(){}});
  w.HTMLMediaElement.prototype.play = () => Promise.resolve(); w.HTMLMediaElement.prototype.pause = () => {}; w.HTMLMediaElement.prototype.load = () => {};
  w.HTMLElement.prototype.animate = () => ({cancel(){}});
  // jsdom has no layout; provide only visibility for focus-management tests.
  w.HTMLElement.prototype.getClientRects = function () { return this.closest('.hidden') ? [] : [{width:100,height:30}]; };
  w.matchMedia = () => ({matches:false,addEventListener(){}});
  w.confirm = () => true; w.scrollTo = () => {};
  for (const script of w.document.querySelectorAll('script[src]')) w.eval(fs.readFileSync(path.join(root,script.getAttribute('src')),'utf8'));
  await w.AppState.ready;
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await delay();
  w.document.body.classList.add('reduce-motion');
  w.document.getElementById('unlockAudioOverlay').classList.add('hidden');
  return dom;
}
async function main() {
  const dom = await boot(), w = dom.window, $ = id => w.document.getElementById(id), state = w.AppState;
  try {
    assert.match($('readinessStats').textContent,/Nhân viên/); pass('Checklist boots with empty data');
    assert.equal($('readinessTitle').textContent,'Chưa sẵn sàng chạy chương trình');
    await state.replaceEmployees([{id:'001',name:'Nguyễn An',department:'QA',isWinner:false},{id:'002',name:'Trần Bình',department:'HR',isWinner:false},{id:'003',name:'Lê Chi',department:'IT',isWinner:false}]);
    await state.addPrize({id:'p1',nameVN:'Giải đặc biệt',description:'Tivi 55 inch',quantity:1});
    await state.addPrize({id:'p2',nameVN:'Giải may mắn',description:'Quà lưu niệm',quantity:2});
    state.setCurrentPrize('p1'); w.setView('live');
    assert.equal($('prizePrevBtn').disabled,true); assert.equal($('prizeNextBtn').disabled,false); pass('Prize navigation respects boundaries');

    const commit = w.Storage.commitWinner;
    w.Storage.commitWinner = async () => { throw new Error('simulated disk error'); };
    await w.runDraw();
    const pendingId = state.pendingDraw.id, pendingEmployee = state.pendingDraw.employee.id;
    assert.equal(state.winners.length,0); assert.equal(w.isDrawing(),false);
    assert.ok(await w.Storage.get('settings','pendingDraw')); assert.ok($('retryDrawBtn'));
    assert.equal($('prizeNextBtn').disabled,true); state.setCurrentPrize('p2'); assert.equal(state.currentPrizeId,'p1');
    pass('Save failure keeps pending identity durable, unlocks retry and blocks prize changes');
    // Simulate state reload: init must restore the exact candidate, not choose again.
    state.pendingDraw=null; await state.init();
    assert.equal(state.pendingDraw.id,pendingId); assert.equal(state.pendingDraw.employee.id,pendingEmployee); pass('Reload restores the same pending draw');
    w.Storage.commitWinner = commit;
    await w.runDraw();
    assert.equal(state.winners.length,1); assert.equal(state.winners[0].id,pendingId); assert.equal(state.winners[0].employeeId,pendingEmployee);
    assert.equal(state.pendingDraw,null); assert.equal(await w.Storage.get('settings','pendingDraw'),undefined);
    assert.equal((await w.Storage.get('employees',pendingEmployee)).isWinner,true);
    assert.equal(w.Lottery.getEligibleEmployees(state.employees).length,2);
    assert.match($('drawStage').textContent,/Giải đặc biệt/); assert.match($('drawStage').textContent,/Đã lưu kết quả/);
    pass('Retry commits once before reveal and updates eligibility in memory and IndexedDB');
    const originalWinner = state.winners[0];
    await w.Storage.commitWinner({...originalWinner});
    assert.equal((await w.Storage.getAll('winners')).length,1); pass('Same draw ID is idempotent');
    await assert.rejects(w.Storage.commitWinner({...originalWinner,id:'duplicate',prizeId:'p2'}));
    assert.equal((await w.Storage.getAll('winners')).length,1); pass('Atomic winner commit rejects duplicate employee across prizes');
    await assert.rejects(w.Storage.atomic(['employees'], t => { t.objectStore('employees').clear(); throw new Error('rollback'); }));
    assert.equal((await w.Storage.getAll('employees')).length,3); pass('Transaction abort rolls back all mutations');

    // Modal cancellation must leave the yield button usable for a later attempt.
    const choose = w.Workflow.choose;
    w.Workflow.choose = async () => null; $('yieldPrizeBtn').click(); await delay();
    assert.equal(state.winners[0].status,'won');
    w.Workflow.choose = async () => 'yield'; $('yieldPrizeBtn').click(); await delay();
    assert.equal(state.winners[0].status,'yielded'); assert.equal(state.getPrizeRemaining(state.prizes[0]),1);
    assert.equal((await w.Storage.get('employees',pendingEmployee)).isWinner,true);
    pass('Yield works after cancel, reopens slot and keeps employee excluded');
    w.Workflow.choose = choose;
    await state.replaceEmployees(state.employees.map(e => ({...e,isWinner:false})));
    assert.equal(state.employees.find(e=>e.id===pendingEmployee).isWinner,true); pass('Reimport reconciles winner/yield history by employee ID');

    $('revealCloseBtn').click();
    w.AudioSystem.setBackgroundMusic(new w.Blob(['music'],{type:'audio/mpeg'}));
    w.AudioSystem.setVolume(.2); assert.equal(w.document.querySelector('audio:last-of-type') !== null,true);
    const music = [...w.document.querySelectorAll('body > audio')][0];
    assert.equal(music.volume,.2); w.AudioSystem.setVolume(0); assert.equal(music.volume,0);
    w.AudioSystem.setMuted(true); assert.equal(music.muted,true); pass('Uploaded music follows volume including zero and mute');

    for (const kind of ['countdown','victory']) {
      const all = w.DRAW_SOUNDS[kind].map(s => s.id), dealt = Array.from({length:200}, () => w.AudioSystem.dealCue(kind));
      assert.equal(new Set(all).size,5);
      assert.equal(JSON.parse(w.localStorage.getItem('lucky-draw-sound-decks')).last[kind],dealt[199]);
      for (let i = 0; i < 200; i += 5) assert.equal(new Set(dealt.slice(i,i+5)).size,5);
      for (let i = 1; i < 200; i++) assert.notEqual(dealt[i],dealt[i-1]);
      assert.equal(w.AudioSystem.dealCue(kind, id => id === all[2]),all[2]); assert.equal(w.AudioSystem.dealCue(kind, () => false),null);
    }
    pass('Every five draws use five different sounds, never the same twice in a row');

    const countBefore = state.winners.length;
    $('muteToggle').focus(); $('muteToggle').dispatchEvent(new w.KeyboardEvent('keydown',{code:'Enter',key:'Enter',bubbles:true})); await delay();
    assert.equal(state.winners.length,countBefore); assert.equal(w.isDrawing(),false); pass('Enter on focused control cannot trigger a draw');

    $('viewEmployeeListBtn').focus(); w.openEmployeeModal();
    assert.equal($('employeeListModal').getAttribute('aria-modal'),'true');
    $('employeeListModal').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));
    assert.equal($('employeeListModal').classList.contains('hidden'),true); assert.equal(w.document.activeElement.id,'viewEmployeeListBtn'); pass('Modal Escape closes and returns focus');

    let rows,filename;
    w.XLSXLite.downloadWorkbook = (r,f) => { rows=r; filename=f; };
    w.ExportExcel.exportWinnersToExcel(state.winners,{p1:{description:'Changed description'}});
    assert.equal(rows[0][3],'Chi tiết giải'); assert.equal(rows[1][3],'Tivi 55 inch'); assert.match(filename,/\.xlsx$/); assert.ok(!filename.includes('Lucky_Draw_Result_2027'));
    pass('Export preserves prize snapshot and uses event/date filename');

    // Real XLSX parser used for import preview; cancel must perform no mutation.
    const originalImport = w.ExcelImport.importEmployeesFromFile;
    w.ExcelImport.importEmployeesFromFile = async () => ({employees:[{id:'999',name:'Test preview',department:'QA',isWinner:false}],errors:[],warnings:[]});
    w.Workflow.choose=async options=>{assert.equal(options.choices.length,3); assert.equal(options.rows[0][0],'999'); return null;};
    Object.defineProperty($('adminImportInput'),'files',{configurable:true,value:[{name:'test.xlsx'}]});
    $('adminImportInput').dispatchEvent(new w.Event('change')); await delay();
    assert.equal(state.employees.length,3); pass('Employee import previews rows with explicit three-way choice; cancel is inert');
    w.ExcelImport.importEmployeesFromFile=originalImport; w.Workflow.choose=choose;

    const bytes = [0,1,2,250,255];
    await w.Storage.put('media',{key:'logo',blob:new w.Blob([new Uint8Array(bytes)],{type:'image/png'})});
    await state.saveSettings({titleVN:'Sự kiện thử nghiệm'});
    const snapshot=await w.Storage.snapshot();
    const encoded=await w.EventBackup.encode(snapshot), decoded=w.EventBackup.decode(JSON.parse(JSON.stringify(encoded)));
    assert.equal(encoded.stores.media[0].base64,w.btoa(String.fromCharCode(...bytes))); assert.equal(decoded.media[0].blob.size,5);
    assert.equal(decoded.winners[0].prizeDescription,'Tivi 55 inch');
    await w.Storage.replaceSnapshot(decoded);
    assert.equal((await w.Storage.getAll('employees')).length,3); assert.equal((await w.Storage.get('media','logo')).blob.size,5);
    pass('Full backup round-trip preserves event, winner history and exact media bytes');
    // Files saved by older versions carry fields and media this version no longer has.
    const older=JSON.parse(JSON.stringify(encoded)), oldEvent=older.stores.settings.find(r=>r.key==='event');
    Object.assign(oldEvent.value,{companyName:'Công ty cũ',subtitleJP:'旧',googleClientId:'x',googleApiKey:'y'});
    older.stores.settings=older.stores.settings.filter(r=>r.key!=='liveBackground').concat({key:'liveBackground',value:{fitMode:'contain',posX:0,posY:100,overlayDark:60,overlayRed:8,overlayGold:0,vignette:45}});
    await w.Storage.replaceSnapshot(w.EventBackup.decode(older)); await state.init(); w.setView('live');
    assert.deepEqual(Object.keys(state.settings).sort(),['subtitleVN','titleJP','titleVN']); assert.equal(state.settings.titleVN,'Sự kiện thử nghiệm');
    assert.equal($('liveDrawView').textContent.includes('Công ty cũ'),false); assert.equal($('liveBgImage').style.backgroundSize,'cover'); assert.equal($('backgroundPreset').value,'light');
    for (const id of ['adminLogoInput','adminCompanyName','adminSubtitleJP','displayModeOperator','ipadModePrompt','operatorMenu','adminBgPosX','adminGoogleClientId','adminImportDriveBtn']) assert.equal($(id),null,id);
    pass('Backups from older versions still restore; removed settings no longer reach the stage');
    const bad=JSON.parse(JSON.stringify(encoded)); bad.version=99;
    assert.throws(()=>w.EventBackup.decode(bad));
    bad.version=1; bad.stores.prizes[0].quantity=-1; assert.throws(()=>w.EventBackup.decode(bad));
    assert.equal((await w.Storage.getAll('employees')).length,3); pass('Malformed or unsupported backup rejected before any data mutation');

    // Hold a commit open to exercise controls while the actual draw lock is active.
    $('revealCloseBtn')?.click(); state.setCurrentPrize('p2');
    let release, saving;
    const reachedSaving = new Promise(resolve => { saving=resolve; });
    w.Storage.commitWinner = async winner => { saving(); await new Promise(resolve=>{release=resolve;}); return commit.call(w.Storage,winner); };
    const draw = w.runDraw(); await reachedSaving;
    assert.equal(w.isDrawing(),true); assert.equal($('prizePrevBtn').disabled,true);
    assert.equal($('drawButtonMain').textContent.includes('Đang lưu'),true);
    state.setCurrentPrize('p1'); assert.equal(state.currentPrizeId,'p2');
    await w.runDraw(); assert.equal(state.winners.length,1);
    release(); await draw; w.Storage.commitWinner=commit;
    assert.equal(state.winners.length,2); pass('Saving state synchronizes buttons and blocks concurrent draw/navigation');
    $('revealCloseBtn').click();
    await w.runDraw();
    assert.equal(state.winners.length,3); assert.equal(new Set(state.winners.map(w=>w.employeeId)).size,3);
    assert.equal($('drawButtonMain').disabled,true); assert.match($('drawButtonMain').textContent,/Đã trao đủ/);
    pass('Multiple draws fill quantity exactly with no repeat, including yielded employee exclusion');
    $('revealCloseBtn').click();
    w.setView('admin'); let checklistCalls=0;
    w.Workflow.choose=async()=>{checklistCalls++;return null;}; $('goLiveBtn').click(); await delay();
    assert.equal(checklistCalls,1); assert.equal(w.document.body.classList.contains('mode-admin'),true); pass('Start Live checklist cancellation stays in preparation view');
    w.Workflow.choose=choose;
    w.setView('live'); $('hideControlsBtn').click(); assert.equal(w.document.body.classList.contains('controls-hidden'),true);
    $('showControlsBtn').click(); assert.equal(w.document.body.classList.contains('controls-hidden'),false); pass('Presentation controls can be hidden and shown again');
    const labels=w.document.querySelectorAll('#wheelOpacitySlider[aria-label], #wheelZoomSlider[aria-label], #volumeSlider[aria-label]');
    assert.equal(labels.length,3); pass('Presentation sliders have accessible names');

    // Pre-event fixes: large media backups, conflicting draws, late yield, stray keys.
    const large=JSON.parse(JSON.stringify(encoded)); large.stores.media[0].base64='A'.repeat(8*1024*1024);
    assert.equal(w.EventBackup.decode(large).media[0].blob.size,6*1024*1024);
    for (const broken of ['AAA','AA=A','A===','AA*A']) { large.stores.media[0].base64=broken; assert.throws(()=>w.EventBackup.decode(large)); }
    pass('Backup accepts media above 3MB and still rejects malformed base64');

    const winnersBefore=state.winners.length, taken=state.employees.find(e=>e.isWinner);
    state.pendingDraw={id:'stale',employee:{...taken},prize:{...state.prizes[0]}};
    await w.Storage.put('settings',{key:'pendingDraw',value:state.pendingDraw});
    await w.runDraw(); assert.ok($('discardDrawBtn')); assert.equal($('retryDrawBtn'),null);
    $('discardDrawBtn').click(); await delay();
    assert.equal(state.pendingDraw,null); assert.equal(await w.Storage.get('settings','pendingDraw'),undefined); assert.equal(state.winners.length,winnersBefore);
    pass('A draw that can never be saved can be discarded without touching saved results');

    w.setView('admin'); const won=state.winners.find(x=>x.status==='won');
    w.Workflow.choose=async()=>'yield'; w.document.querySelector('[data-yield-id="'+won.id+'"]').click(); await delay(); w.Workflow.choose=choose;
    assert.equal(won.status,'yielded'); assert.equal(w.document.querySelector('[data-yield-id="'+won.id+'"]'),null);
    pass('A prize can be yielded from Admin results after the reveal was closed');

    await state.replaceEmployees(state.employees.concat({id:'004',name:'Phạm Dung',department:'QA',isWinner:false}));
    state.setCurrentPrize('p2'); w.setView('live'); await w.runDraw();
    const revealed=state.winners.length; assert.ok($('revealCloseBtn')); assert.equal(w.document.activeElement.className,'stage-reveal');
    for (const code of ['Space','Enter','Escape']) w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{code,key:code,bubbles:true,cancelable:true}));
    await delay(); assert.ok($('revealCloseBtn')); assert.equal(state.winners.length,revealed); $('revealCloseBtn').click();
    pass('Stray keys right after the reveal neither hide the winner nor start a draw');

    await state.resetAllResults();
    assert.equal(state.winners.length,0); assert.ok(state.employees.every(e=>!e.isWinner)); pass('Reset results retains roster and clears eligibility flags');

    const type = (id,text) => { $(id).value = text; $(id).dispatchEvent(new w.Event('input',{bubbles:true})); };
    const send = async id => { $(id).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await delay(); await delay(); };
    w.setView('admin'); w.document.activeElement.blur();
    type('adminTitleVN','TÊN CHƯA LƯU');
    type('adminPrizeNameVN','Giải thêm'); $('adminPrizeQuantity').value = 1; await send('adminPrizeForm');
    assert.ok(state.prizes.some(p=>p.nameVN==='Giải thêm')); assert.equal($('adminTitleVN').value,'TÊN CHƯA LƯU');
    assert.equal($('adminSettingsDraft').classList.contains('hidden'),false);
    type('adminTitleVN','  TÊN ĐÃ LƯU '); await send('adminSettingsForm');
    assert.equal(state.settings.titleVN,'TÊN ĐÃ LƯU'); assert.equal($('adminTitleVN').value,'TÊN ĐÃ LƯU'); assert.equal($('adminSettingsDraft').classList.contains('hidden'),true);
    pass('Unsaved event text survives changes elsewhere on the page');

    const edit = () => $('adminPrizeList').querySelector('[data-action=edit]').click();
    edit(); type('adminPrizeNameVN','Tên sửa dở'); assert.equal($('adminPrizeSubmitBtn').textContent,'Cập nhật giải');
    await state.replacePrizes([{nameVN:'Giải mới',description:'',quantity:1}]);
    assert.equal($('adminPrizeSubmitBtn').textContent,'+ Thêm giải'); assert.equal($('adminPrizeNameVN').value,''); assert.equal(state.prizes[0].nameVN,'Giải mới');
    edit(); type('adminPrizeNameVN','Giải mới sửa'); const put = w.Storage.put;
    w.Storage.put = async () => { throw new Error('simulated disk error'); }; await send('adminPrizeForm');
    assert.equal(state.prizes[0].nameVN,'Giải mới'); assert.equal($('adminPrizeNameVN').value,'Giải mới sửa');
    w.Storage.put = put; await send('adminPrizeForm'); assert.equal(state.prizes[0].nameVN,'Giải mới sửa'); pass('Editing a prize that was replaced resets the form; a failed save keeps what was typed');

    const title = () => $('readinessTitle').textContent; assert.equal(title(),'Sẵn sàng chạy chương trình');
    await state.updatePrize({...state.prizes[0],quantity:99}); assert.equal(title(),'Cần kiểm tra lại trước khi chạy');
    await state.updatePrize({...state.prizes[0],quantity:1}); state.setCurrentPrize(state.prizes[0].id); w.setView('live'); await w.runDraw(); assert.equal(title(),'Đã trao hết giải');
    await state.clearEmployees(); assert.equal(title(),'Chưa sẵn sàng chạy chương trình'); pass('The checklist heading follows the data');

    // Preparation page: one section at a time, view-only preview, deleting from the edit form.
    await state.resetAllResults();
    await state.replaceEmployees(['001','002','003'].map(id=>({id,name:'Người '+id,department:'QA',isWinner:false})));
    await state.replacePrizes([{id:'a',nameVN:'Giải A',description:'Quà A',quantity:1},{id:'b',nameVN:'Giải B',description:'Quà B',quantity:1}]);
    w.setView('admin');
    const open = () => [...w.document.querySelectorAll('.a-panel')].filter(p=>!p.hidden).map(p=>p.id).join();
    for (const link of w.document.querySelectorAll('.a-nav a')) {
      w.location.hash = link.hash; await delay();
      assert.equal('#'+open(),link.hash); assert.equal(w.document.querySelectorAll('.a-nav a[aria-current=page]').length,1); assert.equal(link.getAttribute('aria-current'),'page');
    }
    pass('Every menu item opens exactly its own section');

    state.setCurrentPrize('b'); $('previewLiveBtn').click();
    assert.equal(w.document.body.classList.contains('mode-live'),true); assert.match($('drawButtonMain').textContent,/Thoát xem thử/); assert.equal($('drawButtonMain').disabled,false);
    state.setCurrentPrize('a'); await w.runDraw(); $('drawButton').click(); await delay();
    w.document.activeElement.blur(); w.document.dispatchEvent(new w.KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true,cancelable:true})); await delay();
    assert.equal(w.isDrawing(),false); assert.equal(state.pendingDraw,null); assert.equal((await w.Storage.getAll('winners')).length,0); assert.equal(await w.Storage.get('settings','pendingDraw'),undefined);
    $('drawButtonMain').click(); assert.equal(w.document.body.classList.contains('mode-admin'),true); assert.equal(state.currentPrizeId,'b'); assert.equal(open(),'readinessSection');
    state.pendingDraw = {id:'x',employee:{...state.employees[0]},prize:{...state.prizes[0]}}; $('previewLiveBtn').click();
    assert.equal(w.document.body.classList.contains('mode-admin'),true); state.pendingDraw = null;
    pass('Preview never draws or saves, puts the chosen prize back and waits for an unfinished draw');

    w.setView('live'); await w.runDraw(); assert.equal(state.winners.length,1); $('revealCloseBtn').click(); w.setView('admin');
    assert.match($('overviewWinners').textContent,new RegExp(state.winners[0].employeeName)); assert.match($('overviewPrize').textContent,/Giải B/); assert.match($('overviewPrize').textContent,/Đã trao 1\/1/); assert.equal($('navResultsCount').textContent,'1');
    pass('A real draw still works after a preview and shows up on the overview');

    assert.equal($('adminPrizeDanger').classList.contains('hidden'),true); edit(); assert.match($('adminPrizeDeleteBtn').textContent,/Xóa Giải A/);
    w.confirm = () => false; $('adminPrizeDeleteBtn').click(); await delay(); assert.equal(state.prizes.length,2);
    w.confirm = () => true; $('adminPrizeDeleteBtn').click(); await delay(); await delay();
    assert.equal(state.prizes.map(p=>p.id).join(),'b'); assert.equal($('adminPrizeSubmitBtn').textContent,'+ Thêm giải'); assert.equal($('adminPrizeDanger').classList.contains('hidden'),true); assert.equal(state.winners.length,1);
    pass('A prize is deleted from its edit form, only after confirmation');

    type('adminEmployeeSearch','002'); assert.equal($('adminEmployeeCount').textContent,'Tìm thấy 1/3'); assert.match($('adminClearEmployeesBtn').textContent,/Xóa cả 3 nhân viên/);
    await state.clearEmployees(); w.setView('live'); $('drawButtonMain').click(); assert.equal(open(),'employeeSetup'); pass('Searching never narrows "delete all"; the stage without staff leads to the staff section');
    console.log('\n'+checks+' integration checks passed. Visual/browser/device QA remains separate.');
  } finally { dom.window.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
