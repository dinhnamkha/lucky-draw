# CONDOR — LUCKY DRAW

Hệ thống bốc thăm trúng thưởng offline dùng chung cho các sự kiện nội bộ của CONDOR (Tết Sum Vầy, Year End Party, Company Anniversary, Employee Lucky Draw, Opening Ceremony...). Chạy 100% ngoại tuyến — không cần internet, không cần cài đặt gì. Mỗi sự kiện chỉ cần cấu hình lại Tên sự kiện, danh sách nhân viên, giải thưởng, Logo, Background và âm thanh trong Admin Panel — không cần sửa code.

## Cách chạy ứng dụng

1. Giải nén (nếu có) thư mục `tet-2027-lucky-draw`.
2. Mở thư mục, double-click file **`index.html`**.
3. Ứng dụng sẽ mở bằng trình duyệt mặc định (khuyến khích **Google Chrome** hoặc **Microsoft Edge**).

Không cần internet, không cần cài Node.js/npm, không cần server. Toàn bộ dữ liệu (danh sách nhân viên, giải thưởng, kết quả, ảnh nền, nhạc nền) được lưu ngay trong trình duyệt (IndexedDB) trên máy tính đang chạy — tắt máy hoặc đóng Chrome rồi mở lại vẫn còn nguyên dữ liệu, miễn là dùng đúng máy và đúng trình duyệt đó.

⚠️ Lưu ý: hãy luôn mở ứng dụng bằng cùng một trình duyệt trên cùng một máy trong suốt sự kiện, vì dữ liệu lưu theo trình duyệt/máy đó.

Mở qua trang web: sau lần mở đầu tiên có mạng, trình duyệt giữ một bản các file của trang (`sw.js`), nên lần sau mở được cả khi mất mạng. Có mạng thì trang luôn lấy bản mới nhất. Khi đã sẵn sàng, cuối mục **Tổng quan** ghi *Trang này mở được cả khi mất mạng*.

## Deploy lên GitHub Pages (tùy chọn)

Ứng dụng tương thích 100% với GitHub Pages — không cần Node.js, không cần build, không cần cấu hình gì thêm:

1. Đẩy toàn bộ nội dung thư mục `tet-2027-lucky-draw/` lên **gốc (root)** của một repository GitHub (file `index.html` phải nằm ngay ở root, không nằm trong thư mục con).
2. Vào **Settings → Pages** của repo, chọn nguồn (Source) là nhánh chứa code (thường là `main`) và thư mục `/ (root)`.
3. Chờ vài phút, GitHub sẽ cấp một địa chỉ dạng `https://<username>.github.io/<repo-name>/`.

File `.nojekyll` ở gốc project đã được thêm sẵn để GitHub Pages phục vụ đúng các file tĩnh (bỏ qua bước xử lý Jekyll mặc định) — không cần xoá hay chỉnh sửa file này.

Toàn bộ đường dẫn CSS/JS trong `index.html` đều là đường dẫn tương đối (`css/...`, `js/...`, `vendor/...`), không có CDN, không gọi API ngoài, nên chạy được cả khi host ở domain gốc lẫn ở dạng project page có tiền tố đường dẫn (`/repo-name/...`).

⚠️ Lưu ý khi host online: dữ liệu (nhân viên, giải thưởng, kết quả, ảnh nền, nhạc nền) vẫn được lưu trong **IndexedDB của trình duyệt**, theo từng trình duyệt/máy riêng biệt — không đồng bộ qua lại giữa các máy. Vì vậy hãy luôn chuẩn bị dữ liệu và chạy Live Draw trên **cùng một máy, cùng một trình duyệt** trong suốt sự kiện, dù là mở qua URL online hay mở file `index.html` offline.

---

## Hướng dẫn sử dụng nhanh (dành cho người không biết lập trình)

Trang Quản trị có menu 7 mục, mỗi lần chỉ hiện một mục: **Tổng quan**, **Sự kiện**, **Nhân viên**, **Giải thưởng**, **Ảnh nền**, **Âm thanh**, **Kết quả**. Nút **Sao lưu** và **Khôi phục** nằm dưới menu (trên iPad và điện thoại nằm trên cùng, bên phải). **Tổng quan** cho biết đã sẵn sàng chưa; còn thiếu gì thì bấm vào dòng nhắc màu hồng để tới đúng mục.

