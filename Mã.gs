/***********************************************************************
 * HỆ THỐNG TRA CỨU & BẢN ĐỒ KCN LONG THÀNH — PHIÊN BẢN 4.0
 *  ★ V3.0–3.3: xem lịch sử trong bản sao lưu.
 *  ★ V4.0 (23/07/2026) — XÁC THỰC THEO TÀI KHOẢN CÁ NHÂN:
 *     • Mỗi người dùng 01 tài khoản riêng (Email + mật khẩu cá nhân),
 *       lưu tại sheet DM_PhanQuyen, mật khẩu chỉ lưu dạng băm SHA-256.
 *     • ĐÃ GỠ BỎ hoàn toàn cơ chế "Mã khoá chỉnh sửa" và "Mật khẩu xem"
 *       dùng chung. Quyền thao tác do VAI TRÒ quyết định:
 *         QuanTri  — xem tất cả + sửa + quản lý tài khoản
 *         NhapLieu — xem tất cả + sửa
 *         ChiXem   — xem tất cả, không sửa
 *         Khach    — không đăng nhập; thông tin nội bộ bị lọc TỪ SERVER
 *     • Nhật ký NhatKy ghi EMAIL lấy từ token đã xác thực → truy vết
 *       chính xác, không thể khai tên người khác như trước.
 *  ⚠ PHỤ THUỘC: bắt buộc phải có file TaiKhoan.js trong cùng dự án.
 * Phòng Kinh doanh Tổng hợp — Sonadezi Long Thành
 ***********************************************************************/

// ===== CẤU HÌNH =====
const ID_SHEET = '1hL3_avZm09wgM3MXrJ4CEjRRHhi-6Q9w_iBHsGVxGwE';

const TEN_SHEET = {
  NHA_XUONG : 'DS_NhaXuong',
  CUM       : 'DS_Cum',
  TAI_LIEU  : 'DS_TaiLieu',
  TRANG_THAI: 'DM_TrangThai',
  PHAN_QUYEN: 'DM_PhanQuyen',
  CAU_HINH  : 'DM_CauHinh',
  NHAT_KY   : 'NhatKy'
};

const THOI_GIAN_CACHE = 300; // giây

/***********************************************************************
 * ★ V5.2 — CACHE DỮ LIỆU TỔNG HỢP NÉN GZIP, CHIA MẢNH
 *  CacheService chỉ cho lưu tối đa 100 KB mỗi khoá, trong khi dữ liệu tổng
 *  hợp vượt xa mức này nên trước đây cache không lưu được.
 *  • Khoá chính DU_LIEU_TONG_HOP giữ { ma, soManh }; dữ liệu nén nằm ở các
 *    khoá mảnh. Mọi nơi xoá khoá chính (remove) vẫn làm cache mất hiệu lực.
 *  • Mã lượt ghi ngẫu nhiên giúp không bao giờ ghép lẫn mảnh của 2 lần ghi.
 ***********************************************************************/
const KHOA_CACHE_TONG_HOP = 'DU_LIEU_TONG_HOP';
const CO_MANH_CACHE = 90000;  // ký tự base64 mỗi mảnh (dưới giới hạn 100 KB)

function ghiCacheTongHop_(cache, duLieu) {
  const nen = Utilities.base64Encode(
    Utilities.gzip(Utilities.newBlob(JSON.stringify(duLieu), 'text/plain')).getBytes());
  const ma = Utilities.getUuid().slice(0, 8);
  const cacManh = {};
  let soManh = 0;
  for (let i = 0; i < nen.length; i += CO_MANH_CACHE) {
    cacManh[KHOA_CACHE_TONG_HOP + '_' + ma + '_' + (soManh++)] = nen.substr(i, CO_MANH_CACHE);
  }
  cache.putAll(cacManh, THOI_GIAN_CACHE);
  cache.put(KHOA_CACHE_TONG_HOP, JSON.stringify({ ma: ma, soManh: soManh }), THOI_GIAN_CACHE);
}

/** Trả về dữ liệu đã giải nén; thiếu mảnh hoặc lỗi thì trả null để đọc lại Sheet */
function docCacheTongHop_(cache) {
  try {
    const dau = cache.get(KHOA_CACHE_TONG_HOP);
    if (!dau) return null;
    const tt = JSON.parse(dau);
    const dsKhoa = [];
    for (let i = 0; i < tt.soManh; i++) dsKhoa.push(KHOA_CACHE_TONG_HOP + '_' + tt.ma + '_' + i);
    const cacManh = cache.getAll(dsKhoa);
    const nen = dsKhoa.map(function (k) {
      if (!cacManh[k]) throw new Error('Thiếu mảnh cache ' + k);
      return cacManh[k];
    }).join('');
    return JSON.parse(Utilities.ungzip(
      Utilities.newBlob(Utilities.base64Decode(nen), 'application/x-gzip')).getDataAsString('UTF-8'));
  } catch (err) {
    console.warn('Không đọc được cache tổng hợp: ' + err);
    return null;
  }
}

/** Chạy trong GAS Editor để kiểm tra cache: xem kết quả ở Nhật ký thực thi */
function chanDoanCacheTongHop() {
  const cache = CacheService.getScriptCache();
  cache.remove(KHOA_CACHE_TONG_HOP);
  const bd1 = Date.now();
  const lan1 = layDuLieuTongHop({});
  const t1 = Date.now() - bd1;
  const conDau = cache.get(KHOA_CACHE_TONG_HOP);
  const bd2 = Date.now();
  layDuLieuTongHop({});
  const t2 = Date.now() - bd2;
  const kq = docCacheTongHop_(cache);
  const baoCao = 'Lần 1: ' + t1 + ' ms | Lần 2: ' + t2 + ' ms | Khoá chính: ' + conDau
    + ' | Đọc lại: ' + (kq ? kq.nhaXuong.length + ' dòng' : 'KHÔNG ĐƯỢC')
    + ' | Dòng khách: ' + (lan1.nhaXuong || []).length;
  console.log(baoCao);
  return baoCao;
}

/** Sửa trực tiếp trên Sheet → bỏ cache để App thấy dữ liệu mới ngay */
function onEdit() {
  try { CacheService.getScriptCache().remove(KHOA_CACHE_TONG_HOP); } catch (e) {}
}

/***********************************************************************
 * ★ V4.0 — CÁC KHOÁ CẤU HÌNH CŨ (đã ngừng sử dụng)
 *  Giữ tên hằng số để tiếp tục XOÁ 2 dòng này khỏi dữ liệu gửi về trình
 *  duyệt, phòng trường hợp sheet DM_CauHinh vẫn còn lưu mật khẩu cũ.
 *  → Nên xoá hẳn 2 dòng "MaKhoaChinhSua" và "MatKhauXem" trong DM_CauHinh.
 ***********************************************************************/
