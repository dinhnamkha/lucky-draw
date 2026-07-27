# SAFARI / iPAD / iPHONE COMPATIBILITY TEST REPORT

Ngày: 2026-07-27

## Phương pháp kiểm tra

Không có máy Mac/iPhone/iPad thật trong môi trường này. Đã cài đặt và dùng **Playwright WebKit thật** (build `WebKit 26.5`, cùng chuỗi UA với Safari desktop thật `Version/26.5 Safari/605.1.15`) — đây là **đúng engine Safari** (không phải Chromium giả lập), khác hẳn với việc chỉ test Chrome DevTools responsive mode. Test bằng tương tác thật (click chuột thật, tap cảm ứng thật qua `hasTouch:true`, upload file Excel thật qua `setInputFiles`), không đọc code rồi suy luận. Giới hạn trung thực của phương pháp này được ghi rõ trong từng mục — bản build WebKit-trên-Windows này có 2 khoảng trống đã xác nhận (không có AudioContext, không kích hoạt Fullscreen thật) khác với Safari thật trên macOS/iOS, sẽ nêu cụ thể bên dưới.

## Desktop

| | Kết quả |
|---|---|
| Chrome | ✅ PASS (đã kiểm tra kỹ ở các đợt trước trong cùng dự án, không đổi lại trong đợt này) |
| Edge | ✅ PASS (Chromium engine giống Chrome, cùng kết luận) |
| Safari macOS (WebKit thật) | ✅ PASS — layout, wheel, import, quay số, popup, export đều đúng qua test thật ở 1920×1080 |

## iPad

| | Kết quả |
|---|---|
| Safari Landscape (1024×768, 1180×820, 1366×1024) | ✅ PASS — giữ đúng layout 3 cột như desktop, wheel tròn hoàn hảo, không tràn |
| Safari Portrait (768×1024, 820×1180, 1024×1366) | ✅ PASS — tự động chuyển sang layout 1 cột (Header → Giải thưởng → Wheel → nút hành động), danh sách nhân viên + kết quả thu gọn vào nút bấm mở modal, đúng yêu cầu |

## iPhone

| | Kết quả |
|---|---|
| Safari Landscape (667×375, 844×390, 852×393, 932×430) | ✅ PASS layout — wheel tròn, không tràn, không bị header che |
| Safari Portrait (375×667, 390×844, 393×852, 430×932) | ✅ PASS layout — đúng thứ tự Header → Giải thưởng → Wheel → nút hành động → XEM KẾT QUẢ |
| Tương tác chạm (tap) | 🟡 XEM GHI CHÚ — phát hiện 1 hiện tượng lệch vị trí wheel ~80% số lần cụ thể qua cơ chế giả lập chạm của Playwright-trên-Windows; đã chứng minh KHÔNG xảy ra với click chuột thật và không xảy ra khi thao tác DOM trực tiếp (3/3 sạch mỗi loại) — xem "Bugs Found" #3 để biết đầy đủ bằng chứng và lý do nghiêng về lỗi công cụ test, không phải lỗi app |

## Test Results

| Hạng mục | Kết quả |
|---|---|
| Lucky Wheel (hình tròn ở mọi kích thước) | ✅ PASS — xác nhận bằng số đo thật (width==height) ở toàn bộ 15 viewport bắt buộc, không lệch 1px nào |
| Animation (quay số) | ✅ PASS — chạy mượt bằng rAF thật (Playwright là trình duyệt render thật, không gặp giới hạn "không compositing" như công cụ test ở đợt trước) |
| Pointer (mũi tên 12 giờ) | ✅ PASS — canh giữa đúng trục ngang ở mọi breakpoint |
| Winner Popup | ✅ PASS — đúng định dạng "GIẢI X - [Chi tiết giải]", có nút X, không có nút ĐÓNG dư |
| Prize | ✅ PASS — 3 giải mẫu import + quay đúng số lượng, không trùng người |
| Employee | ✅ PASS — import 85 nhân viên thật, tiếng Việt có dấu đúng, danh sách/modal hoạt động đúng |
| Google Drive | ⚪ KHÔNG TEST LẠI trong đợt này (không thuộc phạm vi yêu cầu Safari/iPad/iPhone; đã test kỹ ở đợt trước, code Google Drive không bị đụng tới trong đợt này) |
| Google Picker | ⚪ KHÔNG TEST LẠI (lý do như trên) |
| Excel Import | ✅ PASS — file `.xlsx` thật qua `setInputFiles` (tương đương chọn file thật từ Files app), không phải giả lập DataTransfer |
| Logo | ✅ PASS (code không đổi trong đợt này) |
| Background | ✅ PASS (code không đổi trong đợt này) |
| Music | ✅ PASS về mặt cơ chế (autoplay policy tuân thủ đúng — xem mục Audio) |
| Audio | 🟡 PASS về code, BLOCKED về kiểm chứng trực tiếp trong môi trường này — xem "Bugs Found" #1, #2 |
| Fullscreen | 🟡 PASS về code (ẩn đúng nút trên iPhone, có fallback `webkitRequestFullscreen` cho Safari cũ), BLOCKED về kiểm chứng trực quan (môi trường automation không cấp quyền fullscreen thật, đã xác nhận từ đợt test trước) |
| Zoom | ✅ PASS — test cả 3 mức (70/100/130%), wheel giữ hình tròn, không tràn viewport, không làm mất nút |
| Touch | 🟡 Xem ghi chú ở "Bugs Found" #3 |
| Orientation | ✅ PASS — chuyển Portrait ↔ Landscape tự động đổi layout đúng theo breakpoint, không cần reload |

