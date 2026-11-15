# Đề xuất UI/UX và cải tiến vận hành

**Đã triển khai các đề xuất theo yêu cầu tiếp theo của người dùng. Xem `UI_UX_IMPLEMENTATION_REPORT.md` cho trạng thái mới. Nội dung bên dưới giữ làm ghi nhận trước thay đổi.**

Ngày: 15/11/2026 — Codex. Đánh giá từ source HTML/CSS/JavaScript hiện tại và các kiểm tra logic riêng biệt. Không sửa ứng dụng.

## Phạm vi và giới hạn

Đã rà soát cấu trúc Admin, Live Draw, Operator, CSS responsive/motion và các module dữ liệu, Excel, Drive, audio, effects, wheel. Trình duyệt tích hợp từ chối URL `file://` theo chính sách, nên không có ảnh chụp giao diện hay kiểm thử tương tác browser mới trong phiên này. Đây là review từ mã nguồn, không phải audit trực quan đã hoàn tất. Không khẳng định độ tương phản, bố cục thực tế hoặc độ mượt đã được nghiệm thu.

Nền tảng đáng giữ: màu đỏ/vàng nhất quán, wheel SVG và logic random tách nhau, preview/apply media Drive, Operator dùng lại AppState, có responsive/safe-area và hỗ trợ reduced motion một phần. Đề xuất nâng cấp tăng dần quanh những phần này.

## 1. Sửa các hành vi ảnh hưởng người điều hành trước

| ID | Bằng chứng | Ảnh hưởng | Đề xuất và tiêu chí kiểm tra |
| --- | --- | --- | --- |
| U01 | `js/app.js:605`, `selectPrizeByOffset` và `applyCurrentPrizeSelection` không chặn drawing; runDraw chỉ khóa dropdown. | Bấm ‹/› trong lúc quay có thể đổi panel sang giải khác với giải đang xử lý. | Khóa mọi đường chuyển giải khi drawing; nút biên đầu/cuối có trạng thái chính xác. Test đang quay không đổi currentPrizeId qua ‹/›. |
| U02 | `js/app.js:1014` đăng ký nút nhường với `{once:true}`, trong khi `handleYieldPrize` return ngay nếu hủy confirm. | Hủy lần đầu đã tiêu thụ listener; lần bấm tiếp theo không xử lý. | Giữ listener khi hủy, chỉ khóa sau khi nhường thành công; có trạng thái đang xử lý/chống bấm đôi. |
| U03 | `js/audio.js:144,162` gán musicEl.volume=1, không nối media element qua master gain. | Slider hiển thị âm lượng thấp nhưng nhạc upload vẫn giữ mức 100%. | Áp dụng volume vào HTMLAudioElement hoặc nối đúng gain; thử 0/20/70/100%, mute và chuyển view. Node VM với audio stub xác nhận yêu cầu .2 nhưng actual volume là 1. |
| U04 | `js/app.js:1130` global shortcut bỏ qua input/textarea/select nhưng không bỏ qua button/link/menu. | Enter/Space khi focus nút khác có thể chạy quay thay cho kích hoạt nút đang chọn. Dropdown có stopPropagation riêng, nhưng nhiều nút khác chưa có. | Chỉ dùng shortcut quay khi focus ngoài control tương tác; tôn trọng defaultPrevented/repeat. Node VM gọi handler với activeElement BUTTON xác nhận runDraw vẫn được gọi. |

## 2. Làm rõ quy trình chuẩn bị sự kiện

Admin hiện đặt cả 6 nhóm chức năng trên một trang dài. Thêm thanh tổng quan đầu trang: số nhân viên hợp lệ, tổng suất giải, số người còn đủ điều kiện, trạng thái logo/nền/âm thanh và dữ liệu đã lưu.

