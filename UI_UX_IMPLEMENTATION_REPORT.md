# Cập nhật UI/UX và chức năng — 15/11/2026

Đã triển khai theo yêu cầu cả 6 cải tiến giao diện và 4 nhóm chức năng bổ sung. Giữ HTML/CSS/JS thuần, chạy offline, không backend hay CDN mới. Không đổi thuật toán chọn người bằng crypto.

## 6 cải tiến UI/UX

1. **Chuẩn bị sự kiện:** bảng thống kê nhân viên/suất/đủ điều kiện, trạng thái hình/nhạc, cảnh báo thiếu dữ liệu; điều hướng các nhóm; checklist trước khi vào Live; nút thử loa và xem màn hình thật.
2. **Trình chiếu:** zoom/opacity vào menu; ẩn danh sách nhân viên tùy chọn; ẩn/hiện công cụ qua nút hoặc H; giữ nút hiện công cụ khi header đã ẩn.
3. **Trạng thái lượt quay:** hai nút cập nhật đồng bộ đang quay/đang lưu/quay tiếp/hoàn tất/khôi phục, kèm số suất và số người đủ điều kiện. Chặn đổi giải và chỉnh danh sách/giải trong lượt đang xử lý.
4. **Popup kết quả:** chặn click xuyên, có Quay tiếp/Chuyển giải tiếp theo, hiển thị tên giải thật và mô tả; nhường có xác nhận rõ, hủy rồi bấm lại được; tiếp tục không tự quay giải mới khi vừa chuyển giải.
5. **Import:** nhân viên có preview tối đa 15 dòng và số hợp lệ/trùng/bỏ qua; lựa chọn Thêm/Thay thế/Hủy rõ ràng cho cả nhân viên và giải. Đối soát winner/yield theo ID khi nhập lại để không đưa người đã trúng vào pool.
6. **Preview nền:** hiện thông tin sự kiện/giải thật; nhãn giải thích đây là preview bố cục, nút xem toàn màn hình Live thật; preset ảnh sáng/tối/nhiều chi tiết, giữ các slider hiện có. Preview Live dùng dữ liệu thật, có nhắc trước khi vào.

## 4 nhóm chức năng bổ sung

1. **Sao lưu/khôi phục:** file JSON version 1 chứa toàn bộ 5 stores; media base64 bảo toàn bytes. File được kiểm tra định dạng, key, dữ liệu và quan hệ winner trước khi yêu cầu xác nhận. Thay thế toàn bộ bằng một transaction, lỗi abort giữ dữ liệu cũ. Không sao lưu/khôi phục khi có lượt pending; cần hoàn tất lượt trước. Giới hạn file khôi phục 150MB. Không tự đồng bộ thiết bị.
2. **Lưu kết quả chắc chắn:** ghi pending identity trước animation; ghi employee + winner và xóa pending trong một transaction trước khi công bố. Retry dùng ID cố định và idempotent; reload nhận lại pending. Nếu lỗi lưu thì không random người khác; có nút thử lại. Ghi nhận người trúng có snapshot chi tiết giải. Cơ chế không có nghĩa hỗ trợ vận hành nhiều tab đồng thời.
3. **Export:** thêm cột Chi tiết giải; winner mới dùng snapshot ngay cả khi giải được sửa/xóa. Bản ghi cũ chưa có snapshot dùng mô tả hiện tại nếu còn giải. Tên file theo sự kiện và thời điểm xuất.
4. **Bàn phím/focus/chuyển động:** dialog semantics, focus trap/return, Escape cho modal, slider có tên, shortcut tránh control đang focus. Overlay âm thanh có nút bật hoặc tiếp tục không tiếng. Giảm chuyển động theo tùy chọn hoặc hệ điều hành; bỏ quay dài và celebration chuyển động trong chế độ giảm. Volume nhạc upload được sửa theo slider/mute.

## File chính

- Mới: `js/workflow.js`, `js/workflow-ui.js`, `js/backup.js`, `css/workflow.css`, `tests/regression.cjs`, `tests/README.md`, `.gitignore`.
- Sửa: `index.html`, `js/app.js`, `js/admin.js`, `js/storage.js`, `js/audio.js`, `js/export.js`, `js/effects.js`, `js/wheel.js`.
- Cập nhật tài liệu: README, báo cáo này, UI_UX_REVIEW và PROJECT_HANDOFF. Không sửa CLAUDE.md.

## Kiểm tra

- 23/23 kiểm tra tích hợp DOM/IndexedDB giả lập đạt; cách chạy và giới hạn trong `tests/README.md`.
- 16/16 file JavaScript đạt kiểm tra cú pháp; 22/22 tài nguyên local tồn tại; không trùng ID HTML. HTML và cả 6 stylesheet phân tích không lỗi (kiểm tra bằng parse5/jsdom, không phải nghiệm thu render).
- Không thao tác dữ liệu sự kiện thật, không deploy, không đăng nhập Google.
- Chưa nghiệm thu screenshot/layout, hiệu ứng, audio thực, fullscreen hoặc thiết bị Apple. Trình duyệt tích hợp đã chặn file:// ở phiên đánh giá; không dùng đường vòng để né chặn. Cần một lượt kiểm thử thủ công trên thiết bị vận hành trước chương trình.
- Hai skill nội bộ được CLAUDE.md tham chiếu vẫn thiếu; triển khai tăng dần theo hệ giao diện hiện có và yêu cầu cụ thể đã được người dùng chấp thuận.

## Phát hành GitHub Pages

Đã push bản ứng dụng `b4589f4bdd928eacc8fd48449d3b2b289cdc7278` lên `dinhnamkha/lucky-draw`, nhánh main ngày 15/11/2026. URL: https://dinhnamkha.github.io/lucky-draw/ . Đã tải trang cùng 7 file JS/CSS chính qua HTTPS và đối chiếu nội dung khớp bản local. Phần này xác nhận triển khai tài nguyên; chưa thay thế nghiệm thu tương tác/thiết bị thật.
