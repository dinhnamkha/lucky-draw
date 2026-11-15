# Tiến trình & bàn giao Codex ↔ Claude

> Đọc file này đầu mỗi phiên, sau đó đọc `CLAUDE.md` và mã nguồn liên quan.
> Cập nhật file này trước khi kết thúc phiên. Đây là điểm bàn giao chung; các báo cáo cũ là bằng chứng lịch sử theo phạm vi riêng.

## 1. Checkpoint hiện tại

- Ngày rà soát: **15/11/2026**, múi giờ Asia/Saigon.
- Người cập nhật: **Codex**.
- Thư mục: `D:\ClaudeProjects\tet-2027-lucky-draw`.
- Yêu cầu vừa hoàn tất: triển khai 6 cải tiến UI/UX + 4 nhóm chức năng; xem `UI_UX_IMPLEMENTATION_REPORT.md`. Đã sửa app và thêm kiểm thử tích hợp.
- Trạng thái: **đã có ứng dụng hoàn chỉnh về các nhóm chức năng chính; còn các hạng mục kiểm chứng trước khi sử dụng thực tế**. Không có cơ sở quy đổi thành phần trăm hoàn thành vì không có backlog/tiêu chí nghiệm thu tổng thể.
- Thư mục gốc vẫn không có `.git`. Bản checkout dùng để phát hành nằm tại `.publish-repo/`, remote `https://github.com/dinhnamkha/lucky-draw.git`, nhánh `main`. Khi cập nhật tiếp, kiểm tra remote và đồng bộ source vào checkout này; không push thư viện `.test-runtime/`.
- Đã phát hành lên GitHub Pages ngày 15/11/2026: https://dinhnamkha.github.io/lucky-draw/ . Commit ứng dụng `b4589f4bdd928eacc8fd48449d3b2b289cdc7278`. Không thay dữ liệu trình duyệt thật và không sửa CLAUDE.md.
- Phần triển khai theo yêu cầu đã hoàn tất; 23 ca tích hợp DOM/IndexedDB giả lập đạt. Còn nghiệm thu trực quan và thử thiết bị thật; chưa có screenshot mới. Thư mục `.test-runtime/` chỉ chứa gói phát triển, không cần deploy.

## 2. Dự án và cách chạy

**CONDOR · LUCKY DRAW** là ứng dụng quay thưởng cho nhiều sự kiện, mặc định Tết Sum Vầy 2027. HTML/CSS/JavaScript thuần, không backend, không bước build, không cần npm cho người dùng cuối.

- Offline: mở `index.html` bằng Chrome/Edge. Cần kiểm chứng lại hành vi thực tế trên máy chạy chương trình.
- Có thể phục vụ bằng HTTP để kiểm thử hoặc triển khai GitHub Pages. Đường dẫn tài nguyên trong trang dùng dạng tương đối.
- Google Drive là tính năng online tùy chọn, dùng Google Identity Services + Picker; script Google chỉ tải khi người dùng yêu cầu. Không dùng được OAuth qua `file://`.
- Dữ liệu sự kiện nằm trong **IndexedDB của từng origin/trình duyệt/máy**, database `TetLuckyDraw2027`, version 1; stores: `employees`, `prizes`, `winners`, `settings`, `media`.
- Chế độ Desktop/Operator lưu riêng trong localStorage, khóa `condorDisplayMode`.
- Sao chép thư mục KHÔNG mang theo dữ liệu IndexedDB. Đổi từ `file://` sang localhost hoặc GitHub Pages cũng không tự chuyển dữ liệu.
- Desktop và Operator dùng cùng AppState trong một ứng dụng; **không có đồng bộ dữ liệu giữa máy tính và iPad**. Không hỗ trợ vận hành quay đồng thời ở nhiều tab.

## 3. Đã triển khai đến đâu

“Có mã” nghĩa là thấy triển khai trong bản hiện tại. “Báo cáo cũ” không phải kết quả chạy lại ngày 15/11/2026.

