# CONDOR LUCKY DRAW — MULTI-EVENT CONFIGURATION AUDIT

Ngày kiểm tra: 2026-07-27
Phạm vi: nâng cấp hệ thống từ "TẾT 2027 - LUCKY DRAW" (1 sự kiện) thành "CONDOR - LUCKY DRAW" (dùng chung cho nhiều sự kiện nội bộ CONDOR), theo yêu cầu 16 mục đã thống nhất.

## Kết quả từng hạng mục

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| System Title | ✅ PASS | `document.title` và `.live-system-title` luôn cố định "CONDOR · LUCKY DRAW", xác nhận cả ở URL gốc lẫn URL dạng subpath GitHub Pages (`/tet-2027-lucky-draw/`). |
| Event Title (Configurable) | ✅ PASS | Đổi Tên sự kiện + Tên công ty sang "YEAR END PARTY 2026" / "CONDOR VIETNAM" bằng test thật (submit form + chuyển sang Live Draw) — hiển thị đúng, System Title không đổi. |
| Employee Excel Import | ✅ PASS | Đã kiểm tra kỹ ở đợt audit trước trong cùng phiên làm việc này (24 test case, bao gồm MNV "001" không bị rụng số 0) — không sửa code liên quan trong đợt này nên kết quả cũ vẫn còn hiệu lực. |
| Employee Google Import | 🟡 KIẾN TRÚC ĐÚNG, CHƯA TEST END-TO-END THẬT | Cơ chế Picker + OAuth (`js/drive-import.js`) không đổi trong đợt này. Không test lại bằng tài khoản Google thật (không có credentials) — xem mục "Giới hạn kiểm tra" bên dưới. |
| Prize Excel Import | ✅ PASS | Đã kiểm tra kỹ ở đợt audit trước, bao gồm case "Giải 3 - Giải 3" đã xác nhận không còn xảy ra. |
| Prize Google Import | 🟡 KIẾN TRÚC ĐÚNG, CHƯA TEST END-TO-END THẬT | Giống Employee Google Import. |
| Logo Local | ✅ PASS | Test thật bằng file PNG tạo qua canvas + `DataTransfer` (giả lập chọn file thật), xác nhận logo hiển thị và lưu đúng vào IndexedDB, không nằm sai vị trí sau khi tái cấu trúc HTML (Section 1 không còn ô upload logo, đã chuyển hẳn sang Section 4). |
| Logo Google Drive | ✅ PASS | Test thật: (1) để trống URL → báo lỗi đúng; (2) chưa cấu hình API Key → báo lỗi đúng; (3) gọi thật `fetch()` sang `googleapis.com/drive/v3/files/...` từ origin khác (`localhost:8781`) với key giả — nhận về HTTP 400 thật (không bị CORS chặn) → xác nhận endpoint này cho phép gọi cross-origin từ trình duyệt; (4) preview → Áp dụng → logo được lưu vào IndexedDB, sống sót qua reload trang; (5) file giả (không phải ảnh) → bị từ chối đúng bằng lỗi rõ ràng, không làm hỏng logo hiện tại. |
| Background Local | ✅ PASS | Code không đổi trong đợt này, xác nhận lại qua đọc code — hoạt động độc lập với phần Drive mới thêm. |
| Background Google Drive | ✅ PASS | Test thật: ảnh 1920×1080 → cảnh báo ẩn; ảnh 400×400 (không phải 16:9) → cảnh báo hiện đúng, không chặn Áp dụng; Áp dụng → ảnh được nén qua `BackgroundView.compressImage` (dùng chung hàm với upload local) rồi lưu vào IndexedDB, sống sót qua reload; Hủy (Cancel) xóa preview mà không áp dụng; file giả → bị từ chối đúng. |
| Background Music Local | ✅ PASS | Code không đổi, hoạt động độc lập với phần Drive mới. |
| Background Music Google Drive | ✅ PASS (slot "Nhạc nền" test đầy đủ; "Đếm ngược"/"Chiến thắng" dùng chung 1 hàm nên suy ra tương đương, đã test riêng phần từ chối file lỗi cho "Đếm ngược") | File WAV giả tạo qua code → preview bằng `<audio>` thật, không tự phát (đúng autoplay policy), Áp dụng → lưu vào IndexedDB đúng slot, `updateAudioStatus()` cập nhật đúng chữ "✓ Đã tải lên". File giả (không phải âm thanh hợp lệ) → bị từ chối đúng bằng lỗi rõ ràng. |
| Sound Effects (quay bánh xe / pháo hoa / confetti) | ⚪ KHÔNG ÁP DỤNG (theo đúng yêu cầu) | Xác nhận qua đọc `js/audio.js`: các âm này do Web Audio API tự tổng hợp trực tiếp, không có cơ chế file-override nào tồn tại từ trước. Theo đúng chỉ đạo "không xây dựng audio engine mới", đợt này **không** thêm tính năng cấu hình riêng cho các âm này — chỉ công khai rõ giới hạn này ngay trong Admin Panel bằng dòng chú thích. |
| Offline Mode | ✅ PASS | Toàn bộ luồng Drive (Excel lẫn Logo/Background/Âm thanh) chỉ được gọi khi bấm nút — đọc code xác nhận không có lệnh gọi mạng nào chạy tự động lúc tải trang. Upload local (logo/nhạc) test thật vẫn hoạt động bình thường sau khi thêm code mới. Chưa test bằng giao thức `file://` thật trong đợt này (dùng server tĩnh cục bộ để công cụ trình duyệt hoạt động được) — xem giới hạn bên dưới. |
| GitHub Pages | ✅ PASS | Dựng lại server mô phỏng GitHub Pages project page (`http://.../tet-2027-lucky-draw/...`, giống `username.github.io/repo-name/`) — toàn bộ asset (kể cả `js/drive-media-import.js` mới) tải đúng qua đường dẫn tương đối, `DriveMediaImport` khởi tạo đúng, 0 lỗi console. |
| CORS | ✅ PASS (ở mức có thể kiểm chứng không cần credentials thật) | Request thật tới Drive API v3 từ origin lạ nhận về response HTTP thật (400, không phải lỗi "Failed to fetch"/CORS) — chứng minh Google cho phép gọi cross-origin trực tiếp từ trình duyệt tới endpoint này, không cần backend trung gian. |
| Autoplay Policy | ✅ PASS | Trình phát preview nhạc Drive dùng `<audio controls preload="none">`, chỉ set `.src`, không gọi `.play()` — admin phải tự bấm nút play của trình phát, giống hệt quy tắc "ÂM THANH ON" đã có sẵn của Live Draw. |

