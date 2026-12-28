# Kiểm thử phát triển

Người dùng chạy `index.html` không cần Node hoặc thư viện này. Các gói dưới đây chỉ dùng kiểm tra DOM/IndexedDB giả lập, không được tải bởi ứng dụng và không cần đưa lên GitHub Pages.

Tại thư mục gốc dự án:

```powershell
npm install --no-save --package-lock=false --ignore-scripts --prefix .test-runtime jsdom@31.0.1 fake-indexeddb@6.2.8
node tests/regression.cjs
```

Đã kiểm tra bằng Node 26.13.0, jsdom 31.0.1 và fake-indexeddb 6.2.8. Thư mục `.test-runtime/` được bỏ qua trong `.gitignore`.

53 ca tích hợp, trong đó 16 ca cuối giữ các lỗi tìm thấy ở đợt nghiệm thu 28/12/2026 không tái phát. Các ca gồm: khởi động checklist; nút điều hướng; lưu thất bại và khôi phục cùng người; ghi không lặp; chống trùng người; transaction rollback; nhường sau khi hủy; import đối soát lịch sử; volume/mute; shortcut; focus/Escape; export snapshot; import hủy không đổi dữ liệu; round-trip backup media; file backup lỗi; khóa lúc đang lưu; nhiều lượt quay; checklist hủy; ẩn/hiện controls; accessible name; reset kết quả; sao lưu media lớn; hủy lượt không thể lưu; nhường giải từ Admin; chặn phím thừa khi vừa công bố.

Đây không phải browser/visual test. Canvas, audio, layout visibility và rAF được stub; IndexedDB dùng fake-indexeddb. Không kết nối Google, không mở URL thật, không sử dụng dữ liệu trình duyệt của người dùng. Cần thử thủ công Chrome/Edge, Safari/iPad/iPhone, fullscreen, loa, animation và bố cục trước sự kiện.