| Nhóm | Trạng thái và bằng chứng |
| --- | --- |
| Admin và cấu hình sự kiện | Có mã trong `js/admin.js`, `js/app.js`, `index.html`: tên công ty/sự kiện Việt–Nhật, phụ đề, chuyển Live Draw. |
| Nhân viên | Import `.xlsx`, nhận diện tiêu đề cột, giữ ID dạng chuỗi, cảnh báo dòng lỗi/trùng, thêm/thay thế danh sách, tìm kiếm, xóa. Báo cáo E2E cũ ghi nhận đã kiểm thử. |
| Giải thưởng | Thêm/sửa/xóa, số lượng, mô tả, sắp xếp kéo thả hoặc ↑↓, tải mẫu và import Excel có preview/xác nhận. |
| Quay thưởng | Chọn người bằng `crypto.getRandomValues` và rejection sampling; chọn trước khi tính góc dừng. Một lượt một người; chặn bấm quay lặp; loại người đã trúng khỏi pool. |
| Nhường giải | Có `yieldPrize` và `handleYieldPrize`: lưu lịch sử `yielded`, mở lại suất của giải, người nhường vẫn bị loại khỏi mọi lượt sau; quay lại qua cùng luồng `runDraw`. Cần đưa vào regression lần tới. |
| Vòng quay | SVG, animation rAF, kim/chase light/settle, trộn vị trí trình bày, opacity và zoom 70–130%. |
| Kết quả | Panel và modal kết quả, lưu IndexedDB, export `.xlsx` có trạng thái đã trao/đã nhường, reset kết quả hoặc toàn bộ dữ liệu có xác nhận. |
| Logo / nền / nhạc local | Upload và lưu Blob, nền fit/position/overlay/vignette và preview 16:9, nén ảnh tối đa 2560px; âm thanh tổng hợp và file tùy chỉnh. |
| Google Drive | Có Picker cho nhân viên/giải, logo/nền/3 slot nhạc; media preview → Áp dụng. Chưa có bằng chứng đăng nhập và chọn file thật thành công đầy đủ. |
| Safari / iPhone | Có CSS safe area/dvh, breakpoint, vùng chạm, modal danh sách/kết quả, fallback fullscreen và phòng thủ AudioContext. Báo cáo cũ còn hiện tượng lệch wheel khi tap. |
| iPad Operator | Có lớp UI riêng, menu, gợi ý iPad, desktop/operator toggle; tái sử dụng logic và dữ liệu. Báo cáo ngày 28/07/2026 ghi PASS 8 viewport và desktop regression. |
| GitHub Pages | Có hướng dẫn, cấu trúc tài nguyên tương thích; báo cáo chỉ mô phỏng subpath. Chưa xác nhận có deployment thật. |

## 4. Việc còn lại và thứ tự đề xuất

Đây là backlog bàn giao, **không phải các thay đổi đã thực hiện hoặc đã được yêu cầu triển khai trong phiên này**.

| ID | Ưu tiên | Việc cần làm | Điều kiện hoàn tất |
| --- | --- | --- | --- |
| H01 | Cao, trước sự kiện | Kiểm tra iPhone/iPad vật lý: đóng popup bằng tap, quay tiếp, xoay thiết bị, Desktop ↔ Operator. | Có thiết bị/iOS/browser cụ thể, thao tác tái hiện và kết quả; xác nhận hoặc sửa hiện tượng wheel lệch trong báo cáo Safari. |
| H02 | Cao nếu dùng Drive | Kiểm thử Google OAuth + Picker thật cho Excel/Sheets, logo, nền và cả 3 slot nhạc; thử hủy/lỗi quyền. | Cấu hình Google Cloud đúng origin và API, có thao tác thật thành công, preview/apply/reload giữ dữ liệu. Không lưu token/tài khoản vào tài liệu. |
| H03 | Cao, trước sự kiện | Chạy lại smoke test offline trên máy vận hành; xác nhận âm thanh, volume/mute, fullscreen, confetti/pháo hoa trực quan. | Luồng import → quay nhiều giải → nhường → quay lại → export → reload chạy đúng; đủ số lượng và không trùng người. |
| H04 | Đã triển khai | Export có cột Chi tiết giải và tên file sự kiện/ngày giờ. | Winner mới có snapshot prizeDescription; test xác nhận không đổi theo mô tả giải được sửa. Bản ghi cũ không thể tự khôi phục mô tả lịch sử đã mất. |
| H05 | Vừa nếu triển khai online | Xác nhận nơi lưu Git/remote, triển khai Pages thật và thử HTTPS/OAuth đúng domain. | Có URL và commit triển khai, asset tải đúng subpath, thử lại luồng chính trên URL đó. Bản local hiện không có Git. |
| H06 | Vừa | Bổ sung `.nojekyll` hoặc điều chỉnh README cho khớp thực tế. | Không còn khẳng định file tồn tại khi thư mục không có. Không tự xem đây là bằng chứng Pages đã deploy. |
| H07 | Vừa khi sửa UI/motion | Khôi phục/xác định hai skill được `CLAUDE.md` tham chiếu. | Có tài liệu thật tại đường dẫn hoặc quy ước thay thế được thống nhất; không tự bịa nội dung skill. |
| H08 | Thấp | Đồng bộ tài liệu theo code mới. | README liệt kê operator/safari và assets thực tế; đánh dấu báo cáo Drive URL cũ đã được thay bằng Picker. |

