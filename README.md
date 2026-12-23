<div dir="rtl" align="right">

# Daymark

اپ شخصی فارسی برای مدیریت روز، زمان، عادت‌ها، بازتاب روزانه و ژورنال معامله.

Daymark برای این کارها ساخته شده است:

- ثبت و کامل کردن کارهای روزانه
- ثبت زمان تمرکز و فعالیت‌ها
- دنبال کردن عادت‌ها با جدول ۲۸ روزه
- ثبت معامله همراه با تصمیم، نتیجه و میزان پایبندی به برنامه
- نوشتن بازتاب کوتاه در پایان روز

رابط کاربری کاملاً فارسی و راست‌به‌چپ است و روی موبایل و دسکتاپ کار می‌کند.

</div>

<h2 dir="rtl" align="right">پیش‌نیاز</h2>

<ul dir="rtl" align="right">
<li>Node.js نسخه ۲۲ یا جدیدتر</li>
<li>یک مرورگر معمولی</li>
</ul>

<p dir="rtl" align="right">برنامه به پکیج خارجی نیاز ندارد و از SQLite داخلی Node.js استفاده می‌کند.</p>

<h2 dir="rtl" align="right">اجرای ساده</h2>

<p dir="rtl" align="right">بعد از دریافت پروژه، در پوشه اصلی آن این دستور را اجرا کنید:</p>

```bash
node server.mjs
```

<p dir="rtl" align="right">سپس این آدرس را در مرورگر باز کنید:</p>

```text
http://127.0.0.1:3000
```

<p dir="rtl" align="right">برای استفاده از پورت دیگر:</p>

```bash
PORT=8080 node server.mjs
```

<h2 dir="rtl" align="right">اجرای تست‌ها</h2>

<p dir="rtl" align="right">برای اجرای همه تست‌ها:</p>

```bash
node --test
```

<p dir="rtl" align="right">تست‌ها ثبت‌نام، ورود، امنیت نشست، جداسازی اطلاعات کاربران، کارهای روزانه، زمان، عادت‌ها، ژورنال معامله، بازتاب روزانه، گزارش هفت‌روزه و رابط کاربری واقعی در Chrome را بررسی می‌کنند.</p>

<p dir="rtl" align="right">برای تست مستقیم مرورگر، Google Chrome باید نصب باشد:</p>

```bash
node --test test/browser.e2e.mjs
```

<h2 dir="rtl" align="right">ذخیره اطلاعات</h2>

<p dir="rtl" align="right">اطلاعات برنامه در این فایل ذخیره می‌شود:</p>

```text
data/daymark.sqlite
```

<p dir="rtl" align="right">این فایل در Git منتشر نمی‌شود. برای تهیه بکاپ، از همین فایل یک کپی امن بگیرید.</p>

<h2 dir="rtl" align="right">اجرای Docker</h2>

<p dir="rtl" align="right">ساخت image:</p>

```bash
docker build -t daymark .
```

<p dir="rtl" align="right">اجرای برنامه با دیتابیس دائمی:</p>

```bash
docker run -d \
  --name daymark \
  -p 3000:3000 \
  -v daymark-data:/app/data \
  daymark
```

<p dir="rtl" align="right">بعد از اجرا، برنامه در این آدرس در دسترس است:</p>

```text
http://127.0.0.1:3000
```

<h2 dir="rtl" align="right">انتشار روی سرور</h2>

<ol dir="rtl" align="right">
<li>Node.js نسخه ۲۲ یا جدیدتر را نصب کنید.</li>
<li>پروژه را روی سرور دریافت کنید.</li>
<li>با دستور <code dir="ltr">node server.mjs</code> برنامه را اجرا کنید.</li>
<li>برای اجرای همیشگی، از systemd یا Docker استفاده کنید.</li>
<li>برای HTTPS، یک دامنه و reverse proxy مثل Caddy یا Nginx قرار دهید.</li>
<li>فایل دیتابیس را روی دیسک دائمی نگه دارید.</li>
</ol>

<p dir="rtl" align="right">برنامه به‌صورت پیش‌فرض فقط روی <code dir="ltr">127.0.0.1</code> گوش می‌دهد. اگر لازم است روی همه رابط‌های شبکه گوش دهد:</p>

```bash
DAYMARK_HOST=0.0.0.0 PORT=3000 node server.mjs
```

<h2 dir="rtl" align="right">امنیت</h2>

<ul dir="rtl" align="right">
<li>رمز عبور به‌صورت خام ذخیره نمی‌شود.</li>
<li>نشست‌ها با کوکی HttpOnly و SameSite محافظت می‌شوند.</li>
<li>تغییرات به توکن CSRF نیاز دارند.</li>
<li>اطلاعات هر کاربر با شناسه کاربر جدا می‌شود.</li>
<li>پاسخ‌های HTTP دارای headerهای امنیتی هستند.</li>
<li>فایل دیتابیس و فایل‌های runtime را در Git منتشر نکنید.</li>
</ul>

<h2 dir="rtl" align="right">ساختار پروژه</h2>

```text
server.mjs          HTTP server, API, and database
public/index.html   Main page shell
public/app.js       Frontend logic and API calls
public/styles.css   Persian RTL responsive design
public/fonts/       Local Persian fonts
test/app.test.mjs   API and security tests
test/browser.e2e.mjs Real browser journey tests
Dockerfile          Docker image
```

<h2 dir="rtl" align="right">نام پروژه</h2>

<p dir="rtl" align="right"><strong>Daymark</strong> یعنی نشانه‌ای که جای روز را مشخص می‌کند؛ یک نقطه ثابت برای دیدن زمان، تصمیم‌ها و پیشرفت روزانه.</p>