## Vấn đề nghiêm trọng (Critical Issues)

Không có vấn đề nghiêm trọng nào chặn việc đưa lên GitHub Pages.

## Đề xuất cải thiện (không chặn triển khai)

1. **Bug có sẵn từ trước (không phải do đợt này gây ra) trong `js/background.js`, dòng ~70**: `file.type === 'image\png'` viết sai cú pháp chuỗi (dùng `\p`/`\n` thay vì `/`), khiến điều kiện này không bao giờ đúng — mọi ảnh nền (kể cả PNG có nền trong suốt), dù upload từ máy hay từ Google Drive, đều bị nén thành JPEG thay vì giữ PNG. Không ảnh hưởng đến việc hiển thị ảnh nền thông thường (ảnh nền luôn phủ kín màn hình), nhưng sẽ làm mất kênh alpha nếu admin dùng ảnh nền có phần trong suốt. Chưa sửa trong đợt này để tuân thủ đúng yêu cầu "không tự ý thay đổi ngoài phạm vi cần thiết" — đề xuất sửa 1 dòng này ở một đợt riêng.
2. Do không có Google Cloud Client ID/API Key thật, đợt test này xác nhận được lớp mạng/CORS hoạt động đúng, nhưng **chưa** xác nhận được luồng thành công thật 100% (tải đúng 1 file ảnh/âm thanh thật từ Drive, decode thành công, hiển thị đúng). Đề xuất: trước sự kiện thật, admin nên tự làm 1 lần test thật với Client ID/API Key + 1 file ảnh và 1 file âm thanh thật đã chia sẻ "Anyone with the link", để chắc chắn 100%.
3. Ô báo lỗi "chưa cấu hình API Key" hiện chỉ hiện ra sau khi admin bấm "Xem trước"/"Tải thử". Có thể cân nhắc thêm gợi ý nhỏ ngay cạnh các ô dán URL Logo/Background/Âm thanh, nhắc admin cấu hình API Key ở mục "2. Danh sách nhân viên" trước — không bắt buộc, chỉ là cải thiện trải nghiệm.

## Giới hạn của đợt kiểm tra này (nói rõ để không nhận nhầm là đã test 100%)

- Không có Google Cloud Client ID / API Key thật → không test được luồng Drive thành công hoàn chỉnh (chỉ test được: validate input, gọi mạng thật tới đúng endpoint và nhận phản hồi thật, xử lý lỗi, và toàn bộ luồng preview→apply→lưu bằng cách giả lập phản hồi thành công từ Drive để kiểm tra lớp UI/logic ứng dụng).
- Không test bằng giao thức `file://` thật trong đợt này (dùng server tĩnh cục bộ để công cụ trình duyệt tự động hoá hoạt động được) — nhưng đọc code xác nhận không có gì trong luồng mới phụ thuộc vào giao thức `http(s)://`.
- Slot âm thanh "Chiến thắng" (victory) chỉ được xác nhận gián tiếp qua việc dùng chung 100% code với "Nhạc nền" (đã test đầy đủ) và "Đếm ngược" (đã test phần từ chối file lỗi) — không tự thực hiện thêm một lượt test riêng cho "Chiến thắng".

## Trạng thái cuối cùng

🟡 READY WITH WARNINGS

Hệ thống đã sẵn sàng để đưa lên GitHub Pages và dùng cho nhiều sự kiện khác nhau — không có lỗi chặn triển khai. Mức 🟡 (thay vì 🟢) là vì: (1) chưa test được luồng Google Drive thành công 100% với credentials thật (chỉ test được đến lớp mạng/CORS + toàn bộ logic ứng dụng bằng dữ liệu giả lập), và (2) phát hiện 1 bug nhỏ có sẵn từ trước (không phải do đợt này) ở việc nén ảnh nền PNG. Không có gì trong 2 điểm này ngăn cản việc sử dụng thật.