### Điểm cần lưu ý khi tiếp tục code

- `runDraw()` hiện ghi pending identity trước animation, commit winner trước popup. Reload/retry giữ người đã chọn. 23 test tích hợp có kiểm tra đường lỗi lưu, phục hồi và tính idempotent.
- Có khóa trong phiên và đọc lại danh sách nhân viên trước quay; chính comment trong code ghi vẫn chưa loại trừ race giữa nhiều tab. Chỉ vận hành một tab.
- `recordWinner()` hiện dùng Storage.commitWinner: transaction chung employees/prizes/winners/settings, kiểm tra chưa trúng và suất còn lại, xóa pending cùng commit. Đã test rollback và chặn trùng.
- Volume nhạc nền HTMLAudioElement đã theo slider/mute; test logic đạt. Vẫn cần thử loa/audio thật trên thiết bị vận hành.

## 5. Phân biệt báo cáo cũ và hiện trạng

1. `CONDOR_LUCKY_DRAW_MULTI_EVENT_AUDIT.md` từng ghi sai MIME PNG và cơ chế Drive URL/public file. Hiện `js/background.js` đã dùng đúng `file.type === 'image/png'`; `js/drive-import.js` hiện dùng OAuth/Picker cho media. Không tiếp tục ghi lỗi PNG là chưa sửa và không yêu cầu public file dựa trên báo cáo cũ.
2. `EXTERNAL_USER_E2E_TEST_REPORT.md` ghi thiếu cột mô tả giải. Ở bản rà soát ban đầu điều này đúng; bản triển khai mới đã thêm cột và snapshot, xem báo cáo triển khai.
3. `IPAD_OPERATOR_MODE_REPORT.md` ghi “PRODUCTION READY” cho phạm vi Operator. Không dùng nhãn này để đóng các mục Google Drive, deployment thật hoặc kiểm chứng thiết bị vật lý của toàn dự án.
4. README nói đã có `.nojekyll` nhưng file này không có trong snapshot. Cây thư mục README cũng chưa phản ánh đủ các file Safari/Operator và ghi assets trống trong khi không có thư mục assets.
5. `CLAUDE.md` tham chiếu hai file không có trong snapshot: `.claude/skills/condor-lucky-draw-design/SKILL.md` và `.claude/skills/condor-lucky-draw-motion/SKILL.md`.
6. Báo cáo Safari ngày 27/07/2026 yêu cầu thử lại trên thiết bị thật. Phiên này chưa thực hiện việc đó; không được đổi thành PASS chỉ từ đọc source.

## 6. Kiểm tra thực hiện ngày 15/11/2026

- Đã liệt kê toàn bộ **31 file đầu vào** trong thư mục, gồm file ẩn nếu có; quét nội dung văn bản/mã nguồn, đối chiếu các nhóm chức năng và báo cáo. Không có bộ test tự động/package manifest đi kèm.
- Đã chạy `node --check` cho **12 file trong `js/` và `vendor/xlsx-lite.js`**, tổng **13/13 đạt** với Node v26.13.0. Chỉ xác nhận cú pháp, không chứng minh hành vi trình duyệt.
- Đã kiểm tra ZIP/XML hai workbook: đều đọc được, ZIP CRC hợp lệ. Mẫu nhân viên có 66 hàng XML gồm header (65 hàng dữ liệu); mẫu giải có 6 hàng gồm header (5 giải). Không nhầm dữ liệu mẫu này với bộ 85 nhân viên mà báo cáo E2E cũ sử dụng.
- Đã xem hai ảnh: `Logo.jpg` là logo CONDOR; PNG là nền đỏ/vàng Tết, hoa mai/đèn lồng/pháo hoa và dê vàng. Trang không tự tham chiếu trực tiếp hai ảnh này bằng src/href; người dùng có thể upload qua Admin.
- Đã kiểm tra **18/18 tài nguyên local** khai báo trong `index.html`: đều tồn tại; không có ID trùng trong HTML.
- Chưa chạy ứng dụng trong browser, chưa kiểm thử chức năng/visual/audio/fullscreen trong phiên này, chưa truy cập Google hoặc GitHub và chưa kiểm tra dữ liệu IndexedDB thực tế.