const KHOA_CAU_HINH_MA_SUA = 'MaKhoaChinhSua';
const KHOA_CAU_HINH_MK_XEM = 'MatKhauXem';

/***********************************************************************
 * DANH SÁCH CỘT NỘI BỘ BỊ ẨN VỚI CHẾ ĐỘ KHÁCH
 *  Cấu trúc bám theo 2 biểu mẫu "KHÁCH HÀNG THUÊ XƯỞNG" và
 *  "KHÁCH HÀNG THUÊ ĐẤT" do Phòng KD-TH ban hành.
 *  Các tên có/không hậu tố "(USD)" đều liệt kê để phòng đổi tiêu đề Sheet.
 ***********************************************************************/
const COT_AN_KHACH_CHUNG = [
  'QuocTich',
  'NganhNghe_SanPham',
  'NganhNghe',
  'TongVonDauTu_USD',
  'SoHopDong',
  'NgayHopDong',
  'BanThoaThuan - So',
  'BanThoaThuan - Ngay',
  'BanThoaThuan - NgayHetHan',
  'PhiQuanLy (USD)',
  'PhiQuanLy',
  'PhiQuanLy - PTThanhToan',
  'ThoiHanThue',
  'ThoiHanThue_ChiTiet',
  'TinhTrangHoatDong',
  'GiayCNDT',
  'GiayCNDN',
  'NguoiDaiDien',
  'GhiChu',
  'Ghi chú',
  'NguoiPhuTrach',
  'TrangThaiRaSoat',
  'TangHoa',
  'GhiChuTangHoa'
];

const COT_AN_KHACH_RIENG_NHA_XUONG = [
  'NhaXuongSo',
  'DienTichXuong_m2',
  'DienTichKhuDat_m2',
  'TienThueXuong - DonGia (USD)',
  'TienThueXuong - DonGia',
  'TienThueXuong - PTThanhToan'
];

const COT_AN_KHACH_RIENG_DAT = [
  'LoDatThue',
  'Tong DienTichDatThue (m2)',
  'DienTichDatThueThem (m2)',
  'TienThueMatBang - DonGia (USD)',
  'TienThueMatBang - DonGia',
  'TienThueMatBang - PTThanhToan',
  'TienDatTho - DonGia (USD)',
  'TienDatTho - DonGia',
  'TienDatTho - PTThanhToan'
];

const COT_AN_KHACH_NHA_XUONG = COT_AN_KHACH_CHUNG.concat(COT_AN_KHACH_RIENG_NHA_XUONG);
const COT_AN_KHACH_DAT       = COT_AN_KHACH_CHUNG.concat(COT_AN_KHACH_RIENG_DAT);
/***********************************************************************
 * ★ LOẠI TÀI LIỆU BỊ ẨN VỚI CHẾ ĐỘ KHÁCH
 *  Khách (chưa đăng nhập) KHÔNG được xem/tải các loại tài liệu này.
 *  Server sẽ loại các tài liệu này khỏi DanhSachTaiLieu trước khi gửi
 *  về trình duyệt → khách không thấy, không có link để mở.
 *  (Các vai trò đã đăng nhập — kể cả ChiXem — vẫn xem bình thường.)
 ***********************************************************************/
// ★ MỚI: đồng bộ với TL_LOAI_CHO_PHEP (TaiLieu.gs) — 3 loại hợp đồng cụ thể
//   thay cho "Hợp đồng" chung chung, vẫn ẩn với khách như trước.
const LOAI_TL_AN_KHACH = [
  'Hợp đồng thuê đất, xưởng', 'Hợp đồng nước cấp', 'Hợp đồng nước thải', 'Khác'
];

/***********************************************************************
 * ★★★ CỜ CHẾ ĐỘ THỬ NGHIỆM
 *  ⚠ PHẢI để false — nếu bật true, mọi người (kể cả khách) được đánh dấu
 *    "xem đầy đủ". Chỉ bật tạm khi cần gỡ lỗi.
 ***********************************************************************/
const CHE_DO_THU_NGHIEM = false;


/***********************************************************************
 * ĐIỂM VÀO WEB APP
 ***********************************************************************/
