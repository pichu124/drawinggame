# Page Jumper

Bản thử **giai đoạn 0** của kế hoạch “Vẽ ra game”: trẻ vẽ màn chơi lên giấy, chụp lại, chơi ngay bằng chính nét vẽ đó. Chạy hoàn toàn trong trình duyệt. Giao diện chỉ có tiếng Anh. “Page Jumper” là tên tạm.

## Chạy

```bash
npm install
npm run dev      # mở trên máy tính, hoặc trên điện thoại cùng Wi-Fi
npm run build    # ra một tệp duy nhất: dist/index.html
npm test         # test phần đọc tranh và luật chơi
npm run e2e      # chơi thử trong trình duyệt thật (cần Playwright)
```

## Luật vẽ

| Bút | Thành |
| --- | --- |
| Đen | Đất, bậc để đứng |
| Đỏ | Quái, gai: chạm là thua |
| Xanh lá | Đệm nhún |
| Xanh dương | Kho báu: ăn hết là thắng |
| Ô vuông góc trên bên trái | Nhân vật nằm trong ô |

Rơi khỏi tờ giấy là thua, trừ khi trẻ không vẽ đất: khi đó mép dưới tờ giấy là sàn.

## Chạy thử 20 bức vẽ thật

1. Mở trang với `#test-log` ở cuối địa chỉ (hoặc bấm “Test log for grown-ups”).
2. Bấm **Add photos**, chọn các ảnh chụp.
3. Với mỗi bức: chọn loại đèn, bấm **Play**, rồi ghi chơi được hay không và chỗ nhận nhầm.
4. Bấm **Copy as CSV** trước khi đóng trang. Nhật ký không được lưu ở đâu cả.

Cổng của giai đoạn 0: 16/20 bức chơi được không sửa tay, 5/8 bé tự đòi vẽ bức thứ hai, chụp xong dưới 10 giây là chơi.

**Các bức trong `src/synth` là tranh do máy tạo ra để kiểm tra code. Chúng không thay được 20 bức vẽ thật.**

## Mã nguồn

- `src/vision`: tìm giấy, nắn thẳng, tách màu, dựng màn.
- `src/game`: luật chơi (`physics.ts`, không dính đồ họa), hình ảnh bằng Phaser, âm thanh.
- `src/ui`: các màn hình.
- `src/synth`: tranh và ảnh chụp giả lập.

## Quyết định đã chốt khi làm

- **Không dùng OpenCV.js.** Bản hiện tại nặng 13,3 MB, 3,8 MB khi nén. Phần tìm giấy và nắn thẳng được viết riêng.
- **Phaser chỉ lo hình ảnh.** Va chạm được viết riêng, vì nhân vật phải đi được trên nét vẽ tay gồ ghề.
- **Ảnh gốc chỉ nằm trong bộ nhớ** đến khi bấm Play, để còn sửa được góc giấy. Không lưu, không gửi đi.

## Chưa làm

Theo kế hoạch, các phần này thuộc giai đoạn 1 trở đi: sổ màn chơi, giọng đọc, tự kiểm tra màn, thách nhau, app Android. Phát hiện mặt người trong vùng cắt cũng chưa có.