### 1. Import danh sách nhân viên
- Chuẩn bị file Excel `.xlsx` với 3 cột: **MNV | Họ và tên | Bộ phận**.
- Mục **Nhân viên**, bấm **Nhập từ Excel** rồi chọn file trên máy.
- Nếu đã có danh sách cũ, hệ thống hiển thị xem trước, số dòng hợp lệ/trùng/bỏ qua và ba lựa chọn **Thay thế / Thêm vào / Hủy**. Hủy không thay đổi dữ liệu. Trạng thái đã trúng/đã nhường được giữ theo MNV khi import lại.
- Mã nhập bằng số nhưng Excel hiện có số 0 ở đầu (định dạng `0000`) được đọc đúng như Excel hiện. Nếu nhập lại danh sách mà mã chỉ khác số 0 ở đầu, chữ hoa/thường, dấu cách hoặc dấu gạch và **trùng cả họ tên**, chương trình hiểu là cùng một người, nên người đã trúng không quay lại vòng quay. Nếu mã của người đã trúng nay mang tên người khác, bảng xem trước sẽ báo và mã đó không được quay nữa. Mã gần giống nhau của hai người khác tên vẫn được nhập và có lời nhắc kiểm tra.
- Danh sách sau khi import hiển thị ngay bên dưới, có ô tìm kiếm theo MNV/tên/bộ phận.
- **Thêm, sửa, bỏ một người** không cần file Excel: gõ vào khung **Thêm một người**, hoặc bấm **Sửa** ở hàng của người đó (nút **Bỏ khỏi danh sách** nằm dưới khung sửa). Mã hoặc tên gần giống người đã có thì trang hỏi lại trước khi lưu. Người đã có kết quả thì không sửa, không bỏ được.

### 2. Tạo giải thưởng
- Mục **Giải thưởng**, ô **Thêm giải mới**: nhập Tên giải, **Chi tiết giải** (mô tả món quà, ví dụ "Tivi Sony 55 inch 4K"), tiếng Nhật tùy chọn, và **Số suất**, bấm **+ Thêm giải**.
- **Số người mỗi lượt quay** (1 đến 10, mặc định 1): giải nhỏ nhiều suất có thể quay nhiều người trong một lượt. Giải nhập từ Excel luôn là 1 người mỗi lượt, bấm **Sửa** ở hàng giải để đổi.
- Bấm **Sửa** ở hàng giải để đổi thông tin; nút **Xóa** giải nằm dưới ô sửa. Đổi thứ tự bằng cách **kéo thả** hàng giải hoặc bấm mũi tên lên, xuống.
- Giải thưởng sẽ hiện theo đúng thứ tự này trong Live Draw Mode, gồm cả tên giải và chi tiết giải.

### 3. Import giải thưởng bằng Excel (tùy chọn, thay vì nhập tay)
- Vẫn ở mục **Giải thưởng**: bấm **Tải mẫu Excel** để tải file mẫu đúng định dạng (cột STT | Tên giải | Chi tiết giải | Số lượng).
- Số lượng phải là số nguyên từ 1 đến 9999. Dòng ghi `1.9`, `2x` hoặc để trống bị bỏ qua và được nêu rõ lý do, không tự làm tròn.
- Điền danh sách giải vào file mẫu, lưu lại dạng `.xlsx`, rồi bấm **Nhập từ Excel** và chọn file đó.
- Kiểm tra bảng xem trước, bấm **Nhập các giải này**, rồi chọn **Thay thế / Thêm vào / Hủy**.
- Chỉ hỗ trợ file `.xlsx` (không hỗ trợ `.xls` định dạng cũ — nếu có file `.xls`, mở bằng Excel rồi lưu lại dạng `.xlsx`).

### 4. Tên sự kiện
- Mục **Sự kiện**: nhập Tên sự kiện tiếng Việt, tiếng Nhật và Phụ đề, rồi bấm **Lưu thông tin**. Các tên này hiện trên bảng giải của trang quay số.
- Logo Condor đã nằm sẵn trên sân khấu, không cần tải lên.

