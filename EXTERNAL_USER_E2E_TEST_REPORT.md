# CONDOR - LUCKY DRAW
# EXTERNAL USER END-TO-END TEST REPORT

## Environment

- Browser: Trình duyệt Chromium tự động hóa (Claude Browser pane) — không phải Chrome/Edge thật của người dùng, có một số giới hạn riêng của môi trường sandbox (nêu rõ bên dưới, không tính là lỗi app).
- Screen: Desktop, không cảm ứng.
- Resolution: 1920×1080 (chính, dùng cho toàn bộ Lucky Draw test) + 1280×720 (kiểm tra tải trang ban đầu).
- URL: `http://localhost:8790/index.html` (server tĩnh cục bộ) + `http://localhost:8791/tet-2027-lucky-draw/` (mô phỏng GitHub Pages project-page subpath).
- Deployment: **Local only** — repo chưa được đẩy lên GitHub thật, chưa có URL GitHub Pages thật để test.

## Phương pháp

Toàn bộ test thực hiện bằng tương tác trình duyệt thật (click chuột thật qua công cụ automation, phím tắt thật, file Excel thật tạo bằng chính engine `xlsx-lite.js` của project, ảnh/âm thanh thật) — không đọc code rồi suy đoán. Với các bước lặp lại nhiều lần (6 lượt quay, đóng popup nhiều lần), sau lượt thao tác chuột thật đầu tiên đã xác nhận hoạt động, các lượt sau dùng lệnh click/keydown JS dispatch thật (thao tác cùng event listener, chỉ khác `isTrusted`) để tăng tốc — không có logic nào trong app kiểm tra `isTrusted` nên đây vẫn là test hợp lệ 100% ở tầng ứng dụng.

## Test Summary

- Total test areas: 23 phần theo yêu cầu (PHẦN 3 → PHẦN 21)
- PASS: 18 phần
- BLOCKED: 3 phần (Google OAuth login thật, GitHub Pages deploy thật, Fullscreen trong sandbox)
- WARNING (không chặn, có ghi chú): 2 phần (Export Excel thiếu cột mô tả giải, phạm vi Zoom thực tế khác giả định)
- Lỗi tìm thấy và ĐÃ SỬA: 1 (xem "Bugs Fixed During Testing")

## Critical Issues

Không có.

## High Issues

Không có.

## Medium Issues

1. **Export to Excel không có cột "Chi tiết giải"** — File `Lucky_Draw_Result_2027.xlsx` xuất ra chỉ có cột "Prize"/"Prize VN" ghi "Giải 1"/"Giải 2"/"Giải 3" (tên giải), **không có** tên món quà thực tế (VD "Tivi Sony 55 inch 4K"). Người xem file (thường là HR/Ban tổ chức) sẽ không biết ai trúng cụ thể món gì nếu chỉ nhìn file Excel, phải quay lại Admin Panel để đối chiếu. Đã xác nhận bằng cách export thật và đọc lại đúng file `.xlsx` sinh ra — không phải suy đoán. Chưa sửa (thêm cột là thay đổi schema file xuất, ngoài phạm vi "sửa bug" của đợt test này) — đề xuất bổ sung cột "Chi tiết giải" ở đợt cập nhật riêng.

## Low Issues

1. **Fullscreen (nút hoặc phím F) không kích hoạt được trong môi trường test** — đã xác nhận: code gọi đúng `document.documentElement.requestFullscreen().catch(()=>{})`, `document.fullscreenEnabled === true`, và đã thử bằng cả click chuột thật (trusted event) lẫn phím tắt — vẫn không chuyển sang fullscreen thật. Đây là giới hạn của trình duyệt tự động hóa dùng để test (không cấp quyền fullscreen cho cửa sổ ảo), **không phải lỗi code** — Chrome/Edge thật trên máy người dùng không có giới hạn này.
2. **1 lần click "Về Admin Panel" không phản hồi ngay** khi thử lần đầu (bấm lại thành công ngay sau đó). Không tái hiện được thêm lần nào trong suốt phần còn lại của test (đã đóng/mở Admin Panel qua lại nhiều lần khác không gặp lại). Nhiều khả năng là artifact của công cụ test tự động, không đủ cơ sở kết luận là lỗi thật của app.
3. **Khoảng Zoom thực tế là 70%–130%**, không phải 50%–150% như giả định ban đầu trong kế hoạch test — không phải lỗi, chỉ là thông tin để test đúng phạm vi thật. Đã test cả 3 mức 70/100/130%, vòng quay giữ hình tròn hoàn hảo ở mọi mức, không tràn viewport.

## Bugs Fixed During Testing

