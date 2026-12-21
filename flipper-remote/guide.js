// Arabic training guide. Each section can carry a "try" action that jumps into the app.
export const GUIDE = [
  {
    id: 'start', icon: '👋', title: 'ما هو هذا التطبيق؟',
    html: `<p>Flipper Remote واجهة على الجوال تتحكم في جهاز Flipper Zero عبر البلوتوث. كل ما تفعله هنا يُنفَّذ على الـ Flipper نفسه، والجوال يعمل كشاشة كبيرة وأزرار ولوحة ملفات.</p>
<p>الأقسام الرئيسية:</p>
<ul><li><b>التحكم بالجهاز:</b> ترى شاشة الـ Flipper وتضغط أزراره من الجوال.</li>
<li><b>ملفاتي:</b> بطاقة الذاكرة داخل الجهاز: رفع وتنزيل وتشغيل.</li>
<li><b>ريموت التلفاز:</b> أزرار جاهزة من ملفات الأشعة تحت الحمراء.</li>
<li><b>لوحة الوايفاي:</b> تشغيل اللوحة الإضافية وفتح تطبيقاتها.</li></ul>
<div class="tip">💡 جرّب «تجربة بدون جهاز» في الصفحة الأولى لتتدرب على الواجهة كاملة قبل توصيل جهازك.</div>`,
  },
  {
    id: 'connect', icon: '📶', title: 'الاتصال أول مرة',
    html: `<ol><li>على الـ Flipper: <b>Settings ← Bluetooth</b> واجعله <b>ON</b>.</li>
<li>إن كان تطبيق Flipper الرسمي متصلاً بالجهاز فأغلقه، لأن الجهاز يقبل اتصالاً واحداً.</li>
<li>افتح هذا الموقع في <b>Chrome</b> على أندرويد. على iPhone استخدم متصفح <b>Bluefy</b> لأن Safari لا يدعم البلوتوث من المواقع.</li>
<li>اضغط «الاتصال بالجهاز» واختر اسم جهازك من القائمة.</li>
<li>أول مرة يظهر رقم PIN على شاشة الـ Flipper، اكتبه في الجوال.</li></ol>
<div class="tip">💡 إن لم يظهر الجهاز في القائمة: شغّل الموقع (Location) والبلوتوث في الجوال، وقرّب الجهازين.</div>`,
  },
  {
    id: 'screen', icon: '🕹', title: 'التحكم بالشاشة والأزرار', go: 'screen', goLabel: 'افتح التحكم بالجهاز',
    html: `<p>عند فتح «التحكم بالجهاز» تظهر شاشة الـ Flipper على جوالك مباشرة، وتحتها نفس أزرار الجهاز:</p>
<ul><li><b>الأسهم:</b> التنقل في القوائم.</li><li><b>OK:</b> اختيار.</li><li><b>↩:</b> رجوع.</li></ul>
<p>الضغطة القصيرة تساوي ضغطة عادية، والاستمرار بالضغط نصف ثانية يساوي الضغطة الطويلة على الجهاز. مثلاً الضغط الطويل على ↩ يخرج من أي تطبيق.</p>
<div class="tip">💡 من هنا تستطيع استخدام أي ميزة في الجهاز، حتى التي ليس لها زر خاص في التطبيق.</div>`,
  },
  {
    id: 'files', icon: '📁', title: 'الملفات وبطاقة الذاكرة', go: 'files', goLabel: 'افتح ملفاتي',
    html: `<p>الـ Flipper يحفظ كل شيء في ملفات على بطاقة SD داخل مجلد <span dir="ltr">/ext</span>. كل نوع له مجلد:</p>
<ul><li><span dir="ltr">infrared</span>: ريموتات التلفاز والمكيف (ملفات <span dir="ltr">.ir</span>).</li>
<li><span dir="ltr">subghz</span>: إشارات الراديو مثل جرس الباب (<span dir="ltr">.sub</span>).</li>
<li><span dir="ltr">nfc</span> و <span dir="ltr">lfrfid</span>: البطاقات (<span dir="ltr">.nfc</span> و <span dir="ltr">.rfid</span>).</li>
<li><span dir="ltr">apps</span>: التطبيقات الإضافية (<span dir="ltr">.fap</span>).</li></ul>
<p>اضغط على أي ملف لتظهر خياراته: تشغيل، عرض المحتوى، تنزيل للجوال، إعادة تسمية، حذف. وزر «رفع ملف» ينقل ملفاً من جوالك إلى الجهاز.</p>`,
  },
  {
    id: 'run', icon: '▶', title: 'تشغيل الملفات المحفوظة', go: 'ir', goLabel: 'افتح ريموت التلفاز',
    html: `<ul><li><b>ريموت IR:</b> يقرأ أسماء الأزرار من الملف ويعرضها كأزرار كبيرة. اضغط الزر ووجّه الـ Flipper نحو التلفاز.</li>
<li><b>Sub-GHz:</b> اضغط مع الاستمرار للإرسال، وارفع إصبعك للإيقاف. الجهاز يرسل فقط على الترددات المسموحة في منطقتك.</li>
<li><b>NFC و RFID و iButton:</b> يبدأ الجهاز «محاكاة» البطاقة المحفوظة، أي يتصرف مثلها عند تقريبه من القارئ. اضغط «إيقاف» للإنهاء.</li></ul>
<div class="tip">💡 ابدأ التدريب بالريموت: احفظ زر تلفازك من تطبيق Infrared على الجهاز (Learn New Remote)، ثم شغّله من هنا.</div>`,
  },
  {
    id: 'wifi', icon: '📡', title: 'لوحة الوايفاي (WiFi Devboard)', go: 'wifi', goLabel: 'افتح قسم الوايفاي',
    html: `<p><b>ما هي؟</b> لوحة إضافية رسمية فيها معالج <b dir="ltr">ESP32-S2</b> يدعم الوايفاي. تُركَّب على صف منافذ GPIO أعلى الـ Flipper، وتتواصل معه عبر منفذ تسلسلي (UART).</p>
<p><b>كيف يتحكم بها الجوال؟</b> الجوال لا يتصل باللوحة مباشرة. التسلسل هو: <b>الجوال ← بلوتوث ← Flipper ← اللوحة</b>. لذلك تفتح تطبيق اللوحة على الـ Flipper ثم تستخدمه من «التحكم بالجهاز».</p>
<p><b>خطوات الاستخدام:</b></p>
<ol><li>ركّب اللوحة بحيث تطابق المنافذ (الشاشتان في نفس الاتجاه).</li>
<li>من قسم الوايفاي شغّل <b>كهرباء 5V</b> إن لم تكن اللوحة موصولة بكابل.</li>
<li>اختر تطبيق اللوحة من القائمة ليفتح على الجهاز، ثم تحكّم به من الشاشة.</li>
<li>عند الانتهاء أطفئ 5V لتوفير البطارية.</li></ol>
<p><b>البرنامج المثبّت على اللوحة:</b> النسخة الرسمية تأتي ببرنامج <b>Black Magic</b>، وهو أداة لتصحيح البرمجيات (debugging): توصل الكمبيوتر باللوحة عبر الوايفاي أو USB لتتبّع برنامج يعمل على متحكم آخر. يمكن تحديثه أو تغييره بتطبيق <b>ESP Flasher</b> على الـ Flipper أو من الكمبيوتر.</p>
<div class="tip">⚠️ استخدم أدوات الوايفاي على شبكتك وأجهزتك فقط. فحص شبكات الآخرين أو التشويش عليها مخالف للقانون في أغلب الدول.</div>`,
  },
  {
    id: 'tools', icon: '🧰', title: 'الأدوات الإضافية',
    html: `<ul><li><b>أين جهازي؟</b> يجعل الـ Flipper يصدر صوتاً وضوءاً.</li>
<li><b>مزامنة الوقت:</b> يضبط ساعة الجهاز من ساعة الجوال.</li>
<li><b>فتح القفل:</b> يفتح قفل شاشة الـ Flipper.</li>
<li><b>إغلاق التطبيق المفتوح:</b> مفيد إن ظهرت رسالة «تطبيق آخر يعمل».</li>
<li><b>إعادة تشغيل:</b> يعيد تشغيل الجهاز، وستحتاج لإعادة الاتصال.</li></ul>`,
  },
  {
    id: 'trouble', icon: '🛠', title: 'حل المشاكل',
    html: `<ul><li><b>«تطبيق آخر يعمل على الجهاز»:</b> اضغط «إغلاق التطبيق المفتوح» أو اضغط ↩ مطولاً في شاشة التحكم.</li>
<li><b>انقطع الاتصال:</b> أعد الضغط على «الاتصال بالجهاز». إن تكرر، أطفئ البلوتوث في الـ Flipper وشغّله.</li>
<li><b>زر البلوتوث معطّل:</b> المتصفح لا يدعمه. استخدم Chrome على أندرويد أو Bluefy على iPhone.</li>
<li><b>«غير مدعوم في هذا الإصدار»:</b> حدّث برنامج الـ Flipper من تطبيقه الرسمي أو من qFlipper.</li>
<li><b>لوحة الوايفاي لا تعمل:</b> تأكد من تشغيل 5V ومن تركيبها بالاتجاه الصحيح.</li></ul>`,
  },
  {
    id: 'ethics', icon: '⚖️', title: 'الاستخدام المسؤول',
    html: `<p>الـ Flipper أداة تعليمية قوية. للتدريب الآمن:</p>
<ul><li>جرّب على أجهزتك وبطاقاتك وشبكتك فقط.</li>
<li>لا تنسخ أو تحاكي بطاقة أو ريموت لا تملكه أو ليس لديك إذن باستخدامه.</li>
<li>التزم بقوانين الترددات في بلدك.</li></ul>`,
  },
];

export function renderGuide(container, onGo, openId) {
  container.replaceChildren();
  const lead = document.createElement('p');
  lead.className = 'lead';
  lead.textContent = 'اضغط على أي عنوان ليفتح شرحه. الأقسام مرتبة من البداية إلى المتقدم.';
  container.append(lead);
  for (const s of GUIDE) {
    const d = document.createElement('details');
    d.id = 'g-' + s.id;
    if (s.id === openId) d.open = true;
    const sum = document.createElement('summary');
    sum.textContent = `${s.icon}  ${s.title}`;
    const body = document.createElement('div');
    body.className = 'body';
    body.innerHTML = s.html; // static, authored content
    if (s.go) {
      const b = document.createElement('button');
      b.className = 'secondary try';
      b.textContent = '← ' + s.goLabel;
      b.onclick = () => onGo(s.go);
      body.append(b);
    }
    d.append(sum, body);
    container.append(d);
  }
  if (openId) requestAnimationFrame(() => document.getElementById('g-' + openId)?.scrollIntoView({ block: 'start' }));
}