function doGet(e) {
  // ★ V4.8 — BẢO MẬT: endpoint ?json trước đây trả TOÀN BỘ DS_NhaXuong
  //   (hợp đồng, đơn giá, phí quản lý…) cho bất kỳ ai có link /exec.
  //   Nay chỉ trả dữ liệu đã lọc theo DANH SÁCH TRẮNG của chế độ khách.
  if (e && e.parameter && e.parameter.json) {
    const daLoc = locDuLieuChoKhach_({ nhaXuong: docSheet_(TEN_SHEET.NHA_XUONG, false) });
    return ContentService.createTextOutput(JSON.stringify(daLoc.nhaXuong))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('KCN Long Thành')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .addMetaTag('apple-mobile-web-app-capable', 'yes')
    .addMetaTag('mobile-web-app-capable', 'yes')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(tenFile) {
  return HtmlService.createHtmlOutputFromFile(tenFile).getContent();
}


/***********************************************************************
 * TIỆN ÍCH
 ***********************************************************************/
function docSheet_(tenSheet, batBuoc) {
  const sheet = SpreadsheetApp.openById(ID_SHEET).getSheetByName(tenSheet);
  if (!sheet) {
    if (batBuoc) throw new Error('Không tìm thấy sheet: ' + tenSheet);
    return [];
  }

  const vung = sheet.getDataRange().getValues();
  if (vung.length < 2) return [];

  const tieuDe = vung.shift().map(function (t) { return String(t).trim(); });

  return vung
    .filter(function (d) { return String(d[0]).trim() !== ''; })
    .map(function (dong) {
      const obj = {};
      tieuDe.forEach(function (cot, i) {
        if (!cot) return;
        let v = dong[i];
        if (v instanceof Date) v = Utilities.formatDate(v, 'GMT+7', 'dd/MM/yyyy');
        // Nếu 2 cột trùng tên tiêu đề, KHÔNG cho giá trị rỗng của cột sau
        // ghi đè lên giá trị đã có của cột trước.
        if ((v === '' || v === null || v === undefined) && obj[cot] !== undefined && obj[cot] !== '') {
          return;
        }
        obj[cot] = v;
      });
      return obj;
    });
}

/** Trích ID file từ link Google Drive bất kỳ */
function layIdDrive_(link) {
  if (!link) return '';
  const m = String(link).match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

/***********************************************************************
 * ★ V5.0.1 — ẢNH NỀN BẢN ĐỒ KHAI BÁO BẰNG TÊN FILE
 *  Sheet DS_Cum / DM_CauHinh đang ghi ảnh dạng TÊN FILE (vd. MASTER.png,
 *  GD3.png, CCNLP1_Master.png) → tra ID trong thư mục ảnh bản đồ trên Drive.
 *  Có thể đổi thư mục bằng khoá DM_CauHinh "IdThuMucAnhBanDo".
 ***********************************************************************/
const ID_THU_MUC_ANH_BAN_DO = '1TCEvgjaTJl7BoEnpjCG65MAozL1rYs5d';
const KHOA_CACHE_ANH_BAN_DO = 'MAP_ANH_BAN_DO';
let BANG_ANH_BAN_DO_ = null;          // bộ nhớ tạm trong 1 lần chạy
let ID_THU_MUC_ANH_DANG_DUNG_ = '';

/** Đọc toàn bộ file trong thư mục ảnh → { tenFile(chữ thường): fileId } */
function docBangAnhBanDo_(lamMoi) {
  if (BANG_ANH_BAN_DO_ && !lamMoi) return BANG_ANH_BAN_DO_;
  const cache = CacheService.getScriptCache();
  if (!lamMoi) {
    const c = cache.get(KHOA_CACHE_ANH_BAN_DO);
    if (c) { BANG_ANH_BAN_DO_ = JSON.parse(c); return BANG_ANH_BAN_DO_; }
  }
  const bang = {};
  try {
    const it = DriveApp.getFolderById(ID_THU_MUC_ANH_DANG_DUNG_ || ID_THU_MUC_ANH_BAN_DO).getFiles();
    while (it.hasNext()) {
      const f = it.next();
      bang[String(f.getName()).trim().toLowerCase()] = f.getId();
    }
  } catch (err) {
    console.error('Không đọc được thư mục ảnh bản đồ: ' + err);
  }
  BANG_ANH_BAN_DO_ = bang;
  try { cache.put(KHOA_CACHE_ANH_BAN_DO, JSON.stringify(bang), 21600); } catch (e) {}
  return bang;
}

/** Tên file → ID Drive (không thấy thì đọc lại thư mục 1 lần, phòng ảnh mới tải lên) */
function layIdAnhTheoTen_(ten) {
  const k = String(ten).trim().toLowerCase();
  let id = docBangAnhBanDo_(false)[k];
  if (!id) id = docBangAnhBanDo_(true)[k];
  return id || '';
}

/**
 * ★ V6.0 — Ảnh bản đồ tổng KCN Long Thành đã xoá chữ đen cũ.
 *  Mặc định tra tệp "MASTER_V6.png" trong thư mục ảnh bản đồ (hoặc tên/link
 *  khai báo ở khoá AnhMasterKCN_V6 của DM_CauHinh). Khi chưa có tệp, chỉ đọc
 *  lại thư mục tối đa 10 phút/lần để không làm chậm mỗi lần mở app.
 */
function anhMasterV6_(khaiBao) {
  const ten = String(khaiBao || 'MASTER_V6.png').trim();
  if (/drive\.google\.com|^(https?:|data:)/i.test(ten)) return chuanHoaAnhDrive_(ten);
  const k = ten.toLowerCase();
  let id = docBangAnhBanDo_(false)[k];
  if (!id) {
    const bo = CacheService.getScriptCache();
    if (!bo.get('DA_TIM_ANH_V6')) {
      bo.put('DA_TIM_ANH_V6', '1', 600);
      id = docBangAnhBanDo_(true)[k];
    }
  }
  return id ? ('https://drive.google.com/thumbnail?id=' + id + '&sz=w2400') : '';
}

/** Chuyển link Drive / tên file -> URL ảnh nhúng được vào <img> */
function chuanHoaAnhDrive_(link) {
  if (!link) return '';
  const s = String(link).trim();
  if (!s) return '';
  if (s.indexOf('drive.google.com') > -1) {
    const id = layIdDrive_(s);
    return id ? ('https://drive.google.com/thumbnail?id=' + id + '&sz=w2400') : s;
  }
  if (/^(https?:|data:)/i.test(s)) return s;            // link ảnh ngoài, giữ nguyên
  // ★ V5.0.1: chỉ ghi tên file → tra trong thư mục ảnh bản đồ
  const idTen = layIdAnhTheoTen_(s);
  if (idTen) return 'https://drive.google.com/thumbnail?id=' + idTen + '&sz=w2400';
  console.warn('Không tìm thấy ảnh bản đồ: ' + s);
  return '';
}

/** Chuyển link Drive -> URL xem tài liệu (tự nhận diện THƯ MỤC vs TỆP) */
function chuanHoaLinkDrive_(link) {
  if (!link) return '';
  const s = String(link).trim();
  const id = layIdDrive_(s);
  if (!id || s.indexOf('drive.google.com') < 0) return s;

  // ★ Link THƯ MỤC (album ảnh dùng cho PA2 "Hình ảnh") — giữ nguyên dạng
  //   xem thư mục. Trước đây bị ép về "/file/d/.../view" khiến Drive báo lỗi
  //   vì ID đó là ID thư mục, không phải ID tệp.
  if (/\/folders\//.test(s)) {
    return 'https://drive.google.com/drive/folders/' + id;
  }
  return 'https://drive.google.com/file/d/' + id + '/view';
}

/***********************************************************************
 * BẢN ĐỒ TIÊU ĐỀ → DANH SÁCH CHỈ SỐ CỘT
 *  Khác với indexOf() (chỉ trả về cột đầu tiên), hàm này trả về MỌI vị trí
 *  của một tên tiêu đề. Nhờ đó khi Sheet còn cột trùng tên, dữ liệu được
 *  ghi đồng bộ ở tất cả các vị trí.
 ***********************************************************************/
function bandoTieuDe_(tieuDe) {
  const map = {};
  tieuDe.forEach(function (t, i) {
    const ten = String(t).trim();
    if (!ten) return;
    if (!map[ten]) map[ten] = [];
    map[ten].push(i);
  });
  return map;
}


/***********************************************************************
 * ★ V4.0 — PHIÊN LÀM VIỆC LẤY TỪ TOKEN TÀI KHOẢN
 ***********************************************************************/

/**
 * Giải mã token do trình duyệt gửi lên thành phiên đã xác thực.
 * Uỷ quyền cho giaiTokenTK_() trong TaiKhoan.js.
 * @return {{hopLe:boolean, email:string, hoTen:string, vaiTro:string}}
 */
function layPhienTuToken_(token) {
  if (typeof giaiTokenTK_ !== 'function') {
    throw new Error('Chưa cài đặt module TaiKhoan.js trong dự án Apps Script.');
  }
  return giaiTokenTK_(token);
}

/** Dựng object nguoiDung gửi về giao diện, theo phiên đã xác thực */
function layNguoiDungTuPhien_(p) {
  p = p || {};
  const vaiTro  = p.hopLe ? String(p.vaiTro || '').trim() : 'Khach';
  // ★ SỬA: vai trò QuanLy CHỈ XEM — không còn quyền chỉnh sửa dữ liệu
  const duocSua = (vaiTro === 'QuanTri' || vaiTro === 'NhapLieu');

  // ★ PA-B — kèm SĐT + email liên hệ cá nhân (chỉ với người đã đăng nhập)
  let lienHe = { soDienThoai: '', emailLienHe: '' };
  if (p.hopLe && typeof layLienHeTK_ === 'function') {
    lienHe = layLienHeTK_(p.email);
  }

  return {
    email       : p.hopLe ? p.email : '',
    hoTen       : p.hopLe ? (p.hoTen || p.email) : 'Khách',
    soDienThoai : lienHe.soDienThoai,
    emailLienHe : lienHe.emailLienHe,
    vaiTro      : vaiTro,
    nhanDienDuoc: (vaiTro !== 'Khach'),
    duocSua     : duocSua,
    xemDayDu    : CHE_DO_THU_NGHIEM || (vaiTro !== 'Khach'),
    laQuanTri   : (vaiTro === 'QuanTri'),
    laQuanLy    : (vaiTro === 'QuanLy'),
    xemCongViec : (vaiTro === 'QuanTri' || vaiTro === 'QuanLy')
  };
}


/***********************************************************************
 * ★ TẢI TOÀN BỘ DỮ LIỆU — DÙNG CHUNG CHO CẢ 2 TAB
 *   - Cache luôn lưu BẢN ĐẦY ĐỦ; việc lọc cho khách thực hiện SAU khi
 *     đọc cache, theo từng lượt gọi.
 *   - Chế độ khách: các cột nội bộ bị XOÁ TRẮNG trước khi trả về.
 ***********************************************************************/
 function lamMoiDuLieuTongHop(phien) {
  try { CacheService.getScriptCache().removeAll(['DU_LIEU_TONG_HOP', KHOA_CACHE_ANH_BAN_DO]); } catch (e) {}
  return layDuLieuTongHop(phien);
}

 function layDuLieuTongHop(phien) {
  phien = phien || {};

  let p;
  try { p = layPhienTuToken_(phien.token); }
  catch (err) { p = { hopLe: false, email: '', hoTen: '', vaiTro: 'Khach' }; }

  const vaiTro = p.hopLe ? p.vaiTro : 'Khach';

  const cache = CacheService.getScriptCache();
  let kq = docCacheTongHop_(cache);   // ★ V5.2
  if (kq) {
    if (vaiTro === 'Khach') kq = locDuLieuChoKhach_(kq);
    kq.nguoiDung = layNguoiDungTuPhien_(p);
    if (vaiTro !== 'Khach') kq.danhSachCanBo = layDanhSachCanBo_();
    return kq;
  }

  // ★ V4.8 — đã gỡ hàm thừa layDanhSachCanBoPhuTrach() (nằm lọt trong hàm này, không nơi nào gọi).
  //   Danh sách cán bộ phụ trách dùng layDanhSachCanBo_() trong TaiKhoan.gs.
  const nhaXuong  = docSheet_(TEN_SHEET.NHA_XUONG, true);
  const cum       = docSheet_(TEN_SHEET.CUM, true);
  const trangThai = docSheet_(TEN_SHEET.TRANG_THAI, true);
  const taiLieu   = docSheet_(TEN_SHEET.TAI_LIEU, false);
  const cauHinhDS = docSheet_(TEN_SHEET.CAU_HINH, false);

  // --- Cấu hình chung: chuyển thành object { Khoa: GiaTri } ---
  const cauHinh = {};
  cauHinhDS.forEach(function (c) {
    cauHinh[String(c.Khoa).trim()] = c.GiaTri;
  });
  // ★ V5.0.1: thư mục ảnh bản đồ (nếu có khai báo) — không gửi về trình duyệt
  ID_THU_MUC_ANH_DANG_DUNG_ = String(cauHinh.IdThuMucAnhBanDo || '').trim();
  delete cauHinh.IdThuMucAnhBanDo;
  cauHinh.AnhMasterKCN = chuanHoaAnhDrive_(cauHinh.AnhMasterKCN);
  // ★ V6.0: bản đồ tổng đã xoá tên công ty in sẵn (chưa có tệp → trả rỗng, app dùng ảnh cũ)
  cauHinh.AnhMasterKCN_V6 = anhMasterV6_(cauHinh.AnhMasterKCN_V6);
  // ★ V5.0: ảnh bản đồ tổng CCN Long Phước 1
  cauHinh.AnhMasterKCN_LP = chuanHoaAnhDrive_(cauHinh.AnhMasterKCN_LP);

  // ★★★ TUYỆT ĐỐI KHÔNG GỬI MẬT KHẨU / ID THƯ MỤC VỀ TRÌNH DUYỆT ★★★
  // (Hai khoá dưới đây đã ngừng dùng từ V4.0 nhưng vẫn xoá để phòng ngừa.)
  delete cauHinh[KHOA_CAU_HINH_MA_SUA];
  delete cauHinh[KHOA_CAU_HINH_MK_XEM];
  delete cauHinh['IdThuMucTaiLieu'];

  // --- Gom tài liệu theo mã đơn vị ---
  const mapTL = {};
  taiLieu.forEach(function (tl) {
    const ma = String(tl.MaDonVi).trim();
    if (!mapTL[ma]) mapTL[ma] = [];
    mapTL[ma].push({
      ten  : tl.TenTaiLieu,
      link : chuanHoaLinkDrive_(tl.LinkFile),
      loai : tl.LoaiTaiLieu
    });
  });

  // --- Chuẩn hoá nhà xưởng ---
  nhaXuong.forEach(function (nx) {
    nx.MaDonVi = String(nx.MaDonVi).trim();
    nx.MaCum   = String(nx.MaCum).trim();
    nx.DanhSachTaiLieu = mapTL[nx.MaDonVi] || [];
    nx.Lat = parseFloat(nx.Lat) || null;
    nx.Lng = parseFloat(nx.Lng) || null;
    nx.ToaDoSVG = String(nx.ToaDoSVG || '').trim();
    nx.LinkBrochure = chuanHoaLinkDrive_(nx.LinkBrochure);
    nx.LinkAnh      = chuanHoaLinkDrive_(nx.LinkAnh);
  });

  // --- Chuẩn hoá cụm ---
  cum.forEach(function (c) {
    c.MaCum      = String(c.MaCum).trim();
    c.ToaDoSVG   = String(c.ToaDoSVG || '').trim();
    c.ViewBox    = String(c.ViewBox  || '').trim();
    c.AnhMatBang = chuanHoaAnhDrive_(c.AnhMatBang);
    // ★ V5.0: mã KCN của cụm (để trống = KCN Long Thành) + diện tích hiển thị
    c.MaKCN      = String(c.MaKCN || '').trim().toUpperCase() || 'LT';
    c.DienTich   = parseFloat(c.DienTich) || '';
  });

  const ketQua = {
    nhaXuong  : nhaXuong,
    cum       : cum,
    trangThai : trangThai,
    cauHinh   : cauHinh
  };

  try {
    ghiCacheTongHop_(cache, ketQua);   // ★ V5.2
  } catch (err) { console.warn('Không ghi được cache tổng hợp: ' + err); }

  // Lọc cho khách SAU khi đã cache bản đầy đủ
  let ketQuaTra = (vaiTro === 'Khach') ? locDuLieuChoKhach_(ketQua) : ketQua;
  ketQuaTra.nguoiDung = layNguoiDungTuPhien_(p);
  if (vaiTro !== 'Khach') ketQuaTra.danhSachCanBo = layDanhSachCanBo_();
  return ketQuaTra;
}

/***********************************************************************
 * ★ DANH SÁCH TRẮNG (WHITELIST) CHO CHẾ ĐỘ KHÁCH
 * Chỉ các trường được liệt kê tại đây mới được gửi về trình duyệt của khách.
 * Tất cả các trường nội bộ, email, hợp đồng, chi phí đều bị loại bỏ tự động.
 ***********************************************************************/
const COT_HIEN_KHACH = [
  'MaDonVi', 'TenNhaXuong', 'MaCum', 'LoaiHinh', 'TrangThai',
  'Lat', 'Lng', 'ToaDoSVG',
  'DienTichDat', 'DienTichXayDung', 'TienDo',
  'LinkBrochure', 'LinkAnh', 'DanhSachTaiLieu'
];

const KHOA_CAU_HINH_KHACH = [
  'AnhMasterKCN', 'ViewBoxMaster', 'BrochureChungKCN',
  'AnhMasterKCN_LP', 'ViewBoxMaster_LP',                      // ★ V5.0
  'AnhMasterKCN_V6',                                          // ★ V6.0
  'LinkHoSoKCN', 'LinkHoSoKCN_VI', 'LinkHoSoKCN_EN', 'LinkHoSoKCN_ZH',
  'LinkHoSoKCN_LP', 'LinkHoSoKCN_LP_VI', 'LinkHoSoKCN_LP_EN', 'LinkHoSoKCN_LP_ZH'   // ★ V5.1.1
];

const COT_CUM_KHACH = [
  'MaCum', 'TenCum', 'ToaDoSVG', 'ViewBox', 'AnhMatBang',
  'MaKCN', 'DienTich'                                          // ★ V5.0
];

const COT_TRANG_THAI_KHACH = [
  'TenTrangThai', 'MauSac'
];

/**
 * Lọc dữ liệu theo DANH SÁCH TRẮNG (Whitelist) trước khi gửi cho khách.
 * Áp dụng cho: nhaXuong, cauHinh, cum, trangThai.
 * Đối với nhãn bản đồ/danh sách: KhachThue được ẩn hoàn toàn (thay bằng TenNhaXuong hoặc TrangThai nếu cần).
 */
function locDuLieuChoKhach_(ketQua) {
  // 1. Lọc nhà xưởng
  const dsNhaXuong = (ketQua.nhaXuong || []).map(function (nx) {
    const o = {};
    COT_HIEN_KHACH.forEach(function (k) {
      if (k in nx) o[k] = nx[k];
    });

    // Ẩn hoàn toàn KhachThue; nếu nhãn hiển thị cần thay thế thì dùng TenNhaXuong hoặc TrangThai
    o.KhachThue = '';

    // Lọc tài liệu theo loại được phép cho khách
    if (Array.isArray(nx.DanhSachTaiLieu)) {
      o.DanhSachTaiLieu = nx.DanhSachTaiLieu.filter(function (tl) {
        return LOAI_TL_AN_KHACH.indexOf(String(tl.loai).trim()) === -1;
      });
    } else {
      o.DanhSachTaiLieu = [];
    }

    return o;
  });

  // 2. Lọc cấu hình chung
  const cauHinhKhach = {};
  if (ketQua.cauHinh) {
    KHOA_CAU_HINH_KHACH.forEach(function (k) {
      if (k in ketQua.cauHinh) cauHinhKhach[k] = ketQua.cauHinh[k];
    });
  }

  // 3. Lọc danh sách cụm
  const dsCum = (ketQua.cum || []).map(function (c) {
    const o = {};
    COT_CUM_KHACH.forEach(function (k) {
      if (k in c) o[k] = c[k];
    });
    return o;
  });

  // 4. Lọc danh mục trạng thái
  const dsTrangThai = (ketQua.trangThai || []).map(function (t) {
    const o = {};
    COT_TRANG_THAI_KHACH.forEach(function (k) {
      if (k in t) o[k] = t[k];
    });
    return o;
  });

  return {
    nhaXuong : dsNhaXuong,
    cum      : dsCum,
    trangThai: dsTrangThai,
    cauHinh  : cauHinhKhach
  };
}


/***********************************************************************
 * GHI NHẬT KÝ
 *  ★ LockService: ngăn 2 lần ghi đồng thời chèn đè nhau.
 ***********************************************************************/
function ghiNhatKy_(dsDong) {
  if (!dsDong || dsDong.length === 0) return;

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
  } catch (errLock) {
    console.warn('ghiNhatKy_: không lấy được LockService, bỏ qua ghi log.', errLock);
    return;
  }

  try {
    const shLog = SpreadsheetApp.openById(ID_SHEET).getSheetByName(TEN_SHEET.NHAT_KY);
    if (shLog) {
      shLog.getRange(shLog.getLastRow() + 1, 1, dsDong.length, 6).setValues(dsDong);
    }
  } catch (err) {
    /* không để lỗi ghi log làm hỏng thao tác chính */
  } finally {
    lock.releaseLock();
  }
}


/***********************************************************************
 * CẬP NHẬT DỮ LIỆU
 ***********************************************************************/
/**
 * @param {string} maDonVi
 * @param {Object} duLieuMoi
 * @param {Object|string} [phien]  { token, hoTen } — hoặc chuỗi token (kiểu cũ)
 * @param {string} [hoTenPhu]      Chỉ dùng khi tham số thứ 3 là chuỗi token
 *
 * ★ V4.0: chỉ tài khoản có vai trò QuanTri hoặc NhapLieu mới được lưu.
 *   Người ghi nhật ký lấy từ EMAIL trong token — không lấy tên do trình
 *   duyệt khai báo, nên không thể mạo danh người khác.
 * ★ V3.3: ghi vào MỌI cột trùng tên tiêu đề; trả về cotKhongTonTai.
 * ★ LockService: ngăn 2 người cùng ghi vào cùng 1 dòng Sheet đồng thời.
 */
function capNhatNhaXuong(maDonVi, duLieuMoi, phien, hoTenPhu) {
  // --- Tương thích ngược: (ma, duLieu, token, hoTen) ---
  if (typeof phien === 'string') {
    phien = { token: phien, hoTen: hoTenPhu || '' };
  }
  phien = phien || {};

  const p = layPhienTuToken_(phien.token);

  if (!p.hopLe) {
    throw new Error('Phiên làm việc đã hết hiệu lực. Vui lòng đăng nhập lại.');
  }
  // ★ SỬA: chỉ QuanTri và NhapLieu được ghi dữ liệu (QuanLy chỉ xem)
  if (p.vaiTro !== 'QuanTri' && p.vaiTro !== 'NhapLieu') {
    throw new Error('Tài khoản của bạn (' + p.vaiTro
      + ') không có quyền chỉnh sửa dữ liệu.');
  }

  // ★ V4.0 — người ghi nhật ký = email đã xác thực
  const nguoiGhiLog = p.email;

  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
  } catch (errLock) {
    throw new Error('Hệ thống đang bận (người khác đang lưu dữ liệu). '
      + 'Vui lòng thử lại sau vài giây.');
  }

  try {
    const ss    = SpreadsheetApp.openById(ID_SHEET);
    const sheet = ss.getSheetByName(TEN_SHEET.NHA_XUONG);

    const tieuDe = sheet.getRange(1, 1, 1, sheet.getLastColumn())
                        .getValues()[0]
                        .map(function (t) { return String(t).trim(); });

    const mapCot = bandoTieuDe_(tieuDe);

    const dsMa = sheet.getRange(2, 1, Math.max(sheet.getLastRow() - 1, 1), 1)
                      .getValues().flat()
                      .map(function (v) { return String(v).trim(); });

    const viTri = dsMa.indexOf(String(maDonVi).trim());
    if (viTri < 0) throw new Error('Không tìm thấy mã đơn vị: ' + maDonVi);
    const dong = viTri + 2;

    const nhatKy = [];
    const cotKhongTonTai = [];

    Object.keys(duLieuMoi).forEach(function (cot) {
      if (cot === 'MaDonVi') return;

      const dsChiSo = mapCot[String(cot).trim()];
      if (!dsChiSo || dsChiSo.length === 0) {
        cotKhongTonTai.push(cot);
        return;
      }

      const giaTriMoi = duLieuMoi[cot];

      // ★ Chống đảo ngày/tháng cho các cột NGÀY (nhập theo dd/MM/yyyy).
      //   setValue("06/08/2025") sẽ bị Google Sheets tự diễn giải theo locale
      //   của bảng tính (đang là MM/dd) → lưu nhầm thành 08/06/2025.
      //   Cách xử lý: ép ô về định dạng CHỮ (@) trước khi ghi, giữ nguyên đúng
      //   chuỗi người dùng nhập, không phụ thuộc locale.
      const COT_NGAY  = ['NgayThanhLap', 'BanThoaThuan - Ngay',
                         'BanThoaThuan - NgayHetHan', 'NgayHopDong', 'NgayHetHanHD'];
      const laCotNgay = COT_NGAY.indexOf(String(cot).trim()) >= 0;

      dsChiSo.forEach(function (iCot) {
        const o        = sheet.getRange(dong, iCot + 1);
        const giaTriCu = o.getValue();
        if (String(giaTriCu) !== String(giaTriMoi)) {
          if (laCotNgay && giaTriMoi !== '' && giaTriMoi !== null) {
            o.setNumberFormat('@');   // ép định dạng chữ, chống đảo ngày/tháng
          }
          o.setValue(giaTriMoi);
          nhatKy.push([new Date(), nguoiGhiLog, maDonVi,
                       cot + ' [cột ' + tenCotTuChiSo_(iCot) + ']',
                       giaTriCu, giaTriMoi]);
        }
      });
    });

    const dsNguoi    = mapCot['NguoiCapNhat']    || [];
    const dsThoiGian = mapCot['ThoiGianCapNhat'] || [];
    dsNguoi.forEach(function (i) {
      sheet.getRange(dong, i + 1).setValue(nguoiGhiLog);
    });
    dsThoiGian.forEach(function (i) {
      sheet.getRange(dong, i + 1).setValue(new Date());
    });

    if (nhatKy.length > 0) {
      const shLog = SpreadsheetApp.openById(ID_SHEET).getSheetByName(TEN_SHEET.NHAT_KY);
      if (shLog) {
        shLog.getRange(shLog.getLastRow() + 1, 1, nhatKy.length, 6).setValues(nhatKy);
      }
    }

    CacheService.getScriptCache().remove('DU_LIEU_TONG_HOP');
    return {
      thanhCong      : true,
      soTruongDaSua  : nhatKy.length,
      cotKhongTonTai : cotKhongTonTai,
      nguoiCapNhat   : nguoiGhiLog
    };

  } finally {
    lock.releaseLock();
  }
}

/** Đổi chỉ số cột (bắt đầu từ 0) sang ký hiệu chữ: 0 → A, 26 → AA */
function tenCotTuChiSo_(i) {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const du = (n - 1) % 26;
    s = String.fromCharCode(65 + du) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}


/***********************************************************************
 * TIỆN ÍCH TRONG SHEETS
 ***********************************************************************/
function xoaCache() {
  CacheService.getScriptCache().remove('DU_LIEU_TONG_HOP');
  try { CacheService.getScriptCache().remove(CACHE_TT_KCN); } catch (e) {}
  try { CacheService.getScriptCache().remove(KHOA_CACHE_ANH_BAN_DO); } catch (e) {}   // ★ V5.0.1
  SpreadsheetApp.getUi().alert('✓ Đã làm mới. Tải lại trang App để thấy dữ liệu mới nhất.');
}

/***********************************************************************
 * ★ V4.0 — GỠ KHOÁ ĐĂNG NHẬP CHO MỘT TÀI KHOẢN
 *  Dùng khi nhân viên nhập sai mật khẩu quá số lần cho phép.
 ***********************************************************************/
function moKhoaTamThoi() {
  const ui = SpreadsheetApp.getUi();
  const tl = ui.prompt('GỠ KHOÁ ĐĂNG NHẬP',
    'Nhập email của tài khoản cần gỡ khoá:', ui.ButtonSet.OK_CANCEL);
  if (tl.getSelectedButton() !== ui.Button.OK) return;

  const email = String(tl.getResponseText() || '').trim().toLowerCase();
  if (!email) { ui.alert('Chưa nhập email.'); return; }

  const cache = CacheService.getScriptCache();
  cache.remove('TK_SAI_' + email);

  // Dọn thêm khoá cũ của phiên bản 3.x (nếu còn)
  cache.remove('SO_LAN_SAI_MA_KHOA');
  cache.remove('SO_LAN_SAI_DANG_NHAP');

  ui.alert('✓ Đã gỡ khoá cho tài khoản:\n' + email
    + '\n\nNgười dùng có thể đăng nhập lại ngay.');
}

/** Chẩn đoán — kiểm tra module TaiKhoan.js đã cài đặt đầy đủ chưa */
function kiemTraQuyen() {
  const ui = SpreadsheetApp.getUi();
  const thieu = [];
  ['giaiTokenTK_', 'dangNhapTaiKhoan', 'dangKyTaiKhoan',
   'layDanhSachTaiKhoan', 'capNhatTaiKhoan'].forEach(function (h) {
    if (typeof this[h] !== 'function' && typeof globalThis[h] !== 'function') {
      thieu.push(h);
    }
  }, this);

  if (thieu.length > 0) {
    ui.alert('⚠ CHƯA CÀI ĐỦ MODULE TaiKhoan.js\n\nThiếu hàm:\n• '
      + thieu.join('\n• '));
    return;
  }

  let soTK = 0;
  try {
    soTK = Math.max(SpreadsheetApp.openById(ID_SHEET)
      .getSheetByName(TEN_SHEET.PHAN_QUYEN).getLastRow() - 1, 0);
  } catch (e) { /* bỏ qua */ }

  ui.alert('✓ MODULE TaiKhoan.js ĐÃ SẴN SÀNG\n\n'
    + 'Số dòng tài khoản trong ' + TEN_SHEET.PHAN_QUYEN + ': ' + soTK);
}

/***********************************************************************
 * CHẨN ĐOÁN: LIỆT KÊ CÁC CỘT TRÙNG TÊN TIÊU ĐỀ
 ***********************************************************************/
function menuKiemTraCotTrung() {
  const ui = SpreadsheetApp.getUi();
  const sheet = SpreadsheetApp.openById(ID_SHEET).getSheetByName(TEN_SHEET.NHA_XUONG);
  const tieuDe = sheet.getRange(1, 1, 1, sheet.getLastColumn())
                      .getValues()[0]
                      .map(function (t) { return String(t).trim(); });

  const mapCot = bandoTieuDe_(tieuDe);
  const dsTrung = [];
  Object.keys(mapCot).forEach(function (ten) {
    if (mapCot[ten].length > 1) {
      dsTrung.push('• ' + ten + '  →  cột '
        + mapCot[ten].map(tenCotTuChiSo_).join(', '));
    }
  });

  if (dsTrung.length === 0) {
    ui.alert('✓ KHÔNG CÓ CỘT TRÙNG TÊN\n\n'
      + 'Sheet ' + TEN_SHEET.NHA_XUONG + ' hiện có ' + tieuDe.length + ' cột, '
      + 'tất cả đều có tiêu đề khác nhau.');
    return;
  }

  ui.alert('⚠ PHÁT HIỆN ' + dsTrung.length + ' TÊN CỘT BỊ TRÙNG\n\n'
    + dsTrung.join('\n')
    + '\n\nHệ thống ghi dữ liệu vào TẤT CẢ các cột trùng tên nên không '
    + 'lệch dữ liệu. Tuy vậy vẫn nên gộp lại để Sheet gọn hơn.');
}

/***********************************************************************
 * DỌN DỮ LIỆU BỊ GHI LỆCH TRƯỚC ĐÂY
 ***********************************************************************/
function menuDonDuLieuLechCot() {
  const ui = SpreadsheetApp.getUi();
  const tl = ui.alert('DỌN DỮ LIỆU LỆCH CỘT',
      'Thao tác này sẽ sao chép dữ liệu Nhà xưởng đang nằm nhầm ở cột '
    + '"NganhNghe" và "ThoiHanThue_ChiTiet" về đúng cột "NganhNghe_SanPham" '
    + 'và "ThoiHanThue".\n\n'
    + 'Chỉ ghi khi cột đích đang trống. Không xoá dữ liệu gốc.\n\n'
    + 'Đã sao lưu file chưa? Tiếp tục?', ui.ButtonSet.YES_NO);
  if (tl !== ui.Button.YES) return;

  const sheet = SpreadsheetApp.openById(ID_SHEET).getSheetByName(TEN_SHEET.NHA_XUONG);
  const vung  = sheet.getDataRange().getValues();
  if (vung.length < 2) { ui.alert('Sheet không có dữ liệu.'); return; }

  const tieuDe = vung[0].map(function (t) { return String(t).trim(); });
  const mapCot = bandoTieuDe_(tieuDe);

  const iLoaiHinh = (mapCot['LoaiHinh'] || [])[0];
  if (iLoaiHinh === undefined) { ui.alert('Không tìm thấy cột LoaiHinh.'); return; }

  const capChuyen = [
    { nguon: 'NganhNghe',           dich: 'NganhNghe_SanPham' },
    { nguon: 'ThoiHanThue_ChiTiet', dich: 'ThoiHanThue' }
  ];

  let soO = 0;
  const baoCao = [];

  capChuyen.forEach(function (c) {
    const iNguon = (mapCot[c.nguon] || [])[0];
    const iDich  = (mapCot[c.dich]  || [])[0];
    if (iNguon === undefined || iDich === undefined) {
      baoCao.push('• Bỏ qua ' + c.nguon + ' → ' + c.dich + ' (thiếu cột)');
      return;
    }

    let dem = 0;
    for (let r = 1; r < vung.length; r++) {
      if (String(vung[r][iLoaiHinh]).trim() !== 'Nhà xưởng') continue;
      const vNguon = String(vung[r][iNguon] || '').trim();
      const vDich  = String(vung[r][iDich]  || '').trim();
      if (vNguon && !vDich) {
        sheet.getRange(r + 1, iDich + 1).setValue(vung[r][iNguon]);
        dem++;
      }
    }
    soO += dem;
    baoCao.push('• ' + c.nguon + ' → ' + c.dich + ': ' + dem + ' ô');
  });

  CacheService.getScriptCache().remove('DU_LIEU_TONG_HOP');
  ui.alert('✓ HOÀN TẤT — đã chuyển ' + soO + ' ô\n\n' + baoCao.join('\n')
    + '\n\nKiểm tra lại dữ liệu, nếu đúng thì có thể xoá nội dung ở cột nguồn '
    + 'đối với các dòng Nhà xưởng.');
}


/***********************************************************************
 * MENU & CÁC HÀM BỌC CHO MODULE SAO LƯU (Backup.gs)
 ***********************************************************************/
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('⚙ Hệ thống KCN')
    .addItem('🔄 Làm mới dữ liệu App', 'xoaCache')
    .addItem('🏭 Tạo/cập nhật sheet Giới thiệu KCN', 'taoSheetThongTinKCN')
    .addSeparator()
    .addItem('🔧 Khởi tạo sheet phân quyền', 'khoiTaoSheetPhanQuyen')
    .addItem('👤 Tạo tài khoản quản trị đầu tiên', 'taoTaiKhoanQuanTriDauTien')
    .addItem('🔓 Gỡ khoá đăng nhập tài khoản', 'moKhoaTamThoi')
    .addItem('🩺 Kiểm tra module tài khoản', 'kiemTraQuyen')
    .addItem('🔒 Thu hồi link công khai tài liệu hợp đồng', 'thuHoiChiaSeTaiLieuNoiBo')
    .addItem('🧯 Xoá các file Excel tra cứu cũ (link công khai)', 'menuXoaFileXuatCu')
    .addSeparator()
    .addItem('🔍 Kiểm tra cột trùng tên', 'menuKiemTraCotTrung')
    .addItem('🧹 Dọn dữ liệu lệch cột', 'menuDonDuLieuLechCot')
    .addSeparator()
    .addItem('🔎 Xem đơn vị "Đã rà soát" nhưng thiếu dữ liệu', 'menuXemTruocRaSoatLai')
    .addItem('♻️ Đặt lại trạng thái rà soát (đơn vị thiếu dữ liệu)', 'menuRaSoatLaiTrangThai')
    .addSeparator()
    .addItem('💾 Sao lưu ngay', 'saoLuuThuCong')
    .addItem('📁 Kiểm tra thư mục sao lưu', 'menuKiemTraFolder')
    .addItem('📊 Đo dung lượng sao lưu', 'menuDoDungLuong')
    .addToUi();
}