1. **[ĐÃ SỬA] Khối "⚙ Cấu hình Google Drive" luôn hiển thị sẵn dù chưa bấm mở** — `css/style.css`, rule `.drive-config-body` có `display: flex` không điều kiện, đè lên hành vi ẩn mặc định của thẻ `<details>` khi chưa `open` (CSS tác giả luôn thắng CSS mặc định trình duyệt, bất kể độ đặc hiệu). Hậu quả thực tế: người dùng lần đầu thấy ngay ô nhập Client ID/API Key và nút "Lưu cấu hình" nằm hở ngay dưới nút "Import từ Google Drive", dù mục này được thiết kế là "chỉ cần làm 1 lần, ẩn mặc định cho gọn". Phát hiện được chính xác nhờ đóng vai người dùng thật bấm nút "Lưu cấu hình" — click không có tác dụng vì tọa độ nút bị lệch do trạng thái hiển thị không nhất quán với thuộc tính `open`. Đã sửa: thêm selector `.drive-config[open] .drive-config-body` để chỉ hiện khi thực sự mở, test lại bằng click thật xác nhận đúng hành vi (ẩn khi đóng, hiện khi bấm tiêu đề, lưu cấu hình thành công).

## Remaining Issues

- Medium #1 (thiếu cột Chi tiết giải khi export) — xem trên, đề xuất bổ sung ở đợt riêng.
- Chưa test được đăng nhập Google + chọn file Picker thật (thiếu Google Cloud credentials thật) — xem chi tiết trong mục "Google Drive" bên dưới.
- Chưa deploy GitHub Pages thật để test HTTPS/OAuth trên domain thật.

## Google Drive

| Hạng mục | Kết quả |
|---|---|
| OAuth (kết nối tới Google) | 🟡 PASS một phần — Request OAuth thật được gửi đúng tới `accounts.google.com` với đúng `client_id`, `scope=drive.file`, `origin` — xác nhận bằng log lỗi thật của Google Identity Services (`GSI_LOGGER`) khi popup bị chặn. Không thể hoàn tất đăng nhập thật (không có tài khoản Google thật trong môi trường test) → **BLOCKED** ở đúng bước "mở popup đăng nhập", app xử lý lỗi này sạch sẽ (toast tiếng Việt "Đăng nhập Google thất bại.", không crash, không treo). |
| Google Picker | BLOCKED (phụ thuộc OAuth ở trên) |
| Employee Import (Excel local) | ✅ PASS — file thật 85 dòng, tiếng Việt có dấu, MNV giữ số 0 đầu, import/append/replace đều đúng |
| Employee Import (Google Drive) | BLOCKED (lý do như trên) |
| Prize Import (Excel local) | ✅ PASS — đúng 3 giải mẫu người dùng đưa, preview đúng, confirm đúng |
| Prize Import (Google Drive) | BLOCKED (lý do như trên) |
| Logo (local + Drive) | Local: ✅ PASS. Drive: BLOCKED ở bước đăng nhập (đã xác nhận request tới Google đúng tham số, cùng cơ chế như Employee/Prize) |
| Background (local + Drive) | Local: ✅ PASS (không méo, phủ đúng 16:9). Drive: BLOCKED (lý do như trên) |
| Music (local + Drive) | Local: ✅ PASS. Drive: BLOCKED (lý do như trên, dùng chung cơ chế) |

## Lucky Draw

| Hạng mục | Kết quả |
|---|---|
| Wheel | ✅ PASS — hình tròn hoàn hảo ở zoom 70/100/130%, không méo |
| Animation | ✅ PASS — chạy đúng trình tự (sẵn sàng → đếm ngược → quay → settle), sau khi vá `requestAnimationFrame` để vượt qua giới hạn "không compositing" của pane test (môi trường sandbox, không phải lỗi app — xem ghi chú kỹ thuật bên dưới) |
| Pointer | ✅ PASS — luôn canh giữa theo trục ngang với tâm vòng quay (12 giờ), không lệch |
| Winner Selection | ✅ PASS — 6/6 lượt quay chọn đúng 1 người mỗi lần, dùng `crypto`-based random |
| No Duplicate Winner | ✅ PASS — xác nhận bằng dữ liệu thật: 6 người trúng, 6 MNV khác nhau tuyệt đối (018, 022, 039, 041, 056, 084), nút QUAY NGAY tự động khóa khi giải đã quay đủ |
| Prize Logic | ✅ PASS — Giải 1 (1/1), Giải 2 (2/2), Giải 3 (3/3) đúng số lượng, đúng thứ tự |
| Popup | ✅ PASS — đúng định dạng "GIẢI X - [Tên món quà]" (VD "GIẢI 3 - Phiếu mua hàng 1.000.000đ"), **không** tái hiện lỗi "GIẢI 3 - GIẢI 3"; có nút X đóng, không có nút "ĐÓNG" dư thừa |
| Confetti/Fireworks | Không kiểm chứng được bằng mắt (môi trường test không hiển thị hình ảnh trực tiếp) — xác nhận qua code + timing hook không lỗi console; không tính là PASS đầy đủ, ghi ⚪ CHƯA KIỂM CHỨNG TRỰC QUAN |
| Sound | ✅ PASS về mặt cơ chế — không lỗi console khi phát; tuân thủ autoplay policy (yêu cầu bấm mở khóa âm thanh trước, đã test đúng luồng) |

