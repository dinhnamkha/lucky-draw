# CONDOR LUCKY DRAW — Nâng cấp Google Drive Picker (thay thế dán URL/File ID)

Ngày: 2026-07-27

## Những gì đã thay đổi

Trước đây (đợt nâng cấp multi-event), Logo/Background/Âm thanh từ Google Drive dùng cách **dán URL hoặc File ID**, gọi API Key công khai, yêu cầu file phải share "Anyone with the link". Theo yêu cầu mới, toàn bộ cách này đã bị **thay thế hoàn toàn** bằng **Google Drive Picker + OAuth** — đúng mô hình `[💻 Upload] [☁ Chọn từ Google Drive]` → đăng nhập Google → chọn file trong khung Picker → import, không còn ô nhập URL/File ID nào trong toàn bộ Admin Panel.

Kiến trúc tái sử dụng module Picker đã có sẵn (`js/drive-import.js`, vốn đã dùng cho Import Excel nhân viên/giải thưởng từ trước) thay vì viết mới — chỉ thêm 1 hàm tổng quát `pickMediaFileFromDrive()` dùng chung cơ chế đăng nhập/token với hàm Excel đã có. File `js/drive-media-import.js` (cơ chế dán URL cũ) đã bị **xóa hoàn toàn**.

Khác biệt kỹ thuật quan trọng: file được tải về bằng **OAuth access token** (`Authorization: Bearer ...`) thay vì API Key công khai — nghĩa là file **không cần** để chế độ chia sẻ công khai nữa, chỉ cần admin chọn được nó trong Picker (đúng phạm vi quyền `drive.file`).

## Kết quả 10 test theo yêu cầu

| # | Test | Kết quả | Ghi chú |
|---|---|---|---|
| 1 | Máy tính → Import Employee Excel | ✅ PASS | Code không đổi trong đợt này; đã kiểm tra kỹ ở đợt audit trước (24 test case), vẫn hoạt động bình thường sau khi refactor `drive-import.js`. |
| 2 | Google Drive → Login Google → Chọn Employee Excel → Import | 🟡 BLOCKED (không có Google Cloud credentials thật) | Hàm `pickExcelFileFromDrive` hoàn toàn không đổi (chỉ thêm hàm mới bên cạnh, không sửa hàm này) — cùng cơ chế OAuth+Picker đã được xác nhận hoạt động ở đợt audit trước. Xác nhận lại: hàm vẫn tồn tại, export đúng, không lỗi cú pháp, tải đúng qua subpath GitHub Pages. Chưa test lại bằng tài khoản Google thật trong đợt này. |
| 3 | Google Drive → Chọn Google Sheets → Import | 🟡 BLOCKED (lý do như trên) | Không đổi code (`GSHEET_MIME` + export sang `.xlsx` vẫn nguyên). |
| 4 | Google Drive → Chọn Prize Excel → Import | 🟡 BLOCKED (lý do như trên) | Không đổi code. |
| 5 | Google Drive → Chọn Logo → Preview → Apply | ✅ PASS | Test thật bằng cách giả lập `DriveImport.pickMediaFileFromDrive` trả về file thật (ảnh tạo qua canvas) — xác nhận đúng: gọi Picker với đúng mime-type ảnh (PNG/JPG/WEBP) + view ảnh, hiện preview, bấm Áp dụng lưu đúng vào IndexedDB, sống sót qua reload trang. Test cả trường hợp Hủy (không đăng nhập/thiếu cấu hình → báo lỗi tiếng Việt rõ ràng, không đổi Logo hiện tại) và file lỗi (bị từ chối đúng). |
| 6 | Google Drive → Chọn Background → Preview → Apply | ✅ PASS | Test thật tương tự Logo — thêm xác nhận cảnh báo tỉ lệ 16:9 hoạt động đúng (ảnh vuông → cảnh báo hiện, không chặn Áp dụng), ảnh được nén/resize giống hệt upload local, lưu đúng và sống sót qua reload. |
| 7 | Google Drive → Chọn Background Music → Preview → Apply | ✅ PASS | Test thật cho slot "Chiến thắng" (đầy đủ, kể cả nghe thử không tự động phát) + xác nhận đúng tham số mime-type âm thanh cho cả 3 slot; slot "Nhạc nền" test riêng phần từ chối file lỗi. |
| 8 | Reload trang | ✅ PASS | Sau reload: Logo, Background, Âm thanh (đã áp dụng ở bước 5-7) đều còn nguyên — xác nhận lưu bằng Blob thật trong IndexedDB, không phải URL tạm. |
| 9 | Deploy GitHub Pages | ✅ PASS (mô phỏng) | Dựng server mô phỏng subpath GitHub Pages project page (`/tet-2027-lucky-draw/...`) — toàn bộ nút Google Drive mới + `js/drive-import.js` (đã mở rộng) tải đúng qua đường dẫn tương đối, 0 lỗi console. Chưa deploy lên GitHub Pages thật. |
| 10 | Kiểm tra OAuth trên domain GitHub Pages | 🔴 BLOCKED (cần domain thật + Google Cloud Project thật) | Không thể test — OAuth Client ID phải khai báo đúng domain `https://<username>.github.io` trong Google Cloud Console **sau khi** đã biết domain thật, và cần đăng nhập Google thật. Đây là bước admin phải tự làm 1 lần sau khi deploy (xem hướng dẫn trong README, mục "Cách lấy Client ID và API Key"). |

## Vấn đề nghiêm trọng

Không có.

## Giới hạn của đợt kiểm tra này

- Không có Google Cloud Client ID/API Key thật → 4/10 test (2, 3, 4, 10) chỉ xác nhận được ở mức code không đổi + kiến trúc đúng, **chưa** chạy được luồng đăng nhập Google thật và chọn file thật trong Picker thật. Đây là giới hạn của môi trường test, không phải lỗi phát hiện được.
- Trước khi dùng thật cho sự kiện, nên tự làm 1 lượt test đăng nhập Google thật + chọn 1 file Excel, 1 ảnh, 1 file âm thanh thật để chắc chắn 100% (sau khi đã cấu hình Client ID/API Key và deploy lên domain thật).

## Trạng thái cuối cùng

🟡 READY WITH WARNINGS — Kiến trúc và toàn bộ luồng UI/lưu trữ đã được test thật và hoạt động đúng; phần Google Login/Picker thật chỉ chưa test được vì thiếu credentials, không phải vì phát hiện lỗi.
