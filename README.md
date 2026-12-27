# CONDOR — LUCKY DRAW

Hệ thống bốc thăm trúng thưởng offline dùng chung cho các sự kiện nội bộ của CONDOR (Tết Sum Vầy, Year End Party, Company Anniversary, Employee Lucky Draw, Opening Ceremony...). Chạy 100% ngoại tuyến — không cần internet, không cần cài đặt gì. Mỗi sự kiện chỉ cần cấu hình lại Tên sự kiện, danh sách nhân viên, giải thưởng, Logo, Background và âm thanh trong Admin Panel — không cần sửa code.

## Cách chạy ứng dụng

1. Giải nén (nếu có) thư mục `tet-2027-lucky-draw`.
2. Mở thư mục, double-click file **`index.html`**.
3. Ứng dụng sẽ mở bằng trình duyệt mặc định (khuyến khích **Google Chrome** hoặc **Microsoft Edge**).

Không cần internet, không cần cài Node.js/npm, không cần server. Toàn bộ dữ liệu (danh sách nhân viên, giải thưởng, kết quả, logo, âm thanh) được lưu ngay trong trình duyệt (IndexedDB) trên máy tính đang chạy — tắt máy hoặc đóng Chrome rồi mở lại vẫn còn nguyên dữ liệu, miễn là dùng đúng máy và đúng trình duyệt đó.

⚠️ Lưu ý: hãy luôn mở ứng dụng bằng cùng một trình duyệt trên cùng một máy trong suốt sự kiện, vì dữ liệu lưu theo trình duyệt/máy đó.

## Deploy lên GitHub Pages (tùy chọn)

Ứng dụng tương thích 100% với GitHub Pages — không cần Node.js, không cần build, không cần cấu hình gì thêm:

1. Đẩy toàn bộ nội dung thư mục `tet-2027-lucky-draw/` lên **gốc (root)** của một repository GitHub (file `index.html` phải nằm ngay ở root, không nằm trong thư mục con).
2. Vào **Settings → Pages** của repo, chọn nguồn (Source) là nhánh chứa code (thường là `main`) và thư mục `/ (root)`.
3. Chờ vài phút, GitHub sẽ cấp một địa chỉ dạng `https://<username>.github.io/<repo-name>/`.

File `.nojekyll` ở gốc project đã được thêm sẵn để GitHub Pages phục vụ đúng các file tĩnh (bỏ qua bước xử lý Jekyll mặc định) — không cần xoá hay chỉnh sửa file này.

Toàn bộ đường dẫn CSS/JS trong `index.html` đều là đường dẫn tương đối (`css/...`, `js/...`, `vendor/...`), không có CDN, không gọi API ngoài, nên chạy được cả khi host ở domain gốc lẫn ở dạng project page có tiền tố đường dẫn (`/repo-name/...`).

⚠️ Lưu ý khi host online: dữ liệu (nhân viên, giải thưởng, kết quả, logo, âm thanh) vẫn được lưu trong **IndexedDB của trình duyệt**, theo từng trình duyệt/máy riêng biệt — không đồng bộ qua lại giữa các máy. Vì vậy hãy luôn chuẩn bị dữ liệu và chạy Live Draw trên **cùng một máy, cùng một trình duyệt** trong suốt sự kiện, dù là mở qua URL online hay mở file `index.html` offline.

---

## Import Excel từ Google Drive (tùy chọn, chỉ dùng được khi online)

Ngoài import file Excel từ máy tính (luôn hoạt động, kể cả offline), trang Quản trị còn có nút **Google Drive** cạnh nút **Nhập từ Excel** ở cả mục Nhân viên và Giải thưởng, cho phép chọn thẳng file `.xlsx` (hoặc Google Sheets) từ Drive mà không cần tải file về máy trước.

⚠️ Đây là **tính năng duy nhất trong ứng dụng cần Internet** — nó gọi trực tiếp script của Google (`accounts.google.com`, `apis.google.com`) để hiện màn hình đăng nhập + chọn file, và những script này chỉ được tải khi bấm nút, nên **không ảnh hưởng gì đến việc chạy ứng dụng offline** bằng import từ máy tính như bình thường.

### Cách lấy Client ID và API Key (làm 1 lần)