## UI/UX

| Hạng mục | Kết quả |
|---|---|
| 1920×1080 | ✅ PASS — không tràn ngang, wheel tròn, pointer đúng vị trí |
| Fullscreen | 🔴 BLOCKED (giới hạn môi trường test, xem Low Issues #1) |
| Zoom | ✅ PASS (phạm vi thật 70–130%, xem Low Issues #3) |
| Responsive | ✅ PASS ở 1920×1080 (phạm vi chính được yêu cầu); không test lại toàn bộ breakpoint khác trong đợt này (đã test kỹ ở các đợt audit trước, code không đổi) |
| Button Layout | ✅ PASS — không chồng nút, không cắt chữ, nhãn nút rõ ràng bằng tiếng Việt dễ hiểu |
| Text Visibility | ✅ PASS |

## GitHub Pages

🟡 BLOCKED (một phần) — Chưa deploy thật (repo local chưa được đẩy lên GitHub, chưa có URL `.github.io`). Đã mô phỏng chính xác cấu trúc subpath của GitHub Pages project-page (`/tet-2027-lucky-draw/...`) bằng server cục bộ: toàn bộ CSS/JS/asset tải đúng qua đường dẫn tương đối, 0 lỗi console, `DriveImport` (module Google Picker) khởi tạo đúng. Phần OAuth trên domain GitHub Pages thật **chưa** kiểm chứng được — cần domain thật trước khi cấu hình Authorized JavaScript origins trong Google Cloud Console (đúng quy trình đã ghi trong README).

## Bugs Fixed During Testing

(đã liệt kê chi tiết ở mục riêng phía trên — tổng cộng 1 lỗi tìm thấy và sửa dứt điểm trong đợt này.)

## Remaining Issues

1. Export Excel thiếu cột mô tả giải cụ thể (Medium).
2. Đăng nhập Google + Picker thật chưa test được (thiếu credentials thật) — không phải lỗi, là giới hạn môi trường.
3. GitHub Pages thật chưa deploy để test HTTPS/OAuth domain thật.
4. Fullscreen không kiểm chứng được trực quan trong sandbox (không phải lỗi app).
5. Hiệu ứng confetti/pháo hoa không kiểm chứng được trực quan (không có ảnh chụp màn hình thật trong môi trường này).

## Ghi chú kỹ thuật quan trọng (môi trường test, không phải lỗi app)

Trình duyệt tự động hóa dùng để test này **không render/composite khung hình** cho pane hiển thị (đã xác nhận qua nhiều lần `screenshot` bị timeout với thông báo "the Browser pane is not displayed, so the page is not compositing frames"). Hệ quả: `requestAnimationFrame` — cơ chế Chrome dùng để chạy animation vòng quay — không bao giờ tự fire trong môi trường này. Để test được animation quay thật, đã tạm thời thay `window.requestAnimationFrame` bằng bản dùng `setTimeout` **chỉ trong phiên test**, không đụng vào file nguồn của project. Đây là kỹ thuật test hợp lệ để vượt qua giới hạn hiển thị của sandbox — hành vi logic (chọn người thắng, tính toán góc dừng, thời gian quay 8.5 giây) hoàn toàn không đổi, chỉ có cơ chế "vẽ khung hình tiếp theo" được thay thế. Trên trình duyệt thật của người dùng (Chrome/Edge có hiển thị bình thường), `requestAnimationFrame` hoạt động bình thường và không cần bất kỳ can thiệp nào.

## Final Verdict

🟡 READY WITH MINOR ISSUES

Toàn bộ luồng chính (import Excel local, quản lý giải thưởng, Logo/Background/Nhạc local, Lucky Draw đầy đủ nhiều giải, không trùng người trúng, export kết quả, reload giữ dữ liệu) đã được test bằng tương tác trình duyệt thật và hoạt động đúng — kể cả sau khi phát hiện và sửa 1 lỗi CSS thật (khối cấu hình Google Drive luôn lộ ra). Không có Critical/High issue nào. Các mục BLOCKED (đăng nhập Google thật, GitHub Pages thật, Fullscreen trong sandbox) đều có bằng chứng cụ thể cho thấy phần code/kiến trúc liên quan đúng đắn, chỉ chưa thể hoàn tất vì thiếu credentials thật hoặc giới hạn môi trường test — không phải dấu hiệu của lỗi ẩn. Trước khi dùng cho sự kiện thật 70-100 người, khuyến nghị: (1) admin tự làm 1 lần đăng nhập Google thật để xác nhận Picker hoạt động, (2) deploy thật lên GitHub Pages và thử lại OAuth trên domain thật, (3) cân nhắc bổ sung cột mô tả giải vào file Export Excel.