Tổ chức điều hướng theo **Chuẩn bị → Giao diện & âm thanh → Chạy chương trình → Kết quả**. Có thể dùng anchor/sidebar và thu gọn phần nâng cao, không cần viết lại app. Trước khi vào Live, hiện checklist điều còn thiếu; số suất lớn hơn số nhân viên là cảnh báo rõ ràng. Thêm nút thử loa và xem trước màn hình thật.

Không bắt buộc logo/nhạc tùy chỉnh để bắt đầu. Các hạng mục tùy chọn cần ghi rõ để không biến checklist thành chướng ngại.

## 3. Tách thao tác trình chiếu và cấu hình

Header Live hiện có âm thanh, volume, opacity, zoom, fullscreen và về Admin (`index.html:425` trở đi). Đề xuất đưa opacity/zoom vào “Cài đặt trình chiếu”, giữ thao tác thường dùng dễ tìm; cho phép ẩn controls khi trình chiếu và hiện lại qua menu/phím.

Thử tùy chọn ẩn danh sách nhân viên trên sân khấu, giữ giải, wheel, kết quả mới nhất. Đây là thay đổi cần đối chiếu screenshot 1920×1080 và iPad trước khi quyết định. Chưa có bằng chứng trực quan rằng bố cục hiện tại cần thay toàn bộ.

## 4. Thống nhất trạng thái và popup kết quả

- Hai nút quay dùng chung handler nhưng nhãn thay đổi chỉ cập nhật nút giữa wheel (`btnLabel`); nút chính phía dưới vẫn ghi QUAY NGAY. Đồng bộ trạng thái **Sẵn sàng / Đang quay / Đang lưu / Quay tiếp / Hoàn tất giải** trên cả hai.
- `.draw-stage` có `pointer-events:none`, popup chỉ bật pointer-events cho X và Nhường giải. Sau lượt quay, bấm vào nội dung popup có thể xuyên xuống nút quay phía sau. Cho popup chặn click và dùng nút “Quay tiếp” rõ ràng.
- Kết quả xuất hiện trước khi `recordWinner` chạy sau celebration. Nên lưu kết quả bền vững trước công bố chính thức hoặc có trạng thái pending được phục hồi. Nếu lưu thất bại, hiển thị lỗi giữ nguyên kết quả đã chọn để retry; không tự random người mới.
- Khi giải đã đủ, hiện “Đã trao X/X suất” kèm nút “Chuyển giải tiếp theo”, không tự chạy giải kế tiếp.
- Popup hiện dùng thứ tự mảng “GIẢI N” thay vì tên giải do admin đặt. Với giải “Đặc biệt”, “Khuyến khích”, nên hiển thị `prize.nameVN` và mô tả; thứ tự đưa thành nhãn phụ.

## 5. Import có lựa chọn rõ và khả năng hủy thực sự

`handleEmployeeExcelFile` và xác nhận import giải đang dùng confirm: OK là thay thế, Cancel là thêm. “Cancel” vì vậy vẫn thay đổi dữ liệu.

Thay bằng dialog có ba lựa chọn **Thay thế / Thêm vào / Hủy**, kèm số dòng hợp lệ, trùng và bỏ qua. Nhân viên cũng nên có preview như giải thưởng. Nếu đã có người trúng, cảnh báo tác động trước khi thay nhân viên: danh sách mới tạo isWinner=false trong khi lịch sử winner vẫn còn, có thể đưa MNV đã trúng trở lại pool. Cần quy tắc đối soát ID hoặc buộc tạo sự kiện mới/reset theo lựa chọn rõ ràng.

## 6. Preview đúng ngữ cảnh và dễ chỉnh

`index.html:292–295` dùng wheel giả + giải mẫu cố định nhưng mô tả “giống hệt Live Draw thật”. Trước mắt đổi nhãn thành “Xem trước bố cục nền”; bước tiếp theo dùng preview thu nhỏ từ cùng renderer với thông tin sự kiện thật.