/** Sao lưu thủ công có thông báo kết quả */
function saoLuuThuCong() {
  const ui = SpreadsheetApp.getUi();
  if (typeof saoLuuHangNgay !== 'function') {
    ui.alert('⚠ Chưa cài module sao lưu.\n\nVui lòng tạo file Backup.gs trong dự án Apps Script.');
    return;
  }
  saoLuuHangNgay();
  ui.alert('✓ Đã thực hiện lệnh sao lưu.\n\n'
    + 'Mở sheet NhatKy để xem kết quả:\n'
    + '• "Thành công" — đã tạo bản sao mới\n'
    + '• "Bỏ qua"     — 24h qua không có thay đổi dữ liệu\n'
    + '• "THẤT BẠI"   — xem mô tả lỗi ở cột cuối');
}

/** Hiển thị thông tin thư mục sao lưu */
function menuKiemTraFolder() {
  const ui = SpreadsheetApp.getUi();
  if (typeof layFolderSaoLuu_ !== 'function') {
    ui.alert('⚠ Chưa cài module sao lưu (Backup.gs).');
    return;
  }
  try {
    const f = layFolderSaoLuu_();
    ui.alert('📁 THƯ MỤC SAO LƯU\n\n'
      + 'Tên : ' + f.getName() + '\n'
      + 'ID  : ' + f.getId()   + '\n\n'
      + 'Đường dẫn:\n' + f.getUrl());
  } catch (e) {
    ui.alert('❌ Lỗi: ' + e.message);
  }
}

