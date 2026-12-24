(() => {
  "use strict";

  const app = document.querySelector("#app");
  const dialog = document.querySelector("#entry-dialog");
  const entryFields = document.querySelector("#entry-fields");
  const toast = document.querySelector("#toast");
  const state = {
    user: null,
    csrfToken: "",
    authMode: "login",
    view: "today",
    date: new Date().toISOString().slice(0, 10),
    tasks: [],
    timeEntries: [],
    goals: [],
    trades: [],
    reflection: { date: "", win: "", improve: "", tomorrow: "" },
    insights: { days: [] },
    modalKind: "task",
    timer: { selected: 25, remaining: 25 * 60, running: false, interval: null },
  };

  const THEME_KEY = "daymark-theme";
  const AMBIENT_SHAPES = [
    ["circle", "6%", "10%", "74px", "118px", "-92px", "11s", "-1.5s", "18deg", "cyan"],
    ["ring", "18%", "62%", "132px", "-146px", "84px", "14s", "-7s", "64deg", "violet"],
    ["square", "29%", "22%", "58px", "92px", "130px", "9s", "-4s", "-24deg", "blue"],
    ["circle", "38%", "76%", "96px", "-110px", "-76px", "16s", "-10s", "112deg", "teal"],
    ["ring", "48%", "12%", "180px", "152px", "90px", "18s", "-3s", "-36deg", "cyan"],
    ["square", "57%", "54%", "82px", "-72px", "-118px", "12s", "-8s", "75deg", "violet"],
    ["circle", "68%", "17%", "52px", "108px", "-150px", "10s", "-2s", "144deg", "blue"],
    ["ring", "78%", "70%", "110px", "-128px", "56px", "15s", "-11s", "-72deg", "teal"],
    ["square", "89%", "33%", "46px", "62px", "104px", "8s", "-5s", "34deg", "cyan"],
    ["circle", "10%", "84%", "62px", "148px", "-52px", "13s", "-9s", "88deg", "violet"],
    ["ring", "23%", "39%", "70px", "-104px", "-112px", "10s", "-1s", "-18deg", "blue"],
    ["square", "34%", "5%", "38px", "72px", "-92px", "17s", "-12s", "132deg", "teal"],
    ["circle", "45%", "46%", "126px", "-158px", "112px", "14s", "-6s", "52deg", "cyan"],
    ["ring", "53%", "88%", "88px", "116px", "-84px", "12s", "-2s", "-100deg", "violet"],
    ["square", "64%", "38%", "64px", "-86px", "-126px", "9s", "-7s", "-55deg", "blue"],
    ["circle", "73%", "8%", "44px", "96px", "122px", "15s", "-13s", "28deg", "teal"],
    ["ring", "84%", "52%", "146px", "-132px", "-64px", "18s", "-5s", "98deg", "cyan"],
    ["square", "94%", "78%", "54px", "-66px", "-120px", "11s", "-8s", "-42deg", "violet"],
    ["circle", "3%", "45%", "36px", "74px", "-74px", "8s", "-3s", "158deg", "blue"],
    ["ring", "16%", "91%", "98px", "-108px", "-88px", "16s", "-6s", "-12deg", "teal"],
    ["square", "41%", "28%", "42px", "132px", "74px", "13s", "-4s", "68deg", "cyan"],
    ["circle", "62%", "64%", "70px", "-120px", "-108px", "10s", "-9s", "120deg", "violet"],
    ["ring", "80%", "24%", "120px", "108px", "-68px", "15s", "-1s", "-88deg", "blue"],
    ["square", "97%", "6%", "32px", "-76px", "96px", "9s", "-6s", "44deg", "teal"],
  ];

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    applyTheme(saved === "light" ? "light" : "dark", false);
  }

  function applyTheme(theme, animate = true) {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.classList.toggle("theme-light", theme === "light");
    if (animate) root.classList.add("theme-transitioning");
    localStorage.setItem(THEME_KEY, theme);
    updateThemeControls();
    if (animate) setTimeout(() => root.classList.remove("theme-transitioning"), 520);
  }

  function updateThemeControls() {
    const light = document.documentElement.dataset.theme === "light";
    document.querySelectorAll("[data-theme-toggle]").forEach((button) => {
      button.classList.toggle("is-light", light);
      const label = light ? "تغییر به حالت تیره" : "تغییر به حالت روشن";
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      const text = button.querySelector(".theme-label");
      if (text) text.textContent = label;
    });
  }

  function toggleTheme() {
    applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light");
  }

  function themeToggleMarkup() {
    return `<button class="theme-toggle${document.documentElement.dataset.theme === "light" ? " is-light" : ""}" data-theme-toggle type="button" aria-label="" title=""><span class="theme-icon" aria-hidden="true"><i class="theme-rays"></i><i class="theme-core"></i><i class="theme-shadow"></i></span><span class="theme-label"></span></button>`;
  }

  function ambientMarkup() {
    return `<div class="ambient-field" aria-hidden="true">${AMBIENT_SHAPES.map(([shape, x, y, size, dx, dy, duration, delay, rotation, color]) => `<i class="ambient-shape ${shape}" style="--x:${x};--y:${y};--size:${size};--dx:${dx};--dy:${dy};--duration:${duration};--delay:${delay};--rotation:${rotation};--shape-color:var(--shape-${color})"></i>`).join("")}</div>`;
  }

  function hydrateAmbientFields() {
    document.querySelectorAll(".ambient-field:empty").forEach((field) => {
      field.innerHTML = AMBIENT_SHAPES.map(([shape, x, y, size, dx, dy, duration, delay, rotation, color]) => `<i class="ambient-shape ${shape}" style="--x:${x};--y:${y};--size:${size};--dx:${dx};--dy:${dy};--duration:${duration};--delay:${delay};--rotation:${rotation};--shape-color:var(--shape-${color})"></i>`).join("");
    });
  }

  initTheme();

  const esc = (value) => {
    const node = document.createElement("span");
    node.textContent = value == null ? "" : String(value);
    return node.innerHTML;
  };
  const today = () => new Date().toISOString().slice(0, 10);
  const formatDate = (value, options = { weekday: "long", month: "short", day: "numeric" }) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return new Intl.DateTimeFormat("fa-IR", { ...options, timeZone: "UTC" }).format(date);
  };
  const formatMinutes = (minutes) => {
    const total = Number(minutes || 0);
    const fa = (value) => Number(value).toLocaleString("fa-IR");
    if (total < 60) return `${fa(total)} دقیقه`;
    const hours = Math.floor(total / 60);
    const remainder = total % 60;
    return remainder ? `${fa(hours)} ساعت و ${fa(remainder)} دقیقه` : `${fa(hours)} ساعت`;
  };
  const formatMoney = (amount) => {
    const number = Number(amount || 0);
    return `${number >= 0 ? "+" : "−"}${Math.abs(number).toLocaleString("fa-IR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };
  const initials = (value) => String(value || "D").trim().split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();

  async function api(path, options = {}) {
    const request = { method: "GET", credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
    if (request.body !== undefined && typeof request.body !== "string") {
      request.headers["Content-Type"] = "application/json";
      request.body = JSON.stringify(request.body);
    }
    if (request.method !== "GET" && state.csrfToken) request.headers["x-csrf-token"] = state.csrfToken;
    const response = await fetch(path, request);
    let body = {};
    try { body = await response.json(); } catch { body = {}; }
    if (!response.ok) {
      const error = new Error(faError(body.error || `Request failed (${response.status})`));
      error.status = response.status;
      throw error;
    }
    return body;
  }

  function showToast(message, isError = false) {
    if (!toast) return;
    toast.textContent = message;
    toast.className = `toast is-visible${isError ? " is-error" : ""}`;
    clearTimeout(showToast.timeout);
    showToast.timeout = setTimeout(() => { toast.className = "toast"; }, 2800);
  }

  function setMessage(id, message, isError = true) {
    const node = document.querySelector(`#${id}`);
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("is-success", !isError && Boolean(message));
  }

  const FA_TEXT = new Map([
    ["PERSONAL OPERATING SYSTEM", "انظباط شخصی"], ["Make the day", "برنامه ی امروز رو"], ["count.", "کامل بچین"],
    ["One clear place for your time, your growth, and your trades. Notice the pattern. Choose the next move.", "یه صفحه شخصی برای اینکه پلن روزانه اتو بنویسی و خودتو منظم نگه داری"],
    ["A private space for intentional progress", "تغییرات بزرگ از تغییرات کوچک تشکیل میشن"], ["WELCOME BACK", "خوش اومدی"],
    ["Sign in to your day.", "وارد کنترل پنل روزانه ات شو"], ["Continue where you left off.", "از همان‌جایی که ماندی ادامه بده."],
    ["Sign in", "ورود"], ["Create account", "ساخت حساب"], ["Account access", "دسترسی به حساب"],
    ["Username", "نام کاربری"], ["your username", "نام کاربری شما"], ["Display name", "نام نمایشی"], ["how should we call you?", "دوست داری چطور صدایت کنیم؟"],
    ["Password", "رمز عبور"], ["12 characters or more", "حداقل ۱۲ نویسه"], ["SHOW", "نمایش"], ["HIDE", "پنهان"],
    ["Use at least 12 characters. A phrase you remember is best.", "حداقل ۱۲ نویسه بنویس؛ یک عبارت به‌یادماندنی بهتر است."],
    ["Enter Daymark", "ورود به دی‌مارک"], ["Create my space", "ساخت فضای من"], ["Your progress stays yours. Daymark uses secure, private sessions.", "پیشرفتت برای خودت می‌ماند؛ دی‌مارک از نشست‌های امن و خصوصی استفاده می‌کند."],
    ["YOUR SPACE", "فضای من"], ["＋ Task", "＋ کار"], ["＋ Trade", "＋ معامله"], ["＋ Habit", "＋ عادت"], ["＋ Time", "＋ زمان"], ["＋ Log time", "＋ ثبت زمان"], ["＋ Goal", "＋ هدف"], ["Today", "امروز"], ["Planner", "برنامه"], ["Focus", "تمرکز"], ["Journal", "ژورنال"], ["Growth", "رشد"], ["Reflection", "بازتاب"],
    ["Main navigation", "ناوبری اصلی"], ["TODAY", "امروز"], ["PLANNER", "برنامه"], ["FOCUS", "تمرکز"], ["JOURNAL", "ژورنال"], ["GROWTH", "رشد"], ["REFLECTION", "بازتاب"], ["A QUIET PLACE TO BEGIN", "یک شروع آرام"], ["Make space for what matters.", "برای چیزهای مهم جا باز کن."],
    ["Today’s plan", "برنامه امروز"], ["Keep the list small enough to finish.", "فهرست را آن‌قدر کوچک نگه دار که تمام شود."], ["A few things worth showing up for.", "چند کار که ارزش حضور دارند."],
    ["Time ledger", "دفتر زمان"], ["What your calendar became.", "تقویمت به چه چیزی تبدیل شد؟"], ["Your day in honest minutes.", "روزت، با دقیقه‌های واقعی."], ["Where did your attention go?", "حواست کجا رفت؟"],
    ["Habit pulse", "نبض عادت‌ها"], ["Four weeks, one day at a time.", "چهار هفته، روزبه‌روز."], ["Habits in motion", "عادت‌های در حرکت"], ["The grid remembers what you repeat.", "این جدول چیزهایی را که تکرار می‌کنی به یاد می‌سپارد."],
    ["Trade journal", "ژورنال معامله"], ["Record the decision while it is still fresh.", "تصمیم را وقتی تازه است ثبت کن."], ["Recent decisions", "تصمیم‌های اخیر"], ["Your journal, without the noise.", "ژورنالت، بدون شلوغی."],
    ["Focus room", "اتاق تمرکز"], ["Give one thing your full attention.", "تمام توجهت را به یک کار بده."], ["Ready when you are.", "هر وقت آماده‌ای."], ["A small block is enough to begin.", "برای شروع، یک بازه کوتاه کافی است."], ["Stay with it.", "ادامه بده."], ["Your attention is the work.", "توجه تو خودِ کار است."], ["Start", "شروع"], ["Pause", "مکث"], ["Reset", "بازنشانی"],
    ["The daily review", "مرور روزانه"], ["Notice. Learn. Adjust.", "ببین. یاد بگیر. تنظیم کن."], ["A few honest lines are more useful than a perfect score.", "چند خط صادقانه از یک امتیاز بی‌نقص مفیدتر است."], ["Export note", "خروجی یادداشت"],
    ["What went well?", "چه چیزی خوب پیش رفت؟"], ["What would you change?", "چه چیزی را تغییر می‌دهی؟"], ["What is tomorrow’s first move?", "اولین حرکت فردا چیست؟"], ["Save reflection", "ذخیره بازتاب"], ["Saved ✓", "ذخیره شد ✓"],
    ["Small steps add up", "قدم‌های کوچک جمع می‌شوند"], ["Add to your day", "به روزت اضافه کن"], ["Add a task", "افزودن کار"], ["Log your time", "ثبت زمان"], ["Start a habit", "شروع عادت"], ["Name the direction", "نام مسیر"], ["Record a trade", "ثبت معامله"], ["Add a habit note", "یادداشت عادت"],
    ["What needs your attention?", "چه چیزی به توجهت نیاز دارد؟"], ["Estimate (minutes)", "زمان تخمینی (دقیقه)"], ["Priority", "اولویت"], ["Normal", "معمولی"], ["High", "زیاد"], ["Low", "کم"],
    ["What did the time become?", "زمانت صرف چه چیزی شد؟"], ["Minutes", "دقیقه"], ["Category", "دسته‌بندی"], ["Work", "کار"], ["Learning", "یادگیری"], ["Personal", "شخصی"], ["Recovery", "بازیابی"],
    ["What will you keep visible?", "چه چیزی را جلوی چشم نگه می‌داری؟"], ["Target or cue", "هدف یا نشانه"], ["Note for this habit", "یادداشت این عادت"], ["What made it easier or harder today?", "امروز چه چیزی آن را آسان‌تر یا سخت‌تر کرد؟"],
    ["Instrument", "نماد"], ["Setup", "ستاپ"], ["Side", "جهت"], ["Long", "خرید"], ["Short", "فروش"], ["Outcome", "نتیجه"], ["Win", "سود"], ["Loss", "ضرر"], ["BE", "سر‌به‌سر"], ["Result amount", "مقدار نتیجه"], ["Optional", "اختیاری"], ["What did you notice?", "چه چیزی متوجه شدی؟"], ["I followed the written plan", "به برنامه نوشته‌شده پایبند بودم"],
    ["A clear page is a good start.", "صفحه‌ای خلوت، شروع خوبی است."], ["No tasks are planned for this day yet.", "هنوز کاری برای این روز برنامه‌ریزی نشده است."], ["Choose one small habit.", "یک عادت کوچک انتخاب کن."], ["Consistency grows from something easy to repeat.", "ثبات از چیزی شروع می‌شود که تکرارش آسان باشد."], ["Add a habit", "افزودن عادت"], ["Log what your time became.", "ثبت کن زمانت به چه چیزی تبدیل شد."], ["Your entries will turn effort into a visible pattern.", "ورودی‌هایت تلاش را به الگویی قابل دیدن تبدیل می‌کنند."], ["No trades logged for this day.", "برای این روز معامله‌ای ثبت نشده است."], ["Record the decision, not just the outcome.", "تصمیم را ثبت کن، نه فقط نتیجه را."], ["Log a trade", "ثبت معامله"], ["Give the season a direction.", "به این فصل یک جهت بده."], ["Add a goal that makes the daily work meaningful.", "هدفی اضافه کن که کار روزانه را معنادار کند."], ["PROCESS OVER OUTCOME", "فرایند مهم‌تر از نتیجه است"], ["Did the trade look like the plan before it worked?", "قبل از موفق شدن، آیا معامله شبیه برنامه بود؟"], ["A pattern only needs one honest day before it can start to teach you.", "یک الگو فقط به یک روز صادقانه نیاز دارد تا چیزی به تو یاد بدهد."], ["PRIVATE BY DEFAULT", "خصوصی به‌صورت پیش‌فرض"], ["DAYMARK · MAKE THE DAY COUNT", "دی‌مارک · روز را بساز"], ["Today", "امروز"], ["Add", "افزودن"], ["note", "یادداشت"], ["task", "کار"],
    ["Protected time", "زمان محافظت‌شده"], ["Habit pulse", "نبض عادت"], ["Today’s rhythm", "ریتم امروز"], ["checked in today", "امروز انجام شد"], ["tasks complete", "کار انجام شد"], ["in focus", "در تمرکز"], ["Followed plan", "پایبند به برنامه"], ["Review plan", "مرور برنامه"],
  ]);

  function faError(message) {
    const text = String(message || "");
    const errors = [["Sign in to continue.", "برای ادامه وارد حساب شو."], ["Username or password is incorrect.", "نام کاربری یا رمز عبور نادرست است."], ["That username is already taken.", "این نام کاربری قبلاً گرفته شده است."], ["Password must be 12–128 characters.", "رمز عبور باید بین ۱۲ تا ۱۲۸ نویسه باشد."], ["Invalid request token.", "درخواست نامعتبر است؛ صفحه را تازه‌سازی کن."], ["Task not found.", "کار پیدا نشد."], ["Habit not found.", "عادت پیدا نشد."], ["Use a valid date in YYYY-MM-DD format.", "تاریخ معتبر وارد کن."], ["An unexpected error occurred.", "خطای غیرمنتظره‌ای رخ داد."]];
    return errors.find(([from]) => text.includes(from))?.[1] || text;
  }

  function localizeUI() {
    document.documentElement.lang = "fa";
    document.documentElement.dir = "rtl";
    document.title = "Daymark — برنامه ی امروز رو کامل بچین";
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const raw = node.nodeValue.trim();
      if (FA_TEXT.has(raw)) node.nodeValue = node.nodeValue.replace(raw, FA_TEXT.get(raw));
      else if (raw.startsWith("Good day, ")) node.nodeValue = node.nodeValue.replace(raw, `روز خوبی داشته باشی، ${raw.slice(10)}`);
      else if (/^Your (today|planner|focus|journal|growth|reflection) in one clear view\.$/.test(raw)) node.nodeValue = "نمای کامل " + ({ today: "امروز", planner: "برنامه", focus: "تمرکز", journal: "ژورنال", growth: "رشد", reflection: "بازتاب" }[raw.split(" ")[1]] || "این بخش") + ".";
      else if (raw.includes("tasks complete")) node.nodeValue = node.nodeValue.replace(/(\d+)\/(\d+) tasks complete/, "$1 از $2 کار انجام شد");
      else if (raw.includes("m in focus")) node.nodeValue = node.nodeValue.replace(/(\d+)m in focus/, "$1 دقیقه تمرکز");
    });
    document.querySelectorAll("[placeholder],[aria-label],[title]").forEach((node) => {
      for (const attribute of ["placeholder", "aria-label", "title"]) {
        const value = node.getAttribute(attribute);
        if (value && FA_TEXT.has(value)) node.setAttribute(attribute, FA_TEXT.get(value));
      }
    });
  }

  const FA_PRIORITY = { low: "کم", normal: "معمولی", high: "زیاد" };
  const FA_CATEGORY = { focus: "تمرکز", work: "کار", learning: "یادگیری", personal: "شخصی", recovery: "بازیابی" };
  const FA_RESULT = { win: "سود", loss: "ضرر", breakeven: "سر‌به‌سر" };
  const FA_SIDE = { long: "خرید", short: "فروش" };

  function authMarkup() {
    return `<section class="auth-shell">
      <section class="auth-art">
        ${ambientMarkup()}
        <div class="art-topline"><a class="brand-mark" href="/" aria-label="Daymark home"><span class="brand-sun" aria-hidden="true"></span><span>DAYMARK</span></a>${themeToggleMarkup()}</div>
        <div class="art-copy"><p class="eyebrow">PERSONAL OPERATING SYSTEM</p><h1>Make the day<br><em>count.</em></h1><p>One clear place for your time, your growth, and your trades. Notice the pattern. Choose the next move.</p></div>
        <div class="art-orbit" aria-hidden="true"><div class="orbit-ring orbit-ring-one"></div><div class="orbit-ring orbit-ring-two"></div><span class="orbit-dot dot-a"></span><span class="orbit-dot dot-b"></span><span class="orbit-dot dot-c"></span><div class="orbit-core"><span class="core-line"></span><b>01</b><small>START HERE</small></div></div>
        <p class="art-footer">A private space for intentional progress <span>✦</span></p>
      </section>
      <section class="auth-panel"><div class="ambient-field" aria-hidden="true"></div><div class="auth-panel-inner">
        <div class="auth-mobile-top"><div class="mobile-brand brand-mark"><span class="brand-sun" aria-hidden="true"></span><span>DAYMARK</span></div>${themeToggleMarkup()}</div>
        <div class="auth-heading"><p class="eyebrow">WELCOME BACK</p><h2 id="auth-title">Sign in to your day.</h2><p id="auth-subtitle">Continue where you left off.</p></div>
        <div class="auth-tabs" role="tablist" aria-label="Account access"><button class="auth-tab is-active" type="button" role="tab" aria-selected="true" data-mode="login">Sign in</button><button class="auth-tab" type="button" role="tab" aria-selected="false" data-mode="register">Create account</button></div>
        <form id="auth-form" novalidate>
          <label class="field-label" for="username">Username</label><div class="input-wrap"><span class="input-symbol" aria-hidden="true">@</span><input id="username" name="username" autocomplete="username" required minlength="3" maxlength="32" pattern="[A-Za-z0-9._-]+" placeholder="your username"></div>
          <div class="register-only" hidden><label class="field-label" for="displayName">Display name</label><div class="input-wrap"><span class="input-symbol" aria-hidden="true">✦</span><input id="displayName" name="displayName" autocomplete="name" maxlength="50" placeholder="how should we call you?"></div></div>
          <label class="field-label" for="password">Password</label><div class="input-wrap"><span class="input-symbol" aria-hidden="true">⌁</span><input id="password" name="password" type="password" autocomplete="current-password" required minlength="12" maxlength="128" placeholder="12 characters or more"><button class="password-toggle" type="button" aria-label="Show password">SHOW</button></div>
          <p class="form-note register-only" hidden>Use at least 12 characters. A phrase you remember is best.</p>
          <button class="primary-button" type="submit"><span id="submit-label">Enter Daymark</span><span aria-hidden="true">↗</span></button><p id="auth-message" class="form-message" role="status" aria-live="polite"></p>
        </form>
        <p class="auth-privacy">Your progress stays yours. Daymark uses secure, private sessions.</p>
      </div></section>
    </section>`;
  }

  function toggleAuthMode(mode) {
    state.authMode = mode;
    document.querySelectorAll("[data-mode]").forEach((button) => {
      const active = button.dataset.mode === mode;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
    });
    document.querySelectorAll(".register-only").forEach((node) => { node.hidden = mode !== "register"; });
    const displayName = document.querySelector("#displayName");
    if (displayName) displayName.required = mode === "register";
    const title = document.querySelector("#auth-title");
    const subtitle = document.querySelector("#auth-subtitle");
    const submit = document.querySelector("#submit-label");
    if (title) title.textContent = mode === "register" ? "Start your day with intent." : "Sign in to your day.";
    if (subtitle) subtitle.textContent = mode === "register" ? "A quiet place to build better patterns." : "Continue where you left off.";
    if (submit) submit.textContent = mode === "register" ? "Create my space" : "Enter Daymark";
    localizeUI();
    setMessage("auth-message", "", false);
  }

  function navItems() {
    return [
      ["today", "⌂", "امروز"],
      ["planner", "☷", "برنامه"],
      ["focus", "◷", "تمرکز"],
      ["journal", "↗", "ژورنال"],
      ["growth", "✦", "رشد"],
      ["reflection", "✎", "بازتاب"],
    ];
  }

  function navMarkup(mobile = false) {
    return navItems().map(([view, icon, label]) => mobile
      ? `<button class="mobile-nav-item${state.view === view ? " is-active" : ""}" data-view="${view}" type="button"><span>${icon}</span><span>${label}</span></button>`
      : `<button class="nav-item${state.view === view ? " is-active" : ""}" data-view="${view}" type="button"><span class="nav-icon">${icon}</span><span>${label}</span></button>`).join("");
  }

  function taskMarkup() {
    if (!state.tasks.length) return `<div class="empty-state"><strong>A clear page is a good start.</strong>No tasks are planned for this day yet.</div>`;
    return state.tasks.map((task) => `<div class="task-row${task.status === "done" ? " is-done" : ""}" data-task-row="${task.id}">
      <input class="task-check" type="checkbox" data-task-id="${task.id}" ${task.status === "done" ? "checked" : ""} aria-label="Complete ${esc(task.title)}">
      <div class="task-content"><span class="task-name">${esc(task.title)}</span><span class="task-sub"><i class="priority-dot ${esc(task.priority)}"></i>${formatMinutes(task.estimateMinutes)} <span>·</span> ${FA_PRIORITY[task.priority] || esc(task.priority)} اولویت</span></div>
      <button class="task-delete" data-delete-task="${task.id}" type="button" aria-label="Delete ${esc(task.title)}">×</button>
    </div>`).join("");
  }

  function habitMarkup() {
    const habits = state.goals.filter((goal) => goal.kind === "habit");
    if (!habits.length) return `<div class="empty-state"><strong>Choose one small habit.</strong>Consistency grows from something easy to repeat.</div><button class="add-button" data-add="habit" type="button"><span>＋</span> Add a habit</button>`;
    return `${habits.map((habit) => `<article class="habit-row${habit.checkedIn ? " is-checked" : ""}" data-habit-row="${habit.id}">
      <button class="habit-check" data-goal-id="${habit.id}" data-checked="${habit.checkedIn}" type="button" aria-label="${habit.checkedIn ? "Uncheck" : "Check"} ${esc(habit.title)}">✓</button>
      <div class="habit-info"><strong>${esc(habit.title)}</strong><small>${esc(habit.target || "Daily practice")}</small><div class="habit-history" aria-label="Last 28 days">${habit.history.map((day) => `<i class="${day.checked ? "is-checked" : ""}" title="${day.date}"></i>`).join("")}</div></div>
      <button class="habit-note" data-note-goal="${habit.id}" type="button">note</button>
    </article>`).join("")}<button class="add-button" data-add="habit" type="button"><span>＋</span> Add a habit</button>`;
  }

  function timeMarkup() {
    if (!state.timeEntries.length) return `<div class="empty-state"><strong>Log what your time became.</strong>Your entries will turn effort into a visible pattern.</div>`;
    return state.timeEntries.map((entry) => `<div class="time-row"><i class="time-dot ${esc(entry.category)}"></i><span class="time-name">${esc(entry.label)}</span><span class="time-category">${FA_CATEGORY[entry.category] || esc(entry.category)}</span><span class="time-minutes">${formatMinutes(entry.minutes)}</span><button class="row-delete" data-delete-time="${entry.id}" type="button" aria-label="Delete ${esc(entry.label)}">×</button></div>`).join("");
  }

  function tradeMarkup(limit = 8) {
    const trades = state.trades.filter((trade) => !state.date || trade.date === state.date).slice(0, limit);
    if (!trades.length) return `<div class="empty-state"><strong>No trades logged for this day.</strong>Record the decision, not just the outcome.</div><button class="add-button" data-add="trade" type="button"><span>＋</span> Log a trade</button>`;
    return `${trades.map((trade) => `<div class="trade-row"><div class="trade-pair"><strong>${esc(trade.instrument)}</strong><span class="trade-side">${FA_SIDE[trade.side] || esc(trade.side)}</span></div><div class="trade-outcome"><i class="trade-result-dot ${trade.result === "loss" ? "loss" : trade.result === "breakeven" ? "breakeven" : ""}"></i>${FA_RESULT[trade.result] || esc(trade.result)}</div><span class="trade-return">${trade.resultAmount == null ? "—" : esc(formatMoney(trade.resultAmount))}</span><span class="follow-icon" aria-label="${trade.followedPlan ? "Followed plan" : "Review plan"}">${trade.followedPlan ? "✓" : "!"}</span><button class="task-delete" data-delete-trade="${trade.id}" type="button" aria-label="Delete trade">×</button></div>`).join("")}<button class="add-button" data-add="trade" type="button"><span>＋</span> Log a trade</button>`;
  }

  function metricMarkup() {
    const completed = state.tasks.filter((task) => task.status === "done").length;
    const taskCount = state.tasks.length;
    const completion = taskCount ? Math.round((completed / taskCount) * 100) : 0;
    const focusMinutes = state.timeEntries.reduce((sum, entry) => sum + Number(entry.minutes || 0), 0);
    const habitCount = state.goals.filter((goal) => goal.kind === "habit");
    const habitsDone = habitCount.filter((goal) => goal.checkedIn).length;
    const latest = state.insights.days.at(-1) || {};
    return `<div class="overview-grid">
      <article class="metric-card metric-card-primary"><div class="metric-label">Today’s rhythm <span class="metric-icon">◌</span></div><div class="metric-value">${completion}<span class="metric-unit">%</span></div><div class="mini-progress"><progress class="mini-progress-fill" max="100" value="${completion}" aria-label="Task completion">${completion}%</progress></div><div class="metric-hint">${completed}/${taskCount || 0} tasks complete</div></article>
      <article class="metric-card"><div class="metric-label">Protected time <span class="metric-icon">◷</span></div><div class="metric-value">${formatMinutes(focusMinutes)}</div><div class="metric-hint">${latest.focusMinutes || 0}m in focus</div></article>
      <article class="metric-card"><div class="metric-label">Habit pulse <span class="metric-icon">✦</span></div><div class="metric-value">${habitsDone}<span class="metric-unit">/${habitCount.length || 0}</span></div><div class="metric-hint">checked in today</div></article>
    </div>`;
  }

  function timerMarkup() {
    const total = state.timer.selected * 60;
    const progress = total ? Math.round((1 - state.timer.remaining / total) * 100) : 0;
    const dashOffset = (2 * Math.PI * 44 * (1 - progress / 100)).toFixed(2);
    const minutes = String(Math.floor(state.timer.remaining / 60)).padStart(2, "0");
    const seconds = String(state.timer.remaining % 60).padStart(2, "0");
    return `<section class="section-panel timer-panel"><div class="section-title-row"><div><h2>Focus room</h2><p class="section-caption">Give one thing your full attention.</p></div><div class="timer-presets">${[1, 25, 50].map((value) => `<button class="timer-preset${state.timer.selected === value ? " is-active" : ""}" data-timer-minutes="${value}" type="button">${value}m</button>`).join("")}</div></div><div class="timer-face"><div class="timer-ring" role="img" aria-label="${progress}%"><svg class="timer-ring-svg" viewBox="0 0 100 100" aria-hidden="true"><circle class="timer-track" cx="50" cy="50" r="44"></circle><circle class="timer-progress" cx="50" cy="50" r="44" stroke-dasharray="276.46" stroke-dashoffset="${dashOffset}"></circle></svg><span class="timer-display" id="timer-display">${minutes}:${seconds}</span></div><div class="timer-copy"><strong>${state.timer.running ? "Stay with it." : "Ready when you are."}</strong><p>${state.timer.running ? "Your attention is the work." : "A small block is enough to begin."}</p><div class="timer-actions"><button class="timer-action primary" data-timer-action="${state.timer.running ? "pause" : "start"}" type="button">${state.timer.running ? "Pause" : "Start"}</button><button class="timer-action" data-timer-action="reset" type="button">Reset</button></div></div></div></section>`;
  }

  function reflectionMarkup() {
    const reflection = state.reflection || {};
    return `<section class="reflection-panel section-panel"><div class="section-title-row"><div><p class="eyebrow">THE DAILY REVIEW</p><h2>Notice. Learn. Adjust.</h2><p class="section-caption">A few honest lines are more useful than a perfect score.</p></div><button class="small-button" data-export="reflection" type="button">Export note</button></div><form id="reflection-form" class="reflection-form"><label class="dialog-field"><span>What went well?</span><textarea id="reflection-win-input" name="win" class="dialog-input dialog-textarea" maxlength="500" placeholder="Name the thing worth repeating.">${esc(reflection.win)}</textarea></label><label class="dialog-field"><span>What would you change?</span><textarea id="reflection-improve-input" name="improve" class="dialog-input dialog-textarea" maxlength="500" placeholder="Be specific, not harsh.">${esc(reflection.improve)}</textarea></label><label class="dialog-field"><span>What is tomorrow’s first move?</span><textarea id="reflection-tomorrow-input" name="tomorrow" class="dialog-input dialog-textarea" maxlength="500" placeholder="Make the next step visible.">${esc(reflection.tomorrow)}</textarea></label><div class="reflection-actions"><button id="reflection-save" class="primary-button" type="submit"><span>Save reflection</span><span aria-hidden="true">↗</span></button><p id="reflection-message" class="form-message" role="status" aria-live="polite"></p></div></form></section>`;
  }

  function viewMarkup() {
    if (state.view === "planner") return `<div class="main-grid single-view"><div class="column-stack"><section class="section-panel task-panel"><div class="section-title-row"><div><h2>Today’s plan</h2><p class="section-caption">Keep the list small enough to finish.</p></div><button class="small-button" data-add="task" type="button">＋ Task</button></div><div class="task-list">${taskMarkup()}</div></section><section class="section-panel"><div class="section-title-row"><div><h2>Time ledger</h2><p class="section-caption">What your calendar became.</p></div><button class="small-button" data-add="time" type="button">＋ Time</button></div><div class="time-list">${timeMarkup()}</div></section></div></div>`;
    if (state.view === "focus") return `<div class="main-grid focus-view"><div class="column-stack">${timerMarkup()}<section class="section-panel"><div class="section-title-row"><div><h2>Time ledger</h2><p class="section-caption">Your day in honest minutes.</p></div><button class="small-button" data-add="time" type="button">＋ Log time</button></div><div class="time-list">${timeMarkup()}</div></section></div><div class="column-stack"><section class="section-panel quote-panel"><p class="eyebrow">A SMALL REMINDER</p><h2>Attention is a choice you can practice.</h2><p>Start with one block. Stop before the work becomes resentment.</p></section></div></div>`;
    if (state.view === "growth") return `<div class="main-grid growth-view"><div class="column-stack"><section class="section-panel habits-panel"><div class="section-title-row"><div><h2>Habits in motion</h2><p class="section-caption">The grid remembers what you repeat.</p></div><button class="small-button" data-add="habit" type="button">＋ Habit</button></div><div class="habit-list">${habitMarkup()}</div></section></div><div class="column-stack"><section class="section-panel"><div class="section-title-row"><div><h2>Longer arc</h2><p class="section-caption">Keep one meaningful direction visible.</p></div><button class="small-button" data-add="goal" type="button">＋ Goal</button></div>${goalMarkup()}</section></div></div>`;
    if (state.view === "journal") return `<div class="main-grid journal-view"><div class="column-stack"><section class="section-panel trade-panel"><div class="section-title-row"><div><h2>Trade journal</h2><p class="section-caption">Record the decision while it is still fresh.</p></div><button class="small-button" data-add="trade" type="button">＋ Trade</button></div><div class="trade-list">${tradeMarkup(50)}</div></section></div><div class="column-stack"><section class="section-panel journal-note"><p class="eyebrow">PROCESS OVER OUTCOME</p><h2>Did the trade look like the plan before it worked?</h2><p>Daymark keeps the review attached to the decision, so a win cannot hide a bad process.</p></section></div></div>`;
    if (state.view === "reflection") return `<div class="main-grid reflection-view"><div class="column-stack">${reflectionMarkup()}</div><div class="column-stack"><section class="section-panel reflection-side"><p class="eyebrow">YOUR PATTERN</p><h2>${insightSentence()}</h2><p>Use this space to turn a day into feedback, not a verdict.</p></section></div></div>`;
    return `${metricMarkup()}<div class="main-grid"><div class="column-stack"><section class="section-panel task-panel"><div class="section-title-row"><div><h2>Today’s plan</h2><p class="section-caption">A few things worth showing up for.</p></div><button class="small-button" data-add="task" type="button">＋ Task</button></div><div class="task-list">${taskMarkup()}</div></section><section class="section-panel trade-panel"><div class="section-title-row"><div><h2>Recent decisions</h2><p class="section-caption">Your journal, without the noise.</p></div><button class="small-button" data-add="trade" type="button">＋ Trade</button></div><div class="trade-list">${tradeMarkup(5)}</div></section></div><div class="column-stack"><section class="section-panel habits-panel"><div class="section-title-row"><div><h2>Habit pulse</h2><p class="section-caption">Four weeks, one day at a time.</p></div><button class="small-button" data-add="habit" type="button">＋ Habit</button></div><div class="habit-list">${habitMarkup()}</div></section>${timerMarkup()}<section class="section-panel"><div class="section-title-row"><div><h2>Time ledger</h2><p class="section-caption">Where did your attention go?</p></div><button class="small-button" data-add="time" type="button">＋ Time</button></div><div class="time-list">${timeMarkup()}</div></section></div></div>`;
  }

  function goalMarkup() {
    const goals = state.goals.filter((goal) => goal.kind === "goal");
    if (!goals.length) return `<div class="empty-state"><strong>Give the season a direction.</strong>Add a goal that makes the daily work meaningful.</div>`;
    return `<div class="goal-list">${goals.map((goal) => `<div class="goal-row"><span></span><strong>${esc(goal.title)}</strong><span class="goal-target">${esc(goal.target || "in motion")}</span></div>`).join("")}</div>`;
  }

  function insightSentence() {
    const days = state.insights.days || [];
    const focus = days.reduce((sum, day) => sum + Number(day.focusMinutes || 0), 0);
    const wins = days.reduce((sum, day) => sum + Number(day.trades?.wins || 0), 0);
    if (focus > 0 && wins > 0) return `این هفته ${formatMinutes(focus)} زمان محافظت‌شده داشتی و ${wins} بردِ فرایندی را ثبت کردی.`;
    if (focus > 0) return `این هفته ${formatMinutes(focus)} از زمانت را محافظت کردی. اولین بازه را جدی نگه دار.`;
    return "یک الگو فقط به یک روز صادقانه نیاز دارد تا چیزی به تو یاد بدهد.";
  }

  function dashboardMarkup() {
    const displayDate = formatDate(state.date);
    const badgeDate = formatDate(state.date, { year: "numeric", month: "long", day: "numeric" });
    return `<div class="dashboard-shell">${ambientMarkup()}<aside class="sidebar"><a class="brand-mark sidebar-brand" href="#" data-home><span class="brand-sun" aria-hidden="true"></span><span>DAYMARK</span></a><p class="nav-caption">YOUR SPACE</p><nav class="nav-list" aria-label="Main navigation">${navMarkup()}</nav><div class="sidebar-spacer"></div><div class="sidebar-divider"></div><button class="profile-button" data-logout type="button"><span class="avatar">${esc(initials(state.user.displayName))}</span><span class="profile-meta"><strong>${esc(state.user.displayName)}</strong><small>@${esc(state.user.username)}</small></span><span class="logout-mark" aria-hidden="true">↪</span></button></aside><section class="dashboard-main"><header class="topbar"><div class="date-switch"><button class="date-arrow" data-date-shift="-1" type="button" aria-label="Previous day">‹</button><h2 class="date-heading">${esc(displayDate)}</h2><button class="date-arrow" data-date-shift="1" type="button" aria-label="Next day">›</button></div><div class="topbar-right"><span class="topbar-greeting">${esc(state.user.displayName)}</span>${themeToggleMarkup()}<button class="today-button" data-today type="button">Today</button></div></header><div class="welcome-row"><div><p class="eyebrow">${state.view === "today" ? "A QUIET PLACE TO BEGIN" : esc(state.view.toUpperCase())}</p><h1 id="welcome-title">${state.view === "today" ? `روز خوبی داشته باشی، <bdi dir="auto">${esc(state.user.displayName)}</bdi>.` : esc(navItems().find((item) => item[0] === state.view)?.[2] || "Daymark")}</h1><p>${state.view === "today" ? "Make space for what matters." : `Your ${esc(state.view)} in one clear view.`}</p></div><span class="date-chip">${esc(badgeDate)}</span></div>${viewMarkup()}<footer class="app-footer"><span>DAYMARK · MAKE THE DAY COUNT</span><span>PRIVATE BY DEFAULT</span></footer></section><nav class="mobile-nav" aria-label="Mobile navigation">${navMarkup(true)}<button class="mobile-nav-item mobile-add" data-add="task" type="button"><span>＋</span><span>Add</span></button></nav></div>`;
  }

  async function loadData() {
    const query = encodeURIComponent(state.date);
    const [tasks, timeEntries, goals, trades, reflection, insights] = await Promise.all([
      api(`/api/tasks?date=${query}`),
      api(`/api/time-entries?date=${query}`),
      api(`/api/goals?date=${query}`),
      api("/api/trades"),
      api(`/api/reflections?date=${query}`),
      api(`/api/insights?date=${query}`),
    ]);
    state.tasks = tasks;
    state.timeEntries = timeEntries;
    state.goals = goals;
    state.trades = trades;
    state.reflection = reflection;
    state.insights = insights;
  }

  function renderDashboard() {
    if (!state.user) return;
    app.innerHTML = dashboardMarkup();
    localizeUI();
    updateThemeControls();
    updateTimerDisplay();
  }

  function showAuth(message = "") {
    state.user = null;
    state.csrfToken = "";
    app.innerHTML = authMarkup();
    localizeUI();
    updateThemeControls();
    toggleAuthMode("login");
    if (message) setMessage("auth-message", message);
  }

  function updateTimerDisplay() {
    const node = document.querySelector("#timer-display");
    if (!node) return;
    const minutes = String(Math.floor(state.timer.remaining / 60)).padStart(2, "0");
    const seconds = String(state.timer.remaining % 60).padStart(2, "0");
    node.textContent = `${minutes}:${seconds}`;
    const ring = document.querySelector(".timer-ring");
    if (ring) ring.style.setProperty("--progress", `${Math.round((1 - state.timer.remaining / (state.timer.selected * 60)) * 100)}%`);
  }

  function stopTimer(reset = false) {
    if (state.timer.interval) clearInterval(state.timer.interval);
    state.timer.interval = null;
    state.timer.running = false;
    if (reset) state.timer.remaining = state.timer.selected * 60;
  }

  function startTimer() {
    if (state.timer.running) return;
    state.timer.running = true;
    state.timer.interval = setInterval(() => {
      state.timer.remaining = Math.max(0, state.timer.remaining - 1);
      updateTimerDisplay();
      if (state.timer.remaining === 0) {
        stopTimer();
        showToast("بازه تمرکز تمام شد؛ ثبت کن این زمان به چه چیزی تبدیل شد.");
        renderDashboard();
      }
    }, 1000);
    renderDashboard();
  }

  function timerAction(action) {
    if (action === "start") return startTimer();
    if (action === "pause") {
      stopTimer();
      renderDashboard();
      return;
    }
    stopTimer(true);
    renderDashboard();
  }

  function openModal(kind, goalId = null) {
    state.modalKind = kind;
    const title = document.querySelector("#dialog-title");
    const labels = { task: "Add a task", time: "Log your time", habit: "Start a habit", goal: "Name the direction", trade: "Record a trade", note: "Add a habit note" };
    if (title) title.textContent = labels[kind] || "Add to your day";
    entryFields.dataset.goalId = goalId || "";
    const dateField = `<input type="hidden" name="date" value="${esc(state.date)}">`;
    if (kind === "task") entryFields.innerHTML = `${dateField}<label class="dialog-field"><span>What needs your attention?</span><input class="dialog-input" id="task-title-input" name="title" maxlength="160" required placeholder="e.g. Review the plan"></label><div class="dialog-grid"><label class="dialog-field"><span>Estimate (minutes)</span><input class="dialog-input" id="task-estimate-input" name="estimateMinutes" type="number" min="5" max="480" value="25" required></label><label class="dialog-field"><span>Priority</span><select class="dialog-input" name="priority"><option value="normal">Normal</option><option value="high">High</option><option value="low">Low</option></select></label></div>`;
    if (kind === "time") entryFields.innerHTML = `${dateField}<label class="dialog-field"><span>What did the time become?</span><input class="dialog-input" id="time-label-input" name="label" maxlength="100" required placeholder="e.g. Research, reading, training"></label><div class="dialog-grid"><label class="dialog-field"><span>Minutes</span><input class="dialog-input" id="time-minutes-input" name="minutes" type="number" min="1" max="1440" value="25" required></label><label class="dialog-field"><span>Category</span><select class="dialog-input" name="category"><option value="focus">Focus</option><option value="work">Work</option><option value="learning">Learning</option><option value="personal">Personal</option><option value="recovery">Recovery</option></select></label></div>`;
    if (kind === "habit" || kind === "goal") entryFields.innerHTML = `<input type="hidden" name="kind" value="${kind}"><label class="dialog-field"><span>What will you keep visible?</span><input class="dialog-input" id="goal-title-input" name="title" maxlength="100" required placeholder="e.g. Read before bed"></label><label class="dialog-field"><span>Target or cue</span><input class="dialog-input" id="goal-target-input" name="target" maxlength="80" placeholder="e.g. 20 minutes"></label>`;
    if (kind === "note") entryFields.innerHTML = `${dateField}<label class="dialog-field"><span>Note for this habit</span><textarea class="dialog-input dialog-textarea" id="habit-note-input" name="note" maxlength="500" required placeholder="What made it easier or harder today?"></textarea>`;
    if (kind === "trade") entryFields.innerHTML = `${dateField}<div class="dialog-grid"><label class="dialog-field"><span>Instrument</span><input class="dialog-input" id="trade-instrument-input" name="instrument" maxlength="30" required placeholder="EURUSD"></label><label class="dialog-field"><span>Setup</span><input class="dialog-input" id="trade-setup-input" name="setup" maxlength="100" required placeholder="Breakout, pullback…"></label></div><div class="dialog-grid"><label class="dialog-field"><span>Side</span><span class="trade-options"><label class="trade-option"><input name="side" value="long" type="radio" checked><span>Long</span></label><label class="trade-option"><input name="side" value="short" type="radio"><span>Short</span></label></span></label><label class="dialog-field"><span>Outcome</span><span class="trade-options"><label class="trade-option"><input name="result" value="win" type="radio" checked><span>Win</span></label><label class="trade-option"><input name="result" value="loss" type="radio"><span>Loss</span></label><label class="trade-option"><input name="result" value="breakeven" type="radio"><span>BE</span></label></span></label></div><label class="dialog-field"><span>Result amount</span><input class="dialog-input" id="trade-amount-input" name="resultAmount" type="number" step="0.01" placeholder="Optional"></label><label class="dialog-field"><span>What did you notice?</span><textarea class="dialog-input dialog-textarea" id="trade-notes-input" name="notes" maxlength="2000" placeholder="Reason, execution, lesson…"></textarea></label><label class="checkbox-field"><input id="trade-followed-input" name="followedPlan" type="checkbox" checked> I followed the written plan</label>`;
    setMessage("entry-message", "", false);
    localizeUI();
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    const first = entryFields.querySelector("input:not([type=hidden]), textarea, select");
    if (first) setTimeout(() => first.focus(), 0);
  }

  function closeModal() {
    if (typeof dialog.close === "function" && dialog.open) dialog.close();
    else dialog.removeAttribute("open");
  }

  async function submitAuth(form) {
    const formData = new FormData(form);
    const body = { username: formData.get("username"), password: formData.get("password") };
    if (state.authMode === "register") body.displayName = formData.get("displayName");
    const submit = form.querySelector("button[type=submit]");
    if (submit) submit.disabled = true;
    setMessage("auth-message", "", false);
    try {
      const result = await api(state.authMode === "register" ? "/api/auth/register" : "/api/auth/login", { method: "POST", body });
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      await loadData();
      renderDashboard();
    } catch (error) {
      setMessage("auth-message", error.message);
    } finally {
      if (submit) submit.disabled = false;
    }
  }

  async function submitEntry(form) {
    const values = Object.fromEntries(new FormData(form).entries());
    const kind = state.modalKind;
    const button = form.querySelector("button[type=submit]");
    if (button) button.disabled = true;
    setMessage("entry-message", "", false);
    try {
      if (kind === "task") await api("/api/tasks", { method: "POST", body: { title: values.title, dueDate: values.date, estimateMinutes: Number(values.estimateMinutes), priority: values.priority } });
      if (kind === "time") await api("/api/time-entries", { method: "POST", body: { label: values.label, date: values.date, minutes: Number(values.minutes), category: values.category } });
      if (kind === "habit" || kind === "goal") await api("/api/goals", { method: "POST", body: { title: values.title, target: values.target || "", kind: values.kind } });
      if (kind === "note") await api(`/api/goals/${entryFields.dataset.goalId}/notes`, { method: "POST", body: { date: values.date, note: values.note } });
      if (kind === "trade") await api("/api/trades", { method: "POST", body: { date: values.date, instrument: values.instrument, setup: values.setup, side: values.side, result: values.result, resultAmount: values.resultAmount, notes: values.notes, followedPlan: form.querySelector("[name=followedPlan]").checked } });
      closeModal();
      await loadData();
      renderDashboard();
      showToast(kind === "trade" ? "معامله به ژورنال اضافه شد." : "برای امروز ذخیره شد.");
    } catch (error) {
      setMessage("entry-message", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function saveReflection(form) {
    const values = Object.fromEntries(new FormData(form).entries());
    const button = document.querySelector("#reflection-save");
    if (button) button.disabled = true;
    try {
      await api("/api/reflections", { method: "POST", body: { date: state.date, win: values.win, improve: values.improve, tomorrow: values.tomorrow } });
      state.reflection = { date: state.date, win: values.win, improve: values.improve, tomorrow: values.tomorrow };
      if (button) button.querySelector("span").textContent = "Saved ✓";
      setMessage("reflection-message", "بازتاب تو بخشی از الگوست.", false);
      setTimeout(() => { if (button) button.querySelector("span").textContent = "ذخیره بازتاب"; }, 1600);
    } catch (error) {
      setMessage("reflection-message", error.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function exportReflection() {
    const reflection = state.reflection || {};
    const csv = [
      ["date", "what went well", "what to change", "tomorrow's first move"],
      [state.date, reflection.win || "", reflection.improve || "", reflection.tomorrow || ""],
    ].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = `daymark-reflection-${state.date}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    showToast("بازتاب صادر شد.");
  }

  async function changeDate(offset) {
    const date = new Date(`${state.date}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + Number(offset));
    state.date = date.toISOString().slice(0, 10);
    await loadData();
    renderDashboard();
  }

  async function logout() {
    try { await api("/api/auth/logout", { method: "POST", body: {} }); } catch (error) { if (error.status !== 401) showToast(error.message, true); }
    showAuth();
  }

  document.addEventListener("click", async (event) => {
    if (event.target.closest("[data-theme-toggle]")) { toggleTheme(); return; }
    const mode = event.target.closest("[data-mode]");
    if (mode) { toggleAuthMode(mode.dataset.mode); return; }
    if (event.target.closest(".password-toggle")) {
      const input = document.querySelector("#password");
      if (input) { input.type = input.type === "password" ? "text" : "password"; event.target.textContent = input.type === "password" ? "SHOW" : "HIDE"; }
      return;
    }
    const view = event.target.closest("[data-view]");
    if (view && state.user) { state.view = view.dataset.view; renderDashboard(); return; }
    if (event.target.closest("[data-home]") && state.user) { event.preventDefault(); state.view = "today"; renderDashboard(); return; }
    const shift = event.target.closest("[data-date-shift]");
    if (shift && state.user) { await changeDate(shift.dataset.dateShift); return; }
    if (event.target.closest("[data-today]") && state.user) { state.date = today(); await loadData(); renderDashboard(); return; }
    const add = event.target.closest("[data-add]");
    if (add && state.user) { openModal(add.dataset.add); return; }
    const note = event.target.closest("[data-note-goal]");
    if (note && state.user) { openModal("note", note.dataset.noteGoal); return; }
    const close = event.target.closest("[data-close-dialog]");
    if (close) { closeModal(); return; }
    const timerMinutes = event.target.closest("[data-timer-minutes]");
    if (timerMinutes) { stopTimer(true); state.timer.selected = Number(timerMinutes.dataset.timerMinutes); state.timer.remaining = state.timer.selected * 60; renderDashboard(); return; }
    const timer = event.target.closest("[data-timer-action]");
    if (timer) { timerAction(timer.dataset.timerAction); return; }
    const taskCheck = event.target.closest("[data-task-id]");
    if (taskCheck) {
      const row = taskCheck.closest(".task-row");
      if (row) row.classList.toggle("is-done", taskCheck.checked);
      try { await api(`/api/tasks/${taskCheck.dataset.taskId}`, { method: "PATCH", body: { status: taskCheck.checked ? "done" : "open" } }); await loadData(); renderDashboard(); } catch (error) { if (row) row.classList.toggle("is-done", !taskCheck.checked); showToast(error.message, true); }
      return;
    }
    const taskDelete = event.target.closest("[data-delete-task]");
    if (taskDelete) { try { await api(`/api/tasks/${taskDelete.dataset.deleteTask}`, { method: "DELETE", body: {} }); await loadData(); renderDashboard(); } catch (error) { showToast(error.message, true); } return; }
    const timeDelete = event.target.closest("[data-delete-time]");
    if (timeDelete) { try { await api(`/api/time-entries/${timeDelete.dataset.deleteTime}`, { method: "DELETE", body: {} }); await loadData(); renderDashboard(); } catch (error) { showToast(error.message, true); } return; }
    const tradeDelete = event.target.closest("[data-delete-trade]");
    if (tradeDelete) { try { await api(`/api/trades/${tradeDelete.dataset.deleteTrade}`, { method: "DELETE", body: {} }); await loadData(); renderDashboard(); } catch (error) { showToast(error.message, true); } return; }
    const habitCheck = event.target.closest("[data-goal-id]");
    if (habitCheck) {
      const row = habitCheck.closest(".habit-row");
      const checked = habitCheck.dataset.checked === "true";
      const id = habitCheck.dataset.goalId;
      if (row) row.classList.toggle("is-checked", !checked);
      habitCheck.dataset.checked = String(!checked);
      try {
        await api(`/api/goals/${id}/checkins${checked ? `?date=${encodeURIComponent(state.date)}` : ""}`, checked ? { method: "DELETE", body: {} } : { method: "POST", body: { date: state.date } });
        await loadData(); renderDashboard();
      } catch (error) { if (row) row.classList.toggle("is-checked", checked); habitCheck.dataset.checked = String(checked); showToast(error.message, true); }
      return;
    }
    if (event.target.closest("[data-logout]")) { await logout(); return; }
    if (event.target.closest("[data-export=reflection]")) { exportReflection(); return; }
  });

  document.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (event.target.id === "auth-form") await submitAuth(event.target);
    else if (event.target.id === "entry-form") await submitEntry(event.target);
    else if (event.target.id === "reflection-form") await saveReflection(event.target);
  });

  async function bootstrap() {
    const initialAuth = document.querySelector("#auth-form");
    if (initialAuth) toggleAuthMode("login");
    hydrateAmbientFields();
    localizeUI();
    updateThemeControls();
    try {
      const result = await api("/api/me");
      state.user = result.user;
      state.csrfToken = result.csrfToken;
      await loadData();
      renderDashboard();
    } catch (error) {
      if (error.status !== 401) showToast("دی‌مارک در دسترس نیست؛ لحظه‌ای دیگر دوباره امتحان کن.", true);
      if (!document.querySelector("#auth-form")) showAuth();
    }
  }

  bootstrap();
})();
