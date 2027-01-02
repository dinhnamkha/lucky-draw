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

async function boot(locks) {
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
  if (locks) Object.defineProperty(w.navigator,'locks',{value:locks});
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
    await w.Storage.put('settings',{key:'pendingDraw',value:{id:'duplicate'}});
    await assert.rejects(w.Storage.commitWinner({...originalWinner,id:'duplicate',prizeId:'p2'}),/đã có kết quả/);
    await w.Storage.delete('settings','pendingDraw');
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

    {
    // Faults found in the acceptance test of 28/12/2026.
    const press = async (id,ms=1) => { $(id).click(); for (let i=0;i<ms;i++) await delay(); };
    const toast = () => $('toast').textContent;
    const answer = async (value,work) => { const old=w.Workflow.choose; let asked; w.Workflow.choose=async o=>{asked=o;return value;}; try { await work(); for (let i=0;i<4;i++) await delay(); } finally { w.Workflow.choose=old; } return asked; };
    const pick = async (id,file) => { Object.defineProperty($(id),'files',{configurable:true,value:[file]}); $(id).dispatchEvent(new w.Event('change')); for (let i=0;i<4;i++) await delay(); };
    const book = (rows,name='a.xlsx') => { const bytes=w.XLSXLite.write(rows,'Thu'); return {name,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)}; };
    const styled = (cells,format) => { // same file, codes typed as numbers with a cell format
      const zip=w.XLSXLite._internal, enc=new TextEncoder();
      const entries=[['xl/workbook.xml','<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>'],['xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
        ['xl/styles.xml','<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="'+format+'"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>'],
        ['xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1">'+['MNV','Họ và tên','Bộ phận'].map((t,i)=>'<c r="'+'ABC'[i]+'1" t="inlineStr"><is><t>'+t+'</t></is></c>').join('')+'</row>'+cells.map((c,i)=>'<row r="'+(i+2)+'"><c r="A'+(i+2)+'" s="1"><v>'+c[0]+'</v></c><c r="B'+(i+2)+'" t="inlineStr"><is><t>'+c[1]+'</t></is></c></row>').join('')+'</sheetData></worksheet>']];
      const bytes=zip.writeZip(entries.map(([name,xml])=>({name,data:enc.encode(xml)}))); return {name:'b.xlsx',arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
    };
    const ids = async file => (await w.ExcelImport.importEmployeesFromFile(file)).employees.map(e=>e.id).join();
    w.setView('admin'); w.confirm = () => true;
    await state.resetEverything();

    assert.equal(await ids(styled([[7,'An'],[12345,'Bình']],'0000')),'0007,12345'); assert.equal(await ids(styled([[7,'An']],'&quot;NV&quot;000')),'NV007'); assert.equal(await ids(styled([[7,'An']],'#,##0')),'7');
    const special = await w.ExcelImport.importEmployeesFromFile(book([['MNV','Họ và tên','Bộ phận'],['constructor','A','X'],['toString','B','X'],['__proto__','C','X'],['0007','D','X'],['7','d','X'],['07','E','X']]));
    assert.equal(special.employees.map(e=>e.id).join(),'constructor,toString,__proto__,0007,07'); assert.equal(special.warnings.length,1); assert.equal(special.notes.length,1);
    pass('Codes are read as Excel shows them; odd codes are kept, one person written twice is not');

    const turn = async () => { w.setView('live'); await w.runDraw(); const last=state.winners.at(-1); return last; };
    await state.replaceEmployees([{id:'0007',name:'Người Thử',department:'A',isWinner:false}]); await state.addPrize({id:'q',nameVN:'Quà',description:'Quà thử',quantity:3}); state.setCurrentPrize('q');
    await turn(); assert.equal(state.winners.length,1); $('revealCloseBtn').click(); w.setView('admin');
    await state.replaceEmployees([{id:'7',name:'người  thử',department:'A',isWinner:false},{id:'8',name:'Người Khác',department:'A',isWinner:false}]);
    assert.equal(state.employees.map(e=>e.id+e.isWinner).join(),'7true,8false'); assert.equal(await state.appendEmployees([{id:'007',name:'Người Thử',department:'A',isWinner:false},{id:'07',name:'Tên Khác',department:'A',isWinner:false}]),1);
    assert.equal(state.employees.map(e=>e.id).join(),'7,8,07'); pass('A past winner stays one when the same code comes back without its zeros');

    for (const [text,value] of [['1',1],[' 12 ',12],['5.0',5],['1e2',100],['9999',9999],['1.9',null],['2x',null],['1.000',null],['0',null],['-2',null],['',null],['10000',null],['9007199254740993',null],['0x10',null]]) assert.equal(w.Lottery.parseQuantity(text),value,text);
    const quantities = await w.ExcelImport.importPrizesFromFile(book([['Tên giải','Số lượng'],['A','1.9'],['B','2x'],['C','3']])); assert.equal(quantities.prizes.map(p=>p.nameVN+p.quantity).join(),'C3'); assert.match(quantities.warnings.join(),/"A" bị bỏ qua vì số lượng "1.9"/);
    w.location.hash='#prizeSetup'; await delay(); const before = state.prizes.length; type('adminPrizeNameVN','Lớn'); $('adminPrizeQuantity').value='10000'; $('adminPrizeForm').dispatchEvent(new w.Event('submit',{cancelable:true})); await delay(); assert.equal(state.prizes.length,before); assert.match(toast(),/1 đến 9999/);
    await pick('adminPrizeImportInput',book([['Tên giải','Số lượng'],['A','1.9']])); assert.match($('adminPrizeImportSummary').textContent,/"A" bị bỏ qua/);
    pass('Quantities are whole numbers from 1 to 9999, in the form and in Excel, never cut or rounded');

    // Deleted prize: no promise of a new draw.
    await state.replacePrizes([{id:'z',nameVN:'Giải khác',description:'',quantity:1}]);
    const asked = await answer('yield',()=>w.document.querySelector('[data-yield-id]').click());
    assert.match(asked.message,/không quay bù được/); assert.match(toast(),/không có suất để quay bù/); assert.equal(state.winners[0].status,'yielded'); pass('Giving up a deleted prize says it cannot be drawn again');

    // Result card after "Nhường giải", and what its main button promises.
    await state.resetAllResults(); await state.replaceEmployees(['1','2','3','4'].map(id=>({id,name:'Người '+id,department:'A',isWinner:false}))); await state.replacePrizes([{id:'m',nameVN:'M',description:'',quantity:2},{id:'n',nameVN:'N',description:'',quantity:1}]);
    state.setCurrentPrize('m'); await turn(); assert.equal($('continueDrawBtn').textContent,'Quay tiếp'); assert.match($('drawStage').textContent,/đã trao 1\/2 suất/);
    await answer('yield',()=>$('yieldPrizeBtn').click()); assert.match($('drawStage').textContent,/Đã nhường giải, đã trao 0\/2 suất/); assert.equal($('continueDrawBtn').textContent,'Quay lại cho giải này');
    $('revealCloseBtn').click(); await turn(); $('revealCloseBtn').click(); await turn(); assert.equal($('continueDrawBtn').textContent,'Chuyển giải tiếp theo'); $('continueDrawBtn').click(); assert.equal(state.currentPrizeId,'n');
    await turn(); assert.equal($('continueDrawBtn').textContent,'Xem tổng kết'); $('continueDrawBtn').click(); assert.equal(w.isDrawing(),false); assert.ok($('finale')); $('finaleCloseBtn').click(); assert.equal($('finale'),null);
    await state.addPrize({id:'o',nameVN:'O',description:'',quantity:9}); assert.equal(w.Lottery.getEligibleEmployees(state.employees).length,0); pass('The result card counts a given-up prize and its button only offers what is possible');

    // Order on screen follows what is saved, also when the disk refuses without an error event.
    const atomic = w.Storage.atomic, order = () => state.prizes.map(p=>p.id).join(); w.Storage.atomic = async () => { throw new Error('đầy bộ nhớ'); };
    w.setView('admin'); w.document.querySelector('#adminPrizeList [data-action=down]').click(); await delay(); assert.equal(order(),'m,n,o'); assert.match(toast(),/Chưa đổi được thứ tự: đầy bộ nhớ/);
    await press('adminClearEmployeesBtn'); assert.match(toast(),/Chưa xóa được/); assert.equal(state.employees.length,4); w.Storage.atomic = atomic;
    w.document.querySelector('#adminPrizeList [data-action=down]').click(); await delay(); assert.equal(order(),'n,m,o'); assert.equal((await w.Storage.getAll('prizes')).sort((a,b)=>a.order-b.order).map(p=>p.id).join(),'n,m,o'); pass('A failed save changes nothing on screen and is reported');

    // An open draw blocks deleting before anything is confirmed.
    state.pendingDraw={id:'open',employee:{...state.employees[0]},prize:{...state.prizes[0]}}; let confirms=0; w.confirm=()=>{confirms++;return true;};
    for (const id of ['adminClearEmployeesBtn','adminResetResultsBtn','adminResetAllBtn']) { await press(id); assert.match(toast(),/lượt quay chưa lưu xong/); } assert.equal(confirms,0); state.pendingDraw=null; w.confirm=()=>true; pass('Delete buttons explain an open draw instead of asking first');

    // Two tabs. The set-aside one neither saves nor keeps an old picture.
    await state.resetAllResults(); state.setCurrentPrize('m'); w.setView('live'); const spin=w.runDraw; const put=w.Storage.put;
    w.Storage.put = async function (name,row) { await put.call(w.Storage,name,row); if (row.key==='pendingDraw') w.Workflow.inactive=true; };
    await spin(); w.Storage.put=put; assert.equal((await w.Storage.getAll('winners')).length,0); assert.ok(await w.Storage.get('settings','pendingDraw')); assert.throws(()=>state.assertMutable(),/tab khác/);
    const stale=(await w.Storage.get('settings','pendingDraw')).value; await w.Storage.delete('settings','pendingDraw'); // the other tab saved it, then deleted all results
    w.Workflow.inactive=false; await w.runDraw(); assert.equal((await w.Storage.getAll('winners')).length,0,'a finished turn must not come back'); assert.ok($('discardDrawBtn'));
    await w.Storage.put('settings',{key:'pendingDraw',value:{...stale,id:'other'}}); await w.Storage.clearPendingDraw(stale.id); assert.equal((await w.Storage.get('settings','pendingDraw')).value.id,'other'); await w.Storage.delete('settings','pendingDraw');
    await state.resume(); assert.equal($('drawStage').innerHTML,''); assert.equal(state.pendingDraw,null); assert.equal($('drawButtonMain').disabled,false); assert.equal(w.document.body.classList.contains('mode-live'),true);
    await w.runDraw(); await state.yieldPrize(state.winners[0].id); $('revealCloseBtn').click(); state.pendingDraw={...stale,id:state.winners[0].id}; state.pendingStored=true; await w.runDraw(); assert.equal($('drawStage').innerHTML,''); assert.match(toast(),/đã nhường giải ở tab khác/); state.pendingDraw=null;
    await state.saveSettings({titleVN:'TÊN CŨ'}); await state.saveBackgroundImage(new w.Blob(['x'],{type:'image/png'})); await w.Storage.clearAll(); w.setView('admin'); await state.resume();
    assert.equal(state.settings.titleVN,'TẾT SUM VẦY 2027'); assert.equal(state.backgroundUrl,null); assert.equal(state.employees.length,0); assert.equal($('adminTitleVN').value,'TẾT SUM VẦY 2027'); pass('A tab that was set aside saves nothing and comes back with fresh data');

    // First save of a turn fails: the retry announces the same person.
    await state.replaceEmployees(['1','2','3'].map(id=>({id,name:'Người '+id,department:'A',isWinner:false}))); await state.replacePrizes([{id:'m',nameVN:'M',description:'',quantity:2}]); state.setCurrentPrize('m'); w.setView('live');
    w.Storage.put=async()=>{throw new Error('đầy bộ nhớ');}; await w.runDraw(); const same=state.pendingDraw.employee.id; w.Storage.put=put; await w.runDraw(); assert.equal(state.winners.length,1); assert.equal(state.winners[0].employeeId,same); $('revealCloseBtn').click(); w.setView('admin'); pass('A turn whose very first save failed is retried with the same person');

    // Music and remembered levels.
    const canPlay=w.AudioSystem.canPlay; const song=(name,size,type='audio/mpeg')=>Object.assign(new w.Blob([new Uint8Array(size)],{type}),{name});
    await pick('adminAudioInput_background',song('to.wav',15*1024*1024+1)); assert.equal(state.audioMeta.background,false); assert.match(toast(),/tối đa 15 MB/);
    w.AudioSystem.canPlay=async()=>false; await pick('adminAudioInput_background',song('hong.mp3',9)); assert.equal(state.audioMeta.background,false); assert.match(toast(),/không phát được/);
    w.AudioSystem.canPlay=async()=>true; await pick('adminAudioInput_background',song('tot.mp3',9)); assert.equal(state.audioMeta.background,true); w.AudioSystem.canPlay=canPlay; pass('Music that is too big or cannot be played is refused, the current one stays');
    w.AudioSystem.setVolume(.25); w.AudioSystem.setMuted(true); $('wheelOpacitySlider').value='60'; $('wheelOpacitySlider').dispatchEvent(new w.Event('input')); $('wheelZoomSlider').value='75'; $('wheelZoomSlider').dispatchEvent(new w.Event('input'));
    assert.deepEqual(JSON.parse(w.localStorage.getItem('condor-sound')),{muted:true,volume:.25}); assert.equal(w.localStorage.getItem('condor-wheelOpacitySlider'),'60'); assert.equal(w.localStorage.getItem('condor-wheelZoomSlider'),'75'); pass('Volume, mute and both wheel settings are remembered on the device');

    // One person, one result, however the code is written.
    const person = (id,name) => ({id,name,department:'A',isWinner:false}), sheet = rows => book([['MNV','Họ và tên','Bộ phận'],...rows.map(r=>[...r,'X'])]);
    assert.equal(await ids(sheet([['7','An'],['07','Bình'],['007','Bình']])),'7,07'); assert.equal(await ids(sheet([['NV-007','Nguyễn Đức An'],['nv 7','NGUYEN DUC  AN'],['NV0070','Nguyễn Đức An']])),'NV-007,NV0070'); assert.equal(await ids(styled([['7.0','An'],['1.5E1','Bình']],'0000')),'0007,0015');
    await state.resetEverything(); await state.replaceEmployees([person('0007','An')]); await state.addPrize({id:'s',nameVN:'S',description:'',quantity:3}); state.setCurrentPrize('s'); await turn(); $('revealCloseBtn').click(); w.setView('admin');
    const again = await answer('replace',()=>pick('adminImportInput',sheet([['0007','Bình'],['7','An'],['8','Chi']]))); assert.match(again.notes[0].lines.join(),/Mã "0007" đã có kết quả với tên An, nên Bình sẽ không được quay/);
    assert.equal(w.Lottery.getEligibleEmployees(state.employees).map(e=>e.name).join(),'Chi'); await state.init(); assert.equal(w.Lottery.getEligibleEmployees(state.employees).map(e=>e.name).join(),'Chi');
    await assert.rejects(async()=>{ const an={...person('7','An')}; await w.Storage.put('employees',an); await w.Storage.put('settings',{key:'pendingDraw',value:{id:'x9'}}); await w.Storage.commitWinner({id:'x9',prizeId:'s',employeeId:'7'}); },/đã có kết quả/); await w.Storage.delete('settings','pendingDraw'); await state.init();
    assert.equal(await state.appendEmployees([person('0007','Chi'),person('08','CHI'),person('9','Dũng')]),1); await state.yieldPrize(state.winners[0].id); assert.equal(state.employees.map(e=>e.id+(e.winnerStatus||'')).sort().join(),'0007yielded,7yielded,8,9');
    pass('One person gets one result, also with three spellings of a code, swapped codes or 7.0 in Excel');
    await state.replaceEmployees([person('7','An'),person('8','C'.repeat(12000))]); const kept = w.EventBackup.decode(JSON.parse(JSON.stringify(await w.EventBackup.encode(await w.Storage.snapshot())))); assert.equal(kept.employees.find(e=>e.id==='7').isWinner,true); assert.equal(kept.employees.length,2); pass('A backup with a past winner under a new code, or a very long name, can be restored');

    // Coming back to a tab: no old form, no old settings.
    w.location.hash='#prizeSetup'; await delay(); w.document.querySelector('#adminPrizeList [data-action=edit]').click(); assert.equal($('adminPrizeNameVN').value,'S'); type('adminTitleVN','Nháp cũ');
    await w.Storage.put('prizes',{...state.prizes[0],nameVN:'S mới',quantity:5}); w.localStorage.setItem('condor-sound','{"muted":false,"volume":0.9}'); w.localStorage.setItem('condor-wheelZoomSlider','90'); await state.resume();
    assert.equal($('adminPrizeNameVN').value,''); assert.match($('adminPrizeFormTitle').textContent,/Thêm giải mới/); assert.match($('adminPrizeList').textContent,/S mới/); assert.equal($('adminTitleVN').value,'TẾT SUM VẦY 2027');
    assert.equal(w.AudioSystem.isMuted(),false); assert.equal(w.AudioSystem.getVolume(),.9); assert.equal($('volumeSlider').value,'90'); assert.equal($('wheelZoomSlider').value,'90'); assert.equal($('muteToggle').classList.contains('is-muted'),false); pass('A tab that comes back drops its old form and takes the latest settings');

    {
    // Excel files as other programs and people make them.
    const X = w.XLSXLite, raw = (cells,strings,sheets) => { // cells: rows of ready-made <c> bodies
      const enc = t => new TextEncoder().encode(t), names = sheets || [['Danh sách','']];
      const xml = '<worksheet><sheetData>'+cells.map((r,i)=>'<row r="'+(i+1)+'">'+r.map((c,j)=>c.replace('<c','<c r="'+'ABCDE'[j]+(i+1)+'"')).join('')+'</row>').join('')+'</sheetData></worksheet>';
      const files = {'xl/workbook.xml':'<workbook><sheets>'+names.map(([n,state],i)=>'<sheet name="'+n+'" sheetId="'+(i+1)+'"'+(state?' state="'+state+'"':'')+' r:id="r'+(i+1)+'"/>').join('')+'</sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships>'+names.map((n,i)=>'<Relationship Id="r'+(i+1)+'" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>'};
      names.forEach((n,i)=>{ files['xl/worksheets/sheet'+(i+1)+'.xml'] = n[1] ? '<worksheet><sheetData/></worksheet>' : xml; }); if (strings) files['xl/sharedStrings.xml']='<sst>'+strings.map(t=>'<si>'+t+'</si>').join('')+'</sst>';
      const zip = X._internal.writeZip(Object.entries(files).map(([name,text])=>({name,data:enc(text)}))), bytes = Uint8Array.from(zip); return {name:'x.xlsx',bytes,arrayBuffer:async()=>bytes.buffer};
    };
    const cell = t => '<c t="inlineStr"><is><t>'+t+'</t></is></c>', bad = '<c t="e"><v>#N/A</v></c>', head = ['MNV','Họ và tên','Bộ phận'].map(cell), people = async f => w.ExcelImport.importEmployeesFromFile(f);
    let read = await people(raw([head,[bad,cell('An'),cell('A')],[cell('2'),bad,cell('A')],[cell('3'),cell('Chi'),bad]])); assert.equal(read.employees.map(e=>e.id+e.name+e.department).join(),'3ChiChưa phân loại'); assert.equal(read.warnings.length,2); assert.match(read.warnings[0],/#N\/A/); assert.equal(read.notes.length,1);
    const full = async (titles,row) => { const r = await people(raw([titles.map(cell),row.map(cell)])); return (r.employees[0]||{}).name || r.errors[0]; };
    assert.equal(await full(['MNV','Họ đệm','Tên','Bộ phận'],['1','Nguyễn Văn','Hùng','A']),'Nguyễn Văn Hùng'); assert.equal(await full(['MNV','Họ và tên','Tên','Bộ phận'],['1','Nguyễn Văn Hùng','Hùng','A']),'Nguyễn Văn Hùng'); assert.equal(await full(['MNV','Tên','Bộ phận'],['1','Hùng','A']),'Hùng'); assert.match(await full(['MNV','Họ','Bộ phận'],['1','Lê','A']),/Họ và tên/);
    const shared = i => '<c t="s"><v>'+i+'</v></c>'; read = await people(raw([head,[cell('1'),shared(0),shared(1)]],['<t>山田太郎</t><rPh sb="0" eb="2"><t>ヤマダ</t></rPh>','<t>Tổ_x000D_ 1</t>'])); assert.equal(read.employees[0].name,'山田太郎'); assert.doesNotMatch(read.employees[0].department,/_x000D_|\r/);
    assert.match((await people(raw([head,[cell('1'),shared(5),cell('A')]],['<t>a</t>']))).errors[0],/thiếu/);
    read = await people(raw([head,[cell('1'),cell('An'),cell('A')]],null,[['Nháp','hidden'],['Chính','']])); assert.equal(read.employees.length,1); assert.match(read.sheet,/"Chính".*không được đọc/);
    const broken = raw([head,[cell('1'),cell('An'),cell('A')]]), text = Buffer.from(broken.bytes), at = text.indexOf('An</t>'); assert.ok(at > 0); broken.bytes[at] ^= 1; assert.match((await people(broken)).errors[0],/không còn nguyên vẹn/);
    const out = X._internal.writeZip ? X.read(Uint8Array.from(X.write([['a\u0002b\uffff','<&"']],'T')).buffer) : null; assert.equal(out.sheets.T[0].join('|'),'a b |<&"');
    pass('Excel: failed cells, split names, reading aids, hidden sheets, damaged files and control characters');

    // Who is who.
    const L = w.Lottery; assert.notEqual(L.codeKey('1-11'),L.codeKey('11-1')); assert.equal(L.looseCode('1-11'),L.looseCode('11-1')); assert.equal(L.codeKey('NV-007'),L.codeKey('nv 7'));
    const some = [{id:'1',name:'Lê Thị Huyền'.normalize('NFD'),department:'Kế toán'},{id:'2',name:'Đỗ An',department:'Kho'}], hits = t => L.searchEmployees(some,t).map(e=>e.id).join(); assert.equal(hits('Huyền'),'1'); assert.equal(hits('huyen'),'1'); assert.equal(hits('do an'),'2'); assert.equal(hits('ke toan'),'1'); assert.equal(hits(''),'1,2');
    await state.resetEverything(); await state.replaceEmployees([person('0007','Hugn'),person('0002','Laan'),person('5','Hoaa')]); await state.addPrize({id:'q',nameVN:'Q',description:'',quantity:3}); await state.addPrize({id:'q2',nameVN:'Q2',description:'',quantity:3}); state.setCurrentPrize('q');
    w.LuckyWheel.setEmployees([]); w.setView('live'); w.LuckyWheel.setEmployees([person('0007','Hugn')]); w.LuckyWheel.setEmployees([person('0007','Hùng')]); assert.equal(w.LuckyWheel.getEmployees()[0].name,'Hùng'); assert.match($('wheelContainer').textContent,/Hùng/); w.setView('admin');
    await w.Storage.put('settings',{key:'pendingDraw',value:{id:'w7',employee:{...state.employees[0]},prize:{...state.prizes[0]}}}); await state.init(); await turn(); $('revealCloseBtn').click(); w.setView('admin');
    const ask = await answer('append',()=>pick('adminImportInput',sheet([['7','Hùng'],['2','Lan'],['5','Hoa'],['9','Khách']])));
    assert.match(ask.message,/Thêm vào: thêm 3 người, danh sách có 6 người/); assert.match(ask.message,/bỏ 2 người đang có mà file không có, danh sách còn 4 người/); assert.equal(ask.choices.find(c=>c.value==='replace').primary,false);
    assert.match(ask.notes[0].lines[0],/"7" của Hùng gần giống mã "0007" của Hugn đã có kết quả/); assert.match(ask.notes[1].lines.join(),/"5": đang có Hoaa, file ghi Hoa/); assert.match(ask.notes[2].lines.join(),/"2" của Lan gần giống mã "0002"/); assert.match($('adminImportSummary').textContent,/Không lấy 1 tên.*Hoaa/);
    $('adminClearEmployeesBtn').click(); await delay(); await delay(); assert.equal($('adminImportSummary').textContent,''); assert.equal(state.employees.length,0);
    pass('Codes with a dash, search without accents, renamed wheel labels and an import that names everyone in question');

    // Admin page: nothing typed is lost, the keyboard keeps its place, stage keys stay on the stage.
    const press = (code,more) => { const e = new w.KeyboardEvent('keydown',{code,key:code.startsWith('Key')?code.slice(3).toLowerCase():code,bubbles:true,cancelable:true,...more}); (w.document.activeElement||w.document.body).dispatchEvent(e); return e; };
    const editButtons = () => [...w.document.querySelectorAll('#adminPrizeList [data-action=edit]')]; w.location.hash='#prizeSetup'; await delay(); editButtons()[0].click(); await delay(); type('adminPrizeDescription','Đang gõ');
    let kept2 = await answer(null,()=>editButtons()[1].click()); assert.match(kept2.message,/sửa dở giải "Q"/); assert.equal($('adminPrizeDescription').value,'Đang gõ'); await answer('drop',()=>editButtons()[1].click()); assert.equal($('adminPrizeNameVN').value,'Q2');
    $('adminPrizeDeleteBtn').click(); for (let i=0;i<8;i++) await delay(); assert.equal(w.document.activeElement.dataset.action,'edit'); assert.equal(w.document.activeElement.closest('.admin-prize-row').dataset.id,'q');
    $('adminPrizeQuantity').focus(); $('adminPrizeQuantity').dispatchEvent(new w.Event('wheel')); assert.notEqual(w.document.activeElement.id,'adminPrizeQuantity');
    w.location.hash='#resultsSetup'; await delay(); await answer('yield',()=>w.document.querySelector('[data-yield-id]').click()); assert.equal(w.document.activeElement.id,'adminExportBtn');
    w.document.activeElement.blur(); w.AudioSystem.setMuted(false); let screens = 0; w.document.documentElement.requestFullscreen = () => { screens++; return Promise.resolve(); }; press('KeyM'); press('KeyF'); assert.equal(w.AudioSystem.isMuted(),false); assert.equal(screens,0);
    w.setView('live'); w.document.activeElement.blur(); press('KeyF',{ctrlKey:true}); assert.equal(screens,0); press('KeyF'); assert.equal(screens,1); press('KeyM'); assert.equal(w.AudioSystem.isMuted(),true); press('KeyM');
    w.setView('admin'); await state.deletePrize('q'); w.setView('live'); assert.match($('prizeDropdownList').textContent,/Chưa có giải thưởng/); w.setView('admin');
    w.AudioSystem.setVolume(0); $('testAudioBtn').click(); assert.match($('toast').textContent,/đang là 0%/); $('testAudioBtn').click(); w.AudioSystem.setVolume(.7);
    await pick('restoreInput',{name:'a.json',size:3,text:async()=>'{x}'}); assert.match($('backupStatus').textContent,/không phải file sao lưu, hoặc đã bị hỏng/);
    pass('Admin keeps typed text, focus and sound; empty prize list and damaged backup are explained');

    // Stage: winner card keys, double click, settings panel, Windows without animations, preview under a waiting draw.
    await state.replaceEmployees([person('a1','An'),person('a2','Bình'),person('a3','Chi')]); await state.addPrize({id:'z',nameVN:'Z',description:'',quantity:3}); await state.addPrize({id:'z2',nameVN:'Z2',description:'',quantity:1}); state.setCurrentPrize('z'); w.setView('live'); w.document.activeElement.blur();
    const panel = w.document.querySelector('.presentation-settings'); panel.open = true; press('Escape'); assert.equal(panel.open,false); panel.open = true; w.document.body.click(); assert.equal(panel.open,false); panel.open = true;
    const before = state.winners.length; press('NumpadEnter'); for (let i=0;i<10 && state.winners.length===before;i++) await delay(); await delay(); assert.equal(state.winners.length,before+1); assert.equal(panel.open,false);
    press('KeyM'); assert.equal(w.AudioSystem.isMuted(),true); press('KeyM'); press('KeyH'); assert.equal(w.document.body.classList.contains('controls-hidden'),true); assert.ok(w.document.activeElement.closest('.stage-reveal')); press('KeyH');
    const tap = (el,x) => { const down = new w.MouseEvent('pointerdown',{bubbles:true,clientX:x,clientY:9}); el.dispatchEvent(down); el.dispatchEvent(new w.MouseEvent('click',{bubbles:true,cancelable:true,detail:1,clientX:x,clientY:9})); };
    tap($('revealCloseBtn'),100); tap($('backToAdminBtn'),104); assert.equal(w.document.body.classList.contains('mode-live'),true); tap($('backToAdminBtn'),300); assert.equal(w.document.body.classList.contains('mode-admin'),true);
    assert.match($('readinessMessage').textContent,/Giảm chuyển động/); const go = await answer('motion',()=>$('goLiveBtn').click()); assert.ok(go.choices.some(c=>c.value==='motion')); assert.equal(w.Workflow.reducedMotion(),false); $('reducedMotionToggle').click(); w.setView('admin');
    state.setCurrentPrize(null); w.setView('preview'); await w.Storage.put('settings',{key:'pendingDraw',value:{id:'w9',employee:{...state.employees.find(e=>!e.isWinner)},prize:{...state.prizes[0]}}}); await state.resume(); w.setView('live');
    assert.equal(state.currentPrizeId,'z'); assert.equal($('drawButtonMain').disabled,false); assert.match($('drawButtonMain').textContent,/Khôi phục/); assert.equal($('prizeDropdownBtn').disabled,true); await w.runDraw(); assert.equal(state.winners.at(-1).id,'w9'); assert.equal($('prizeDropdownBtn').disabled,false); $('revealCloseBtn').click(); w.setView('admin');
    pass('Winner card keys, double click, settings panel, motion switch and a waiting draw under a preview');

    // Rehearsal: the real sequence, on a copy.
    await state.resetEverything(); await state.replaceEmployees([person('r1','An'),person('r2','Bình'),person('r3','Chi')]); await state.addPrize({id:'g1',nameVN:'G1',description:'',quantity:1}); await state.addPrize({id:'g2',nameVN:'G2',description:'',quantity:1});
    const saved = []; w.EventBackup.download = (blob,name) => saved.push({blob,name}); const hold = async () => { for (let i=0;i<8;i++) await delay(); };
    state.setCurrentPrize('g1'); w.setView('live'); await w.runDraw(); $('revealCloseBtn').click(); await hold(); w.setView('admin'); const real = JSON.stringify(await w.Storage.snapshot()), first = state.winners[0].employeeId;
    assert.equal(saved.length,1); assert.match(saved[0].name,/^Tu_sao_luu_.*\.json$/); assert.match($('backupStatus').textContent,/tự tạo file sao lưu.*sau G1/); assert.equal(w.EventBackup.decode(JSON.parse(await saved[0].blob.text())).winners[0].employeeId,first);
    pass('The last slot of a prize saves a backup that can be restored');
    const trial = await answer('go',()=>$('rehearseBtn').click()); assert.match(trial.message,/Không lưu gì/); await hold(); assert.equal(w.document.body.classList.contains('is-rehearsal'),true); assert.equal(state.winners.length,0); assert.equal(w.Lottery.getEligibleEmployees(state.employees).length,3);
    state.setCurrentPrize('g1'); assert.match($('drawButtonMain').textContent,/Quay thử/); await w.runDraw(); assert.match($('drawStage').textContent,/Quay thử, không lưu/); await answer('yield',()=>$('yieldPrizeBtn').click()); await hold(); $('continueDrawBtn').click(); await hold(); $('continueDrawBtn').click(); await w.runDraw(); assert.equal($('continueDrawBtn').textContent,'Xem tổng kết'); $('continueDrawBtn').click();
    assert.match($('finale').textContent,/Chúc mừng 2 người/); assert.equal($('finale').querySelectorAll('dd p').length,2); assert.equal(saved.length,1);
    $('endRehearsalBtn').click(); await hold(); assert.equal($('finale'),null); assert.equal(w.document.body.className.includes('is-rehearsal'),false); assert.equal(w.document.body.classList.contains('mode-admin'),true);
    assert.equal(JSON.stringify(await w.Storage.snapshot()),real); assert.equal(state.winners.length,1); assert.equal(state.currentPrizeId,'g1'); pass('A rehearsal runs the whole event, gives up a prize and leaves the real data untouched');
    await answer('go',()=>$('rehearseBtn').click()); await hold(); state.setCurrentPrize('g2'); await w.runDraw(); await state.resume(); assert.equal(w.document.body.classList.contains('mode-admin'),true); assert.equal(JSON.stringify(await w.Storage.snapshot()),real); assert.equal(state.winners.length,1);
    state.pendingDraw = {id:'x',employee:{...state.employees[0]},prize:{...state.prizes[0]}}; $('rehearseBtn').click(); await hold(); assert.equal(w.document.querySelector('[data-workflow-dialog]'),null); assert.equal(w.document.body.classList.contains('is-rehearsal'),false); state.pendingDraw = null;
    pass('Losing the tab ends a rehearsal; a waiting draw comes first');
    $('autoBackupToggle').click(); w.setView('live'); state.setCurrentPrize('g2'); await w.runDraw(); $('continueDrawBtn').click(); await hold(); assert.equal(saved.length,1); assert.ok($('finale')); w.setView('admin'); assert.equal($('finale'),null); w.setView('live'); assert.match($('drawButtonMain').textContent,/Xem tổng kết/); $('drawButtonMain').click(); assert.ok($('finale')); $('finaleCloseBtn').click(); w.setView('admin'); $('autoBackupToggle').click();
    pass('Backup can be switched off; the summary opens from the main button once everything is awarded');

    // The screen stays on while presenting.
    let held = 0; Object.defineProperty(w.navigator,'wakeLock',{configurable:true,value:{request:async()=>{ held++; return {addEventListener(){},release(){ held--; return Promise.resolve(); }}; }}}); Object.defineProperty(w.document,'visibilityState',{configurable:true,get:()=>'visible'});
    w.setView('live'); await delay(); assert.equal(held,1); w.document.dispatchEvent(new w.Event('visibilitychange')); await delay(); assert.equal(held,1); w.setView('admin'); await delay(); assert.equal(held,0); pass('The screen is kept on during the presentation only');

    // Everybody can look up their own code before the draw. Reading only.
    const list = [['NV001','Nguyễn An'],['NV012','Trần Bình'],['NV120','Lê Bình'],['AB012','Đỗ Chi'],['1-11','Võ Dũng']].map(p=>({id:p[0],name:p[1],place:'',out:''})), look = t => { const r = w.CodeCheck.lookup(list,t); return r.kind+':'+r.hits.map(p=>p.id).join(); };
    assert.equal(look(''),'idle:'); assert.equal(look('nv-012'),'found:NV012'); assert.equal(look('NV12'),'found:NV012'); assert.equal(look('1'),'found:NV001'); assert.equal(look('120'),'found:NV120'); assert.equal(look('12'),'many:NV012,AB012');
    assert.equal(look('20'),'more:NV120'); assert.equal(look('NV'),'more:NV001,NV012,NV120'); assert.equal(look('999'),'none:'); assert.equal(look('11-1'),'none:'); assert.equal(look('1-11'),'found:1-11'); assert.equal(look('1-1'),'more:1-11'); assert.equal(look('111'),'more:1-11'); assert.equal(look('do chi'),'found:AB012'); assert.equal(look('bình'),'many:NV012,NV120'); assert.equal(look('???'),'none:');
    pass('A code is found however it is typed; an unfinished one never counts as found');
    const untouched = JSON.stringify(await w.Storage.snapshot()), wonBy = state.winners.find(x=>x.status!=='yielded'), askCode = t => { $('codeCheckInput').value = t; $('codeCheckInput').dispatchEvent(new w.Event('input')); return $('codeCheckAnswer').textContent; };
    w.setView('admin'); $('adminCodeCheckBtn').click(); assert.equal($('codeCheckList').children.length,state.employees.length); assert.equal(w.document.activeElement.id,'codeCheckInput');
    assert.match(askCode(wonBy.employeeId),new RegExp('Đã trúng '+wonBy.prizeNameVN)); assert.match(askCode('<b>x'),/Không có trong danh sách/); assert.equal($('codeCheckAnswer').querySelector('b b'),null); assert.match(askCode(''),/Tìm mã số của bạn/);
    let sheets = 0; w.print = () => sheets++; $('codeCheckPrint').click(); assert.equal(sheets,1); assert.equal($('codeSheet').querySelectorAll('li').length,state.employees.length);
    $('codeCheckInput').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true})); assert.equal($('codeCheck'),null);
    w.setView('live'); $('openCodeCheckBtn').click(); assert.ok($('codeCheck')); for (const code of ['Space','Enter']) w.document.activeElement.dispatchEvent(new w.KeyboardEvent('keydown',{key:code==='Space'?' ':code,code,bubbles:true,cancelable:true})); assert.equal(w.isDrawing(),false);
    w.setView('admin'); assert.equal($('codeCheck'),null); assert.equal(JSON.stringify(await w.Storage.snapshot()),untouched); pass('The code screen lists everybody, prints them, never starts a draw and changes nothing');

    // One person at a time in Admin.
    await state.resetEverything(); await state.replaceEmployees([person('NV001','Nguyễn An'),person('NV002','Trần Bình'),person('NV003','Lê Chi')]); await state.addPrize({id:'m1',nameVN:'Giải 5',description:'',quantity:7,perDraw:3}); await state.addPrize({id:'m2',nameVN:'Giải nhất',description:'',quantity:1}); w.setView('admin');
    let said = ''; const toastNow = w.showToast; w.showToast = m => { said = /âm thanh/.test(m) ? said : m; toastNow(m); }; // the sound check above answers late
    const fill = (id,name,place) => { $('adminPersonId').value=id; $('adminPersonName').value=name; $('adminPersonPlace').value=place||''; }, send = async () => { $('adminPersonForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); for (let i=0;i<4;i++) await delay(); }, row = id => Array.from(w.document.querySelectorAll('#adminEmployeeList [data-person]')).find(b=>b.dataset.person===id), codes = () => state.employees.map(e=>e.id).join();
    fill('','Ai'); await send(); assert.match(said,/nhập mã/); fill('nv004','  Phạm   Dũng '); await send(); const added = await w.Storage.get('employees','NV004'); assert.equal(added.name,'Phạm Dũng'); assert.equal(added.department,'Chưa phân loại'); assert.equal(added.isWinner,false); assert.equal($('adminPersonId').value,'');
    fill('NV001','Khác Tên'); await send(); assert.match(said,/NV001 đã có trong danh sách, tên Nguyễn An/); fill('nv-1','Nguyễn An'); await send(); assert.equal(state.employees.length,4);
    fill('NV5','Trần Bình'); const twice = await answer(null,send); assert.match(JSON.stringify(twice.notes),/Trùng tên: Trần Bình, mã NV002/); assert.equal(state.employees.length,4); await answer(true,send); assert.equal(codes(),'NV001,NV002,NV003,NV004,NV5');
    row('NV5').click(); await delay(); assert.equal($('adminPersonSubmitBtn').textContent,'Lưu thay đổi'); fill('NV005','Trần Thị Bình','Kho'); await send(); assert.equal(codes(),'NV001,NV002,NV003,NV004,NV005'); assert.equal(await w.Storage.get('employees','NV5'),undefined); assert.equal((await w.Storage.get('employees','NV005')).department,'Kho'); assert.equal($('adminPersonSubmitBtn').textContent,'+ Thêm người');
    row('NV004').click(); await delay(); $('adminPersonRemoveBtn').click(); await delay(); await delay(); assert.equal(codes(),'NV001,NV002,NV003,NV005'); assert.equal(await w.Storage.get('employees','NV004'),undefined);
    const putOne = w.Storage.put; w.Storage.put = async () => { throw new Error('đĩa đầy'); }; fill('NV006','Mai'); await send(); w.Storage.put = putOne; assert.match(said,/đĩa đầy/); assert.equal(state.employees.length,4); assert.equal($('adminPersonName').value,'Mai'); await send(); assert.equal(state.employees.length,5); fill('NV007','Hoa'); await send();
    pass('One person can be added, corrected and taken out; the same person never stands on the wheel twice');

    // Several people in one turn.
    const seen = {}; for (let i=0;i<3000;i++) { const two = w.Lottery.drawWinners([{id:'1',name:'A'},{id:'2',name:'B'},{id:'3',name:'C'}],2).map(e=>e.id); assert.equal(new Set(two).size,2); two.forEach((c,at)=>{ seen[c+at]=(seen[c+at]||0)+1; }); }
    assert.equal(Object.keys(seen).length,6); Object.values(seen).forEach(n=>assert.ok(n>850&&n<1150)); assert.equal(w.Lottery.drawWinners([{id:'NV01',name:'An'},{id:'nv-1',name:'An'},{id:'2',name:'B'}],3).length,2); assert.equal(w.Lottery.drawWinners([],3).length,0);
    pass('A turn for several people gives everybody the same chance in every place and nobody twice');
    w.setView('live'); state.setCurrentPrize('m1'); assert.match($('drawButtonMain').textContent,/Quay 3 người/); assert.equal(state.employees.length,6);
    const putAll = w.Storage.commitWinner; w.Storage.commitWinner = async () => { throw new Error('simulated disk error'); }; await w.runDraw(); const waiting = state.pendingDraw, trio = [waiting,...waiting.others].map(x=>x.employee.id); assert.equal(new Set(trio).size,3); assert.equal(state.winners.length,0); assert.ok($('retryDrawBtn'));
    state.pendingDraw = null; await state.init(); assert.deepEqual([state.pendingDraw,...state.pendingDraw.others].map(x=>x.employee.id),trio); w.Storage.commitWinner = putAll;
    await w.runDraw(); assert.deepEqual(state.winners.map(x=>x.employeeId),trio); assert.deepEqual(state.winners.map(x=>x.winnerOrder),[1,2,3]); assert.equal((await w.Storage.getAll('winners')).length,3); assert.equal(state.employees.filter(e=>e.isWinner).length,3); assert.equal(w.document.querySelectorAll('.reveal-group li').length,3); assert.match($('drawStage').textContent,/3 người trúng Giải 5.*đã trao 3\/7 suất/); assert.match($('continueDrawBtn').textContent,/Quay tiếp 3 người/);
    pass('Everybody of a turn is chosen and stored before the wheel moves, survives a reload and is saved together');
    await w.Storage.put('settings',{key:'pendingDraw',value:{id:'late',employee:state.employees.find(e=>!e.isWinner),prize:state.prizes[0]}}); const free = state.employees.filter(e=>!e.isWinner), line = (id,e) => ({id,prizeId:'m1',employeeId:e.id,employeeName:e.name,department:'',drawTime:new Date().toISOString(),status:'won'});
    await assert.rejects(w.Storage.commitWinner([line('late',free[0]),line('late2',state.employees.find(e=>e.isWinner))]),e=>e.unrecoverable===true); await assert.rejects(w.Storage.commitWinner([line('late',free[0]),line('late2',free[0])]),e=>e.unrecoverable===true); await assert.rejects(w.Storage.commitWinner([line('late',free[0]),line('late2',{id:'gone',name:'x'})]),e=>e.unrecoverable===true); assert.equal((await w.Storage.getAll('winners')).length,3); assert.equal((await w.Storage.get('employees',free[0].id)).isWinner,false);
    await state.updatePrize({...state.prizes.find(x=>x.id==='m1'),quantity:4}); await assert.rejects(w.Storage.commitWinner([line('late',free[0]),line('late2',free[1])]),/đủ số suất/); assert.equal((await w.Storage.getAll('winners')).length,3); await w.Storage.delete('settings','pendingDraw'); pass('A turn that does not fit is refused as a whole');
    const kept = state.winners.map(x=>x.id); let asked = []; const choosing = w.Workflow.choose; w.Workflow.choose = async o => { asked.push(o); return asked.length===1 ? kept[1] : 'yield'; }; $('yieldPrizeBtn').click(); await hold(); w.Workflow.choose = choosing;
    assert.equal(asked[0].choices.length,4); assert.deepEqual(state.winners.map(x=>x.status),['won','yielded','won']); assert.equal(w.document.querySelectorAll('.reveal-group .is-out').length,1); assert.equal($('yieldPrizeBtn').disabled,false); assert.match($('drawStage').textContent,/đã trao 2\/4 suất/); assert.equal((await w.Storage.get('winners',kept[1])).status,'yielded');
    pass('One person of a turn can give the prize up, the others keep theirs');

    // A presenter's next button.
    let ticks = 50000; const clock = w.performance.now; w.performance.now = () => ticks; const step = (key,gap=2000) => { ticks += gap; const e = new w.KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true}); (w.document.activeElement||w.document.body).dispatchEvent(e); return e; }, readNow = () => { w.document.querySelector('.stage-reveal').dataset.lockUntil = '0'; };
    step('PageDown'); await hold(); assert.ok($('continueDrawBtn'),'not before the names were read'); readNow(); step('PageDown'); await hold(); assert.equal($('continueDrawBtn'),null); assert.equal(state.winners.length,3); step('PageDown',300); await hold(); assert.equal(state.winners.length,3,'a double press draws nothing');
    for (const key of ['PageUp','ArrowLeft','b','.']) step(key); await hold(); assert.equal(state.winners.length,3); assert.match($('drawButtonMain').textContent,/Quay 2 người/); step('ArrowRight'); await hold(); assert.equal(state.winners.length,5); assert.equal(state.getPrizeRemaining(state.prizes.find(x=>x.id==='m1')),0);
    readNow(); step('PageDown'); await hold(); assert.equal($('continueDrawBtn'),null); assert.equal(state.currentPrizeId,'m2','the next prize is ready'); assert.equal(state.winners.length,5); step('PageDown'); await hold(); assert.equal(state.winners.length,6); assert.equal(w.document.querySelector('.reveal-group'),null); assert.ok(w.document.querySelector('.reveal-name')); state.setCurrentPrize('m1'); await state.addPrize({id:'m3',nameVN:'Giải nhì',description:'',quantity:1}); await state.addEmployee(person('NV099','Tú')); $('revealCloseBtn').click(); step('PageDown'); await hold(); assert.equal(state.currentPrizeId,'m3','a finished prize makes way for the next one'); state.setCurrentPrize(null); step('PageDown'); await hold(); assert.equal(state.currentPrizeId,'m3','with no prize chosen the first open one comes up'); assert.equal(state.winners.length,6); await state.deletePrize('m3'); state.setCurrentPrize('m2'); step('PageDown'); await hold(); assert.ok($('finale')); assert.equal($('finale').querySelectorAll('dd p').length,5); step('PageDown'); assert.ok($('finale'));
    assert.equal(step('F5').defaultPrevented,true); w.setView('admin'); assert.equal(step('F5').defaultPrevented,false); const total = state.winners.length; step('PageDown'); await hold(); assert.equal(state.winners.length,total); w.performance.now = clock;
    pass('A presenter closes the card with one press and draws with the next; its start button never reloads the stage');
    assert.equal(row(state.winners[0].employeeId),undefined); await assert.rejects(state.updateEmployee(state.winners[0].employeeId,{name:'x'}),/đã có kết quả/); await assert.rejects(state.removeEmployee(state.winners[0].employeeId),/đã có kết quả/);
    const snap = await w.Storage.snapshot(), exported = JSON.parse(JSON.stringify(await w.EventBackup.encode(snap))), copy = w.EventBackup.decode(exported); assert.equal(copy.prizes.find(x=>x.id==='m1').perDraw,3); for (const bad of [0,11,2.5,'3']) { const broken = JSON.parse(JSON.stringify(exported)); broken.stores.prizes.find(x=>x.id==='m1').perDraw = bad; assert.throws(()=>w.EventBackup.decode(broken)); }
    $('adminPrizeNameVN').value='Giải mới'; $('adminPrizeQuantity').value='9'; $('adminPrizePerDraw').value='11'; $('adminPrizeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await hold(); assert.match(said,/từ 1 đến 10/); $('adminPrizePerDraw').value='5'; $('adminPrizeForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true})); await hold(); assert.equal(state.prizes.at(-1).perDraw,5); assert.match($('adminPrizeList').textContent,/Mỗi lượt quay 5 người/);
    pass('Somebody with a result stays as drawn; the number per turn is checked, shown and kept in the backup'); w.showToast = toastNow;

    // Offline copy of the published page.
    const listed = [...fs.readFileSync(path.join(root,'sw.js'),'utf8').matchAll(/^  '([^']+)',?$/gm)].map(m=>m[1]).filter(f=>f!=='./').sort(), files = ['index.html'];
    for (const dir of ['css','js','vendor','assets']) for (const f of fs.readdirSync(path.join(root,dir),{recursive:true,withFileTypes:true})) if (f.isFile()) files.push(path.relative(root,path.join(f.parentPath||f.path,f.name)).split(path.sep).join('/'));
    assert.deepEqual(listed,files.sort()); pass('The offline copy lists every file of the page');
    }
    // This test page never gets an animation frame, like a browser whose graphics driver restarts.
    let hidden=true; Object.defineProperty(w.document,'hidden',{configurable:true,get:()=>hidden}); let arrived=false; const travel=w.LuckyWheel.animateTo(1234,50,t=>t).then(()=>{arrived=true;}); await new Promise(r=>setTimeout(r,1700)); assert.equal(arrived,false,'a hidden tab waits');
    hidden=false; await travel; assert.equal(w.LuckyWheel.getCurrentRotation(),1234); assert.equal(w.LuckyWheel.isSpinning(),false); pass('The wheel arrives on time when the browser stops drawing');

    // The browser's answer about other tabs comes first.
    const second = await boot({request:(name,options,work)=>options.ifAvailable ? Promise.resolve(work(null)) : new Promise(()=>{})}); try {
      assert.throws(()=>second.window.AppState.assertMutable(),/tab khác/); assert.equal(second.window.document.getElementById('secondTabOverlay'),null); await new Promise(r=>setTimeout(r,1300)); assert.ok(second.window.document.getElementById('secondTabOverlay'));
    } finally { second.window.close(); }
    for (const locks of [{request:(name,options,work)=>Promise.resolve(work({name}))},{request:()=>Promise.reject(Object.assign(new Error('no'),{name:'SecurityError'}))}]) { const one = await boot(locks); try { one.window.AppState.assertMutable(); await one.window.AppState.addPrize({nameVN:'T',description:'',quantity:1}); assert.equal(one.window.AppState.prizes.length,1); } finally { one.window.close(); } }
    pass('A second tab changes nothing from its first moment; a browser without locks still works');
    }
    console.log('\n'+checks+' integration checks passed. Visual/browser/device QA remains separate.');
  } finally { dom.window.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