/** Hiển thị dung lượng đang chiếm dụng của thư mục sao lưu */
function menuDoDungLuong() {
  const ui = SpreadsheetApp.getUi();
  if (typeof doDungLuongSaoLuu !== 'function') {
    ui.alert('⚠ Chưa cài module sao lưu (Backup.gs).');
    return;
  }
  try {
    const kq = doDungLuongSaoLuu();
    ui.alert('📊 DUNG LƯỢNG SAO LƯU\n\n'
      + 'Số bản sao      : ' + kq.soBan + '\n'
      + 'Tổng dung lượng : ' + kq.tongMB + ' MB\n\n'
      + 'Hạn mức Drive miễn phí: 15.360 MB');
  } catch (e) {
    ui.alert('❌ Lỗi: ' + e.message);
  }
}


/***********************************************************************
 * ★ V5.2 — XUẤT EXCEL KẾT QUẢ TRA CỨU
 *  File được tạo ngay trên trình duyệt người dùng và tải thẳng về máy,
 *  không còn tạo file có link công khai trên Drive. Server chỉ kiểm tra
 *  quyền và ghi nhật ký xuất dữ liệu.
 ***********************************************************************/
function ghiNhanXuatExcel(soDong, phien) {
  phien = phien || {};
  let p;
  try { p = layPhienTuToken_(phien.token); }
  catch (err) { p = { hopLe: false, vaiTro: 'Khach' }; }
  if (!p.hopLe || String(p.vaiTro || '').trim() === 'Khach') {
    throw new Error('Chế độ khách không được xuất dữ liệu ra Excel.');
  }
  ghiNhatKy_([[new Date(), p.email, '(tra cứu)', 'Xuất Excel', '', Number(soDong) + ' dòng']]);
  return true;
}

/** Bỏ vào thùng rác mọi file trong thư mục xuất cũ — các file này đang có link công khai */
function xoaFileXuatCu_() {
  let dem = 0;
  const dsThuMuc = DriveApp.getFoldersByName('05_Xuat_TraCuu');
  while (dsThuMuc.hasNext()) {
    const ff = dsThuMuc.next().getFiles();
    while (ff.hasNext()) { ff.next().setTrashed(true); dem++; }
  }
  return dem;
}

function menuXoaFileXuatCu() {
  const dem = xoaFileXuatCu_();
  SpreadsheetApp.getUi().alert('✓ Đã chuyển ' + dem + ' file Excel tra cứu cũ vào thùng rác.');
}