### 5. Ảnh nền riêng (tùy chọn)
- Mục **Ảnh nền**: bấm **Tải ảnh nền lên** (PNG/JPG/WEBP, nên dùng 1920×1080, tối đa 8 MB; ảnh tự được thu gọn trước khi lưu). Ảnh luôn phủ kín màn hình.
- Sau khi có ảnh riêng, chọn **Mức làm nền dễ đọc chữ** theo loại ảnh: mặc định, ảnh sáng, ảnh tối hoặc ảnh nhiều chi tiết.
- Khung 16:9 cho xem nhanh. Muốn xem đúng màn hình thật, bấm **Xem trước** ở mục **Tổng quan**.
- Bấm **Về nền mặc định** để bỏ ảnh riêng.

### 6. Âm thanh
- App có sẵn **5 âm đếm ngược** và **5 âm chiến thắng**. Mỗi lượt quay app tự chọn một cặp, dùng hết 5 âm mới lặp lại và không bao giờ trùng với lượt vừa rồi.
- Nghe thử ở mục **Âm thanh**: bấm tên âm để nghe, bấm lại để dừng.
- **Nhạc nền** (tùy chọn): tải file .mp3/.wav/.ogg từ máy. Nhạc nền tự nhỏ lại khi có tiếng đếm ngược và chiến thắng.

### 7. Xem trước và bắt đầu trình chiếu
- **Xem trước** (mục **Tổng quan**) mở đúng sân khấu để ngắm: không quay, không lưu gì, không phát nhạc. Bấm **Thoát xem thử** để quay về.
- **Quay thử** (cạnh nút Xem trước) chạy đúng chương trình thật từ giải đầu: vòng quay, âm thanh, nhường giải, tổng kết. Trên cùng màn hình luôn có dải **Quay thử, kết quả không được lưu**. Bấm **Kết thúc quay thử** là xong: kết quả thật không đổi, người trúng thử vẫn được quay trong buổi tiệc.
- Trong lúc trình chiếu, màn hình được giữ luôn sáng. Trình duyệt cũ không hỗ trợ thì hộp kiểm tra trước khi trình chiếu sẽ nhắc.
- Tới giờ quay, bấm nút đỏ **Bắt đầu trình chiếu** ở góc dưới bên phải mục **Tổng quan**. Từ đây mỗi lượt quay lưu kết quả thật.
- Màn hình chuyển sang giao diện trình chiếu toàn màn hình, phù hợp cho TV/máy chiếu.

### Kiểm tra mã số (trước giờ quay)
- Màn hình **Kiểm tra mã số** hiện mã và tên của mọi người để ai cũng tự tìm được mình. Mở ở mục **Nhân viên**, hoặc trong lúc trình chiếu ở **Cài đặt trình chiếu**. Danh sách dài quá một màn hình thì tự lật trang.
- Gõ mã vào ô: `12`, `012` và `nv-12` đều hiểu là NV012; gõ tên cũng được. Trang trả lời **Có trong vòng quay**, **Đã trúng …**, **Đã nhường …** hoặc **Không có trong danh sách**. Sau 20 giây không gõ, ô tự xóa cho người kế tiếp.
- **In danh sách A4** để dán ở cửa hoặc để trên bàn.
- Đặt iPad ở cửa: **Sao lưu** trên máy chính, mở trang trên iPad, **Khôi phục** từ file đó, rồi mở **Kiểm tra mã số**. iPad là bản chép riêng: kết quả quay trên máy chính không tự sang iPad. Nên bật **Truy cập được hướng dẫn** (Cài đặt iPad, mục Trợ năng) để khách không thoát ra trang Quản trị.

