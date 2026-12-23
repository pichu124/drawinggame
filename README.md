# Page Jumper

Bản thử **giai đoạn 0** của kế hoạch “Vẽ ra game”: trẻ vẽ màn chơi lên giấy, chụp lại, chơi ngay bằng chính nét vẽ đó. Chạy hoàn toàn trong trình duyệt. Giao diện chỉ có tiếng Anh. “Page Jumper” là tên tạm.

## Chạy

```bash
npm install
npm run dev      # mở trên máy tính, hoặc trên điện thoại cùng Wi-Fi
npm run build    # ra một tệp duy nhất: dist/index.html
npm test         # test phần đọc tranh và luật chơi
npm run e2e      # chơi thử trong trình duyệt thật (cần Playwright)
npm run e2e -- draw   # chỉ các kịch bản có chữ “draw” trong tên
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

## Hướng dẫn cho trẻ

Trang đầu có ba bước đánh số, bước nên làm tiếp được tô đậm:

1. **Learn to play**: bốn bài ngắn, mỗi bài một điều (đi, nhảy, tránh quái, đệm nhún). Thắng thì tự sang bài sau.
2. **See how to draw**: tờ mẫu tự vẽ ra từng bước, chỉ rõ cầm bút màu nào. Nút **Give me an idea** gợi ý nhân vật, kho báu, quái và đệm nhún.
3. **Take a photo**.

Trong lúc chơi: nút cần bấm sáng lên cho đến khi trẻ dùng nó, mũi tên chỉ kho báu gần nhất khi mới vào hoặc khi tìm mãi chưa ra, thua thì có một câu mách. Câu nào trẻ đã làm được thì không nhắc lại, cho đến khi tải lại trang.

Các câu được đọc to bằng giọng tiếng Anh có sẵn trong máy. Giọng cần gửi chữ lên máy chủ thì không dùng. Máy không có giọng phù hợp thì chỉ hiện chữ.

## Những thứ kéo bé vẽ tiếp

- **Nhiệm vụ vẽ thêm**: thắng xong, game nhờ bé vẽ thêm một thứ lên chính tờ đó rồi chụp lại. Game so hai ảnh để biết đã có thứ mới chưa; chưa thấy vẫn cho chơi.
- **Hình vẽ sống dậy**: nhân vật tỉnh giấc, ngoái về phía kho báu, run khi gần quái, thắng thì cả trang nhảy múa.
- **Quái có tính cách**: trên đất thì đi qua lại, trên trời thì bay, hàng gai rộng đứng yên; nhỏ thì nhanh, to thì chậm. Quái đi chậm hơn nhân vật nhiều và không lại gần chỗ xuất phát.
- **Two players**: người thứ hai chạm quái để nó nhảy.
- **Add another page**: tối đa 6 trang nối nhau. Tìm hết kho báu rồi đi ra mép phải. Trang sau không cần vẽ nhân vật. Lối ra bị chắn thì 9 giây sau tự sang trang.
- **Đua với chính mình**: bóng mờ là lượt nhanh nhất trên trang đó.
- **Make a film**: phát lại lượt thắng và quay thành tệp mp4 hoặc webm (tùy trình duyệt), lượt dài quá 150 giây thì không có nút này. Chỉ có hình vẽ, không có ảnh chụp gốc. Tệp chỉ rời khỏi trang khi bấm lưu.

Trang, lượt chơi và phim chỉ nằm trong bộ nhớ, tải lại trang là mất.

## Chạy thử 20 bức vẽ thật

1. Mở trang với `#test-log` ở cuối địa chỉ (hoặc bấm “Test log for grown-ups”).
2. Bấm **Add photos**, chọn các ảnh chụp.
3. Với mỗi bức: chọn loại đèn, bấm **Play**, rồi ghi chơi được hay không và chỗ nhận nhầm.
4. Bấm **Copy as CSV** trước khi đóng trang. Nhật ký không được lưu ở đâu cả.

Cổng của giai đoạn 0: 16/20 bức chơi được không sửa tay, 5/8 bé tự đòi vẽ bức thứ hai, chụp xong dưới 10 giây là chơi.

**Các bức trong `src/synth` là tranh do máy tạo ra để kiểm tra code. Chúng không thay được 20 bức vẽ thật.**

## App Android chơi thử

Cùng một bản web, gói bằng Capacitor trong thư mục `android`. Cần JDK 21, Android SDK 36 và biến `ANDROID_HOME`:

    npm install
    npm run android

Tệp ra ở `android/app/build/outputs/apk/debug/app-debug.apk`, cài được trên Android 8 trở lên.

- **Trang game bị chặn mạng hoàn toàn**, nên tranh không thể rời khỏi máy. Quyền Internet chỉ để `Updater.java` tải bản mới. Ảnh do app máy ảnh của điện thoại chụp; tệp ảnh bị xóa ngay khi game đọc xong.
- `Phone.java` và `src/ui/phone.ts` lo những việc trang web trong app không tự làm được: đọc to bằng giọng có sẵn trong máy, cất phim vào `Movies/Page Jumper` (Android 10 trở lên), xóa ảnh, nút quay lại.
- `node e2e/phone.mjs` cài app lên máy ảo hoặc điện thoại đang bật gỡ lỗi rồi tự chơi: camera, giọng đọc, chơi, lưu phim, xoay máy, nút quay lại. GitHub Actions chạy việc này trên Android 14 và 16 mỗi khi code đổi; ảnh màn hình và tệp cài nằm ở mục Artifacts của lượt chạy.
- **Tự cập nhật.** Mỗi lần code đổi trên nhánh chính và hai máy ảo đều chơi qua, GitHub Actions ký app rồi đăng vào Releases. App đã cài thấy bản mới thì tự tải về. Lần đầu người lớn bấm đồng ý; từ đó, trên Android 12 trở lên, app tự thay bản mới lúc đang ở trang đầu và không ai nhìn. Cần secret `TRIAL_KEY` (tệp khóa ký, dạng base64) trong Settings → Secrets and variables → Actions. Mất khóa này thì phải gỡ app cài lại. Bài thử: `e2e/update.mjs`. Bản lên Google Play phải bỏ `Updater`.
- Bản tự build không có khóa đó thì ký bằng khóa thử của máy build, không tự cập nhật, và phải gỡ bản cũ trước khi cài. Lên store cần khóa riêng và mã app khác.

## Mã nguồn

- `src/vision`: tìm giấy, nắn thẳng, tách màu, dựng màn.
- `src/game`: luật chơi (`physics.ts`, không dính đồ họa), hình ảnh bằng Phaser, âm thanh.
- `src/ui`: các màn hình.
- `android`: vỏ app Android.
- `src/synth`: tranh và ảnh chụp giả lập.

## Quyết định đã chốt khi làm

- **Không dùng OpenCV.js.** Bản hiện tại nặng 13,3 MB, 3,8 MB khi nén. Phần tìm giấy và nắn thẳng được viết riêng.
- **Phaser chỉ lo hình ảnh.** Va chạm được viết riêng, vì nhân vật phải đi được trên nét vẽ tay gồ ghề.
- **Ảnh gốc chỉ nằm trong bộ nhớ** đến khi bấm Play, để còn sửa được góc giấy. Không lưu, không gửi đi.

## Chưa làm

Theo kế hoạch, các phần này thuộc giai đoạn 1 trở đi: lưu sổ màn chơi, tự kiểm tra màn, thách nhau, đưa app lên store. Phát hiện mặt người trong vùng cắt cũng chưa có.