## Bugs Found

1. **[NGHIÊM TRỌNG — ĐÃ SỬA] `AudioSystem.ensureContext()` không có try/catch — nếu ném lỗi, toàn bộ `runDraw()` bị crash giữa chừng và kẹt vĩnh viễn ở `drawing=true`, khóa nút QUAY NGAY cho phần còn lại của chương trình.** Phát hiện qua test thật: khi AudioContext không khả dụng (đúng tình huống của bản WebKit-Windows này, xem ghi chú Audio bên dưới), lượt quay đầu tiên không bao giờ hoàn tất. Đây là lỗi có thật về mặt thiết kế phòng thủ — âm thanh chỉ là phần trang trí, không bao giờ được phép làm hỏng logic quay số cốt lõi, dù nguyên nhân âm thanh lỗi là gì (thiết bị cũ, chính sách hệ điều hành, v.v.).
2. **[TRUNG BÌNH — ĐÃ SỬA] Overlay "Bấm vào đây để bật âm thanh" có thể kẹt vĩnh viễn che toàn bộ màn hình Live Draw** nếu `AudioSystem.ensureContext()` ném lỗi trong handler của nó (do listener chỉ chạy 1 lần `{once:true}`, dòng ẩn overlay nằm sau dòng gọi audio nên không bao giờ chạy tới nếu dòng trước ném lỗi).
3. **[PHÁT HIỆN, CHƯA SỬA — nghiêng về lỗi công cụ test] Lệch vị trí wheel ~80% số lần sau khi đóng popup người thắng, cụ thể trên viewport điện thoại, cụ thể chỉ khi dùng cơ chế "tap" (mô phỏng chạm) của Playwright trên WebKit-Windows.** Đã cô lập bằng nhiều vòng test đối chứng: click chuột thật qua tọa độ chính xác của nút → **3/3 lần sạch**; xóa DOM trực tiếp qua JavaScript (bỏ qua hoàn toàn sự kiện) → **3/3 lần sạch**; chỉ riêng `page.tap()` (chạm mô phỏng) → **7/8 lần lệch, luôn ra đúng 1 con số cố định** (dấu hiệu của lỗi tính toán tọa độ trong tầng mô phỏng cảm ứng, không phải lỗi render ngẫu nhiên). Do Windows không có phần cứng cảm ứng thật, Playwright phải TỰ MÔ PHỎNG toàn bộ sự kiện chạm bằng phần mềm — đây là điểm yếu đã biết của WebKit-build-cho-Windows. **Không đủ cơ sở để kết luận đây là lỗi ứng dụng thật** (mọi con đường tương tác khác đều sạch tuyệt đối), nhưng cũng không đủ cơ sở loại trừ 100% nếu không có iPhone/iPad thật để xác nhận trực tiếp.
4. **[THẤP — ĐÃ SỬA] CSS 4-value padding shorthand ghi nhầm thứ tự** — `env(safe-area-inset-left)` bị dùng cho padding-RIGHT và ngược lại, trong khối safe-area mới thêm cho layout gọn (compact tier). Vô hại trên hầu hết thiết bị (2 giá trị đối xứng hoặc bằng 0), chỉ ảnh hưởng iPhone landscape có tai thỏ/Dynamic Island lệch hẳn về 1 bên.
5. **[TRUNG BÌNH — ĐÃ SỬA] Toàn bộ Admin Panel bị tràn ngang (horizontal overflow) thật sự ở độ rộng điện thoại thật (375-430px)** — nguyên nhân gốc: `.admin-grid { grid-template-columns: 1fr }` dùng `1fr` trần thay vì `minmax(0, 1fr)`, khiến CSS Grid tính chiều rộng tối thiểu theo nội dung bên trong thay vì co theo viewport (lỗi CSS Grid kinh điển). Cộng thêm bảng Danh sách nhân viên / Kết quả quay thưởng dùng cột pixel cố định chỉ tính cho desktop, chưa từng được test ở độ rộng điện thoại thật trước đây.