### 8. Quay thưởng
- Chọn giải cần quay ở ô **Giải …** góc dưới bên trái màn hình (bấm ‹ › để chuyển nhanh). Tên giải và số suất còn lại hiện trên bảng treo phía trên.
- (Tùy chọn) Bấm **🔀 Trộn vị trí** để xáo trộn ngẫu nhiên vị trí các mã nhân viên trên vòng quay trước khi bắt đầu — chỉ đổi cách hiển thị, không ảnh hưởng xác suất trúng thưởng. Nút này tự khóa trong lúc đang quay.
- Bấm nút đỏ **Quay ngay** (hoặc phím **SPACE**/**ENTER**).
- Mỗi lần bấm chọn **1 người thắng**. Giải có đặt **Số người mỗi lượt quay** thì một lần bấm chọn đủ số người đó: vòng quay dừng ở người đầu, rồi chạy tiếp tới từng người còn lại, cuối cùng hiện một thẻ có tên tất cả. 5 người mất khoảng 20 giây, 10 người khoảng 35 giây.
- Cả nhóm được chọn và ghi lại trước khi vòng quay chạy. Máy tắt giữa chừng thì bấm **Khôi phục**, vẫn đúng những người đó.
- Một người trong nhóm nhường giải: bấm **Nhường giải** rồi chọn tên. Những người còn lại giữ giải.
- Người đã trúng sẽ **không** bao giờ được chọn lại ở các vòng sau.
- Có thể kéo slider **◐** ở góc trên phải để chỉnh độ trong suốt của vòng quay (50–100%) nếu muốn nhìn rõ ảnh nền phía sau hơn — chỉ làm mờ phần ô/viền vòng quay, không ảnh hưởng chữ, kim chỉ hay hiệu ứng.

- Trao xong suất cuối cùng, nút chính đổi thành **Xem tổng kết**: một màn hình có tên tất cả người trúng theo từng giải, dùng để chụp ảnh chung. Muốn mở sớm hơn, bấm **Kết quả** rồi **Màn hình tổng kết**.
- Khi đóng thẻ người trúng cuối cùng của mỗi giải, app tự tải một file **Tu_sao_luu_…json** vào thư mục tải xuống. Nếu máy hỏng, mở trang trên máy khác rồi **Khôi phục** từ file mới nhất. Tắt hoặc bật ở **Cài đặt trình chiếu**. Trên iPad và iPhone mục này tắt sẵn, vì Safari hỏi lại mỗi lần tải ngay trên màn chiếu.

### 9. Xuất kết quả ra Excel
- Quay lại trang Quản trị (bấm biểu tượng ngôi nhà ở góc dưới bên phải màn hình trình chiếu).
- Mục **Kết quả**, bấm **Xuất ra Excel** để tải file `.xlsx` có tên theo sự kiện và thời điểm xuất.

### 10. Xóa dữ liệu
Cuối mục **Kết quả**, mở **Xóa dữ liệu, làm lại từ đầu**:
- **Xóa toàn bộ kết quả**: chỉ xóa kết quả trúng thưởng, giữ nguyên danh sách nhân viên và giải thưởng — dùng khi muốn quay lại từ đầu với cùng danh sách.
- **Xóa toàn bộ dữ liệu**: xóa hết mọi thứ (nhân viên, giải, kết quả, ảnh nền, nhạc nền, thông tin sự kiện) — dùng khi chuẩn bị cho một sự kiện hoàn toàn mới.
- Cả hai đều yêu cầu xác nhận trước khi xóa.

### 11. Chạy toàn màn hình
- Bấm biểu tượng **⛶** ở góc dưới Live Draw Mode, hoặc phím tắt **F**.
- iPhone không cho trang web tự ẩn thanh địa chỉ: bấm **⛶** sẽ hiện cách đưa trang ra màn hình chính. Trang mở từ biểu tượng đó lưu dữ liệu riêng, nên hãy **Sao lưu** ở trang cũ rồi **Khôi phục** ở trang mới.

### Các phím tắt khác
| Phím | Chức năng |
|---|---|
| `SPACE` / `ENTER` | Bắt đầu quay (trong Live Draw Mode) |
| Nút tới của bút trình chiếu (`Page Down` hoặc `→`) | Bấm một lần để quay. Khi thẻ người trúng đang mở, lần bấm đầu chỉ đóng thẻ (và chuyển sang giải kế tiếp nếu giải đã trao đủ), lần bấm sau mới quay. Bấm trong 2,5 giây đầu của thẻ, hoặc bấm đôi, không có tác dụng. Nút lùi không làm gì |
| `F5` (nút bắt đầu của bút trình chiếu) | Trong lúc trình chiếu: mở toàn màn hình, không tải lại trang |
| `F` | Bật/tắt toàn màn hình |
| `M` | Bật/tắt âm thanh |

---

## Cấu trúc thư mục

```
tet-2027-lucky-draw/
├── index.html              # Mở file này để chạy ứng dụng
├── sw.js                   # Giữ bản sao file của trang để mở khi mất mạng; thêm file mới thì ghi vào danh sách trong này
├── css/
│   ├── style.css           # Nền tảng chung và màn trình chiếu
│   ├── stage-2027.css      # Sân khấu 2027
│   ├── admin.css           # Trang Quản trị và các hộp thoại
│   ├── code-check.css      # Màn hình Kiểm tra mã số và bản in A4
│   ├── animations.css      # Hiệu ứng chuyển động, glow, countdown, reveal...
│   └── responsive.css      # Tối ưu cho Full HD, 4K, laptop, tablet
├── js/
│   ├── app.js               # Trạng thái ứng dụng, luồng quay thưởng, Live Draw Mode
│   ├── admin.js              # Toàn bộ chức năng Admin Panel
│   ├── wheel.js                # Lucky Wheel (SVG, animation, opacity, shuffle)
│   ├── background.js            # Custom background Live Draw (ảnh nền + overlay)
│   ├── excel.js                   # Import nhân viên + giải thưởng từ Excel
│   ├── export.js                   # Xuất kết quả + mẫu Excel
│   ├── lottery.js                   # Logic random công bằng, không trùng người thắng
│   ├── audio.js                      # Phát âm thanh: đổi âm mỗi lượt, tiếng vòng quay, nhạc nền
│   ├── sounds.js                     # 5 âm đếm ngược + 5 âm chiến thắng (MP3 nhúng sẵn, chạy offline)
│   ├── effects.js                     # Hoa mai, hoa đào rơi (khi không chạy được 3D)
│   ├── stage-3d.js                    # Cảnh 2027 3D: vòng quay, dê, logo Condor, bóng bay
│   ├── stage-fireworks.js             # Hoa mai, hoa đào rơi; thùng lồng đèn bắn pháo hoa theo nhịp
│   ├── stage-goat.js                  # Dê tôn ghép tấm: khung xương, bước chạy, nhảy, ăn mừng
│   ├── stage-2027.js                  # Chọn cảnh 3D hoặc ảnh tĩnh, phóng vào vòng quay
│   ├── code-check.js                  # Màn hình Kiểm tra mã số và bản in A4
│   ├── condor-logo.js                 # Nét vẽ logo Condor và tấm đèn phía sau, cho cảnh 3D
│   └── storage.js                      # Lưu trữ dữ liệu offline (IndexedDB)
├── vendor/
│   ├── three-stage.js                 # three.js 0.170 đóng gói sẵn, chạy offline (giấy phép MIT: three-LICENSE.txt)
│   └── xlsx-lite.js         # Thư viện đọc/ghi Excel viết riêng, không phụ thuộc CDN
└── assets/                  # Logo Condor và hình sân khấu; ảnh nền, nhạc nền riêng do Admin tải lên
```

## Ghi chú kỹ thuật

- **Không dùng CDN; thư viện ngoài duy nhất là three.js, đã nằm sẵn trong `vendor/`**: bộ đọc/ghi Excel (`vendor/xlsx-lite.js`) được viết từ đầu — tự cài đặt ZIP reader/writer và bộ giải nén DEFLATE — để không phải tải bất kỳ thư viện nào từ internet.
- **Random công bằng**: người thắng được chọn bằng `crypto.getRandomValues` (bộ sinh số ngẫu nhiên bảo mật của trình duyệt), không dùng chỉ số cố định hay thiên vị theo thứ tự file Excel. Trộn vị trí (Shuffle) chỉ đổi thứ tự hiển thị, không đổi xác suất.
- **Không thể chọn thủ công** người thắng trong Live Draw Mode — chỉ có nút quay ngẫu nhiên.
- **Animation vòng quay**: một vòng quay liên tục (không chia nhiều đoạn) dùng easing vật lý tự thiết kế (tăng tốc → tốc độ cao → giảm tốc → dừng), điều khiển bằng CSS `transform` + `requestAnimationFrame`, tối ưu GPU (`will-change`, `backface-visibility`). Góc dừng được tính toán chính xác trước khi quay để đảm bảo luôn dừng đúng người thắng.
- Ảnh background upload được tự động nén/resize (tối đa 2560px cạnh dài) trước khi lưu vào IndexedDB để tránh chậm máy.
- File nhạc nền tối đa 15 MB và phải là file trình duyệt phát được; nếu không, chương trình báo lý do và giữ nhạc cũ.
- Âm lượng, tắt tiếng, độ đậm màu và cỡ vòng quay được nhớ trên máy. Bấm **Bật âm thanh** khi vào trình chiếu sẽ bỏ tắt tiếng.


## Cập nhật quy trình vận hành (15/11/2026)

- **Tổng quan** ở trang Quản trị: kiểm tra nhân viên, người đủ điều kiện, tổng suất, suất chưa trao. Có nút **Thử loa** và **Xem trước** (chỉ xem, không quay, không lưu).
- **Cài đặt trình chiếu** gom zoom/độ trong suốt, ẩn danh sách nhân viên và giảm chuyển động. Có thể ẩn công cụ bằng nút hoặc phím **H**, hiện lại bằng nút ở góc màn hình hoặc H.
- Popup hiện tên giải đã cấu hình và món quà, chặn click xuyên. **Quay tiếp** bắt đầu lượt tiếp theo của cùng giải; **Chuyển giải tiếp theo** chỉ chọn giải mới, chưa quay. Hủy xác nhận nhường giải vẫn có thể bấm nhường lại sau đó.
- Nút chính trên popup đổi thành **Xem tổng kết** khi đã trao hết giải và **Đóng** khi không còn ai đủ điều kiện. Sau khi nhường giải, dòng số suất cập nhật ngay.
- Chỉ một thẻ được điều khiển chương trình. Thẻ bị thay quyền không ghi kết quả nữa; khi được dùng lại, thẻ đó tải lại dữ liệu mới nhất.
- Kết quả được lưu trước khi công bố. Nếu lỗi lưu, chọn **Thử lại**, giữ nguyên người đã chọn. Nếu tải lại giữa lượt, chọn **Khôi phục** trên Live để hoàn tất lượt cũ trước khi quay mới. Chỉ chạy một tab cho sự kiện.
- Export có cột **Chi tiết giải** và tên file theo sự kiện/ngày giờ. Các kết quả mới giữ mô tả giải lúc trúng; dữ liệu cũ chỉ có thể lấy mô tả hiện tại nếu giải vẫn còn.

### Sao lưu và chuyển sang máy khác

1. Hoàn tất mọi lượt quay, bấm **Sao lưu** ở trang Quản trị. File JSON chứa danh sách, giải, kết quả, cấu hình và ảnh/nhạc đã tải lên.
2. Giữ file ở nơi riêng tư vì có dữ liệu nhân viên. Sao chép sang thiết bị cần chạy.
3. Trên thiết bị đích mở ứng dụng → **Khôi phục** → chọn JSON → kiểm tra số lượng → xác nhận **Thay thế và khôi phục**. Ứng dụng tải lại với dữ liệu vừa phục hồi. Dữ liệu cũ trên trình duyệt đích bị thay thế, vì vậy nên sao lưu trước.
4. File sai phiên bản/định dạng bị từ chối trước khi ghi. Lỗi giao dịch khôi phục sẽ rollback. Giới hạn file JSON đầu vào là 150MB; nên dùng ảnh/nhạc dung lượng vừa phải.

Đây là chuyển dữ liệu thủ công bằng file, không phải đồng bộ từ xa giữa máy tính và iPad. File Excel kết quả không chứa media/cấu hình nên không thay thế được bản sao lưu đầy đủ.

### Kiểm thử dành cho người phát triển

Xem `tests/README.md` và `UI_UX_IMPLEMENTATION_REPORT.md`. Các gói kiểm thử trong `.test-runtime/` chỉ dành cho phát triển; ứng dụng offline không phụ thuộc vào chúng. Không cần đưa `.test-runtime/`, `node_modules/` hoặc `tests/` lên GitHub Pages.