1. Vào [Google Cloud Console](https://console.cloud.google.com/), tạo một **Project** mới (hoặc dùng project có sẵn).
2. Vào **APIs & Services → Library**, bật (Enable) 2 API: **Google Picker API** và **Google Drive API**.
3. Vào **APIs & Services → Credentials → Create Credentials**:
   - Tạo **OAuth client ID**, kiểu **Web application**. Ở mục **Authorized JavaScript origins**, thêm đúng domain sẽ chạy ứng dụng, ví dụ `https://<username>.github.io` (và `http://localhost:8000` hoặc cổng tương ứng nếu muốn test ở máy local qua một server nội bộ — mở trực tiếp bằng file `index.html` với giao thức `file://` sẽ **không** dùng được tính năng này, vì Google không chấp nhận origin `file://`).
   - Tạo thêm **API key**. Nên bấm **Restrict key** → giới hạn theo **HTTP referrers** trùng với domain ở trên, và giới hạn API được phép dùng chỉ gồm Picker API + Drive API, cho an toàn.
4. Copy **Client ID** (dạng `xxxxx.apps.googleusercontent.com`) và **API Key** (dạng `AIza...`), dán vào **Cấu hình Google Drive** ở mục **Nhân viên** của trang Quản trị, bấm **Lưu cấu hình**. Cấu hình dùng chung cho cả import Nhân viên và Giải thưởng.

Client ID/API Key ở đây không phải thông tin bí mật (Google giới hạn quyền qua domain đã khai báo ở bước 3, không qua việc giữ kín 2 chuỗi này), nên lưu trong Admin Panel như trên là an toàn và đúng cách làm chuẩn của Google cho ứng dụng chạy hoàn toàn phía trình duyệt.

---

## Logo / Background / Âm thanh từ Google Drive (tùy chọn, chỉ dùng được khi online)

Ngoài upload trực tiếp từ máy (luôn hoạt động, kể cả offline), mục **Logo và nền** và mục **Âm thanh** của trang Quản trị còn có nút **Google Drive** cạnh mỗi nút tải lên, cho logo, ảnh nền và nhạc nền. Khi mở app bằng file trên máy, các nút này mờ đi vì Google chỉ cho dùng qua link web. Dùng đúng **Google Drive Picker** (khung chọn file chính thức của Google) — admin **không cần** copy link hay tìm File ID, chỉ cần đăng nhập và bấm chọn file như dùng Google Drive bình thường.

Cách dùng:
1. Bấm **Google Drive**. Lần đầu tiên, trình duyệt mở khung đăng nhập Google + màn hình cấp quyền — chỉ cần làm 1 lần, các lần bấm sau (trong cùng phiên làm việc) mở thẳng khung chọn file, không hỏi đăng nhập lại.
2. Trong khung Google Drive Picker hiện ra, duyệt và chọn đúng file (ảnh hoặc âm thanh) — **không cần** file phải để chế độ chia sẻ công khai, chỉ cần đó là file admin có quyền truy cập trong Drive của họ.
3. Hệ thống tự tải file về và hiện bản xem trước (ảnh hoặc trình phát âm thanh) — kiểm tra đúng file rồi mới bấm **Áp dụng**. Chưa bấm Áp dụng thì Logo/Background/Âm thanh hiện tại **không đổi**.
4. Nếu chưa đăng nhập, bị từ chối quyền, mất kết nối, hoặc file sai định dạng, ô báo lỗi hiện ngay bên dưới bằng tiếng Việt dễ hiểu — không làm hỏng hay xoá Logo/Background/Âm thanh đang dùng.

Cơ chế lấy file dùng **Google Identity Services (OAuth) + Google Picker API** — đúng chuẩn tích hợp Drive cho ứng dụng chạy hoàn toàn phía trình duyệt, giống hệt cơ chế "Nhập từ Google Drive" đã có sẵn cho Excel nhân viên/giải thưởng (dùng chung 1 lần đăng nhập, 1 lần cấu hình Client ID/API Key).

Ghi chú:
- Background chọn từ Drive cũng được tự động nén/resize giống hệt ảnh upload từ máy; nếu ảnh không đúng tỉ lệ 16:9, hệ thống chỉ **cảnh báo nhẹ** (không chặn) và vẫn cho áp dụng.
- Âm thanh xem trước dùng trình phát có nút bấm riêng (không tự động phát) — đúng theo quy định trình duyệt hiện đại chỉ cho phát âm thanh sau khi người dùng tự bấm play, giống hệt cách Live Draw yêu cầu bấm "ÂM THANH ON" trước khi vào chương trình.
- Hiệu ứng âm thanh khi quay bánh xe và công bố hiện do trình duyệt tự tạo trực tiếp (không phải file), nên chưa có nút cấu hình riêng để thay bằng file ngoài cho các hiệu ứng này.

---

## Hướng dẫn sử dụng nhanh (dành cho người không biết lập trình)

Trang Quản trị có menu 7 mục, mỗi lần chỉ hiện một mục: **Tổng quan**, **Sự kiện**, **Nhân viên**, **Giải thưởng**, **Logo và nền**, **Âm thanh**, **Kết quả**. Nút **Sao lưu** và **Khôi phục** nằm dưới menu (trên iPad và điện thoại nằm trên cùng, bên phải). **Tổng quan** cho biết đã sẵn sàng chưa; còn thiếu gì thì bấm vào dòng nhắc màu hồng để tới đúng mục.

### 1. Import danh sách nhân viên
- Chuẩn bị file Excel `.xlsx` với 3 cột: **MNV | Họ và tên | Bộ phận**.
- Mục **Nhân viên**, bấm **Nhập từ Excel** (chọn file trên máy) hoặc **Google Drive** (cần online + cấu hình 1 lần, xem mục riêng phía trên).
- Nếu đã có danh sách cũ, hệ thống hiển thị xem trước, số dòng hợp lệ/trùng/bỏ qua và ba lựa chọn **Thay thế / Thêm vào / Hủy**. Hủy không thay đổi dữ liệu. Trạng thái đã trúng/đã nhường được giữ theo MNV khi import lại.
- Danh sách sau khi import hiển thị ngay bên dưới, có ô tìm kiếm theo MNV/tên/bộ phận.

### 2. Tạo giải thưởng
- Mục **Giải thưởng**, ô **Thêm giải mới**: nhập Tên giải, **Chi tiết giải** (mô tả món quà, ví dụ "Tivi Sony 55 inch 4K"), tiếng Nhật tùy chọn, và **Số suất**, bấm **+ Thêm giải**.
- Bấm **Sửa** ở hàng giải để đổi thông tin; nút **Xóa** giải nằm dưới ô sửa. Đổi thứ tự bằng cách **kéo thả** hàng giải hoặc bấm mũi tên lên, xuống.
- Giải thưởng sẽ hiện theo đúng thứ tự này trong Live Draw Mode, gồm cả tên giải và chi tiết giải.

### 3. Import giải thưởng bằng Excel (tùy chọn, thay vì nhập tay)
- Vẫn ở mục **Giải thưởng**: bấm **Tải mẫu Excel** để tải file mẫu đúng định dạng (cột STT | Tên giải | Chi tiết giải | Số lượng).
- Điền danh sách giải vào file mẫu, lưu lại dạng `.xlsx`, rồi bấm **Nhập từ Excel** (chọn file trên máy) hoặc **Google Drive**.
- Kiểm tra bảng xem trước, bấm **Nhập các giải này**, rồi chọn **Thay thế / Thêm vào / Hủy**.
- Chỉ hỗ trợ file `.xlsx` (không hỗ trợ `.xls` định dạng cũ — nếu có file `.xls`, mở bằng Excel rồi lưu lại dạng `.xlsx`).

### 4. Upload Logo công ty
- Mục **Logo và nền**: bấm **Tải logo lên** (PNG/JPG/SVG, tối đa 5MB) hoặc **Google Drive** (xem mục riêng phía trên).
- Tên công ty, Tên sự kiện và Phụ đề bằng tiếng Việt/tiếng Nhật nhập ở mục **Sự kiện**, rồi bấm **Lưu thông tin**.

### 5. Upload Background cho Live Draw (tùy chọn)
- Vẫn ở mục **Logo và nền**, phần **Ảnh nền sân khấu**: bấm **Tải ảnh nền lên** (PNG/JPG/WEBP, khuyến nghị 1920×1080, tối đa 8MB — ảnh sẽ tự động được nén/resize trước khi lưu) hoặc **Google Drive**.
- Chọn **Cách đặt ảnh**: phủ toàn màn hình (mặc định), hiện toàn bộ ảnh, hoặc giữ nguyên kích thước và căn giữa.
- Mở **Tinh chỉnh vị trí và lớp phủ** để chọn **vị trí** (Trên, Giữa, Dưới hoặc kéo thanh trượt) — hữu ích khi ảnh nền có chi tiết quan trọng (logo, hoa mai...) cần tránh bị vòng quay che mất.
- **Mức làm nền dễ đọc chữ** có sẵn ba mức; muốn tự chỉnh thì kéo bốn thanh **Lớp phủ tối, Lớp phủ đỏ, Ánh vàng, Tối viền** để đảm bảo chữ và vòng quay vẫn nổi bật dù ảnh nền sáng hay nhiều chi tiết.
- Khung 16:9 cho xem nhanh ảnh nền. Muốn xem đúng màn hình thật, bấm **Xem trước** ở mục **Tổng quan**.
- Bấm **Về nền mặc định** để bỏ ảnh nền riêng.

### 6. Âm thanh
- App có sẵn **5 âm đếm ngược** và **5 âm chiến thắng**. Mỗi lượt quay app tự chọn một cặp, dùng hết 5 âm mới lặp lại và không bao giờ trùng với lượt vừa rồi.
- Nghe thử ở mục **Âm thanh**: bấm tên âm để nghe, bấm lại để dừng.
- **Nhạc nền** (tùy chọn): tải file .mp3/.wav/.ogg hoặc bấm **Google Drive**. Nhạc nền tự nhỏ lại khi có tiếng đếm ngược và chiến thắng.

### 7. Xem trước và bắt đầu trình chiếu
- **Xem trước** (mục **Tổng quan**) mở đúng sân khấu để ngắm: không quay, không lưu gì, không phát nhạc. Bấm **Thoát xem thử** để quay về.
- Tới giờ quay, bấm nút đỏ **Bắt đầu trình chiếu** ở góc dưới bên phải mục **Tổng quan**. Từ đây mỗi lượt quay lưu kết quả thật.
- Màn hình chuyển sang giao diện trình chiếu toàn màn hình, phù hợp cho TV/máy chiếu.

### 8. Quay thưởng
- Chọn giải cần quay ở ô **Giải …** góc dưới bên trái màn hình (bấm ‹ › để chuyển nhanh). Tên giải và số suất còn lại hiện trên bảng treo phía trên.
- (Tùy chọn) Bấm **🔀 Trộn vị trí** để xáo trộn ngẫu nhiên vị trí các mã nhân viên trên vòng quay trước khi bắt đầu — chỉ đổi cách hiển thị, không ảnh hưởng xác suất trúng thưởng. Nút này tự khóa trong lúc đang quay.
- Bấm nút đỏ **Quay ngay** (hoặc phím **SPACE**/**ENTER**).
- Mỗi lần bấm chỉ chọn **1 người thắng**. Nếu giải có 3 người, MC bấm 3 lần.
- Người đã trúng sẽ **không** bao giờ được chọn lại ở các vòng sau.
- Có thể kéo slider **◐** ở góc trên phải để chỉnh độ trong suốt của vòng quay (50–100%) nếu muốn nhìn rõ ảnh nền phía sau hơn — chỉ làm mờ phần ô/viền vòng quay, không ảnh hưởng chữ, kim chỉ hay hiệu ứng.

### 9. Xuất kết quả ra Excel
- Quay lại trang Quản trị (bấm biểu tượng ngôi nhà ở góc dưới bên phải màn hình trình chiếu).
- Mục **Kết quả**, bấm **Xuất ra Excel** để tải file `.xlsx` có tên theo sự kiện và thời điểm xuất.

### 10. Xóa dữ liệu
Cuối mục **Kết quả**, mở **Xóa dữ liệu, làm lại từ đầu**:
- **Xóa toàn bộ kết quả**: chỉ xóa kết quả trúng thưởng, giữ nguyên danh sách nhân viên và giải thưởng — dùng khi muốn quay lại từ đầu với cùng danh sách.
- **Xóa toàn bộ dữ liệu**: xóa hết mọi thứ (nhân viên, giải, kết quả, logo, âm thanh, background, cài đặt) — dùng khi chuẩn bị cho một sự kiện hoàn toàn mới.
- Cả hai đều yêu cầu xác nhận trước khi xóa.

### 11. Chạy toàn màn hình
- Bấm biểu tượng **⛶** ở góc trên Live Draw Mode, hoặc phím tắt **F**.

### Các phím tắt khác
| Phím | Chức năng |
|---|---|
| `SPACE` / `ENTER` | Bắt đầu quay (trong Live Draw Mode) |
| `F` | Bật/tắt toàn màn hình |
| `M` | Bật/tắt âm thanh |

---

## Cấu trúc thư mục

```
tet-2027-lucky-draw/
├── index.html              # Mở file này để chạy ứng dụng
├── css/
│   ├── style.css           # Nền tảng chung và màn trình chiếu
│   ├── stage-2027.css      # Sân khấu 2027
│   ├── admin.css           # Trang Quản trị và các hộp thoại
│   ├── animations.css      # Hiệu ứng chuyển động, glow, countdown, reveal...
│   └── responsive.css      # Tối ưu cho Full HD, 4K, laptop, tablet
├── js/
│   ├── app.js               # Trạng thái ứng dụng, luồng quay thưởng, Live Draw Mode
│   ├── admin.js              # Toàn bộ chức năng Admin Panel
│   ├── wheel.js                # Lucky Wheel (SVG, animation, opacity, shuffle)
│   ├── background.js            # Custom background Live Draw (ảnh nền + overlay)
│   ├── excel.js                   # Import nhân viên + giải thưởng từ Excel
│   ├── drive-import.js             # Google Picker + OAuth: Excel nhân viên/giải thưởng VÀ Logo/Background/Âm thanh
│   ├── export.js                   # Xuất kết quả + mẫu Excel
│   ├── lottery.js                   # Logic random công bằng, không trùng người thắng
│   ├── audio.js                      # Phát âm thanh: đổi âm mỗi lượt, tiếng vòng quay, nhạc nền
│   ├── sounds.js                     # 5 âm đếm ngược + 5 âm chiến thắng (MP3 nhúng sẵn, chạy offline)
│   ├── effects.js                     # Cánh hoa rơi (khi không chạy được 3D)
│   ├── stage-3d.js                    # Cảnh 2027 3D: vòng quay, dê, bảng Condor, bóng bay
│   ├── stage-goat.js                  # Dê robot: ống uốn, tôn dập, chân thủy lực
│   ├── stage-2027.js                  # Chọn cảnh 3D hoặc ảnh tĩnh, phóng vào vòng quay
│   ├── condor-logo.js                 # Nét vẽ logo Condor cho cảnh 3D
│   └── storage.js                      # Lưu trữ dữ liệu offline (IndexedDB)
├── vendor/
│   ├── three-stage.js                 # three.js 0.170 đóng gói sẵn, chạy offline (giấy phép MIT: three-LICENSE.txt)
│   └── xlsx-lite.js         # Thư viện đọc/ghi Excel viết riêng, không phụ thuộc CDN
└── assets/                  # (trống — logo/âm thanh/background do Admin tự upload)
```

## Ghi chú kỹ thuật

- **Không dùng CDN; thư viện ngoài duy nhất là three.js, đã nằm sẵn trong `vendor/`**: bộ đọc/ghi Excel (`vendor/xlsx-lite.js`) được viết từ đầu — tự cài đặt ZIP reader/writer và bộ giải nén DEFLATE — để không phải tải bất kỳ thư viện nào từ internet.
- **Random công bằng**: người thắng được chọn bằng `crypto.getRandomValues` (bộ sinh số ngẫu nhiên bảo mật của trình duyệt), không dùng chỉ số cố định hay thiên vị theo thứ tự file Excel. Trộn vị trí (Shuffle) chỉ đổi thứ tự hiển thị, không đổi xác suất.
- **Không thể chọn thủ công** người thắng trong Live Draw Mode — chỉ có nút quay ngẫu nhiên.
- **Animation vòng quay**: một vòng quay liên tục (không chia nhiều đoạn) dùng easing vật lý tự thiết kế (tăng tốc → tốc độ cao → giảm tốc → dừng), điều khiển bằng CSS `transform` + `requestAnimationFrame`, tối ưu GPU (`will-change`, `backface-visibility`). Góc dừng được tính toán chính xác trước khi quay để đảm bảo luôn dừng đúng người thắng.
- Ảnh background upload được tự động nén/resize (tối đa 2560px cạnh dài) trước khi lưu vào IndexedDB để tránh chậm máy.
- Nếu file âm thanh upload quá lớn, trình duyệt có thể từ chối lưu — nên ưu tiên file dưới 15MB.


## Cập nhật quy trình vận hành (15/11/2026)

- **Tổng quan** ở trang Quản trị: kiểm tra nhân viên, người đủ điều kiện, tổng suất, suất chưa trao. Có nút **Thử loa** và **Xem trước** (chỉ xem, không quay, không lưu).
- **Cài đặt trình chiếu** gom zoom/độ trong suốt, ẩn danh sách nhân viên và giảm chuyển động. Có thể ẩn công cụ bằng nút hoặc phím **H**, hiện lại bằng nút ở góc màn hình hoặc H.
- Popup hiện tên giải đã cấu hình và món quà, chặn click xuyên. **Quay tiếp** bắt đầu lượt tiếp theo của cùng giải; **Chuyển giải tiếp theo** chỉ chọn giải mới, chưa quay. Hủy xác nhận nhường giải vẫn có thể bấm nhường lại sau đó.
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