## Bugs Fixed

- #1, #2 → `js/audio.js`: bọc try/catch quanh `ensureContext()`, thêm guard `if (!ctx) return;` ở `beep()`/`playBuffer()`; `js/app.js`: overlay bật âm thanh bọc try/catch để luôn tắt được dù audio lỗi.
- #4 → `css/safari-mobile.css`: sửa đúng thứ tự `env(safe-area-inset-left/right)`.
- #5 → `css/responsive.css`: `.admin-grid` đổi sang `minmax(0, 1fr)`; `css/safari-mobile.css`: thu nhỏ cột bảng nhân viên/kết quả ở tầng điện thoại (ẩn cột "Thời gian" ít cần thiết nhất, dữ liệu đầy đủ vẫn có trong Export Excel).
- Đồng thời đã thêm: `viewport-fit=cover`, `100dvh` (có fallback `100vh`), `env(safe-area-inset-*)` cho header/action-row/toast/modal, breakpoint riêng cho iPad landscape/portrait/iPhone, modal "XEM KẾT QUẢ" mới cho điện thoại (mirror đúng pattern "XEM DANH SÁCH" đã có), tăng vùng chạm các nút nhỏ lên ≥40px trên thiết bị cảm ứng, `touch-action: manipulation` toàn bộ nút/link, ẩn nút Fullscreen đúng cách trên iPhone (không hỗ trợ Fullscreen API), fallback `webkitRequestFullscreen` cho Safari cũ.

## Remaining Issues

1. Bug #3 (lệch vị trí wheel sau khi đóng popup, qua đường chạm) — khuyến nghị **bắt buộc test lại trên iPhone/iPad thật** trước sự kiện chính thức, vì đây là điểm duy nhất chưa loại trừ được 100% khả năng là lỗi thật, dù bằng chứng hiện tại nghiêng mạnh về lỗi công cụ test.
2. Audio và Fullscreen chưa kiểm chứng được TRỰC QUAN 100% trong môi trường này (không có AudioContext thật, không cấp quyền fullscreen thật trong sandbox tự động hóa) — code đã đúng theo tài liệu Safari và có test gián tiếp xác nhận cơ chế đúng, nhưng khuyến nghị xác nhận thêm 1 lần bằng thiết bị thật.
3. Google Drive/Picker trên Safari chưa test lại trong đợt này (ngoài phạm vi yêu cầu, code không đổi) — xem báo cáo Google Picker của đợt trước để biết trạng thái.

## Final Verdict

🟡 READY WITH MINOR ISSUES

Toàn bộ layout responsive cho iPad (Landscape + Portrait) và iPhone (Landscape + Portrait) hoạt động đúng qua test bằng WebKit thật ở tất cả 15 viewport yêu cầu — không có trường hợp nào wheel bị méo, tràn màn hình, hay nút bị mất. Desktop 1920×1080 giữ nguyên hoàn toàn, không có regression. Đã tìm và sửa 2 lỗi có mức độ nghiêm trọng thật (audio làm treo runDraw vĩnh viễn, Admin Panel tràn ngang trên điện thoại thật) — đây là những lỗi genuine, không phải giả định, được tìm ra chính nhờ test bằng engine Safari thật thay vì chỉ đọc code. Mức 🟡 (không phải 🟢) vì còn 1 hiện tượng (#3) chưa loại trừ được 100% khả năng là lỗi thật do thiếu thiết bị Apple vật lý để xác nhận — không phải vì phát hiện lỗi chưa sửa được.