## 7. Bản đồ toàn bộ file đầu vào

| File | Vai trò / cách dùng khi tiếp quản |
| --- | --- |
| `CLAUDE.md` | Ràng buộc dự án. Giữ offline/Pages, sửa tăng dần, bảo toàn chức năng. Không sửa file này nếu người dùng chưa yêu cầu rõ. |
| `README.md` | Hướng dẫn vận hành, cấu hình Google và cấu trúc; có vài chỗ lệch snapshot, xem mục 5. |
| `index.html` | Admin + sân khấu Live + modal + Operator; load vendor và các module đúng thứ tự. |
| `js/storage.js` | Promise wrapper IndexedDB, store/schema và thao tác persist. |
| `js/app.js` | AppState, CRUD dữ liệu, chọn giải, nhường giải, render, runDraw, phím tắt/fullscreen. Điểm bắt đầu khi sửa luồng chính. |
| `js/admin.js` | Form, import local/Drive, giải thưởng, upload/preview/apply media, export/reset. |
| `js/lottery.js` | Random công bằng và điều kiện được quay. Không đổi theo UI. |
| `js/wheel.js` | SVG wheel, segment, góc dừng, easing, animateTo, settle, opacity. |
| `js/excel.js` | Validate/parse nhân viên và giải từ workbook, aliases tiêu đề, warnings. |
| `js/export.js` | Export winner và tạo mẫu giải; tên kết quả vẫn cố định `Lucky_Draw_Result_2027.xlsx`. |
| `js/drive-import.js` | Lazy Google scripts, OAuth scope drive.file, Picker Excel/Sheets/media, tải Blob/File. |
| `js/background.js` | Cấu hình nền mặc định, apply dùng chung Admin/Live, nén ảnh. |
| `js/audio.js` | AudioContext, âm tổng hợp, decode file upload, background music, mute/volume. |
| `js/effects.js` | Canvas particles, ambient, confetti/pháo hoa, giảm chuyển động và quản lý loop. |
| `js/operator-mode.js` | Nhận iPad, preference localStorage, banner, popover và proxy tới chức năng có sẵn. |
| `css/style.css` | Styles chính Admin/Live, wheel stage, popup, bảng, nền và controls. |
| `css/animations.css` | Keyframe reveal/glow/countdown/bulb chase; cần đồng bộ thông số đèn với wheel.js. |
| `css/responsive.css` | Các màn hình desktop/4K/laptop/tablet và Admin. |
| `css/safari-mobile.css` | dvh/safe-area/touch và layout iPad/iPhone. |
| `css/ipad-operator.css` | Override được gate bởi body.operator-mode; load sau safari-mobile.css. |
| `vendor/xlsx-lite.js` | ZIP/DEFLATE/XML và đọc/ghi XLSX nội bộ, không CDN. |
| `Mau_Danh_Sach_Nhan_Vien.xlsx` | Mẫu có dữ liệu nhân viên; không chép tên/danh sách cá nhân vào báo cáo bàn giao. |
| `Mau_Danh_Sach_Giai_Thuong.xlsx` | Mẫu 5 giải, cột STT/Tên giải/Chi tiết giải/Số lượng. |
| `Logo.jpg` | Logo CONDOR, asset để upload. |
| `ChatGPT Image Jul 25, 2026, 09_29_41 AM.png` | Asset nền Tết để upload. |
| `HUONG_DAN_DEPLOY_GITHUB_PAGES.html` | Hướng dẫn người dùng tạo repo/push/Pages/Google Cloud và xử lý lỗi; không chứng minh đã deploy. |
| `CONDOR_LUCKY_DRAW_MULTI_EVENT_AUDIT.md` | Audit multi-event/Drive thế hệ cũ; một số kết luận đã bị code mới thay thế. |
| `GOOGLE_DRIVE_PICKER_UPGRADE_REPORT.md` | Báo cáo chuyển media sang Picker; nêu thiếu credentials và test giả lập. |
| `EXTERNAL_USER_E2E_TEST_REPORT.md` | Báo cáo luồng chính desktop, export thiếu description, OAuth/Pages/fullscreen chưa xác nhận đủ. |
| `SAFARI_IPAD_IPHONE_COMPATIBILITY_REPORT.md` | 27/07/2026; kiểm tra WebKit, lỗi đã sửa và hiện tượng tap chưa kết luận. |
| `IPAD_OPERATOR_MODE_REPORT.md` | 28/07/2026; Operator Mode, 8 viewport, regression desktop và giới hạn audio môi trường. |

