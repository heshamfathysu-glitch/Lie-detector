# Flipper Remote

واجهة ويب للجوال (PWA) للتحكم في Flipper Zero عبر بروتوكول RPC الرسمي، لأغراض التدريب والتعلّم.

- **الاتصال:** Web Bluetooth (Chrome على أندرويد، أو Bluefy على iPhone) أو Web Serial عبر USB (Chrome/Edge على الكمبيوتر). يوجد وضع عرض بمحاكي بدون جهاز.
- **الشاشة:** بث شاشة الجهاز 128×64 مباشرةً وأزرار (أعلى/أسفل/يمين/يسار/OK/رجوع) بنفس سلوك Short/Long/Repeat.
- **الملفات:** تصفّح ‎/ext و ‎/int، رفع، تنزيل، عرض، إعادة تسمية، حذف، مجلد جديد.
- **تشغيل الملفات:** ريموت IR (أزرار من ملف ‎.ir)، إرسال Sub-GHz بالضغط المستمر، محاكاة NFC / RFID / iButton.
- **التطبيقات:** فتح تطبيقات الجهاز (Sub-GHz، NFC، RFID، Infrared، GPIO، iButton، Bad USB، U2F) ثم التحكم بها من الشاشة.
- **لوحة الوايفاي:** تشغيل/إطفاء 5V على منفذ GPIO، وقائمة تطبيقات ‎/ext/apps/GPIO لفتحها على الجهاز.
- **دليل التدريب:** شرح عربي لكل قسم (`guide.js`)، متاح قبل الاتصال وبعده.
- **الجهاز:** البطارية، الإصدار، الذاكرة، مزامنة الوقت، «أين جهازي؟»، فتح القفل، إغلاق التطبيق، إعادة التشغيل.

الملفات: `pb.js` (ترميز protobuf)، `rpc.js` (البلوتوث/USB وأوامر RPC)، `mock.js` (المحاكي)، `app.js` (الواجهة).
أرقام الحقول من [flipperzero-protobuf](https://github.com/flipperdevices/flipperzero-protobuf) ومعرّفات البلوتوث من `serial_service_uuid.inc` في البرنامج الثابت.

تحتاج الصفحة إلى https. للتجربة محلياً: `python3 -m http.server` ثم افتح `http://localhost:8000` (localhost مسموح).