Cho preset như “Nền sáng / Nền tối / Ảnh nhiều chi tiết”, vẫn giữ slider nâng cao. Với tên giải dài đang bị line-clamp, cung cấp cách đọc đầy đủ trong điều hành; screenshot cần kiểm tra trước khi tăng cỡ chữ hoặc thay độ dài dòng.

## 7. Dữ liệu, sao lưu và kết quả

- Hiện nhắc “Dữ liệu lưu trên trình duyệt này” ngay Admin. Operator Mode không phải remote đồng bộ sang máy khác.
- Thêm **Sao lưu sự kiện / Khôi phục** gồm cài đặt, nhân viên, giải, kết quả và media; Excel kết quả không thay thế được backup đầy đủ. Có thể làm gói ZIP chứa JSON + media để giữ offline.
- Bổ sung description snapshot trong winner và cột Chi tiết giải khi export. Tên file lấy theo sự kiện/ngày, thay tên cố định 2027.
- Panel kết quả có filter theo giải/tìm người trúng; chỉ entry mới chạy animation. Hiện `renderWinnersPanel` gắn new-winner cho tất cả và dựng lại mỗi lần render.
- Tách xóa toàn bộ vào khu vực thao tác dữ liệu riêng, nêu số lượng bị ảnh hưởng và gợi ý backup ngay trước xóa.

## 8. Bàn phím, thiết bị cảm ứng và chuyển động

Modal danh sách/kết quả chưa khai báo role dialog/aria-modal, chưa có focus trap và phục hồi focus. Bổ sung semantics, focus management và accessible name cho slider; overlay bật âm thanh nên là nút dùng được bằng bàn phím và có lựa chọn tiếp tục không tiếng.

CSS đã có prefers-reduced-motion nhưng vòng quay rAF, WAAPI và celebration vẫn chạy. Cho chế độ giảm hiệu ứng áp dụng xuyên suốt; giữ nguyên random và kết quả, chỉ giảm chuyển động trang trí. Thêm nhịp quay Nhanh/Tiêu chuẩn/Sân khấu là tùy chọn sau khi luồng ổn định; hiện SPIN_MS cố định 8500ms.

## 9. Độ bền và cấu trúc code

- Bọc runDraw trong try/catch/finally với trạng thái rõ, cleanup timer/effect và mở khóa có kiểm soát; hiện lỗi promise sau drawing=true có thể bỏ qua đoạn cleanup cuối hàm.
- Ghi employee + winner trong cùng transaction; chỉ cập nhật AppState sau commit. Xử lý đọc/ghi IndexedDB lỗi bằng thông báo khôi phục được.
- `AppState.onChange(refreshAdminPanel)` ghi lại form ở mọi thay đổi; tách cập nhật form và danh sách hoặc giữ dirty state để không đè nội dung admin đang gõ khi có cập nhật khác.
- resetEverything mới xóa nhạc nền runtime; cần reset cả buffer đếm ngược/chiến thắng để không tiếp tục dùng âm cũ sau khi xóa dữ liệu.
- Media preview cần revoke Object URL và dừng player khi hủy/đổi file. Audio preview Drive đang preload=none nhưng chờ loadedmetadata trước khi hiện player, cần kiểm thử và tránh phụ thuộc vào việc tự tải metadata.

## Thứ tự thực hiện đề xuất

1. Sửa U01–U04, import có nút Hủy thật, lỗi lưu/khóa quay và tính nhất quán dữ liệu.
2. Checklist chuẩn bị, popup công bố/quay tiếp, backup và export đủ thông tin.
3. Chụp giao diện desktop/iPad/iPhone; sau đó quyết định gom controls, typography, khoảng cách và mức hiệu ứng.

Tại thời điểm đánh giá ban đầu, các đề xuất chưa được triển khai; đã có bản triển khai tiếp theo, xem báo cáo ở đầu file. Kiểm tra VM chỉ dùng stub trong bộ nhớ, không thao tác dữ liệu sự kiện hoặc chứng minh hành vi trình duyệt đầy đủ.