## 8. Quy trình bàn giao hai chiều

### Khi bắt đầu phiên (Codex hoặc Claude)

1. Đọc file này → `CLAUDE.md` → báo cáo/mã nguồn liên quan yêu cầu mới.
2. Kiểm tra file hiện tại; nếu Git đã được thêm thì đọc status/diff. Mã nguồn thực tế được ưu tiên hơn mô tả cũ; yêu cầu mới của người dùng quyết định phạm vi công việc.
3. Nhận checkpoint ở mục 1, chọn ID công việc hoặc ghi rõ yêu cầu mới. Không tự xem backlog đề xuất là lệnh triển khai/deploy.
4. Không cùng sửa một nhóm file trong hai phiên đồng thời. Đảm bảo bàn giao bản file mới nhất trước khi đổi công cụ.
5. Không reset dữ liệu thật chỉ để test; dùng profile/origin dữ liệu thử. Giữ logic random, nhường giải, persistence và khả năng offline khi sửa UI.

### Trước khi kết thúc phiên

1. Cập nhật mục 1: ngày, agent, công việc vừa xong, trạng thái, việc đang dở và bước tiếp theo cụ thể.
2. Cập nhật bảng mục 4: giữ ID ổn định; ghi đã xong/chưa xong cùng file và bằng chứng. Không xóa tồn đọng chỉ vì báo cáo khác ghi READY.
3. Ghi những file đã sửa, check đã chạy và kết quả; phân biệt đọc source / mock / browser thật / thiết bị vật lý. Nêu rõ điều chưa test.
4. Nếu có Git, ghi branch/commit và dirty files. Nếu không có, ghi rõ danh sách file thay đổi; không bịa commit/deployment URL.
5. Thêm một dòng nhật ký phía dưới. Không ghi credential, access token hoặc dữ liệu nhân viên vào log.

### Mẫu checkpoint cho phiên tiếp theo

```text
Ngày / agent:
Yêu cầu đang xử lý / ID:
Đã hoàn tất:
File đã sửa:
Kiểm thử đã chạy / kết quả:
Chưa kiểm thử / giới hạn:
Việc còn dở / blocker:
Bước tiếp theo cụ thể:
Git branch / commit / dirty files (hoặc chưa có Git):
```

### Câu lệnh giao việc có thể dùng cho cả Codex và Claude

```text
Đọc PROJECT_HANDOFF.md và CLAUDE.md trong thư mục dự án, kiểm tra mã nguồn
hiện tại rồi tiếp tục theo yêu cầu sau: [điền công việc]. Giữ chức năng đang
hoạt động. Khi kết thúc, cập nhật checkpoint, backlog và nhật ký trong
PROJECT_HANDOFF.md, ghi rõ những gì đã kiểm thử và chưa kiểm thử.
```

## 9. Nhật ký bàn giao

| Ngày | Agent | Công việc | Kết quả / bước tiếp theo |
| --- | --- | --- | --- |
| 15/11/2026 | Codex | Rà soát snapshot 31 file, source/tài liệu/Excel/ảnh; kiểm tra cú pháp và tạo file bàn giao. | 13 JS đạt syntax; phát hiện tài liệu lệch hiện trạng; không sửa app. Phiên sau nhận yêu cầu mới, ưu tiên kiểm chứng H01–H03 trước sự kiện. |
| 15/11/2026 | Codex | Review UI/UX từ source; thêm `UI_UX_REVIEW.md`. | Nêu U01–U04: chuyển giải giữa lượt, once-listener nhường giải, volume nhạc, shortcut trên button. VM xác nhận volume .2 vẫn là 1 và Enter trên BUTTON gọi runDraw. Browser chặn file:// nên chưa có screenshot/visual audit. Không sửa ứng dụng; chờ người dùng chọn phạm vi triển khai. |

| 15/11/2026 | Codex | Triển khai 6 UI/UX + 4 chức năng được người dùng yêu cầu. | 23/23 test DOM/IndexedDB đạt; thêm backup đầy đủ, pending/retry atomic, export snapshot, accessibility/motion. Không có browser/device visual QA hoặc deployment. Bước tiếp theo: mở app trên máy vận hành và nghiệm thu theo báo cáo triển khai. |

| 15/11/2026 | Codex | Push main và kiểm tra GitHub Pages repo dinhnamkha/lucky-draw. | Commit ứng dụng b4589f4; trang và 7 JS/CSS chính trả HTTP 200, nội dung khớp local. Link test https://dinhnamkha.github.io/lucky-draw/ . Không có visual/device QA mới. |
